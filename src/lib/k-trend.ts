import { calcATR } from './indicators.ts';
import type {
  Candle,
  KTrendLevelStat,
  KTrendReport,
  SymbolPair,
} from './types.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundPrice(val: number, symbol: SymbolPair): number {
  return Number(val.toFixed(symbol === 'XAUUSD' ? 2 : 1));
}

export interface BuildKTrendInput {
  candles: Candle[];
  symbol: SymbolPair;
  spotPrice: number;
  opPrice: number;
  ktrLevels: {
    up1: number;
    up2: number;
    up3: number;
    down1: number;
    down2: number;
    down3: number;
  };
  prevRange: number;
  bullMaCount: number; // 0..10
  ma30Series: number[];
  ksiScore: number; // -100..+100
  atr: number;
}

export function buildKTrendReport(input: BuildKTrendInput): KTrendReport {
  const {
    candles,
    symbol,
    spotPrice,
    opPrice,
    ktrLevels,
    prevRange,
    bullMaCount,
    ma30Series,
    ksiScore,
    atr,
  } = input;

  const safeAtr = Math.max(atr, spotPrice * 0.0012);
  const safeSpot = Math.max(spotPrice, 1e-6);

  // 1) 30MA slope over last 6 bars (real directional velocity vs flat chop)
  const maNow = ma30Series[ma30Series.length - 1] ?? safeSpot;
  const maPrev = ma30Series[Math.max(0, ma30Series.length - 7)] ?? maNow;
  const ma30SlopePct = maPrev > 0 ? ((maNow - maPrev) / maPrev) * 100 : 0;
  const slopeThreshold = Math.max(0.03, ((safeAtr * 0.16) / safeSpot) * 100);
  const ma30Slope: KTrendReport['ma30Slope'] =
    ma30SlopePct >= slopeThreshold
      ? 'RISING'
      : ma30SlopePct <= -slopeThreshold
      ? 'FALLING'
      : 'FLAT';

  // 2) Volatility regime (short ATR14 vs longer ATR42)
  const atrShort = calcATR(candles, 14);
  const atrLong =
    candles.length >= 46
      ? calcATR(candles, 42)
      : calcATR(candles, Math.max(14, Math.min(28, candles.length - 1)));
  const atrRatio = Number((atrShort / Math.max(atrLong, 1e-6)).toFixed(2));
  const atrRegime: KTrendReport['atrRegime'] =
    atrRatio >= 1.15 ? 'EXPANDING' : atrRatio <= 0.82 ? 'COMPRESSED' : 'NORMAL';

  // 3) Daily range exhaustion (% of expected prior-day range used today UTC)
  const lastBar = candles[candles.length - 1];
  const todayUtc = new Date(lastBar.time).toISOString().slice(0, 10);
  const todayBars = candles.filter(
    (c) => new Date(c.time).toISOString().slice(0, 10) === todayUtc
  );
  const activeSessionBars =
    todayBars.length >= 2 ? todayBars : candles.slice(Math.max(0, candles.length - 24));
  const sessionHigh = Math.max(...activeSessionBars.map((c) => c.high));
  const sessionLow = Math.min(...activeSessionBars.map((c) => c.low));
  const sessionRange = Math.max(0, sessionHigh - sessionLow);
  const dailyRangeUsedPct = Math.round(
    clamp((sessionRange / Math.max(prevRange, safeAtr * 2)) * 100, 0, 220)
  );
  const exhaustionState: KTrendReport['exhaustionState'] =
    dailyRangeUsedPct >= 88
      ? 'EXHAUSTED'
      : dailyRangeUsedPct >= 56
      ? 'MATURE'
      : 'FRESH';

  // 4) Exact position inside K Trend Range Ladder
  let activeBand = 'OP_TO_KTR1';
  let activeBandLabel = 'OP ↔ KTR+1 (Bullish Launch Zone)';
  if (safeSpot >= ktrLevels.up3) {
    activeBand = 'ABOVE_KTR3';
    activeBandLabel = 'Above KTR+3 (Extreme Bull Expansion)';
  } else if (safeSpot >= ktrLevels.up2) {
    activeBand = 'KTR2_TO_KTR3';
    activeBandLabel = 'KTR+2 ↔ KTR+3 (Late Bull Extension)';
  } else if (safeSpot >= ktrLevels.up1) {
    activeBand = 'KTR1_TO_KTR2';
    activeBandLabel = 'KTR+1 ↔ KTR+2 (Active Bull Trend)';
  } else if (safeSpot >= opPrice) {
    activeBand = 'OP_TO_KTR1';
    activeBandLabel = 'OP ↔ KTR+1 (Early Bull Zone)';
  } else if (safeSpot >= ktrLevels.down1) {
    activeBand = 'KTR_N1_TO_OP';
    activeBandLabel = 'KTR-1 ↔ OP (Early Bear Zone)';
  } else if (safeSpot >= ktrLevels.down2) {
    activeBand = 'KTR_N2_TO_KTR_N1';
    activeBandLabel = 'KTR-2 ↔ KTR-1 (Active Bear Trend)';
  } else if (safeSpot >= ktrLevels.down3) {
    activeBand = 'KTR_N3_TO_KTR_N2';
    activeBandLabel = 'KTR-3 ↔ KTR-2 (Late Bear Extension)';
  } else {
    activeBand = 'BELOW_KTR_N3';
    activeBandLabel = 'Below KTR-3 (Extreme Bear Expansion)';
  }

  // 5) Composite K Trend Strength Score (-100..+100)
  const opDistAtr = clamp((safeSpot - opPrice) / safeAtr, -4, 4);
  const opComponent = (opDistAtr / 4) * 32; // -32..+32
  const ribbonComponent = ((bullMaCount - 5) / 5) * 28; // -28..+28
  const slopeComponent =
    ma30Slope === 'RISING' ? 20 : ma30Slope === 'FALLING' ? -20 : 0; // -20..+20
  const ksiComponent = (clamp(ksiScore, -100, 100) / 100) * 20; // -20..+20

  const rawScore = opComponent + ribbonComponent + slopeComponent + ksiComponent;
  const dampedScore = ma30Slope === 'FLAT' ? rawScore * 0.55 : rawScore;
  const score = clamp(Math.round(dampedScore), -100, 100);
  const strengthPct = Math.abs(score);

  const regime: KTrendReport['regime'] =
    score >= 58 && ma30Slope === 'RISING'
      ? 'STRONG_UPTREND'
      : score >= (ma30Slope === 'FLAT' ? 35 : 22)
      ? 'UPTREND'
      : score <= -58 && ma30Slope === 'FALLING'
      ? 'STRONG_DOWNTREND'
      : score <= (ma30Slope === 'FLAT' ? -35 : -22)
      ? 'DOWNTREND'
      : 'RANGE_CHOP';

  // 6) Real historical touch & respect audit across last 90 closed bars
  const closedLookback = candles.slice(Math.max(0, candles.length - 91), Math.max(1, candles.length - 1));
  const touchTolerance = safeAtr * 0.28;
  const levelSpecs: Array<{ id: KTrendLevelStat['id']; price: number }> = [
    { id: 'KTR+2', price: ktrLevels.up2 },
    { id: 'KTR+1', price: ktrLevels.up1 },
    { id: 'OP', price: roundPrice(opPrice, symbol) },
    { id: 'KTR-1', price: ktrLevels.down1 },
    { id: 'KTR-2', price: ktrLevels.down2 },
  ];

  const levelMatrix: KTrendLevelStat[] = levelSpecs.map(({ id, price }) => {
    let touches = 0;
    let bounces = 0;
    let breaks = 0;
    for (let i = 1; i < closedLookback.length - 1; i++) {
      const prev = closedLookback[i - 1];
      const curr = closedLookback[i];
      const next = closedLookback[i + 1];
      const touched =
        curr.low <= price + touchTolerance && curr.high >= price - touchTolerance;
      if (!touched) continue;
      touches += 1;
      const cameFromBelow = prev.close < price;
      const rejectedBack = cameFromBelow
        ? curr.close <= price + touchTolerance * 0.45 && next.close <= price + touchTolerance * 0.6
        : curr.close >= price - touchTolerance * 0.45 && next.close >= price - touchTolerance * 0.6;
      if (rejectedBack) bounces += 1;
      else breaks += 1;
    }

    const respectRatePct =
      touches > 0 ? Math.round((bounces / touches) * 100) : 0;
    const distancePct = Number((((price - safeSpot) / safeSpot) * 100).toFixed(3));
    const distanceAtr = Number(((price - safeSpot) / safeAtr).toFixed(2));
    const atDeadzone = Math.abs(price - safeSpot) <= safeAtr * 0.12;
    const position: KTrendLevelStat['position'] = atDeadzone
      ? 'AT'
      : price > safeSpot
      ? 'ABOVE'
      : 'BELOW';
    const role: KTrendLevelStat['role'] = atDeadzone
      ? 'PIVOT'
      : price > safeSpot
      ? 'RESISTANCE'
      : 'SUPPORT';

    return {
      id,
      price,
      distancePct,
      distanceAtr,
      position,
      touches,
      bounces,
      breaks,
      respectRatePct,
      role,
    };
  });

  // 7) Next upside & downside magnet targets
  const ladderAll = [
    { id: 'KTR-3', price: ktrLevels.down3 },
    { id: 'KTR-2', price: ktrLevels.down2 },
    { id: 'KTR-1', price: ktrLevels.down1 },
    { id: 'OP', price: roundPrice(opPrice, symbol) },
    { id: 'KTR+1', price: ktrLevels.up1 },
    { id: 'KTR+2', price: ktrLevels.up2 },
    { id: 'KTR+3', price: ktrLevels.up3 },
  ];
  const nextUp =
    ladderAll.find((l) => l.price > safeSpot + safeAtr * 0.12) ??
    ladderAll[ladderAll.length - 1];
  const nextDn =
    [...ladderAll].reverse().find((l) => l.price < safeSpot - safeAtr * 0.12) ??
    ladderAll[0];

  const nextUpLevel = {
    id: nextUp.id,
    price: nextUp.price,
    distancePct: Number((((nextUp.price - safeSpot) / safeSpot) * 100).toFixed(3)),
    distanceAtr: Number(((nextUp.price - safeSpot) / safeAtr).toFixed(2)),
  };
  const nextDownLevel = {
    id: nextDn.id,
    price: nextDn.price,
    distancePct: Number((((safeSpot - nextDn.price) / safeSpot) * 100).toFixed(3)),
    distanceAtr: Number(((safeSpot - nextDn.price) / safeAtr).toFixed(2)),
  };

  // 8) Reaction bias & actionable exhaustion warnings
  const warnings: string[] = [];
  if (exhaustionState === 'EXHAUSTED') {
    warnings.push(
      `Daily range exhausted (${dailyRangeUsedPct}% of prior-day range used) — avoid chasing breakouts past KTR±2.`
    );
  }
  if (atrRegime === 'COMPRESSED') {
    warnings.push(
      `ATR compressed (${atrRatio}× vs long-term) — volatility squeeze building; wait for clean close beyond KTR+1 / KTR-1.`
    );
  }
  if (safeSpot >= ktrLevels.up2 && rsiExhaustionCheck(candles, 'UP')) {
    warnings.push('Price extended above KTR+2 — elevated mean-reversion pullback risk.');
  } else if (safeSpot <= ktrLevels.down2 && rsiExhaustionCheck(candles, 'DOWN')) {
    warnings.push('Price extended below KTR-2 — elevated snapback bounce risk.');
  }
  if (ma30Slope === 'FLAT' && regime === 'RANGE_CHOP') {
    warnings.push('30MA slope is flat — K Trend signals prefer mean-reversion or patience.');
  }

  let reactionBias: KTrendReport['reactionBias'] = 'RANGE_WAIT';
  if (atrRegime === 'COMPRESSED' && regime === 'RANGE_CHOP') {
    reactionBias = 'SQUEEZE_WATCH';
  } else if (
    exhaustionState === 'EXHAUSTED' ||
    safeSpot >= ktrLevels.up2 ||
    safeSpot <= ktrLevels.down2
  ) {
    reactionBias = 'MEAN_REVERSION';
  } else if (regime === 'STRONG_UPTREND' || regime === 'UPTREND' || regime === 'STRONG_DOWNTREND' || regime === 'DOWNTREND') {
    reactionBias = 'CONTINUATION';
  }

  const actionSummary =
    reactionBias === 'CONTINUATION'
      ? score > 0
        ? `Bullish K Trend (${score > 0 ? `+${score}` : score}) inside ${activeBandLabel}. Favor pullback buys targeting ${nextUpLevel.id} (${nextUpLevel.price}); protect below ${nextDownLevel.id}.`
        : `Bearish K Trend (${score}) inside ${activeBandLabel}. Favor bounce sells targeting ${nextDownLevel.id} (${nextDownLevel.price}); protect above ${nextUpLevel.id}.`
      : reactionBias === 'MEAN_REVERSION'
      ? `Extended tape (${dailyRangeUsedPct}% daily range used). Lock profits near ${score >= 0 ? nextUpLevel.id : nextDownLevel.id} and avoid fresh chasing until price resets toward OP.`
      : reactionBias === 'SQUEEZE_WATCH'
      ? `Volatility squeeze (${atrRatio}× ATR) around ${activeBandLabel}. Stay patient for a closed-candle break past ${nextUpLevel.id} or ${nextDownLevel.id}.`
      : `Sideways K Trend (${score}) with flat momentum. Wait for clear close above OP/KTR+1 or below OP/KTR-1 before deploying full risk.`;

  return {
    regime,
    score,
    strengthPct,
    activeBand,
    activeBandLabel,
    ma30Slope,
    ma30SlopePct: Number(ma30SlopePct.toFixed(3)),
    atrRegime,
    atrRatio,
    dailyRangeUsedPct,
    exhaustionState,
    reactionBias,
    nextUpLevel,
    nextDownLevel,
    levelMatrix,
    warnings,
    actionSummary,
  };
}

function rsiExhaustionCheck(candles: Candle[], dir: 'UP' | 'DOWN'): boolean {
  if (candles.length < 5) return false;
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  return dir === 'UP' ? last.close >= prev.close : last.close <= prev.close;
}
