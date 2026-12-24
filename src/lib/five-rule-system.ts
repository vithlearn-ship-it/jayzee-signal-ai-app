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
      explanation: 'At least 15 candles are required to compute OP, 10-MA Momentum, MLP, Sentiment Flow, and Diamond Lines.',
      op: {
        price: rounded,
        position: 'AT_OP',
        distancePct: 0,
        ktrLevels: { up1: rounded, up2: rounded, up3: rounded, down1: rounded, down2: rounded, down3: rounded },
      },
      ccry: { color: 'MIXED', bullMaCount: 5, ma30: rounded, ma30Bias: 'BULLISH', bigMoveAlert: false },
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
      },
      rules: [],
      bars: [],
      updatedAt: Date.now(),
    };
  }

  const closes = candles.map((c) => c.close);
  const atr = Math.max(calcATR(candles, 14), safeSpot * 0.0012);

  // 1) RULE 01: Opening Price (OP) — UTC session open + intraday KTR-style expansion levels
  const lastBar = candles[candles.length - 1];
  const todayUtc = new Date(lastBar.time).toISOString().slice(0, 10);
  const todayBars = candles.filter(
    (c) => new Date(c.time).toISOString().slice(0, 10) === todayUtc
  );
  const opPrice =
    todayBars.length > 0
      ? todayBars[0].open
      : candles[Math.max(0, candles.length - 24)].open;
  const opDistPct = opPrice > 0 ? ((safeSpot - opPrice) / opPrice) * 100 : 0;
  const opPosition: 'ABOVE' | 'BELOW' | 'AT_OP' =
    opDistPct > 0.025 ? 'ABOVE' : opDistPct < -0.025 ? 'BELOW' : 'AT_OP';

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
  const mlpPosition: 'ABOVE' | 'BELOW' | 'AT_MLP' =
    mlpDistPct > 0.025 ? 'ABOVE' : mlpDistPct < -0.025 ? 'BELOW' : 'AT_MLP';
  const dualConfluence: 'BULLISH' | 'BEARISH' | 'MIXED' =
    opPosition === 'ABOVE' && mlpPosition === 'ABOVE'
      ? 'BULLISH'
      : opPosition === 'BELOW' && mlpPosition === 'BELOW'
      ? 'BEARISH'
      : 'MIXED';

  // 4) RULE 04: Institutional Sentiment / Flow Histogram (KSI + Bullishness)
  // Combines smoothed volume-weighted bar buying pressure + optional real footprint session delta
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
    const next = prev * 0.62 + rawFlow[i] * 0.38;
    smoothKsi.push(next);
  }

  let ksiScore = clamp(Math.round((smoothKsi[lastIdx] / (avgAbsFlow * 0.9)) * 78), -100, 100);
  if (Math.abs(footprintSessionDelta) > 0.01) {
    const fpBoost = footprintSessionDelta > 0 ? 12 : -12;
    ksiScore = clamp(ksiScore + fpBoost, -100, 100);
  }
  const ksiBias: 'GREEN' | 'RED' | 'NEUTRAL' =
    ksiScore >= 12 ? 'GREEN' : ksiScore <= -12 ? 'RED' : 'NEUTRAL';

  // Normalized 0..100 bullishness strength reading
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

  // 5) RULE 05: Diamond Lines (dynamic swing breakout S/R lines)
  const lookbackStart = Math.max(0, candles.length - 48);
  const pivotWindow = candles.slice(lookbackStart, Math.max(lookbackStart + 1, candles.length - 2));
  const recentHigh = Math.max(...pivotWindow.map((c) => c.high));
  const recentLow = Math.min(...pivotWindow.map((c) => c.low));
  const midDiamond = (recentHigh + recentLow) / 2;

  const diamondPosition: 'ABOVE' | 'BELOW' | 'INSIDE' =
    safeSpot > midDiamond + atr * 0.12
      ? 'ABOVE'
      : safeSpot < midDiamond - atr * 0.12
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

  // Build up to last 90 real API chart bars for interactive zoomable multi-pane visualization
  const chartSliceStart = Math.max(0, candles.length - 90);
  const bars: FiveRuleChartBar[] = [];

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

    // Strength oscillator (-100 to -400 style scaled cleanly to -100..0 -> displayed visually downward like screenshot)
    const bullOsc = -clamp(Math.round(40 + (Math.abs(ksiNormalized) / 100) * 60 + (bullMaCount / 10) * 20), 20, 100);
    const bullishnessColor: FiveRuleChartBar['bullishnessColor'] =
      bullOsc <= -82 && ksiBarBias === 'GREEN'
        ? 'LIME'
        : bullOsc <= -82 && ksiBarBias === 'RED'
        ? 'AMBER'
        : 'BLUE';

    // Swing diamond dots for structural turns
    let diamondMarker: 'BULL' | 'BEAR' | null = null;
    if (i > 2 && i < candles.length - 1) {
      const isSwingLow =
        bar.low <= candles[i - 1].low &&
        bar.low <= candles[i + 1].low &&
        bar.low < candles[i - 2].low;
      const isSwingHigh =
        bar.high >= candles[i - 1].high &&
        bar.high >= candles[i + 1].high &&
        bar.high > candles[i - 2].high;
      if (isSwingLow) diamondMarker = 'BULL';
      else if (isSwingHigh) diamondMarker = 'BEAR';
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
      signalLabel: opPosition === 'ABOVE' ? 'BUY ONLY' : opPosition === 'BELOW' ? 'SELL ONLY' : 'AT OP',
      valueLabel: `${roundPrice(opPrice, symbol).toLocaleString()}`,
      description:
        opPosition === 'ABOVE'
          ? `Price is trading +${opDistPct.toFixed(2)}% above today's UTC opening anchor (${roundPrice(opPrice, symbol).toLocaleString()}). Look primarily for BUY setups toward KTR-1 (${ktrLevels.up1.toLocaleString()}) and KTR-2 (${ktrLevels.up2.toLocaleString()}).`
          : opPosition === 'BELOW'
          ? `Price is trading ${opDistPct.toFixed(2)}% below today's UTC opening anchor (${roundPrice(opPrice, symbol).toLocaleString()}). Look primarily for SELL setups toward KTR-1 (${ktrLevels.down1.toLocaleString()}) and KTR-2 (${ktrLevels.down2.toLocaleString()}).`
          : `Price is hovering directly on today's opening anchor (${roundPrice(opPrice, symbol).toLocaleString()}). Wait for a decisive break above or below OP.`,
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
      description: `Computed transparently from a 10-EMA cluster (${MA_RIBBON_PERIODS.join('/')}). Currently ${lastBullMaCount}/10 moving averages sit below price, producing ${ccryColor} momentum${bigMoveAlert ? ' with an expanded-range breakout impulse detected.' : '.'} MA30 (${roundPrice(ma30Last, symbol).toLocaleString()}) trend is ${ma30Bias}.`,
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
          ? 'Spot sits above BOTH MLP and OP — sustained bullish probability.'
          : dualConfluence === 'BEARISH'
          ? 'Spot sits below BOTH MLP and OP — sustained bearish probability.'
          : 'Price is split between OP and MLP; wait for a retest bounce to resolve direction.'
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
      description: `Volume-weighted buying/selling pressure oscillator combined with live session order-flow delta. Current reading is ${strengthLabel} (${ksiScore >= 0 ? '+' : ''}${ksiScore}, strength ${lastStrengthPct}/100). Green bars confirm buyers absorbing supply; red bars confirm institutional selling.`,
    },
    {
      id: '05',
      key: 'diamond',
      title: 'Diamond Lines (Dynamic S/R)',
      shortTitle: 'Breakout Lines',
      tagline: 'All rules align for full conviction',
      status:
        diamondPosition === 'ABOVE'
          ? 'BULLISH'
          : diamondPosition === 'BELOW'
          ? 'BEARISH'
          : 'NEUTRAL',
      signalLabel:
        diamondPosition === 'ABOVE'
          ? 'ABOVE LINE'
          : diamondPosition === 'BELOW'
          ? 'BELOW LINE'
          : 'INSIDE ZONE',
      valueLabel: `${roundPrice(activeLine, symbol).toLocaleString()}`,
      description: `Dynamic breakout pivot sits at ${roundPrice(midDiamond, symbol).toLocaleString()} (Resistance ${roundPrice(recentHigh, symbol).toLocaleString()} / Support ${roundPrice(recentLow, symbol).toLocaleString()}). Full-conviction BUY BIG fires when price breaks above OP + Diamond Line + Green Flow; SELL BIG fires below OP + Diamond Line + Red Flow.`,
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
    (ccryColor === 'YELLOW' || mlpPosition === 'ABOVE');
  const sellBigCondition =
    opPosition === 'BELOW' &&
    diamondPosition === 'BELOW' &&
    ksiBias === 'RED' &&
    (ccryColor === 'RED' || mlpPosition === 'BELOW');

  if (buyBigCondition && bullCount >= 4) {
    verdict = 'BUY_BIG';
    headline = `BUY BIG — ${bullCount}/5 Institutional Rules Aligned`;
    explanation = `Above OP (${roundPrice(opPrice, symbol).toLocaleString()}) + Above Diamond Line (${roundPrice(activeLine, symbol).toLocaleString()}) + Green Sentiment Flow. Next upside target ${upsideTarget.toLocaleString()}.`;
  } else if (sellBigCondition && bearCount >= 4) {
    verdict = 'SELL_BIG';
    headline = `SELL BIG — ${bearCount}/5 Institutional Rules Aligned`;
    explanation = `Below OP (${roundPrice(opPrice, symbol).toLocaleString()}) + Below Diamond Line (${roundPrice(activeLine, symbol).toLocaleString()}) + Red Sentiment Flow. Next downside target ${downsideTarget.toLocaleString()}.`;
  } else if (bullCount >= 3 && bullCount > bearCount) {
    verdict = 'BUY_SETUP';
    headline = `BUY SETUP — ${bullCount}/5 Bullish Rules Active`;
    explanation = `Bullish bias developing. Confirm remaining red/neutral rules before risking full position size.`;
  } else if (bearCount >= 3 && bearCount > bullCount) {
    verdict = 'SELL_SETUP';
    headline = `SELL SETUP — ${bearCount}/5 Bearish Rules Active`;
    explanation = `Bearish bias developing. Confirm remaining yellow/neutral rules before risking full position size.`;
  }

  const alignedCount = Math.max(bullCount, bearCount);
  const confidence = clamp(
    Math.round(
      alignedCount * 16 +
        (verdict === 'BUY_BIG' || verdict === 'SELL_BIG' ? 14 : 0) +
        (Math.abs(ksiScore) / 100) * 12
    ),
    24,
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
    },
    rules,
    bars,
    updatedAt: Date.now(),
  };
}
