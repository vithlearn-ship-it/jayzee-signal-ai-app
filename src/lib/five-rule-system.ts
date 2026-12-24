import { calcATR, calcEMASeries, clamp, roundPrice } from './indicators.ts';
import type {
  Candle,
  FiveRuleChartBar,
  FiveRuleItem,
  FiveRuleSystemReport,
  FiveRuleVerdict,
  SymbolPair,
} from './types.ts';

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
  timeframe?: string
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

    // Non-repainting 5-bar fractal Diamond engine (requires 2 CLOSED bars on right: i <= length - 3)
    let diamondMarker: 'BULL' | 'BEAR' | null = null;
    let diamondRejected: 'BULL' | 'BEAR' | null = null;
    let diamondScore: number | undefined;
    let diamondReason: string | undefined;

    if (i >= 4 && i <= candles.length - 3) {
      const bM2 = candles[i - 2];
      const bM1 = candles[i - 1];
      const bP1 = candles[i + 1];
      const bP2 = candles[i + 2];

      const isRawSwingLow =
        bar.low <= bM2.low &&
        bar.low <= bM1.low &&
        bar.low <= bP1.low &&
        bar.low <= bP2.low &&
        (bar.low < bM1.low || bar.low < bP1.low);

      const isRawSwingHigh =
        bar.high >= bM2.high &&
        bar.high >= bM1.high &&
        bar.high >= bP1.high &&
        bar.high >= bP2.high &&
        (bar.high > bM1.high || bar.high > bP1.high);

      if (isRawSwingLow) {
        const bounceMove = Math.max(bP1.close, bP2.close) - bar.low;
        const barRange = Math.max(bar.high - bar.low, 1e-6);
        const lowerWickRatio = (Math.min(bar.open, bar.close) - bar.low) / barRange;
        const flowRecovering = smoothKsi[i + 1] > smoothKsi[i] || ksiNormalized >= -18;
        const closeConfirmed = bP2.close > bar.low + barRange * 0.55 && bP2.close >= bP1.open;
        const volOk = !hasRealVolume || Math.max(bar.volume, bP1.volume) >= avgVolume * 0.82;
        const spacedOk = i - lastConfirmedBullIdx >= 5;
        const trendOk = bar.close >= (ma30Series[i] ?? bar.close) || bullMaCount >= 5;

        let score = 0;
        const fails: string[] = [];
        if (bounceMove >= atr * 0.42) score += 25;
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
        if (spacedOk && score >= 65 && bounceMove >= atr * 0.35 && closeConfirmed) {
          diamondMarker = 'BULL';
          lastConfirmedBullIdx = i;
          confirmedCount += 1;
          diamondReason = `Confirmed BULL (${score}%): closed bounce + flow`;
        } else {
          diamondRejected = 'BULL';
          filteredFakeCount += 1;
          diamondReason = !spacedOk
            ? 'Filtered fake: too close to prior Diamond'
            : `Filtered fake (${score}%): ${fails.slice(0, 2).join(', ') || 'chop'}`;
        }
      } else if (isRawSwingHigh) {
        const dropMove = bar.high - Math.min(bP1.close, bP2.close);
        const barRange = Math.max(bar.high - bar.low, 1e-6);
        const upperWickRatio = (bar.high - Math.max(bar.open, bar.close)) / barRange;
        const flowFading = smoothKsi[i + 1] < smoothKsi[i] || ksiNormalized <= 18;
        const closeConfirmed = bP2.close < bar.high - barRange * 0.55 && bP2.close <= bP1.open;
        const volOk = !hasRealVolume || Math.max(bar.volume, bP1.volume) >= avgVolume * 0.82;
        const spacedOk = i - lastConfirmedBearIdx >= 5;
        const trendOk = bar.close <= (ma30Series[i] ?? bar.close) || bullMaCount <= 5;

        let score = 0;
        const fails: string[] = [];
        if (dropMove >= atr * 0.42) score += 25;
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
        if (spacedOk && score >= 65 && dropMove >= atr * 0.35 && closeConfirmed) {
          diamondMarker = 'BEAR';
          lastConfirmedBearIdx = i;
          confirmedCount += 1;
          diamondReason = `Confirmed BEAR (${score}%): closed rejection + flow`;
        } else {
          diamondRejected = 'BEAR';
          filteredFakeCount += 1;
          diamondReason = !spacedOk
            ? 'Filtered fake: too close to prior Diamond'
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
      description: `Non-repainting 5-bar closed fractal engine verified ${confirmedCount} real Diamond markers and blocked ${filteredFakeCount} weak/fake swings. Breakout quality: ${diamondQualityLabel} (${passedFilterCount}/6 filters).${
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

  const alignedCount = Math.max(bullCount, bearCount);
  const trapPenalty = bullTrap || bearTrap ? 18 : 0;
  const confidence = clamp(
    Math.round(
      alignedCount * 15 +
        (verdict === 'BUY_BIG' || verdict === 'SELL_BIG' ? 14 : 0) +
        (Math.abs(ksiScore) / 100) * 10 +
        (diamondQualityScore / 100) * 8 -
        trapPenalty
    ),
    18,
    97
  );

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
    rules,
    bars,
    updatedAt: Date.now(),
  };
}
