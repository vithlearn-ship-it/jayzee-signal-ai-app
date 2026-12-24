import { buildFiveRuleSynergy } from './five-rule-synergy.ts';
import { calcATR, calcEMASeries, clamp, roundPrice } from './indicators.ts';
import { buildKTrendReport } from './k-trend.ts';
import type {
  Candle,
  FiveRuleChartBar,
  FiveRuleItem,
  FiveRuleSystemReport,
  FiveRuleVerdict,
  NewsReport,
  SymbolPair,
} from './types.ts';

function resampleCandles(candles: Candle[], groupSize: number): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i + groupSize <= candles.length; i += groupSize) {
    const chunk = candles.slice(i, i + groupSize);
    out.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: Math.max(...chunk.map((c) => c.high)),
      low: Math.min(...chunk.map((c) => c.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((s, c) => s + (c.volume || 0), 0),
    });
  }
  return out;
}

function getHtfConfig(timeframe?: string): { targetTf: string; groupSize: number } {
  switch (timeframe) {
    case 'M5':
      return { targetTf: 'H1', groupSize: 12 };
    case 'M15':
      return { targetTf: 'H1', groupSize: 4 };
    case 'H1':
      return { targetTf: 'H4', groupSize: 4 };
    case 'H4':
      return { targetTf: 'D1', groupSize: 6 };
    case 'D1':
      return { targetTf: 'W1', groupSize: 5 };
    default:
      return { targetTf: 'HTF', groupSize: 4 };
  }
}

function buildSessionGate(
  timeMs: number,
  symbol: SymbolPair,
  atr: number,
  candles: Candle[]
): NonNullable<FiveRuleSystemReport['sessionGate']> {
  const hourUtc = new Date(timeMs).getUTCHours();
  let session: NonNullable<FiveRuleSystemReport['sessionGate']>['session'] = 'LONDON';
  let label = 'London Session';
  let liquidity: NonNullable<FiveRuleSystemReport['sessionGate']>['liquidity'] = 'HIGH';
  let sessionNote = 'Active institutional European volume supports directional breakouts.';

  if (hourUtc >= 13 && hourUtc < 17) {
    session = 'LONDON_NY_OVERLAP';
    label = 'London / NY Overlap';
    liquidity = 'PRIME';
    sessionNote = 'Peak global liquidity window — lowest spread and strongest breakout follow-through.';
  } else if (hourUtc >= 7 && hourUtc < 13) {
    session = 'LONDON';
    label = 'London Session';
    liquidity = 'HIGH';
    sessionNote = 'Strong European flow establishes intraday OP direction and KTR expansions.';
  } else if (hourUtc >= 17 && hourUtc < 21) {
    session = 'NEW_YORK';
    label = 'New York Session';
    liquidity = 'MODERATE';
    sessionNote = 'US afternoon flow — watch for late-day profit-taking near KTR±2.';
  } else if (hourUtc >= 0 && hourUtc < 7) {
    session = 'ASIA';
    label = 'Asia Session';
    liquidity = symbol === 'BTCUSD' ? 'MODERATE' : 'LOW';
    sessionNote =
      symbol === 'BTCUSD'
        ? '24/7 crypto flow remains tradable, though range sweeps occur near OP.'
        : 'Lower bullion liquidity — higher risk of false Diamond breaks and OP whipsaws.';
  } else {
    session = 'ROLLOVER';
    label = 'Rollover / Late NY';
    liquidity = symbol === 'BTCUSD' ? 'MODERATE' : 'LOW';
    sessionNote =
      symbol === 'BTCUSD'
        ? 'Transition window before UTC daily open — wait for new OP anchor.'
        : 'Daily rollover spread widening — avoid aggressive breakout entries.';
  }

  // Rolling baseline ATR comparison
  const trs: number[] = [];
  for (let i = Math.max(1, candles.length - 50); i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  const baselineAtr = trs.reduce((s, v) => s + v, 0) / Math.max(trs.length, 1) || atr;
  const atrRatio = baselineAtr > 0 ? atr / baselineAtr : 1;
  const volatilityState: NonNullable<FiveRuleSystemReport['sessionGate']>['volatilityState'] =
    atrRatio >= 1.25 ? 'EXPANDING' : atrRatio <= 0.72 ? 'DEAD_CHOP' : 'NORMAL';

  return {
    session,
    label,
    liquidity,
    volatilityState,
    atrRatio: Number(atrRatio.toFixed(2)),
    detail:
      volatilityState === 'DEAD_CHOP'
        ? `${sessionNote} Volatility is compressed (${atrRatio.toFixed(2)}× avg ATR) — high chop risk.`
        : volatilityState === 'EXPANDING'
        ? `${sessionNote} Volatility is expanding (${atrRatio.toFixed(2)}× avg ATR).`
        : sessionNote,
  };
}

const MA_RIBBON_PERIODS = [5, 8, 10, 13, 18, 21, 26, 30, 34, 50];

function formatBarLabel(timeMs: number, timeframe?: string): string {
  const d = new Date(timeMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (timeframe === 'D1' || timeframe === 'H4') {
    const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    const day = String(d.getUTCDate()).padStart(2, '0');
    return timeframe === 'D1' ? `${mon} ${day}` : `${mon} ${day} ${hh}:00`;
  }
  return `${hh}:${mm}`;
}

export function buildFiveRuleSystem(
  candles: Candle[],
  symbol: SymbolPair,
  spotPrice: number,
  footprintSessionDelta = 0,
  timeframe?: string,
  newsReport?: Pick<NewsReport, 'score' | 'highImpactActive' | 'noTradeWindow' | 'noTradeReason'>
): FiveRuleSystemReport {
  const safeSpot =
    Number.isFinite(spotPrice) && spotPrice > 0
      ? spotPrice
      : candles[candles.length - 1]?.close ?? 0;

  if (candles.length < 15) {
    const rounded = roundPrice(safeSpot, symbol);
    return {
      symbol,
      verdict: 'WAIT',
      alignedCount: 0,
      bullCount: 0,
      bearCount: 0,
      confidence: 20,
      headline: 'Warming up live candle history',
      explanation:
        'At least 15 candles are required to compute OP, 10-MA Momentum, MLP, Sentiment Flow, and verified Diamond Lines.',
      op: {
        price: rounded,
        position: 'AT_OP',
        distancePct: 0,
        ktrLevels: {
          up1: rounded,
          up2: rounded,
          up3: rounded,
          down1: rounded,
          down2: rounded,
          down3: rounded,
        },
      },
      ccry: {
        color: 'MIXED',
        bullMaCount: 5,
        ma30: rounded,
        ma30Bias: 'BULLISH',
        bigMoveAlert: false,
      },
      mlp: {
        price: rounded,
        prevDayHigh: rounded,
        prevDayLow: rounded,
        position: 'AT_MLP',
        dualConfluence: 'MIXED',
        distancePct: 0,
        source: 'ROLLING_WINDOW',
      },
      ksi: { bias: 'NEUTRAL', score: 0, bullishness: 50, strengthLabel: 'MIXED' },
      diamond: {
        resistanceLine: rounded,
        supportLine: rounded,
        activeLine: rounded,
        position: 'INSIDE',
        upsideTarget: rounded,
        downsideTarget: rounded,
        invalidation: rounded,
        confirmedCount: 0,
        filteredFakeCount: 0,
        qualityScore: 0,
        qualityLabel: 'FAKEOUT_RISK',
        trapWarning: 'Insufficient closed candles for anti-fakeout verification.',
        filters: [],
      },
      warnings: ['Insufficient live candle history to verify Diamond signals.'],
      rules: [],
      bars: [],
      updatedAt: Date.now(),
    };
  }

  const closes = candles.map((c) => c.close);
  const atr = Math.max(calcATR(candles, 14), safeSpot * 0.0012);
  const avgVolume =
    candles.slice(-40).reduce((s, c) => s + Math.max(0, c.volume || 0), 0) /
      Math.max(1, Math.min(40, candles.length)) || 1;
  const hasRealVolume = avgVolume > 1;

  // 1) RULE 01: Opening Price (OP) — UTC session open + ATR-buffered deadzone (prevents whipsaw)
  const lastBar = candles[candles.length - 1];
  const prevClosedBar = candles[candles.length - 2] ?? lastBar;
  const todayUtc = new Date(lastBar.time).toISOString().slice(0, 10);
  const todayBars = candles.filter(
    (c) => new Date(c.time).toISOString().slice(0, 10) === todayUtc
  );
  const opPrice =
    todayBars.length > 0
      ? todayBars[0].open
      : candles[Math.max(0, candles.length - 24)].open;
  const opDistPct = opPrice > 0 ? ((safeSpot - opPrice) / opPrice) * 100 : 0;
  const opDeadzonePct = Math.max(0.025, opPrice > 0 ? ((atr * 0.08) / opPrice) * 100 : 0.025);
  const opPosition: 'ABOVE' | 'BELOW' | 'AT_OP' =
    opDistPct > opDeadzonePct
      ? 'ABOVE'
      : opDistPct < -opDeadzonePct
      ? 'BELOW'
      : 'AT_OP';

  // Prior day range for MLP & KTR bands
  const prevDayBars = candles.filter(
    (c) => new Date(c.time).toISOString().slice(0, 10) < todayUtc
  );
  let prevDayHigh: number;
  let prevDayLow: number;
  let mlpSource: 'PREV_DAY_UTC' | 'ROLLING_WINDOW' = 'PREV_DAY_UTC';

  if (prevDayBars.length >= 3) {
    const latestPrevDay = new Date(prevDayBars[prevDayBars.length - 1].time)
      .toISOString()
      .slice(0, 10);
    const exactPrevDayBars = prevDayBars.filter(
      (c) => new Date(c.time).toISOString().slice(0, 10) === latestPrevDay
    );
    const target = exactPrevDayBars.length >= 3 ? exactPrevDayBars : prevDayBars.slice(-24);
    prevDayHigh = Math.max(...target.map((c) => c.high));
    prevDayLow = Math.min(...target.map((c) => c.low));
  } else {
    mlpSource = 'ROLLING_WINDOW';
    const lookback = candles.slice(0, Math.max(1, candles.length - 4));
    prevDayHigh = Math.max(...lookback.map((c) => c.high));
    prevDayLow = Math.min(...lookback.map((c) => c.low));
  }

  const prevRange = Math.max(prevDayHigh - prevDayLow, atr * 2.5);
  const ktrLevels = {
    up1: roundPrice(opPrice + prevRange * 0.382, symbol),
    up2: roundPrice(opPrice + prevRange * 0.618, symbol),
    up3: roundPrice(opPrice + prevRange * 1.0, symbol),
    down1: roundPrice(opPrice - prevRange * 0.382, symbol),
    down2: roundPrice(opPrice - prevRange * 0.618, symbol),
    down3: roundPrice(opPrice - prevRange * 1.0, symbol),
  };

  // 2) RULE 02: Candlestick Colour / Momentum (10-MA ribbon + MA30 trend filter)
  const ribbonSeries = MA_RIBBON_PERIODS.map((p) =>
    calcEMASeries(closes, Math.min(p, Math.max(3, closes.length - 1)))
  );
  const ma30Series = ribbonSeries[7]; // period 30
  const lastIdx = candles.length - 1;
  const lastBullMaCount = ribbonSeries.reduce(
    (cnt, series) => cnt + (closes[lastIdx] >= series[lastIdx] ? 1 : 0),
    0
  );
  const ccryColor: 'YELLOW' | 'RED' | 'MIXED' =
    lastBullMaCount >= 6 ? 'YELLOW' : lastBullMaCount <= 4 ? 'RED' : 'MIXED';
  const ma30Last = ma30Series[lastIdx] ?? safeSpot;
  const ma30Bias: 'BULLISH' | 'BEARISH' = safeSpot >= ma30Last ? 'BULLISH' : 'BEARISH';
  const lastRange = lastBar.high - lastBar.low;
  const bigMoveAlert = lastRange >= atr * 1.45 && (lastBullMaCount >= 8 || lastBullMaCount <= 2);

  // 3) RULE 03: Mid-Level Price (MLP — previous day midpoint)
  const mlpPrice = (prevDayHigh + prevDayLow) / 2;
  const mlpDistPct = mlpPrice > 0 ? ((safeSpot - mlpPrice) / mlpPrice) * 100 : 0;
  const mlpDeadzonePct = Math.max(0.025, mlpPrice > 0 ? ((atr * 0.08) / mlpPrice) * 100 : 0.025);
  const mlpPosition: 'ABOVE' | 'BELOW' | 'AT_MLP' =
    mlpDistPct > mlpDeadzonePct
      ? 'ABOVE'
      : mlpDistPct < -mlpDeadzonePct
      ? 'BELOW'
      : 'AT_MLP';
  const dualConfluence: 'BULLISH' | 'BEARISH' | 'MIXED' =
    opPosition === 'ABOVE' && mlpPosition === 'ABOVE'
      ? 'BULLISH'
      : opPosition === 'BELOW' && mlpPosition === 'BELOW'
      ? 'BEARISH'
      : 'MIXED';

  // 4) RULE 04: Institutional Sentiment / Flow Histogram (KSI + Bullishness)
  const rawFlow: number[] = candles.map((bar) => {
    const rng = Math.max(bar.high - bar.low, 1e-6);
    const clv = ((bar.close - bar.low) - (bar.high - bar.close)) / rng; // -1..+1
    const bodyBias = (bar.close - bar.open) / rng; // -1..+1
    const volWeight = bar.volume > 0 ? Math.log10(bar.volume + 10) : 1;
    return (clv * 0.58 + bodyBias * 0.42) * volWeight;
  });

  const avgAbsFlow =
    rawFlow.reduce((sum, v) => sum + Math.abs(v), 0) / Math.max(rawFlow.length, 1) || 1;
  const smoothKsi: number[] = [];
  for (let i = 0; i < rawFlow.length; i++) {
    const prev = i > 0 ? smoothKsi[i - 1] : rawFlow[i];
    smoothKsi.push(prev * 0.62 + rawFlow[i] * 0.38);
  }

  let ksiScore = clamp(Math.round((smoothKsi[lastIdx] / (avgAbsFlow * 0.9)) * 78), -100, 100);
  if (Math.abs(footprintSessionDelta) > 0.01) {
    ksiScore = clamp(ksiScore + (footprintSessionDelta > 0 ? 12 : -12), -100, 100);
  }
  const ksiBias: 'GREEN' | 'RED' | 'NEUTRAL' =
    ksiScore >= 12 ? 'GREEN' : ksiScore <= -12 ? 'RED' : 'NEUTRAL';
  const lastStrengthPct = clamp(Math.round(50 + ksiScore * 0.48), 5, 98);
  const strengthLabel: FiveRuleSystemReport['ksi']['strengthLabel'] =
    ksiScore >= 55
      ? 'STRONG BUYING'
      : ksiScore >= 12
      ? 'BUYING'
      : ksiScore <= -55
      ? 'STRONG SELLING'
      : ksiScore <= -12
      ? 'SELLING'
      : 'MIXED';

  // Detect KSI Price/Flow Divergence over the last 16 closed bars
  let divergenceWarning: string | null = null;
  if (candles.length >= 20) {
    const midSplit = candles.length - 9;
    const prevWin = candles.slice(candles.length - 18, midSplit);
    const currWin = candles.slice(midSplit, candles.length - 1);
    const prevHigh = Math.max(...prevWin.map((c) => c.high));
    const currHigh = Math.max(...currWin.map((c) => c.high));
    const prevLow = Math.min(...prevWin.map((c) => c.low));
    const currLow = Math.min(...currWin.map((c) => c.low));
    const prevKsiHigh = Math.max(...smoothKsi.slice(candles.length - 18, midSplit));
    const currKsiHigh = Math.max(...smoothKsi.slice(midSplit, candles.length - 1));
    const prevKsiLow = Math.min(...smoothKsi.slice(candles.length - 18, midSplit));
    const currKsiLow = Math.min(...smoothKsi.slice(midSplit, candles.length - 1));

    if (currHigh > prevHigh + atr * 0.1 && currKsiHigh < prevKsiHigh * 0.88 && prevKsiHigh > 0) {
      divergenceWarning = 'Bearish KSI divergence: higher price high with weaker buying flow.';
    } else if (currLow < prevLow - atr * 0.1 && currKsiLow > prevKsiLow * 0.88 && prevKsiLow < 0) {
      divergenceWarning = 'Bullish KSI divergence: lower price low with fading selling pressure.';
    }
  }

  // 5) RULE 05: Hardened Diamond Lines + Anti-Fakeout Breakout Filters
  const lookbackStart = Math.max(0, candles.length - 48);
  const pivotWindow = candles.slice(lookbackStart, Math.max(lookbackStart + 1, candles.length - 2));
  const recentHigh = Math.max(...pivotWindow.map((c) => c.high));
  const recentLow = Math.min(...pivotWindow.map((c) => c.low));
  const midDiamond = (recentHigh + recentLow) / 2;

  // Closed-bar + buffer confirmation (prevents flickering live-tick fake breakouts)
  const breakBuffer = atr * 0.22;
  const bothAbove =
    safeSpot > midDiamond + breakBuffer && prevClosedBar.close > midDiamond;
  const bothBelow =
    safeSpot < midDiamond - breakBuffer && prevClosedBar.close < midDiamond;

  const diamondPosition: 'ABOVE' | 'BELOW' | 'INSIDE' = bothAbove
    ? 'ABOVE'
    : bothBelow
    ? 'BELOW'
    : 'INSIDE';

  const activeLine =
    diamondPosition === 'ABOVE'
      ? Math.max(midDiamond, opPrice)
      : diamondPosition === 'BELOW'
      ? Math.min(midDiamond, opPrice)
      : midDiamond;

  const upsideTarget = roundPrice(Math.max(recentHigh, safeSpot + atr * 2.2), symbol);
  const downsideTarget = roundPrice(Math.min(recentLow, safeSpot - atr * 2.2), symbol);
  const invalidation = roundPrice(
    diamondPosition === 'ABOVE'
      ? Math.min(activeLine, safeSpot - atr * 0.8)
      : diamondPosition === 'BELOW'
      ? Math.max(activeLine, safeSpot + atr * 0.8)
      : midDiamond,
    symbol
  );

  // Stop-sweep / fakeout trap check on last 2 candles (requires genuine wick rejection or decisive close back inside)
  let trapWarning: string | null = null;
  const last2 = [prevClosedBar, lastBar];
  const bullTrap = last2.some((b) => {
    const rng = Math.max(b.high - b.low, 1e-6);
    const upperWick = (b.high - Math.max(b.open, b.close)) / rng;
    const sweptAbove = b.high > recentHigh && b.close < recentHigh;
    return sweptAbove && ((upperWick >= 0.45 && b.close < b.open) || b.close < recentHigh - atr * 0.25);
  });
  const bearTrap = last2.some((b) => {
    const rng = Math.max(b.high - b.low, 1e-6);
    const lowerWick = (Math.min(b.open, b.close) - b.low) / rng;
    const sweptBelow = b.low < recentLow && b.close > recentLow;
    return sweptBelow && ((lowerWick >= 0.45 && b.close > b.open) || b.close > recentLow + atr * 0.25);
  });
  if (bullTrap) {
    trapWarning = `Bull-trap liquidity sweep above ${roundPrice(recentHigh, symbol).toLocaleString()} — candle closed back inside range.`;
  } else if (bearTrap) {
    trapWarning = `Bear-trap liquidity sweep below ${roundPrice(recentLow, symbol).toLocaleString()} — candle closed back inside range.`;
  } else if (Math.abs(safeSpot - midDiamond) <= breakBuffer) {
    trapWarning = 'Price is inside the Diamond chop buffer — wait for a clean closed-candle breakout.';
  } else if (divergenceWarning) {
    trapWarning = divergenceWarning;
  }

  // Anti-fakeout 6-point verification checklist for current Diamond breakout state
  const distFromMa30Atr = atr > 0 ? Math.abs(safeSpot - ma30Last) / atr : 0;
  const isOverextended = distFromMa30Atr > 2.6;
  const opAlignedWithDiamond =
    (diamondPosition === 'ABOVE' && opPosition === 'ABOVE') ||
    (diamondPosition === 'BELOW' && opPosition === 'BELOW');
  const ksiAlignedWithDiamond =
    (diamondPosition === 'ABOVE' && ksiBias === 'GREEN') ||
    (diamondPosition === 'BELOW' && ksiBias === 'RED');
  const ccryAlignedWithDiamond =
    (diamondPosition === 'ABOVE' && ccryColor === 'YELLOW') ||
    (diamondPosition === 'BELOW' && ccryColor === 'RED');
  const closedBarConfirmed = bothAbove || bothBelow;
  const noSweepTrap = !bullTrap && !bearTrap;
  const notChasing = !isOverextended;
  const noDivergence = !divergenceWarning;

  const diamondFilters = [
    {
      label: 'Closed-Bar Break',
      passed: closedBarConfirmed,
      detail: closedBarConfirmed
        ? 'Previous closed candle + live price both cleared the 0.22 ATR buffer.'
        : 'Waiting for a full closed candle outside the Diamond buffer (prevents wick fakeouts).',
    },
    {
      label: 'OP Rule Sync',
      passed: opAlignedWithDiamond,
      detail: opAlignedWithDiamond
        ? `Diamond bias matches OP anchor (${opPosition}).`
        : 'Diamond direction conflicts with OP — higher risk of reversal.',
    },
    {
      label: 'KSI Flow Sync',
      passed: ksiAlignedWithDiamond,
      detail: ksiAlignedWithDiamond
        ? `Institutional flow confirms (${ksiBias}, ${ksiScore >= 0 ? '+' : ''}${ksiScore}).`
        : 'Institutional flow has not confirmed this breakout yet.',
    },
    {
      label: '10-MA Momentum',
      passed: ccryAlignedWithDiamond,
      detail: ccryAlignedWithDiamond
        ? `${lastBullMaCount}/10 MAs confirm ${ccryColor} momentum.`
        : `Mixed candle momentum (${lastBullMaCount}/10 MAs).`,
    },
    {
      label: 'No Sweep / Trap',
      passed: noSweepTrap && noDivergence,
      detail:
        noSweepTrap && noDivergence
          ? 'No liquidity sweep rejection or KSI divergence detected.'
          : trapWarning ?? 'Sweep trap or divergence warning active.',
    },
    {
      label: 'Anti-Chase Distance',
      passed: notChasing,
      detail: notChasing
        ? `Healthy ${distFromMa30Atr.toFixed(1)}× ATR distance from MA30.`
        : `Overextended ${distFromMa30Atr.toFixed(1)}× ATR from MA30 — wait for pullback.`,
    },
  ];

  const passedFilterCount = diamondFilters.filter((f) => f.passed).length;
  const diamondQualityScore = clamp(Math.round((passedFilterCount / 6) * 100), 10, 100);
  const diamondQualityLabel: 'VERIFIED' | 'MODERATE' | 'FAKEOUT_RISK' =
    passedFilterCount >= 5 && noSweepTrap && closedBarConfirmed
      ? 'VERIFIED'
      : passedFilterCount >= 3 && noSweepTrap
      ? 'MODERATE'
      : 'FAKEOUT_RISK';

  // System-wide actionable warnings
  const warnings: string[] = [];
  if (opPosition === 'AT_OP') {
    warnings.push('Price is inside the OP chop buffer — avoid aggressive entries until directional break.');
  }
  if (bullTrap || bearTrap) {
    warnings.push(trapWarning!);
  }
  if (divergenceWarning) {
    warnings.push(divergenceWarning);
  }
  if (isOverextended) {
    warnings.push(
      `Price is extended ${distFromMa30Atr.toFixed(1)}× ATR from MA30 — high pullback risk, wait for retest.`
    );
  }

  // Build up to last 90 real API chart bars with NON-REPAINTING 6-filter Diamond markers
  const chartSliceStart = Math.max(0, candles.length - 90);
  const bars: FiveRuleChartBar[] = [];
  let lastConfirmedBullIdx = -99;
  let lastConfirmedBearIdx = -99;
  let confirmedCount = 0;
  let filteredFakeCount = 0;

  for (let i = chartSliceStart; i < candles.length; i++) {
    const bar = candles[i];
    const bullMaCount = ribbonSeries.reduce(
      (cnt, series) => cnt + (bar.close >= series[i] ? 1 : 0),
      0
    );
    const candleColor: FiveRuleChartBar['candleColor'] =
      bullMaCount >= 6 ? 'YELLOW' : bullMaCount <= 4 ? 'RED' : 'NEUTRAL';
    const ksiNormalized = clamp((smoothKsi[i] / (avgAbsFlow * 0.9)) * 78, -100, 100);
    const ksiBarBias: 'GREEN' | 'RED' = ksiNormalized >= 0 ? 'GREEN' : 'RED';
    const bullOsc = -clamp(
      Math.round(40 + (Math.abs(ksiNormalized) / 100) * 60 + (bullMaCount / 10) * 20),
      20,
      100
    );
    const bullishnessColor: FiveRuleChartBar['bullishnessColor'] =
      bullOsc <= -82 && ksiBarBias === 'GREEN'
        ? 'LIME'
        : bullOsc <= -82 && ksiBarBias === 'RED'
        ? 'AMBER'
        : 'BLUE';

    // Adaptive non-repainting closed fractal Diamond engine:
    // M5 uses stricter 7-bar fractal (3 CLOSED bars on right), higher ATR prominence, and 8-bar spacing!
    const isM5Mode = timeframe === 'M5';
    const minRightClosed = isM5Mode ? 3 : 2;
    const minLeftBars = isM5Mode ? 3 : 2;
    const minSpacing = isM5Mode ? 8 : 5;
    const minPromAtr = isM5Mode ? 0.62 : 0.42;
    const minPromHardAtr = isM5Mode ? 0.5 : 0.35;
    const minScore = isM5Mode ? 72 : 65;

    let diamondMarker: 'BULL' | 'BEAR' | null = null;
    let diamondRejected: 'BULL' | 'BEAR' | null = null;
    let diamondScore: number | undefined;
    let diamondReason: string | undefined;

    if (i >= minLeftBars + 2 && i <= candles.length - 1 - minRightClosed) {
      const bM3 = candles[i - 3];
      const bM2 = candles[i - 2];
      const bM1 = candles[i - 1];
      const bP1 = candles[i + 1];
      const bP2 = candles[i + 2];
      const bP3 = candles[i + 3] ?? bP2;

      const isRawSwingLow =
        bar.low <= bM2.low &&
        bar.low <= bM1.low &&
        bar.low <= bP1.low &&
        bar.low <= bP2.low &&
        (!isM5Mode || (bar.low <= bM3.low && bar.low <= bP3.low)) &&
        (bar.low < bM1.low || bar.low < bP1.low);

      const isRawSwingHigh =
        bar.high >= bM2.high &&
        bar.high >= bM1.high &&
        bar.high >= bP1.high &&
        bar.high >= bP2.high &&
        (!isM5Mode || (bar.high >= bM3.high && bar.high >= bP3.high)) &&
        (bar.high > bM1.high || bar.high > bP1.high);

      if (isRawSwingLow) {
        const confirmBar = isM5Mode ? bP3 : bP2;
        const bounceMove = Math.max(bP1.close, bP2.close, confirmBar.close) - bar.low;
        const barRange = Math.max(bar.high - bar.low, 1e-6);
        const lowerWickRatio = (Math.min(bar.open, bar.close) - bar.low) / barRange;
        const flowRecovering = smoothKsi[i + 1] > smoothKsi[i] || ksiNormalized >= -18;
        const closeConfirmed =
          confirmBar.close > bar.low + barRange * 0.55 && confirmBar.close >= bP1.open;
        const volOk = !hasRealVolume || Math.max(bar.volume, bP1.volume) >= avgVolume * 0.85;
        const spacedOk = i - lastConfirmedBullIdx >= minSpacing;
        const trendOk = bar.close >= (ma30Series[i] ?? bar.close) || bullMaCount >= 5;

        let score = 0;
        const fails: string[] = [];
        if (bounceMove >= atr * minPromAtr) score += 25;
        else fails.push('weak bounce');
        if (closeConfirmed) score += 25;
        else fails.push('no close confirm');
        if (flowRecovering) score += 20;
        else fails.push('red KSI flow');
        if (volOk) score += 12;
        else fails.push('low volume');
        if (lowerWickRatio >= 0.32 || trendOk) score += 18;
        else fails.push('against trend');

        diamondScore = score;
        if (spacedOk && score >= minScore && bounceMove >= atr * minPromHardAtr && closeConfirmed) {
          diamondMarker = 'BULL';
          lastConfirmedBullIdx = i;
          confirmedCount += 1;
          diamondReason = `Confirmed${isM5Mode ? ' M5' : ''} BULL (${score}%): closed bounce + flow`;
        } else {
          diamondRejected = 'BULL';
          filteredFakeCount += 1;
          diamondReason = !spacedOk
            ? `Filtered fake: <${minSpacing}-bar cooldown`
            : `Filtered fake (${score}%): ${fails.slice(0, 2).join(', ') || 'chop'}`;
        }
      } else if (isRawSwingHigh) {
        const confirmBar = isM5Mode ? bP3 : bP2;
        const dropMove = bar.high - Math.min(bP1.close, bP2.close, confirmBar.close);
        const barRange = Math.max(bar.high - bar.low, 1e-6);
        const upperWickRatio = (bar.high - Math.max(bar.open, bar.close)) / barRange;
        const flowFading = smoothKsi[i + 1] < smoothKsi[i] || ksiNormalized <= 18;
        const closeConfirmed =
          confirmBar.close < bar.high - barRange * 0.55 && confirmBar.close <= bP1.open;
        const volOk = !hasRealVolume || Math.max(bar.volume, bP1.volume) >= avgVolume * 0.85;
        const spacedOk = i - lastConfirmedBearIdx >= minSpacing;
        const trendOk = bar.close <= (ma30Series[i] ?? bar.close) || bullMaCount <= 5;

        let score = 0;
        const fails: string[] = [];
        if (dropMove >= atr * minPromAtr) score += 25;
        else fails.push('weak drop');
        if (closeConfirmed) score += 25;
        else fails.push('no close confirm');
        if (flowFading) score += 20;
        else fails.push('green KSI flow');
        if (volOk) score += 12;
        else fails.push('low volume');
        if (upperWickRatio >= 0.32 || trendOk) score += 18;
        else fails.push('against trend');

        diamondScore = score;
        if (spacedOk && score >= minScore && dropMove >= atr * minPromHardAtr && closeConfirmed) {
          diamondMarker = 'BEAR';
          lastConfirmedBearIdx = i;
          confirmedCount += 1;
          diamondReason = `Confirmed${isM5Mode ? ' M5' : ''} BEAR (${score}%): closed rejection + flow`;
        } else {
          diamondRejected = 'BEAR';
          filteredFakeCount += 1;
          diamondReason = !spacedOk
            ? `Filtered fake: <${minSpacing}-bar cooldown`
            : `Filtered fake (${score}%): ${fails.slice(0, 2).join(', ') || 'chop'}`;
        }
      }
    }

    bars.push({
      time: bar.time,
      label: formatBarLabel(bar.time, timeframe),
      open: roundPrice(bar.open, symbol),
      high: roundPrice(bar.high, symbol),
      low: roundPrice(bar.low, symbol),
      close: roundPrice(bar.close, symbol),
      ma30: roundPrice(ma30Series[i] ?? bar.close, symbol),
      candleColor,
      bullMaCount,
      ksiValue: Number(ksiNormalized.toFixed(1)),
      ksiMagnitude: Number(Math.max(0.25, (Math.abs(ksiNormalized) / 100) * 4).toFixed(2)),
      ksiBias: ksiBarBias,
      bullishness: bullOsc,
      bullishnessColor,
      diamondMarker,
      diamondRejected,
      diamondScore,
      diamondReason,
      rangePulse: bar.high - bar.low >= atr * 1.45,
    });
  }

  // Assemble the 5 transparent rule items
  const rules: FiveRuleItem[] = [
    {
      id: '01',
      key: 'op',
      title: 'Opening Price (OP)',
      shortTitle: 'OP Anchor',
      tagline: 'Buy above OP · Sell below OP',
      status: opPosition === 'ABOVE' ? 'BULLISH' : opPosition === 'BELOW' ? 'BEARISH' : 'NEUTRAL',
      signalLabel: opPosition === 'ABOVE' ? 'BUY ONLY' : opPosition === 'BELOW' ? 'SELL ONLY' : 'AT OP · CHOP',
      valueLabel: `${roundPrice(opPrice, symbol).toLocaleString()}`,
      description:
        opPosition === 'ABOVE'
          ? `Price is trading +${opDistPct.toFixed(2)}% above today's UTC opening anchor (${roundPrice(opPrice, symbol).toLocaleString()}) outside the ATR noise buffer. Focus on BUY setups toward KTR+1 (${ktrLevels.up1.toLocaleString()}) and KTR+2 (${ktrLevels.up2.toLocaleString()}).`
          : opPosition === 'BELOW'
          ? `Price is trading ${opDistPct.toFixed(2)}% below today's UTC opening anchor (${roundPrice(opPrice, symbol).toLocaleString()}) outside the ATR noise buffer. Focus on SELL setups toward KTR-1 (${ktrLevels.down1.toLocaleString()}) and KTR-2 (${ktrLevels.down2.toLocaleString()}).`
          : `Price sits inside the ATR chop buffer around OP (${roundPrice(opPrice, symbol).toLocaleString()}). Avoid whipsaws until a decisive candle closes outside OP.`,
    },
    {
      id: '02',
      key: 'ccry',
      title: 'Candlestick Colour (10-MA)',
      shortTitle: 'Momentum Candles',
      tagline: 'Yellow = Buy · Red = Sell momentum',
      status: ccryColor === 'YELLOW' ? 'BULLISH' : ccryColor === 'RED' ? 'BEARISH' : 'NEUTRAL',
      signalLabel: ccryColor === 'YELLOW' ? 'YELLOW · BUY' : ccryColor === 'RED' ? 'RED · SELL' : 'MIXED',
      valueLabel: `${lastBullMaCount}/10 MAs`,
      description: `Computed from a 10-EMA cluster (${MA_RIBBON_PERIODS.join('/')}). ${lastBullMaCount}/10 MAs sit below price (${ccryColor} momentum${bigMoveAlert ? ', expanded breakout impulse' : ''}). MA30 (${roundPrice(ma30Last, symbol).toLocaleString()}) bias is ${ma30Bias} at ${distFromMa30Atr.toFixed(1)}× ATR distance${isOverextended ? ' (OVEREXTENDED — watch pullback).' : '.'}`,
    },
    {
      id: '03',
      key: 'mlp',
      title: 'Mid-Level Price (MLP)',
      shortTitle: 'Prior-Day Midpoint',
      tagline: 'High-probability institutional bounce zone',
      status: mlpPosition === 'ABOVE' ? 'BULLISH' : mlpPosition === 'BELOW' ? 'BEARISH' : 'NEUTRAL',
      signalLabel:
        dualConfluence === 'BULLISH'
          ? 'ABOVE MLP+OP'
          : dualConfluence === 'BEARISH'
          ? 'BELOW MLP+OP'
          : mlpPosition === 'ABOVE'
          ? 'ABOVE MLP'
          : mlpPosition === 'BELOW'
          ? 'BELOW MLP'
          : 'AT MLP',
      valueLabel: `${roundPrice(mlpPrice, symbol).toLocaleString()}`,
      description: `Prior day midpoint sits at ${roundPrice(mlpPrice, symbol).toLocaleString()} (High ${roundPrice(prevDayHigh, symbol).toLocaleString()} / Low ${roundPrice(prevDayLow, symbol).toLocaleString()}). Price is ${mlpDistPct >= 0 ? '+' : ''}${mlpDistPct.toFixed(2)}% from MLP. ${
        dualConfluence === 'BULLISH'
          ? 'Spot holds above BOTH MLP and OP — sustained bullish conviction.'
          : dualConfluence === 'BEARISH'
          ? 'Spot holds below BOTH MLP and OP — sustained bearish conviction.'
          : 'Price is split between OP and MLP; wait for a clean retest bounce.'
      }`,
    },
    {
      id: '04',
      key: 'ksi',
      title: 'Sentiment Flow (KSI)',
      shortTitle: 'Institutional Flow',
      tagline: 'Green = Accumulation · Red = Distribution',
      status: ksiBias === 'GREEN' ? 'BULLISH' : ksiBias === 'RED' ? 'BEARISH' : 'NEUTRAL',
      signalLabel: ksiBias === 'GREEN' ? 'GREEN BUY' : ksiBias === 'RED' ? 'RED SELL' : 'NEUTRAL',
      valueLabel: `${ksiScore >= 0 ? '+' : ''}${ksiScore}`,
      description: `Volume-weighted order pressure + live session delta reads ${strengthLabel} (${ksiScore >= 0 ? '+' : ''}${ksiScore}, strength ${lastStrengthPct}/100).${
        divergenceWarning ? ` WARNING: ${divergenceWarning}` : ' No active flow divergence.'
      }`,
    },
    {
      id: '05',
      key: 'diamond',
      title: 'Diamond Lines (Anti-Fakeout)',
      shortTitle: 'Verified Diamond',
      tagline: 'Non-repainting 6-filter confirmation',
      status:
        diamondPosition === 'ABOVE'
          ? 'BULLISH'
          : diamondPosition === 'BELOW'
          ? 'BEARISH'
          : 'NEUTRAL',
      signalLabel:
        diamondQualityLabel === 'FAKEOUT_RISK'
          ? 'TRAP RISK'
          : diamondPosition === 'ABOVE'
          ? 'VERIFIED UP'
          : diamondPosition === 'BELOW'
          ? 'VERIFIED DN'
          : 'INSIDE ZONE',
      valueLabel: `${diamondQualityScore}% · ${confirmedCount}✓/${filteredFakeCount}×`,
      description: `Non-repainting ${timeframe === 'M5' ? '7-bar' : '5-bar'} closed fractal engine verified ${confirmedCount} real Diamond markers and blocked ${filteredFakeCount} weak/fake swings. Breakout quality: ${diamondQualityLabel} (${passedFilterCount}/6 filters).${
        trapWarning ? ` Caution: ${trapWarning}` : ` Invalidation: ${invalidation.toLocaleString()}.`
      }`,
    },
  ];

  const bullCount = rules.filter((r) => r.status === 'BULLISH').length;
  const bearCount = rules.filter((r) => r.status === 'BEARISH').length;

  let verdict: FiveRuleVerdict = 'WAIT';
  let headline = 'Mixed 5-Rule Alignment — Stay Patient';
  let explanation =
    'Rules are divided across OP, Momentum, MLP, Sentiment Flow, and Diamond Lines. Wait for at least 4 of 5 rules to agree.';

  const buyBigCondition =
    opPosition === 'ABOVE' &&
    diamondPosition === 'ABOVE' &&
    ksiBias === 'GREEN' &&
    !bullTrap &&
    (ccryColor === 'YELLOW' || mlpPosition === 'ABOVE');
  const sellBigCondition =
    opPosition === 'BELOW' &&
    diamondPosition === 'BELOW' &&
    ksiBias === 'RED' &&
    !bearTrap &&
    (ccryColor === 'RED' || mlpPosition === 'BELOW');

  if (buyBigCondition && bullCount >= 4) {
    verdict = 'BUY_BIG';
    headline = `BUY BIG — ${bullCount}/5 Rules Verified (Diamond ${diamondQualityScore}%)`;
    explanation = `Closed breakout above OP (${roundPrice(opPrice, symbol).toLocaleString()}) + Diamond (${roundPrice(activeLine, symbol).toLocaleString()}) + Green KSI Flow. Target ${upsideTarget.toLocaleString()} · Invalidation ${invalidation.toLocaleString()}.`;
  } else if (sellBigCondition && bearCount >= 4) {
    verdict = 'SELL_BIG';
    headline = `SELL BIG — ${bearCount}/5 Rules Verified (Diamond ${diamondQualityScore}%)`;
    explanation = `Closed breakout below OP (${roundPrice(opPrice, symbol).toLocaleString()}) + Diamond (${roundPrice(activeLine, symbol).toLocaleString()}) + Red KSI Flow. Target ${downsideTarget.toLocaleString()} · Invalidation ${invalidation.toLocaleString()}.`;
  } else if (bullTrap || bearTrap) {
    verdict = 'WAIT';
    headline = 'Liquidity Sweep Trap Detected — Hold Fire';
    explanation = trapWarning!;
  } else if (bullCount >= 3 && bullCount > bearCount) {
    verdict = 'BUY_SETUP';
    headline = `BUY SETUP — ${bullCount}/5 Bullish Rules Active`;
    explanation = `Bullish bias developing. Confirm remaining filters (${passedFilterCount}/6 Diamond checks passed) before sizing up.`;
  } else if (bearCount >= 3 && bearCount > bullCount) {
    verdict = 'SELL_SETUP';
    headline = `SELL SETUP — ${bearCount}/5 Bearish Rules Active`;
    explanation = `Bearish bias developing. Confirm remaining filters (${passedFilterCount}/6 Diamond checks passed) before sizing up.`;
  }

  // --- DEEP STUDY MODULES: HTF Gate, Session Gate, News Guard, Diamond Forward Audit, Trade Map ---
  const { targetTf, groupSize } = getHtfConfig(timeframe);
  const htfBars = resampleCandles(candles, groupSize);
  let htfTrend: 'UPTREND' | 'DOWNTREND' | 'RANGING' = 'RANGING';
  let htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let htfEma20 = safeSpot;
  let htfDistPct = 0;
  if (htfBars.length >= 6) {
    const htfCloses = htfBars.map((b) => b.close);
    const htfSeries = calcEMASeries(htfCloses, Math.min(20, Math.max(4, htfCloses.length - 1)));
    htfEma20 = htfSeries[htfSeries.length - 1] ?? safeSpot;
    const prevEma = htfSeries[Math.max(0, htfSeries.length - 4)] ?? htfEma20;
    htfDistPct = htfEma20 > 0 ? ((safeSpot - htfEma20) / htfEma20) * 100 : 0;
    const slopePct = prevEma > 0 ? ((htfEma20 - prevEma) / prevEma) * 100 : 0;
    if (safeSpot > htfEma20 && slopePct >= 0.03) {
      htfTrend = 'UPTREND';
      htfBias = 'BULLISH';
    } else if (safeSpot < htfEma20 && slopePct <= -0.03) {
      htfTrend = 'DOWNTREND';
      htfBias = 'BEARISH';
    }
  }
  const activeDirection: 'BULL' | 'BEAR' | 'NONE' =
    verdict === 'BUY_BIG' || verdict === 'BUY_SETUP'
      ? 'BULL'
      : verdict === 'SELL_BIG' || verdict === 'SELL_SETUP'
      ? 'BEAR'
      : bullCount > bearCount
      ? 'BULL'
      : bearCount > bullCount
      ? 'BEAR'
      : 'NONE';
  const htfAlignment: 'ALIGNED' | 'COUNTER_TREND' | 'NEUTRAL' =
    htfBias === 'NEUTRAL' || activeDirection === 'NONE'
      ? 'NEUTRAL'
      : (htfBias === 'BULLISH' && activeDirection === 'BULL') ||
        (htfBias === 'BEARISH' && activeDirection === 'BEAR')
      ? 'ALIGNED'
      : 'COUNTER_TREND';

  const htfGate: NonNullable<FiveRuleSystemReport['htfGate']> = {
    sourceTf: timeframe ?? 'BASE',
    targetTf,
    trend: htfTrend,
    bias: htfBias,
    ema20: roundPrice(htfEma20, symbol),
    distancePct: Number(htfDistPct.toFixed(3)),
    alignment: htfAlignment,
    detail:
      htfAlignment === 'ALIGNED'
        ? `${targetTf} resampled trend (${htfTrend}) confirms the ${timeframe ?? 'base'} 5-Rule bias.`
        : htfAlignment === 'COUNTER_TREND'
        ? `Counter-trend warning: fighting ${targetTf} ${htfTrend} (EMA20 ${roundPrice(htfEma20, symbol).toLocaleString()}). Reduce size or wait pullback.`
        : `${targetTf} structure is currently ranging around EMA20 (${roundPrice(htfEma20, symbol).toLocaleString()}).`,
  };

  const sessionGate = buildSessionGate(lastBar.time, symbol, atr, candles);

  const newsBlackout = Boolean(newsReport?.noTradeWindow);
  const newsCaution = Boolean(newsReport?.highImpactActive && !newsBlackout);
  const newsGate: NonNullable<FiveRuleSystemReport['newsGate']> = {
    status: newsBlackout ? 'BLACKOUT' : newsCaution ? 'CAUTION' : 'CLEAR',
    highImpactActive: Boolean(newsReport?.highImpactActive),
    noTradeWindow: newsBlackout,
    sentimentScore: newsReport?.score ?? 0,
    reason: newsBlackout
      ? newsReport?.noTradeReason || 'High-impact macro event window — avoid breakout entries.'
      : newsCaution
      ? 'High-impact headlines active — widen caution around OP and Diamond sweeps.'
      : 'No macro blackout active — normal technical execution conditions.',
  };

  // Enforce News Blackout Guard & HTF warnings directly on verdict
  if (newsBlackout && (verdict === 'BUY_BIG' || verdict === 'SELL_BIG')) {
    verdict = 'WAIT';
    headline = 'Macro News Blackout — Holding 5-Rule Signal';
    explanation = newsGate.reason;
  }
  if (newsBlackout) warnings.push(newsGate.reason);
  if (htfAlignment === 'COUNTER_TREND') warnings.push(htfGate.detail);
  if (sessionGate.volatilityState === 'DEAD_CHOP') {
    warnings.push(`Low-volatility chop (${sessionGate.atrRatio}× avg ATR) during ${sessionGate.label}.`);
  }

  // Real In-Sample Diamond Anti-Fakeout Forward Audit (STRICT zero lookahead: rolling ATR(14), trailing volume & exact M5/HTF fractal parity)
  const isM5Aud = timeframe === 'M5';
  const minLeftAud = isM5Aud ? 3 : 2;
  const minRightAud = isM5Aud ? 3 : 2;
  const minSpacingAud = isM5Aud ? 8 : 5;
  const minPromAud = isM5Aud ? 0.62 : 0.42;
  const minPromHardAud = isM5Aud ? 0.5 : 0.35;
  const minScoreAud = isM5Aud ? 72 : 65;

  const rollingAtrAud: number[] = [];
  let trSumAud = 0;
  for (let i = 0; i < candles.length; i++) {
    const tr =
      i === 0
        ? Math.max(candles[i].high - candles[i].low, 1e-6)
        : Math.max(
            candles[i].high - candles[i].low,
            Math.abs(candles[i].high - candles[i - 1].close),
            Math.abs(candles[i].low - candles[i - 1].close),
            1e-6
          );
    trSumAud += tr;
    if (i >= 14) {
      const prevTr =
        i - 14 === 0
          ? Math.max(candles[0].high - candles[0].low, 1e-6)
          : Math.max(
              candles[i - 14].high - candles[i - 14].low,
              Math.abs(candles[i - 14].high - candles[i - 15].close),
              Math.abs(candles[i - 14].low - candles[i - 15].close),
              1e-6
            );
      trSumAud -= prevTr;
    }
    rollingAtrAud.push(trSumAud / Math.min(i + 1, 14));
  }

  let runningAbsFlowAud = 0;
  let runningVolAud = 0;
  for (let i = 0; i < Math.min(minLeftAud + 2, candles.length); i++) {
    runningAbsFlowAud += Math.abs(rawFlow[i] ?? 0);
    runningVolAud += Math.max(0, candles[i].volume || 0);
  }

  const forwardBars = 5;
  let audConfirmed = 0;
  let audConfirmedHits = 0;
  let audConfirmedMoveSum = 0;
  let audBlocked = 0;
  let audBlockedHits = 0;
  let audBlockedMoveSum = 0;
  let lastAudBull = -99;
  let lastAudBear = -99;
  const hitThresholdAtr = 0.55;

  for (let i = minLeftAud + 2; i < candles.length - minRightAud - forwardBars; i++) {
    runningAbsFlowAud += Math.abs(rawFlow[i] ?? 0);
    runningVolAud += Math.max(0, candles[i].volume || 0);
    const localAvgAbsFlow = runningAbsFlowAud / Math.max(i + 1, 1) || 1;
    const localAvgVol = runningVolAud / Math.max(i + 1, 1) || 1;
    const localHasVol = localAvgVol > 1;
    const localAtr = Math.max(rollingAtrAud[i] ?? atr, candles[i].close * 0.0012);

    const bar = candles[i];
    const bM3 = candles[i - 3];
    const bM2 = candles[i - 2];
    const bM1 = candles[i - 1];
    const bP1 = candles[i + 1];
    const bP2 = candles[i + 2];
    const bP3 = candles[i + 3] ?? bP2;
    const confirmBar = isM5Aud ? bP3 : bP2;

    const rawLow =
      bar.low <= bM2.low &&
      bar.low <= bM1.low &&
      bar.low <= bP1.low &&
      bar.low <= bP2.low &&
      (!isM5Aud || (bar.low <= bM3.low && bar.low <= bP3.low)) &&
      (bar.low < bM1.low || bar.low < bP1.low);
    const rawHigh =
      bar.high >= bM2.high &&
      bar.high >= bM1.high &&
      bar.high >= bP1.high &&
      bar.high >= bP2.high &&
      (!isM5Aud || (bar.high >= bM3.high && bar.high >= bP3.high)) &&
      (bar.high > bM1.high || bar.high > bP1.high);
    if (!rawLow && !rawHigh) continue;

    const entryRef = confirmBar.close;
    const futureStart = i + minRightAud + 1;
    const futureSlice = candles.slice(futureStart, futureStart + forwardBars);
    if (futureSlice.length === 0) continue;

    const localBarRange = Math.max(bar.high - bar.low, 1e-6);
    const bullCountLocal = ribbonSeries.reduce(
      (cnt, series) => cnt + (bar.close >= series[i] ? 1 : 0),
      0
    );
    const ksiLocal = clamp((smoothKsi[i] / (localAvgAbsFlow * 0.9)) * 78, -100, 100);

    if (rawLow) {
      const bounceMove = Math.max(bP1.close, bP2.close, confirmBar.close) - bar.low;
      const lowerWickRatio = (Math.min(bar.open, bar.close) - bar.low) / localBarRange;
      const flowRecovering = smoothKsi[i + 1] > smoothKsi[i] || ksiLocal >= -18;
      const closeConfirmed =
        confirmBar.close > bar.low + localBarRange * 0.55 && confirmBar.close >= bP1.open;
      const volOk = !localHasVol || Math.max(bar.volume, bP1.volume) >= localAvgVol * 0.85;
      const spacedOk = i - lastAudBull >= minSpacingAud;
      const trendOk = bar.close >= (ma30Series[i] ?? bar.close) || bullCountLocal >= 5;
      let sc = 0;
      if (bounceMove >= localAtr * minPromAud) sc += 25;
      if (closeConfirmed) sc += 25;
      if (flowRecovering) sc += 20;
      if (volOk) sc += 12;
      if (lowerWickRatio >= 0.32 || trendOk) sc += 18;
      const isConfirmed =
        spacedOk && sc >= minScoreAud && bounceMove >= localAtr * minPromHardAud && closeConfirmed;
      const maxFav = (Math.max(...futureSlice.map((c) => c.high)) - entryRef) / localAtr;
      const hit = maxFav >= hitThresholdAtr;
      if (isConfirmed) {
        lastAudBull = i;
        audConfirmed += 1;
        if (hit) audConfirmedHits += 1;
        audConfirmedMoveSum += maxFav;
      } else {
        audBlocked += 1;
        if (hit) audBlockedHits += 1;
        audBlockedMoveSum += maxFav;
      }
    } else if (rawHigh) {
      const dropMove = bar.high - Math.min(bP1.close, bP2.close, confirmBar.close);
      const upperWickRatio = (bar.high - Math.max(bar.open, bar.close)) / localBarRange;
      const flowFading = smoothKsi[i + 1] < smoothKsi[i] || ksiLocal <= 18;
      const closeConfirmed =
        confirmBar.close < bar.high - localBarRange * 0.55 && confirmBar.close <= bP1.open;
      const volOk = !localHasVol || Math.max(bar.volume, bP1.volume) >= localAvgVol * 0.85;
      const spacedOk = i - lastAudBear >= minSpacingAud;
      const trendOk = bar.close <= (ma30Series[i] ?? bar.close) || bullCountLocal <= 5;
      let sc = 0;
      if (dropMove >= localAtr * minPromAud) sc += 25;
      if (closeConfirmed) sc += 25;
      if (flowFading) sc += 20;
      if (volOk) sc += 12;
      if (upperWickRatio >= 0.32 || trendOk) sc += 18;
      const isConfirmed =
        spacedOk && sc >= minScoreAud && dropMove >= localAtr * minPromHardAud && closeConfirmed;
      const maxFav = (entryRef - Math.min(...futureSlice.map((c) => c.low))) / localAtr;
      const hit = maxFav >= hitThresholdAtr;
      if (isConfirmed) {
        lastAudBear = i;
        audConfirmed += 1;
        if (hit) audConfirmedHits += 1;
        audConfirmedMoveSum += maxFav;
      } else {
        audBlocked += 1;
        if (hit) audBlockedHits += 1;
        audBlockedMoveSum += maxFav;
      }
    }
  }

  const confirmedPct = audConfirmed > 0 ? Math.round((audConfirmedHits / audConfirmed) * 100) : 0;
  const blockedPct = audBlocked > 0 ? Math.round((audBlockedHits / audBlocked) * 100) : 0;
  const confirmedAvgAtr = audConfirmed > 0 ? Number((audConfirmedMoveSum / audConfirmed).toFixed(2)) : 0;
  const blockedAvgAtr = audBlocked > 0 ? Number((audBlockedMoveSum / audBlocked).toFixed(2)) : 0;
  const edgeDeltaPct = confirmedPct - blockedPct;

  const diamondAudit: NonNullable<FiveRuleSystemReport['diamondAudit']> = {
    lookbackBars: candles.length,
    forwardBars,
    confirmedTotal: audConfirmed,
    confirmedFollowThroughPct: confirmedPct,
    confirmedAvgMoveAtr: confirmedAvgAtr,
    blockedTotal: audBlocked,
    blockedFollowThroughPct: blockedPct,
    blockedAvgMoveAtr: blockedAvgAtr,
    edgeDeltaPct,
    note: `Zero-lookahead audit measured strictly after ${isM5Aud ? '7-bar M5' : '5-bar'} fractal close (i+${minRightAud}) with rolling ATR-14 & trailing volume across ${candles.length} live API bars (target ≥ ${hitThresholdAtr}× ATR within ${forwardBars} bars).`,
  };

  // Structured 5-Rule Trade Execution Map (Entry Zone, SL, TP1, TP2, TP3, R:R)
  const mapBias: 'LONG' | 'SHORT' | 'WAIT' =
    verdict === 'BUY_BIG' || verdict === 'BUY_SETUP'
      ? 'LONG'
      : verdict === 'SELL_BIG' || verdict === 'SELL_SETUP'
      ? 'SHORT'
      : 'WAIT';
  const entryZoneLow = roundPrice(safeSpot - atr * 0.25, symbol);
  const entryZoneHigh = roundPrice(safeSpot + atr * 0.25, symbol);
  const riskDist = Math.max(
    mapBias === 'LONG'
      ? safeSpot - invalidation
      : mapBias === 'SHORT'
      ? invalidation - safeSpot
      : atr * 1.1,
    atr * 0.7
  );
  const mapSL = roundPrice(
    mapBias === 'LONG' ? safeSpot - riskDist : mapBias === 'SHORT' ? safeSpot + riskDist : invalidation,
    symbol
  );
  const tp1 = roundPrice(
    mapBias === 'LONG'
      ? Math.max(safeSpot + riskDist * 1.2, ktrLevels.up1 > safeSpot ? ktrLevels.up1 : safeSpot + riskDist * 1.2)
      : mapBias === 'SHORT'
      ? Math.min(safeSpot - riskDist * 1.2, ktrLevels.down1 < safeSpot ? ktrLevels.down1 : safeSpot - riskDist * 1.2)
      : safeSpot + riskDist * 1.2,
    symbol
  );
  const tp2 = roundPrice(
    mapBias === 'LONG' ? safeSpot + riskDist * 2.0 : mapBias === 'SHORT' ? safeSpot - riskDist * 2.0 : safeSpot + riskDist * 2.0,
    symbol
  );
  const tp3 = roundPrice(
    mapBias === 'LONG' ? safeSpot + riskDist * 3.0 : mapBias === 'SHORT' ? safeSpot - riskDist * 3.0 : safeSpot + riskDist * 3.0,
    symbol
  );
  const rrToTp2 = Number((Math.abs(tp2 - safeSpot) / Math.max(riskDist, 1e-6)).toFixed(2));
  const riskAtrMultiple = Number((riskDist / Math.max(atr, 1e-6)).toFixed(2));

  const tradeMap: NonNullable<FiveRuleSystemReport['tradeMap']> = {
    bias: mapBias,
    entryZoneLow,
    entryZoneHigh,
    stopLoss: mapSL,
    tp1,
    tp2,
    tp3,
    rrToTp2,
    riskAtrMultiple,
  };

  // --- DEDICATED 7-POINT M5 ANTI-FAKEOUT SHIELD ---
  const isM5 = timeframe === 'M5';
  const last20 = candles.slice(Math.max(0, candles.length - 21), candles.length - 1);
  let opCrossings20 = 0;
  for (let i = 1; i < last20.length; i++) {
    const prevAbove = last20[i - 1].close >= opPrice;
    const currAbove = last20[i].close >= opPrice;
    if (prevAbove !== currAbove) opCrossings20 += 1;
  }

  const last6Closed = candles.slice(Math.max(0, candles.length - 7), candles.length - 1);
  const avgBodyEff =
    last6Closed.reduce((s, b) => {
      const r = Math.max(b.high - b.low, 1e-6);
      return s + Math.abs(b.close - b.open) / r;
    }, 0) / Math.max(last6Closed.length, 1);
  const bodyEfficiencyPct = Math.round(avgBodyEff * 100);

  const cMinus2 = candles[candles.length - 2] ?? lastBar;
  const cMinus3 = candles[candles.length - 3] ?? cMinus2;
  const twoCloseConfirmed =
    (cMinus2.close > opPrice && cMinus3.close > opPrice) ||
    (cMinus2.close < opPrice && cMinus3.close < opPrice);

  // Resampled M15 micro-HTF bias (3 × M5 = M15)
  const m15Bars = isM5 ? resampleCandles(candles, 3) : [];
  let m15Bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = htfBias;
  if (isM5 && m15Bars.length >= 8) {
    const m15Closes = m15Bars.map((b) => b.close);
    const m15Ema = calcEMASeries(m15Closes, Math.min(12, Math.max(4, m15Closes.length - 1)));
    const lastE = m15Ema[m15Ema.length - 1] ?? safeSpot;
    const prevE = m15Ema[Math.max(0, m15Ema.length - 3)] ?? lastE;
    if (safeSpot > lastE && lastE >= prevE) m15Bias = 'BULLISH';
    else if (safeSpot < lastE && lastE <= prevE) m15Bias = 'BEARISH';
    else m15Bias = 'NEUTRAL';
  }

  const spikeDetected = lastBar.high - lastBar.low >= atr * 2.2 || prevClosedBar.high - prevClosedBar.low >= atr * 2.35;
  const sessionSafe = !(symbol === 'XAUUSD' && (sessionGate.session === 'ASIA' || sessionGate.session === 'ROLLOVER'));
  const m15Aligned =
    activeDirection === 'NONE'
      ? false
      : (activeDirection === 'BULL' && m15Bias === 'BULLISH') ||
        (activeDirection === 'BEAR' && m15Bias === 'BEARISH');
  const h1Aligned = htfAlignment === 'ALIGNED';

  const m5Checks = [
    {
      label: 'OP Whipsaw Guard',
      passed: opCrossings20 < 4,
      value: `${opCrossings20} crosses`,
      detail:
        opCrossings20 < 4
          ? 'Clean directional control over the last 20 closed bars.'
          : 'Too many OP crosses in the last 20 bars — choppy whipsaw range.',
    },
    {
      label: '2-Bar Close Confirm',
      passed: twoCloseConfirmed,
      value: twoCloseConfirmed ? 'CONFIRMED' : '1-BAR ONLY',
      detail: twoCloseConfirmed
        ? 'Last 2 closed candles agree on the same side of OP.'
        : 'Wait for a second consecutive closed candle to filter stop-hunts.',
    },
    {
      label: 'Body / Wick Quality',
      passed: bodyEfficiencyPct >= 36,
      value: `${bodyEfficiencyPct}%`,
      detail:
        bodyEfficiencyPct >= 36
          ? 'Healthy directional candle bodies vs wick noise.'
          : 'Wick-heavy doji tape — elevated M5 fakeout risk.',
    },
    {
      label: isM5 ? 'M15 Micro-Trend Sync' : 'HTF Trend Sync',
      passed: m15Aligned,
      value: m15Bias,
      detail: m15Aligned
        ? 'Immediate higher-horizon structure confirms direction.'
        : 'M5 signal lacks immediate M15 directional alignment.',
    },
    {
      label: `${targetTf} Macro Sync`,
      passed: h1Aligned,
      value: htfTrend,
      detail: h1Aligned
        ? `${targetTf} trend supports entries without fighting macro flow.`
        : `Wait or cut size when fighting ${targetTf} ${htfTrend}.`,
    },
    {
      label: 'Session Spread Guard',
      passed: sessionSafe,
      value: sessionGate.liquidity,
      detail: sessionSafe
        ? `${sessionGate.label} liquidity supports clean M5 execution.`
        : 'Low-liquidity Asia/Rollover window widens XAUUSD M5 spread spikes.',
    },
    {
      label: 'No Spike Exhaustion',
      passed: !spikeDetected,
      value: spikeDetected ? 'SPIKE!' : 'NORMAL',
      detail: spikeDetected
        ? 'Parabolic spike candle (≥ 2.2× ATR) — do not chase, wait pullback.'
        : 'Candle ranges remain orderly and non-exhausted.',
    },
  ];

  const m5Passed = m5Checks.filter((c) => c.passed).length;
  const m5Score = Math.round((m5Passed / m5Checks.length) * 100);
  const m5Status: 'ARMED_CLEAN' | 'SELECTIVE' | 'NOISE_LOCKOUT' =
    isM5 && (opCrossings20 >= 4 || spikeDetected || m5Passed <= 3)
      ? 'NOISE_LOCKOUT'
      : m5Passed >= 6
      ? 'ARMED_CLEAN'
      : 'SELECTIVE';

  const m5Guard: NonNullable<FiveRuleSystemReport['m5Guard']> = {
    active: isM5,
    status: m5Status,
    score: m5Score,
    passedCount: m5Passed,
    totalChecks: m5Checks.length,
    opCrossings20,
    bodyEfficiencyPct,
    m15Bias,
    h1Bias: htfBias,
    twoCloseConfirmed,
    spikeDetected,
    summary: isM5
      ? m5Status === 'NOISE_LOCKOUT'
        ? `M5 Noise Lockout (${m5Passed}/7): high fakeout risk detected — BIG entries suppressed to WAIT.`
        : m5Status === 'ARMED_CLEAN'
        ? `M5 Shield Armed (${m5Passed}/7): clean directional tape with 7-bar closed-fractal Diamonds.`
        : `M5 Selective (${m5Passed}/7): enter only on clean retest with half risk.`
      : `M5 Shield ready (currently viewing ${timeframe ?? 'base'} — ${m5Passed}/7 noise checks clean).`,
    checks: m5Checks,
  };

  if (isM5 && m5Status === 'NOISE_LOCKOUT' && verdict !== 'WAIT') {
    verdict = 'WAIT';
    headline = `M5 Noise Lockout (${m5Passed}/7) — Avoiding Fakeout`;
    explanation = m5Guard.summary;
    warnings.push(m5Guard.summary);
  } else if (isM5 && m5Status === 'NOISE_LOCKOUT') {
    warnings.push(m5Guard.summary);
  }

  const alignedCount = Math.max(bullCount, bearCount);
  const trapPenalty = bullTrap || bearTrap ? 18 : 0;
  const htfAdj = htfAlignment === 'ALIGNED' ? 6 : htfAlignment === 'COUNTER_TREND' ? -10 : 0;
  const sessionAdj = sessionGate.liquidity === 'PRIME' ? 4 : sessionGate.volatilityState === 'DEAD_CHOP' ? -6 : 0;
  const newsPenalty = newsBlackout ? 20 : newsCaution ? 6 : 0;
  const m5Penalty = isM5 && m5Status === 'NOISE_LOCKOUT' ? 16 : isM5 && m5Status === 'SELECTIVE' ? 5 : 0;
  const confidence = clamp(
    Math.round(
      alignedCount * 15 +
        (verdict === 'BUY_BIG' || verdict === 'SELL_BIG' ? 14 : 0) +
        (Math.abs(ksiScore) / 100) * 10 +
        (diamondQualityScore / 100) * 8 -
        trapPenalty +
        htfAdj +
        sessionAdj -
        newsPenalty -
        m5Penalty
    ),
    15,
    97
  );

  const kTrend = buildKTrendReport({
    candles,
    symbol,
    spotPrice: safeSpot,
    opPrice,
    ktrLevels,
    prevRange,
    bullMaCount: lastBullMaCount,
    ma30Series,
    ksiScore,
    atr,
  });

  const synergy = buildFiveRuleSynergy({
    candles,
    symbol,
    timeframe,
    spotPrice: safeSpot,
    atr,
    opPrice,
    opPosition,
    mlpPrice,
    mlpPosition,
    dualConfluence,
    ccryColor,
    bullMaCount: lastBullMaCount,
    ma30: ma30Last,
    ma30Series,
    ribbonSeries,
    smoothKsi,
    ksiBias,
    ksiScore,
    diamondPosition,
    diamondQualityScore,
    activeLine,
    recentHigh,
    recentLow,
    bullTrap,
    bearTrap,
    divergenceWarning,
    verdict,
    bullCount,
    bearCount,
    htfAlignment,
    htfTargetTf: targetTf,
    sessionLiquidity: sessionGate.liquidity,
    volatilityState: sessionGate.volatilityState,
    newsBlackout,
    newsCaution,
    m5Active: isM5,
    m5Status,
    kTrend,
  });

  return {
    symbol,
    verdict,
    alignedCount,
    bullCount,
    bearCount,
    confidence,
    headline,
    explanation,
    op: {
      price: roundPrice(opPrice, symbol),
      position: opPosition,
      distancePct: Number(opDistPct.toFixed(3)),
      ktrLevels,
    },
    ccry: {
      color: ccryColor,
      bullMaCount: lastBullMaCount,
      ma30: roundPrice(ma30Last, symbol),
      ma30Bias,
      bigMoveAlert,
    },
    mlp: {
      price: roundPrice(mlpPrice, symbol),
      prevDayHigh: roundPrice(prevDayHigh, symbol),
      prevDayLow: roundPrice(prevDayLow, symbol),
      position: mlpPosition,
      dualConfluence,
      distancePct: Number(mlpDistPct.toFixed(3)),
      source: mlpSource,
    },
    ksi: {
      bias: ksiBias,
      score: ksiScore,
      bullishness: lastStrengthPct,
      strengthLabel,
    },
    diamond: {
      resistanceLine: roundPrice(recentHigh, symbol),
      supportLine: roundPrice(recentLow, symbol),
      activeLine: roundPrice(activeLine, symbol),
      position: diamondPosition,
      upsideTarget,
      downsideTarget,
      invalidation,
      confirmedCount,
      filteredFakeCount,
      qualityScore: diamondQualityScore,
      qualityLabel: diamondQualityLabel,
      trapWarning,
      filters: diamondFilters,
    },
    warnings,
    htfGate,
    sessionGate,
    newsGate,
    diamondAudit,
    tradeMap,
    m5Guard,
    kTrend,
    synergy,
    rules,
    bars,
    updatedAt: Date.now(),
  };
}
