import type {
  Candle,
  StructureEvent,
  SupertrendReport,
  TechnicalReport,
  VWAPReport,
} from './types.ts';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function roundPrice(value: number, symbol: 'XAUUSD' | 'BTCUSD'): number {
  const decimals = symbol === 'XAUUSD' ? 2 : 1;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function calcEMASeries(values: number[], period: number): number[] {
  if (values.length === 0 || period <= 0) return [];
  const k = 2 / (period + 1);
  const result: number[] = [];
  let prev = values[0];
  result.push(prev);
  for (let i = 1; i < values.length; i++) {
    const next = values[i] * k + prev * (1 - k);
    result.push(next);
    prev = next;
  }
  return result;
}

export function calcEMA(values: number[], period: number): number {
  const series = calcEMASeries(values, period);
  return series.length > 0 ? series[series.length - 1] : 0;
}

export function calcRSI(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;

  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function calcMACD(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): { macd: number; signal: number; histogram: number } {
  if (closes.length < slowPeriod + 1) {
    return { macd: 0, signal: 0, histogram: 0 };
  }
  const fastSeries = calcEMASeries(closes, fastPeriod);
  const slowSeries = calcEMASeries(closes, slowPeriod);
  const macdLine = fastSeries.map((val, idx) => val - slowSeries[idx]);
  const signalLine = calcEMASeries(macdLine, signalPeriod);
  const macd = macdLine[macdLine.length - 1];
  const signal = signalLine[signalLine.length - 1];
  return {
    macd,
    signal,
    histogram: macd - signal,
  };
}

export function calcATR(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trueRanges: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose)
    );
    trueRanges.push(tr);
  }

  if (trueRanges.length < period) {
    return trueRanges.reduce((a, b) => a + b, 0) / trueRanges.length;
  }

  let atr =
    trueRanges.slice(0, period).reduce((sum, v) => sum + v, 0) / period;
  for (let i = period; i < trueRanges.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
  }
  return atr;
}

export function calcSupertrend(
  candles: Candle[],
  period = 10,
  multiplier = 3,
  symbol: 'XAUUSD' | 'BTCUSD' = 'XAUUSD'
): SupertrendReport {
  const lastClose = candles[candles.length - 1]?.close ?? 0;
  if (candles.length < period + 2) {
    return {
      direction: 'BULLISH',
      value: roundPrice(lastClose, symbol),
      upperBand: roundPrice(lastClose, symbol),
      lowerBand: roundPrice(lastClose, symbol),
      period,
      multiplier,
      flippedRecently: false,
      distancePct: 0,
    };
  }

  const trs: number[] = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prevClose = candles[i - 1].close;
    trs.push(
      Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prevClose),
        Math.abs(curr.low - prevClose)
      )
    );
  }

  const atrSeries: number[] = new Array(candles.length).fill(0);
  let runningAtr = trs.slice(0, period).reduce((s, v) => s + v, 0) / period;
  atrSeries[period - 1] = runningAtr;
  for (let i = period; i < candles.length; i++) {
    runningAtr = (runningAtr * (period - 1) + trs[i]) / period;
    atrSeries[i] = runningAtr;
  }

  const finalUpper: number[] = new Array(candles.length).fill(0);
  const finalLower: number[] = new Array(candles.length).fill(0);
  const dirSeries: Array<'BULLISH' | 'BEARISH'> = new Array(candles.length).fill('BULLISH');

  const startIdx = period - 1;
  const startHl2 = (candles[startIdx].high + candles[startIdx].low) / 2;
  finalUpper[startIdx] = startHl2 + multiplier * atrSeries[startIdx];
  finalLower[startIdx] = startHl2 - multiplier * atrSeries[startIdx];
  dirSeries[startIdx] = candles[startIdx].close >= startHl2 ? 'BULLISH' : 'BEARISH';

  for (let i = startIdx + 1; i < candles.length; i++) {
    const hl2 = (candles[i].high + candles[i].low) / 2;
    const basicUpper = hl2 + multiplier * atrSeries[i];
    const basicLower = hl2 - multiplier * atrSeries[i];
    const prevClose = candles[i - 1].close;

    finalUpper[i] =
      basicUpper < finalUpper[i - 1] || prevClose > finalUpper[i - 1]
        ? basicUpper
        : finalUpper[i - 1];

    finalLower[i] =
      basicLower > finalLower[i - 1] || prevClose < finalLower[i - 1]
        ? basicLower
        : finalLower[i - 1];

    const prevDir = dirSeries[i - 1];
    if (prevDir === 'BEARISH' && candles[i].close > finalUpper[i - 1]) {
      dirSeries[i] = 'BULLISH';
    } else if (prevDir === 'BULLISH' && candles[i].close < finalLower[i - 1]) {
      dirSeries[i] = 'BEARISH';
    } else {
      dirSeries[i] = prevDir;
    }
  }

  const lastIdx = candles.length - 1;
  const direction = dirSeries[lastIdx];
  const value = direction === 'BULLISH' ? finalLower[lastIdx] : finalUpper[lastIdx];
  const distancePct = value > 0 ? ((lastClose - value) / value) * 100 : 0;

  let flippedRecently = false;
  for (let i = Math.max(startIdx + 1, lastIdx - 2); i <= lastIdx; i++) {
    if (dirSeries[i] !== dirSeries[i - 1]) {
      flippedRecently = true;
      break;
    }
  }

  return {
    direction,
    value: roundPrice(value, symbol),
    upperBand: roundPrice(finalUpper[lastIdx], symbol),
    lowerBand: roundPrice(finalLower[lastIdx], symbol),
    period,
    multiplier,
    flippedRecently,
    distancePct: Number(distancePct.toFixed(3)),
  };
}

export function calcVWAP(
  candles: Candle[],
  symbol: 'XAUUSD' | 'BTCUSD' = 'XAUUSD'
): VWAPReport {
  if (candles.length === 0) {
    return {
      value: 0,
      upperBand1: 0,
      lowerBand1: 0,
      position: 'AT_VWAP',
      deviationPct: 0,
      barsInSession: 0,
      anchorType: 'ROLLING',
    };
  }

  const lastCandle = candles[candles.length - 1];
  const lastDay = new Date(lastCandle.time).toISOString().slice(0, 10);
  const sameDayBars = candles.filter(
    (c) => new Date(c.time).toISOString().slice(0, 10) === lastDay
  );

  // Use true UTC session anchor when at least 4 intraday bars exist; otherwise rolling 24-bar VWAP
  const useSession = sameDayBars.length >= 4;
  const windowBars = useSession ? sameDayBars : candles.slice(-Math.min(24, candles.length));
  const anchorType: VWAPReport['anchorType'] = useSession ? 'SESSION_UTC' : 'ROLLING';

  let cumTPV = 0;
  let cumVol = 0;
  const typicals: Array<{ tp: number; vol: number }> = [];

  for (const bar of windowBars) {
    const tp = (bar.high + bar.low + bar.close) / 3;
    const vol = bar.volume > 0 ? bar.volume : 1;
    cumTPV += tp * vol;
    cumVol += vol;
    typicals.push({ tp, vol });
  }

  const vwap = cumVol > 0 ? cumTPV / cumVol : lastCandle.close;
  let varianceSum = 0;
  for (const item of typicals) {
    const diff = item.tp - vwap;
    varianceSum += item.vol * diff * diff;
  }
  const stdDev = cumVol > 0 ? Math.sqrt(varianceSum / cumVol) : 0;

  const deviationPct = vwap > 0 ? ((lastCandle.close - vwap) / vwap) * 100 : 0;
  const position: VWAPReport['position'] =
    deviationPct > 0.04 ? 'ABOVE' : deviationPct < -0.04 ? 'BELOW' : 'AT_VWAP';

  return {
    value: roundPrice(vwap, symbol),
    upperBand1: roundPrice(vwap + stdDev, symbol),
    lowerBand1: roundPrice(vwap - stdDev, symbol),
    position,
    deviationPct: Number(deviationPct.toFixed(3)),
    barsInSession: windowBars.length,
    anchorType,
  };
}

interface Pivot {
  index: number;
  price: number;
  time: number;
  kind: 'HIGH' | 'LOW';
}

function findPivots(candles: Candle[], lookback = 3): Pivot[] {
  const pivots: Pivot[] = [];
  if (candles.length < lookback * 2 + 1) return pivots;

  for (let i = lookback; i < candles.length - lookback; i++) {
    const curr = candles[i];
    let isHigh = true;
    let isLow = true;

    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= curr.high) isHigh = false;
      if (candles[j].low <= curr.low) isLow = false;
    }

    if (isHigh) {
      pivots.push({ index: i, price: curr.high, time: curr.time, kind: 'HIGH' });
    }
    if (isLow) {
      pivots.push({ index: i, price: curr.low, time: curr.time, kind: 'LOW' });
    }
  }
  return pivots;
}

function clusterLevels(prices: number[], tolerancePct = 0.0025): number[] {
  if (prices.length === 0) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  const clusters: number[][] = [];

  for (const p of sorted) {
    const last = clusters[clusters.length - 1];
    if (!last) {
      clusters.push([p]);
      continue;
    }
    const avg = last.reduce((s, v) => s + v, 0) / last.length;
    if (Math.abs(p - avg) / avg <= tolerancePct) {
      last.push(p);
    } else {
      clusters.push([p]);
    }
  }

  return clusters
    .sort((a, b) => b.length - a.length)
    .map((group) => group.reduce((s, v) => s + v, 0) / group.length);
}

export function analyzeMarketStructure(candles: Candle[]): {
  events: StructureEvent[];
  trend: 'UPTREND' | 'DOWNTREND' | 'RANGING';
  supports: number[];
  resistances: number[];
  structureScore: number;
} {
  const lastPrice = candles[candles.length - 1]?.close ?? 0;
  const pivots = findPivots(candles, 3);
  const highs = pivots.filter((p) => p.kind === 'HIGH');
  const lows = pivots.filter((p) => p.kind === 'LOW');

  const events: StructureEvent[] = [];

  for (let i = 1; i < highs.length; i++) {
    const prev = highs[i - 1];
    const curr = highs[i];
    if (curr.price > prev.price) {
      events.push({
        type: 'HH',
        direction: 'BULLISH',
        price: curr.price,
        time: curr.time,
        label: 'Higher High',
      });
    } else {
      events.push({
        type: 'LH',
        direction: 'BEARISH',
        price: curr.price,
        time: curr.time,
        label: 'Lower High',
      });
    }
  }

  for (let i = 1; i < lows.length; i++) {
    const prev = lows[i - 1];
    const curr = lows[i];
    if (curr.price > prev.price) {
      events.push({
        type: 'HL',
        direction: 'BULLISH',
        price: curr.price,
        time: curr.time,
        label: 'Higher Low',
      });
    } else {
      events.push({
        type: 'LL',
        direction: 'BEARISH',
        price: curr.price,
        time: curr.time,
        label: 'Lower Low',
      });
    }
  }

  events.sort((a, b) => a.time - b.time);

  // Detect BOS / CHoCH relative to most recent prior swing high/low
  const lastHigh = highs[highs.length - 1];
  const lastLow = lows[lows.length - 1];
  const prevHigh = highs[highs.length - 2];
  const prevLow = lows[lows.length - 2];

  const recentHighsBearish =
    prevHigh && lastHigh && lastHigh.price < prevHigh.price;
  const recentLowsBullish =
    prevLow && lastLow && lastLow.price > prevLow.price;

  let trend: 'UPTREND' | 'DOWNTREND' | 'RANGING' = 'RANGING';
  if (lastHigh && prevHigh && lastLow && prevLow) {
    if (lastHigh.price > prevHigh.price && lastLow.price > prevLow.price) {
      trend = 'UPTREND';
    } else if (lastHigh.price < prevHigh.price && lastLow.price < prevLow.price) {
      trend = 'DOWNTREND';
    }
  }

  const lastCandle = candles[candles.length - 1];
  if (lastCandle && lastHigh && lastCandle.close > lastHigh.price) {
    const isChoch = trend === 'DOWNTREND' || recentHighsBearish;
    events.push({
      type: isChoch ? 'CHoCH' : 'BOS',
      direction: 'BULLISH',
      price: lastHigh.price,
      time: lastCandle.time,
      label: isChoch
        ? 'Bullish Change of Character'
        : 'Bullish Break of Structure',
    });
  } else if (lastCandle && lastLow && lastCandle.close < lastLow.price) {
    const isChoch = trend === 'UPTREND' || recentLowsBullish;
    events.push({
      type: isChoch ? 'CHoCH' : 'BOS',
      direction: 'BEARISH',
      price: lastLow.price,
      time: lastCandle.time,
      label: isChoch
        ? 'Bearish Change of Character'
        : 'Bearish Break of Structure',
    });
  }

  const allSupports = clusterLevels(
    lows.map((p) => p.price).filter((p) => p <= lastPrice * 1.003),
    0.0025
  )
    .sort((a, b) => b - a)
    .slice(0, 3);

  const allResistances = clusterLevels(
    highs.map((p) => p.price).filter((p) => p >= lastPrice * 0.997),
    0.0025
  )
    .sort((a, b) => a - b)
    .slice(0, 3);

  let structureScore = 0;
  if (trend === 'UPTREND') structureScore += 20;
  if (trend === 'DOWNTREND') structureScore -= 20;

  const recentEvents = events.slice(-4);
  for (const ev of recentEvents) {
    const weight = ev.type === 'CHoCH' ? 14 : ev.type === 'BOS' ? 12 : 6;
    structureScore += ev.direction === 'BULLISH' ? weight : -weight;
  }

  return {
    events: events.slice(-8).reverse(),
    trend,
    supports: allSupports,
    resistances: allResistances,
    structureScore: clamp(structureScore, -40, 40),
  };
}

export function runTechnicalConfirmation(
  candles: Candle[],
  symbol: 'XAUUSD' | 'BTCUSD'
): TechnicalReport {
  if (candles.length < 30) {
    const last = candles[candles.length - 1]?.close ?? 0;
    return {
      rsi14: 50,
      macd: { macd: 0, signal: 0, histogram: 0 },
      ema: { ema20: last, ema50: last, ema100: last, ema200: last },
      emaAlignment: 'MIXED',
      atr14: 0,
      atrPct: 0,
      supertrend: calcSupertrend(candles, 10, 3, symbol),
      vwap: calcVWAP(candles, symbol),
      trend: 'RANGING',
      structureEvents: [],
      supports: [],
      resistances: [],
      score: 0,
      confidence: 20,
      summary: ['Insufficient candle history for full technical confirmation.'],
    };
  }

  const closes = candles.map((c) => c.close);
  const lastPrice = closes[closes.length - 1];
  const rsi14 = calcRSI(closes, 14);
  const macd = calcMACD(closes, 12, 26, 9);
  const ema20 = calcEMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const ema100 = calcEMA(closes, 100);
  const ema200 = calcEMA(closes, Math.min(200, closes.length));
  const atr14 = calcATR(candles, 14);
  const atrPct = lastPrice > 0 ? (atr14 / lastPrice) * 100 : 0;
  const supertrend = calcSupertrend(candles, 10, 3, symbol);
  const vwap = calcVWAP(candles, symbol);

  let emaAlignment: 'BULLISH' | 'BEARISH' | 'MIXED' = 'MIXED';
  let emaScore = 0;

  if (ema20 > ema50 && ema50 > ema100 && ema100 > ema200) {
    emaAlignment = 'BULLISH';
    emaScore += 22;
  } else if (ema20 < ema50 && ema50 < ema100 && ema100 < ema200) {
    emaAlignment = 'BEARISH';
    emaScore -= 22;
  } else {
    if (lastPrice > ema20) emaScore += 5;
    else emaScore -= 5;
    if (ema20 > ema50) emaScore += 6;
    else emaScore -= 6;
    if (ema50 > ema100) emaScore += 5;
    else emaScore -= 5;
  }

  let rsiScore = 0;
  if (rsi14 >= 55 && rsi14 <= 70) rsiScore = 13;
  else if (rsi14 > 70) rsiScore = -7;
  else if (rsi14 >= 45 && rsi14 < 55) rsiScore = (rsi14 - 50) * 1.2;
  else if (rsi14 >= 30 && rsi14 < 45) rsiScore = -13;
  else if (rsi14 < 30) rsiScore = 7;

  let macdScore = 0;
  const histNormalized = atr14 > 0 ? clamp(macd.histogram / (atr14 * 0.25), -1, 1) : 0;
  macdScore += histNormalized * 12;
  if (macd.macd > macd.signal) macdScore += 5;
  else macdScore -= 5;

  // Supertrend (10,3) trend-following confirmation
  const supertrendScore =
    supertrend.direction === 'BULLISH'
      ? 16 + (supertrend.flippedRecently ? 4 : 0)
      : -16 - (supertrend.flippedRecently ? 4 : 0);

  // VWAP institutional fair-value bias (tempered if severely overextended)
  const stretchLimit = symbol === 'XAUUSD' ? 1.5 : 4.0;
  let vwapScore = 0;
  if (vwap.position === 'ABOVE') {
    vwapScore = Math.abs(vwap.deviationPct) > stretchLimit ? 6 : 12;
  } else if (vwap.position === 'BELOW') {
    vwapScore = Math.abs(vwap.deviationPct) > stretchLimit ? -6 : -12;
  }

  const structure = analyzeMarketStructure(candles);
  const totalScore = Math.round(
    clamp(
      emaScore + rsiScore + macdScore + structure.structureScore * 0.78 + supertrendScore + vwapScore,
      -100,
      100
    )
  );

  // Measure agreement across all 6 strategy pillars for confidence
  const signs = [
    emaScore,
    rsiScore,
    macdScore,
    structure.structureScore,
    supertrendScore,
    vwapScore,
  ].map((v) => (v > 3 ? 1 : v < -3 ? -1 : 0));
  const nonZero = signs.filter((s) => s !== 0);
  const majority =
    nonZero.length > 0
      ? Math.max(
          nonZero.filter((s) => s > 0).length,
          nonZero.filter((s) => s < 0).length
        ) / nonZero.length
      : 0.5;
  const confidence = Math.round(clamp(38 + majority * 46 + Math.abs(totalScore) * 0.14, 25, 96));

  const summary: string[] = [
    `EMA stack (20/50/100/200) is ${emaAlignment.toLowerCase()} relative to spot ${roundPrice(lastPrice, symbol).toLocaleString()}.`,
    `Supertrend (10,3) is ${supertrend.direction.toLowerCase()} at ${supertrend.value.toLocaleString()}${supertrend.flippedRecently ? ' (recent flip)' : ''}; price is ${vwap.position.replace('_', ' ').toLowerCase()} VWAP ${vwap.value.toLocaleString()} (${vwap.deviationPct >= 0 ? '+' : ''}${vwap.deviationPct.toFixed(2)}%).`,
    `RSI(14) at ${rsi14.toFixed(1)} and MACD histogram ${macd.histogram >= 0 ? 'positive' : 'negative'} (${macd.histogram.toFixed(symbol === 'XAUUSD' ? 2 : 1)}).`,
    `Market structure shows ${structure.trend.toLowerCase()}${structure.events[0] ? ` with latest ${structure.events[0].type} (${structure.events[0].label}).` : '.'}`,
  ];

  return {
    rsi14: Number(rsi14.toFixed(2)),
    macd: {
      macd: Number(macd.macd.toFixed(symbol === 'XAUUSD' ? 3 : 2)),
      signal: Number(macd.signal.toFixed(symbol === 'XAUUSD' ? 3 : 2)),
      histogram: Number(macd.histogram.toFixed(symbol === 'XAUUSD' ? 3 : 2)),
    },
    ema: {
      ema20: roundPrice(ema20, symbol),
      ema50: roundPrice(ema50, symbol),
      ema100: roundPrice(ema100, symbol),
      ema200: roundPrice(ema200, symbol),
    },
    emaAlignment,
    atr14: Number(atr14.toFixed(symbol === 'XAUUSD' ? 2 : 1)),
    atrPct: Number(atrPct.toFixed(3)),
    supertrend,
    vwap,
    trend: structure.trend,
    structureEvents: structure.events,
    supports: structure.supports.map((s) => roundPrice(s, symbol)),
    resistances: structure.resistances.map((r) => roundPrice(r, symbol)),
    score: totalScore,
    confidence,
    summary,
  };
}
