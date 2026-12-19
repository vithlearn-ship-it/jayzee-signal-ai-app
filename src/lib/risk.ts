import type {
  RiskCalcInput,
  RiskCalcOutput,
  SignalDirection,
  SymbolPair,
  TechnicalReport,
  TradePlan,
} from './types.ts';
import { roundPrice } from './indicators.ts';

export function buildTradePlan(params: {
  symbol: SymbolPair;
  direction: SignalDirection;
  spotPrice: number;
  technical: TechnicalReport;
  minRR?: number;
}): TradePlan {
  const { symbol, direction, spotPrice, technical } = params;
  const minRRRequired = params.minRR ?? 1.5;
  const fallbackAtr = symbol === 'XAUUSD' ? spotPrice * 0.004 : spotPrice * 0.012;
  const atr = technical.atr14 > 0 ? technical.atr14 : fallbackAtr;

  // Decide MARKET vs LIMIT based on extension from EMA20
  const distFromEma = Math.abs(spotPrice - technical.ema.ema20);
  const entryType = distFromEma > atr * 1.25 ? 'LIMIT' : 'MARKET';

  const effectiveDir = direction === 'SELL' ? 'SELL' : 'BUY';
  const entryCenter =
    entryType === 'LIMIT'
      ? spotPrice + (effectiveDir === 'BUY' ? -atr * 0.35 : atr * 0.35)
      : spotPrice;

  const zoneHalf = atr * 0.18;
  const entryZoneLow = roundPrice(entryCenter - zoneHalf, symbol);
  const entryZoneHigh = roundPrice(entryCenter + zoneHalf, symbol);

  let stopLoss: number;
  if (effectiveDir === 'BUY') {
    const structSupport = technical.supports.find((s) => s < entryCenter - atr * 0.4);
    const atrStop = entryCenter - atr * 1.5;
    stopLoss = structSupport ? Math.min(structSupport - atr * 0.25, atrStop) : atrStop;
    // Cap absurdly wide stops to 2.6 ATR
    if (entryCenter - stopLoss > atr * 2.6) {
      stopLoss = entryCenter - atr * 2.2;
    }
  } else {
    const structRes = technical.resistances.find((r) => r > entryCenter + atr * 0.4);
    const atrStop = entryCenter + atr * 1.5;
    stopLoss = structRes ? Math.max(structRes + atr * 0.25, atrStop) : atrStop;
    if (stopLoss - entryCenter > atr * 2.6) {
      stopLoss = entryCenter + atr * 2.2;
    }
  }

  const riskDist = Math.max(Math.abs(entryCenter - stopLoss), atr * 0.5);
  const sign = effectiveDir === 'BUY' ? 1 : -1;

  const tp1 = roundPrice(entryCenter + sign * riskDist * 1.5, symbol);
  const tp2 = roundPrice(entryCenter + sign * riskDist * 2.4, symbol);
  const tp3 = roundPrice(entryCenter + sign * riskDist * 3.5, symbol);

  const rrTp1 = Number((Math.abs(tp1 - entryCenter) / riskDist).toFixed(2));
  const rrTp2 = Number((Math.abs(tp2 - entryCenter) / riskDist).toFixed(2));
  const rrTp3 = Number((Math.abs(tp3 - entryCenter) / riskDist).toFixed(2));

  const invalidationPrice = roundPrice(
    effectiveDir === 'BUY' ? stopLoss - atr * 0.15 : stopLoss + atr * 0.15,
    symbol
  );

  return {
    entryType,
    entryPrice: roundPrice(entryCenter, symbol),
    entryZoneLow,
    entryZoneHigh,
    stopLoss: roundPrice(stopLoss, symbol),
    invalidationPrice,
    tp1,
    tp2,
    tp3,
    rrTp1,
    rrTp2,
    rrTp3,
    atrRiskMultiple: Number((riskDist / atr).toFixed(2)),
    passesMinRR: rrTp2 >= minRRRequired || rrTp1 >= minRRRequired,
    minRRRequired,
  };
}

export function calculateRiskReward(input: RiskCalcInput): RiskCalcOutput {
  const {
    symbol,
    balance,
    riskPct,
    entry,
    stopLoss,
    takeProfit,
    dailyLossPct = 0,
    maxRiskPct = 2,
    minRR = 1.5,
    volatilityHigh = false,
    newsRiskHigh = false,
  } = input;

  const riskDistance = Math.abs(entry - stopLoss);
  const rewardDistance = Math.abs(takeProfit - entry);

  if (riskDistance <= 0) {
    return {
      direction: takeProfit >= entry ? 'LONG' : 'SHORT',
      riskAmount: 0,
      rewardAmount: 0,
      riskDistance: 0,
      rewardDistance,
      rrRatio: 0,
      positionSizeUnits: 0,
      lotSize: 0,
      unitLabel: symbol === 'XAUUSD' ? 'lots (100 oz)' : 'BTC',
      notionalValue: 0,
      warnings: ['Stop loss cannot equal entry price.'],
      allowed: false,
    };
  }

  const direction: 'LONG' | 'SHORT' = stopLoss < entry ? 'LONG' : 'SHORT';
  const riskAmount = balance * (riskPct / 100);
  const rrRatio = rewardDistance / riskDistance;
  const rewardAmount = riskAmount * rrRatio;

  // Position size in base units (oz for XAUUSD, BTC for BTCUSD)
  const positionSizeUnits = riskAmount / riskDistance;
  // Standard XAUUSD lot = 100 troy oz; BTC keeps BTC units
  const lotSize = symbol === 'XAUUSD' ? positionSizeUnits / 100 : positionSizeUnits;
  const notionalValue = positionSizeUnits * entry;

  const warnings: string[] = [];
  if (direction === 'LONG' && takeProfit <= entry) {
    warnings.push('Take profit is below entry for a long position.');
  }
  if (direction === 'SHORT' && takeProfit >= entry) {
    warnings.push('Take profit is above entry for a short position.');
  }
  if (riskPct > maxRiskPct) {
    warnings.push(
      `Risk per trade (${riskPct.toFixed(2)}%) exceeds configured max risk (${maxRiskPct.toFixed(2)}%).`
    );
  }
  if (dailyLossPct >= 4) {
    warnings.push(
      `Daily loss limit alert: current daily drawdown (${dailyLossPct.toFixed(1)}%) is at or above 4%.`
    );
  }
  if (rrRatio < minRR) {
    warnings.push(
      `R:R ratio (1:${rrRatio.toFixed(2)}) is below the minimum threshold (1:${minRR.toFixed(2)}).`
    );
  }
  if (volatilityHigh) {
    warnings.push('Elevated ATR volatility detected — consider halving position size.');
  }
  if (newsRiskHigh) {
    warnings.push('High-impact macro news window active — widen caution or stand aside.');
  }

  const allowed =
    warnings.filter(
      (w) =>
        w.includes('Stop loss') ||
        w.includes('below entry') ||
        w.includes('above entry') ||
        w.includes('below the minimum') ||
        w.includes('Daily loss limit') ||
        w.includes('exceeds configured max risk')
    ).length === 0;

  return {
    direction,
    riskAmount: Number(riskAmount.toFixed(2)),
    rewardAmount: Number(rewardAmount.toFixed(2)),
    riskDistance: Number(riskDistance.toFixed(symbol === 'XAUUSD' ? 2 : 1)),
    rewardDistance: Number(rewardDistance.toFixed(symbol === 'XAUUSD' ? 2 : 1)),
    rrRatio: Number(rrRatio.toFixed(2)),
    positionSizeUnits: Number(positionSizeUnits.toFixed(symbol === 'XAUUSD' ? 2 : 5)),
    lotSize: Number(lotSize.toFixed(symbol === 'XAUUSD' ? 3 : 5)),
    unitLabel: symbol === 'XAUUSD' ? 'lots (100 oz)' : 'BTC',
    notionalValue: Number(notionalValue.toFixed(2)),
    warnings,
    allowed,
  };
}
