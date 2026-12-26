import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calcATR,
  calcEMA,
  calcMACD,
  calcRSI,
  calcSupertrend,
  calcVWAP,
  runTechnicalConfirmation,
} from '../src/lib/indicators.ts';
import { calculateRiskReward } from '../src/lib/risk.ts';
import { mergeModuleScores } from '../src/lib/engine.ts';
import { evaluateSignalOutcome, computePerformanceStats } from '../src/lib/tracking.ts';
import type { Candle, FootprintReport, HeatmapReport, NewsReport, StoredSignal } from '../src/lib/types.ts';

function makeTrendingCandles(count: number, start = 2500, step = 2): Candle[] {
  const baseTime = Date.UTC(2026, 0, 1);
  return Array.from({ length: count }, (_, i) => {
    const close = start + i * step + Math.sin(i * 0.5) * 3;
    const open = close - step * 0.6;
    return {
      time: baseTime + i * 3600 * 1000,
      open,
      high: Math.max(open, close) + 2.5,
      low: Math.min(open, close) - 2.0,
      close,
      volume: 100 + (i % 15) * 10,
    };
  });
}

test('indicators compute expected EMA, RSI, MACD, ATR, Supertrend, and VWAP values', () => {
  const candles = makeTrendingCandles(220, 2400, 1.5);
  const closes = candles.map((c) => c.close);

  const ema20 = calcEMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const ema200 = calcEMA(closes, 200);
  assert.ok(ema20 > ema50 && ema50 > ema200, 'EMA stack should be bullish in uptrend');

  const rsi = calcRSI(closes, 14);
  assert.ok(rsi > 50 && rsi <= 100, `Expected bullish RSI > 50, got ${rsi}`);

  const macd = calcMACD(closes);
  assert.ok(Number.isFinite(macd.macd) && Number.isFinite(macd.signal));

  const atr = calcATR(candles, 14);
  assert.ok(atr > 0, 'ATR should be positive');

  const st = calcSupertrend(candles, 10, 3, 'XAUUSD');
  assert.equal(st.direction, 'BULLISH', 'Supertrend should be bullish in strong uptrend');
  assert.ok(st.value > 0 && st.value < closes[closes.length - 1], 'Bullish Supertrend line must sit below spot');

  const vwap = calcVWAP(candles, 'XAUUSD');
  assert.ok(vwap.value > 0 && vwap.upperBand1 >= vwap.value && vwap.lowerBand1 <= vwap.value);
  assert.equal(vwap.position, 'ABOVE', 'Price should trade above VWAP in steady uptrend');

  const tech = runTechnicalConfirmation(candles, 'XAUUSD');
  assert.ok(tech.score > 0, `Expected positive technical score, got ${tech.score}`);
  assert.equal(tech.emaAlignment, 'BULLISH');
  assert.equal(tech.supertrend.direction, 'BULLISH');
  assert.equal(tech.vwap.position, 'ABOVE');
});

test('risk-reward calculator computes accurate XAUUSD lots, BTC units, and rule warnings', () => {
  const gold = calculateRiskReward({
    symbol: 'XAUUSD',
    balance: 10000,
    riskPct: 1,
    entry: 2650,
    stopLoss: 2640,
    takeProfit: 2670,
    minRR: 1.5,
  });
  assert.equal(gold.direction, 'LONG');
  assert.equal(gold.riskAmount, 100);
  assert.equal(gold.rewardAmount, 200);
  assert.equal(gold.rrRatio, 2);
  assert.equal(gold.positionSizeUnits, 10); // 10 oz
  assert.equal(gold.lotSize, 0.1); // 0.1 standard lots (100 oz)
  assert.equal(gold.allowed, true);

  const badRR = calculateRiskReward({
    symbol: 'BTCUSD',
    balance: 5000,
    riskPct: 3, // exceeds default 2% max
    entry: 90000,
    stopLoss: 89000,
    takeProfit: 90800, // 0.8 R:R < 1.5
    maxRiskPct: 2,
    minRR: 1.5,
  });
  assert.equal(badRR.allowed, false);
  assert.ok(badRR.warnings.length >= 2);
});

test('signal engine merges module scores with normalized weights into BUY/SELL/NO_TRADE', () => {
  const candles = makeTrendingCandles(140, 90000, 120);
  const tech = runTechnicalConfirmation(candles, 'BTCUSD');

  const heatmap: HeatmapReport = {
    symbol: 'BTCUSD',
    source: 'Test',
    isProxy: false,
    rows: [],
    imbalancePct: 20,
    strongestBidWall: 95000,
    strongestAskWall: 99000,
    volatilityBySession: [],
    score: 40,
    confidence: 70,
    summary: 'Bid heavy',
  };

  const footprint: FootprintReport = {
    symbol: 'BTCUSD',
    source: 'Test',
    isProxy: false,
    levels: [],
    totalBidVolume: 100,
    totalAskVolume: 160,
    sessionDelta: 60,
    cumulativeDeltaSeries: [],
    buyImbalanceCount: 3,
    sellImbalanceCount: 0,
    score: 50,
    confidence: 75,
    summary: 'Buy delta dominant',
  };

  const news: NewsReport = {
    items: [],
    score: 25,
    confidence: 65,
    highImpactActive: false,
    noTradeWindow: false,
    sourceStatus: 'LIVE',
    lastUpdated: Date.now(),
    summary: 'Constructive flow',
  };

  const merged = mergeModuleScores({
    technical: tech,
    heatmap,
    footprint,
    news,
    weights: { technical: 0.4, heatmap: 0.2, footprint: 0.2, news: 0.2, llm: 0 },
  });
  assert.equal(merged.direction, 'BUY');
  assert.ok(merged.combinedScore > 18);
});

test('outcome evaluator marks TP1/SL hits and computes real performance stats', () => {
  const baseSignal: StoredSignal = {
    id: 'sig-1',
    createdAt: Date.UTC(2026, 2, 1),
    expiresAt: Date.UTC(2026, 2, 2),
    symbol: 'XAUUSD',
    timeframe: 'H1',
    direction: 'BUY',
    confidence: 74,
    combinedScore: 42,
    dataSource: 'Test',
    isProxy: false,
    spotPrice: 2650,
    tradePlan: {
      entryType: 'MARKET',
      entryPrice: 2650,
      entryZoneLow: 2648,
      entryZoneHigh: 2652,
      stopLoss: 2640,
      invalidationPrice: 2638,
      tp1: 2665,
      tp2: 2674,
      tp3: 2685,
      rrTp1: 1.5,
      rrTp2: 2.4,
      rrTp3: 3.5,
      atrRiskMultiple: 1.5,
      passesMinRR: true,
      minRRRequired: 1.5,
    },
    modules: [],
    reasons: [],
    warnings: [],
    outcome: 'OPEN',
  };

  const tpHit = evaluateSignalOutcome(baseSignal, 2666, Date.UTC(2026, 2, 1, 5));
  assert.equal(tpHit.outcome, 'TP1_HIT');
  assert.equal(tpHit.realizedRR, 1.5);

  const slHit = evaluateSignalOutcome(baseSignal, 2639, Date.UTC(2026, 2, 1, 5));
  assert.equal(slHit.outcome, 'SL_HIT');
  assert.equal(slHit.realizedRR, -1);

  const stats = computePerformanceStats([
    { ...baseSignal, outcome: 'TP1_HIT', realizedRR: 1.5, closedAt: Date.UTC(2026, 2, 1, 5) },
    { ...baseSignal, id: 'sig-2', outcome: 'SL_HIT', realizedRR: -1, closedAt: Date.UTC(2026, 2, 1, 8) },
  ]);
  assert.equal(stats.winRatePct, 50);
  assert.equal(stats.profitFactor, 1.5);
  assert.equal(stats.netR, 0.5);
  assert.equal(stats.maxDrawdownR, 1);
});

test('5-rule institutional system computes OP, 10-MA candle colors, MLP, KSI flow, and Diamond lines', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const candles = makeTrendingCandles(120, 3500, 2.2);
  const spot = candles[candles.length - 1].close;
  const report = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25);

  assert.equal(report.rules.length, 5);
  assert.equal(report.ccry.color, 'YELLOW');
  assert.equal(report.op.position, 'ABOVE');
  assert.equal(report.mlp.position, 'ABOVE');
  assert.equal(report.ksi.bias, 'GREEN');
  assert.equal(report.verdict, 'BUY_BIG');
  assert.ok(report.bars.length > 20);
  assert.ok(report.diamond.activeLine > 0);
  assert.equal(report.diamond.filters?.length, 6);
  assert.ok((report.diamond.invalidation ?? 0) > 0);
});

test('diamond anti-fakeout guard blocks repainting on last 2 bars and flags bull-trap liquidity sweeps', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const candles = makeTrendingCandles(60, 3580, 0.8);
  const lastIdx = candles.length - 1;
  const priorHigh = Math.max(...candles.slice(-48, -2).map((c) => c.high));

  // Inject a classic bull-trap wick sweep above prior resistance that closes back below
  candles[lastIdx] = {
    ...candles[lastIdx],
    open: priorHigh - 1.5,
    high: priorHigh + 8.0,
    low: priorHigh - 4.0,
    close: priorHigh - 2.0,
    volume: 400,
  };

  const report = buildFiveRuleSystem(candles, 'XAUUSD', candles[lastIdx].close, 5);
  assert.equal(report.bars[report.bars.length - 1].diamondMarker, null, 'Forming candle must never repaint Diamond');
  assert.equal(report.bars[report.bars.length - 2].diamondMarker, null, 'Unconfirmed right-side candle must never repaint Diamond');
  assert.ok(report.diamond.trapWarning?.toLowerCase().includes('bull-trap'), `Expected bull-trap warning, got ${report.diamond.trapWarning}`);
  assert.equal(report.verdict, 'WAIT', 'Bull-trap liquidity sweep must suppress BUY_BIG');
});

test('deep 5-rule gates enforce HTF alignment, session liquidity, news blackout, and emit Diamond audit + tradeMap', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const candles = makeTrendingCandles(160, 3500, 2.2);
  const spot = candles[candles.length - 1].close;

  const clearReport = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: 20,
    highImpactActive: false,
    noTradeWindow: false,
  });
  assert.equal(clearReport.htfGate?.targetTf, 'H1');
  assert.equal(clearReport.htfGate?.alignment, 'ALIGNED');
  assert.ok(clearReport.sessionGate?.label.length);
  assert.equal(clearReport.newsGate?.status, 'CLEAR');
  assert.equal(clearReport.diamondAudit?.forwardBars, 5);
  assert.ok((clearReport.tradeMap?.rrToTp2 ?? 0) >= 1.8);

  const blackoutReport = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: -10,
    highImpactActive: true,
    noTradeWindow: true,
    noTradeReason: 'FOMC rate decision blackout window',
  });
  assert.equal(blackoutReport.newsGate?.status, 'BLACKOUT');
  assert.equal(blackoutReport.verdict, 'WAIT', 'News blackout must suppress BUY_BIG');
});

test('M5 anti-fakeout shield blocks repainting on last 3 bars and triggers NOISE_LOCKOUT on OP whipsaw or spike', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const baseTime = Date.UTC(2026, 5, 1, 12, 0);

  // 1) Clean M5 trend: last 3 bars must never carry a Diamond marker (7-bar closed fractal)
  const cleanM5: Candle[] = Array.from({ length: 120 }, (_, i) => {
    const close = 3600 + i * 0.45 + Math.sin(i * 0.45) * 0.8;
    const open = close - 0.35;
    return {
      time: baseTime + i * 5 * 60 * 1000,
      open,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.4,
      close,
      volume: 120 + (i % 8) * 10,
    };
  });
  const cleanReport = buildFiveRuleSystem(cleanM5, 'XAUUSD', cleanM5[cleanM5.length - 1].close, 20, 'M5');
  assert.equal(cleanReport.m5Guard?.active, true);
  assert.equal(cleanReport.m5Guard?.checks.length, 7);
  assert.equal(cleanReport.bars[cleanReport.bars.length - 1].diamondMarker, null, 'M5 bar 0 must never repaint');
  assert.equal(cleanReport.bars[cleanReport.bars.length - 2].diamondMarker, null, 'M5 bar -1 must never repaint');
  assert.equal(cleanReport.bars[cleanReport.bars.length - 3].diamondMarker, null, 'M5 bar -2 must never repaint');

  // 2) Choppy OP whipsaw on M5 (>= 4 crosses in last 20 bars) must trigger NOISE_LOCKOUT & WAIT
  const choppyM5: Candle[] = Array.from({ length: 90 }, (_, i) => {
    const swing = i >= 65 ? (i % 2 === 0 ? 3.5 : -3.5) : i * 0.05;
    const close = 3620 + swing;
    const open = 3620 - swing * 0.5;
    return {
      time: baseTime + i * 5 * 60 * 1000,
      open,
      high: Math.max(open, close) + 1.2,
      low: Math.min(open, close) - 1.2,
      close,
      volume: 110,
    };
  });
  const choppyReport = buildFiveRuleSystem(choppyM5, 'XAUUSD', choppyM5[choppyM5.length - 1].close, 15, 'M5');
  assert.ok((choppyReport.m5Guard?.opCrossings20 ?? 0) >= 4, `Expected >=4 OP crosses, got ${choppyReport.m5Guard?.opCrossings20}`);
  assert.equal(choppyReport.m5Guard?.status, 'NOISE_LOCKOUT');
  assert.equal(choppyReport.verdict, 'WAIT');

  // 3) Parabolic spike exhaustion (>= 2.2x ATR) on M5 must trigger spikeDetected & NOISE_LOCKOUT
  const spikeM5 = cleanM5.map((c) => ({ ...c }));
  const lastIdx = spikeM5.length - 1;
  spikeM5[lastIdx] = {
    ...spikeM5[lastIdx],
    open: spikeM5[lastIdx].open,
    high: spikeM5[lastIdx].open + 16,
    low: spikeM5[lastIdx].open - 2,
    close: spikeM5[lastIdx].open + 14,
    volume: 420,
  };
  const spikeReport = buildFiveRuleSystem(spikeM5, 'XAUUSD', spikeM5[lastIdx].close, 25, 'M5');
  assert.equal(spikeReport.m5Guard?.spikeDetected, true);
  assert.equal(spikeReport.m5Guard?.status, 'NOISE_LOCKOUT');
  assert.equal(spikeReport.verdict, 'WAIT');
});

test('zone lock verifies before emitting, stays strictly immutable inside range & on wick pokes, and revises ONLY on closed-candle breakout', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const { resolveZoneLock } = await import('../src/lib/zone-lock.ts');
  const candles = makeTrendingCandles(160, 3500, 2.2);
  // Ensure the final two bars close cleanly upward without a sine-wave pullback trap
  const prevTop = Math.max(...candles.slice(-48, -2).map((c) => c.high));
  const tLast = candles[candles.length - 1].time;
  candles[candles.length - 2] = {
    time: tLast - 3600 * 1000,
    open: prevTop - 1.5,
    high: prevTop + 2.5,
    low: prevTop - 2.0,
    close: prevTop + 2.0,
    volume: 180,
  };
  candles[candles.length - 1] = {
    time: tLast,
    open: prevTop + 2.0,
    high: prevTop + 6.0,
    low: prevTop + 1.5,
    close: prevTop + 5.5,
    volume: 210,
  };
  const spot = candles[candles.length - 1].close;

  // 1) Refuses to emit a zone when news blackout blocks pre-emission gate
  const blockedReport = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: -10,
    highImpactActive: true,
    noTradeWindow: true,
    noTradeReason: 'CPI blackout',
  });
  const blockedRes = resolveZoneLock({
    symbol: 'XAUUSD',
    timeframe: 'M15',
    candles,
    spotPrice: spot,
    report: blockedReport,
    previous: { activeZone: null, revisionCount: 0, history: [] },
    nowMs: 1_700_000_000_000,
  });
  assert.equal(blockedRes.state.status, 'ANALYZING');
  assert.equal(blockedRes.state.activeZone, null);

  // 2) Emits & locks Rev #1 once ALL 6 pre-emission checks pass
  const cleanReport = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: 20,
    highImpactActive: false,
    noTradeWindow: false,
  });
  const lock1 = resolveZoneLock({
    symbol: 'XAUUSD',
    timeframe: 'M15',
    candles,
    spotPrice: spot,
    report: cleanReport,
    previous: { activeZone: null, revisionCount: 0, history: [] },
    nowMs: 1_700_000_100_000,
  });
  assert.equal(lock1.state.status, 'LOCKED');
  assert.equal(lock1.state.activeZone?.revision, 1);
  const rev1 = lock1.state.activeZone!;

  // 3) Wick poke above breakoutUp that CLOSES back inside must NOT unlock or alter Rev #1
  const lastTime = candles[candles.length - 1].time;
  const withWickPoke: Candle[] = [
    ...candles.slice(0, -1),
    {
      time: lastTime,
      open: rev1.pivot,
      high: rev1.breakoutUp + 12,
      low: rev1.zoneLow + 0.5,
      close: rev1.zoneHigh - 0.5, // closes INSIDE zone!
      volume: 200,
    },
    {
      time: lastTime + 15 * 60 * 1000,
      open: rev1.zoneHigh - 0.5,
      high: rev1.zoneHigh,
      low: rev1.zoneLow,
      close: rev1.pivot,
      volume: 100,
    },
  ];
  const heldRes = resolveZoneLock({
    symbol: 'XAUUSD',
    timeframe: 'M15',
    candles: withWickPoke,
    spotPrice: rev1.pivot,
    report: cleanReport,
    previous: lock1.nextRecord,
    nowMs: 1_700_000_200_000,
  });
  assert.equal(heldRes.state.status, 'LOCKED');
  assert.equal(heldRes.state.lastEvent, 'HELD_IMMUTABLE');
  assert.equal(heldRes.state.activeZone?.revision, 1);
  assert.equal(heldRes.state.activeZone?.zoneLow, rev1.zoneLow);
  assert.equal(heldRes.state.activeZone?.zoneHigh, rev1.zoneHigh);
  assert.equal(heldRes.state.activeZone?.breakoutUp, rev1.breakoutUp);
  assert.equal(heldRes.state.activeZone?.breakoutDown, rev1.breakoutDown);

  // 4) Real CLOSED candle closing strictly ABOVE breakoutUp MUST unlock, archive Rev #1, and revise!
  const withBreakout: Candle[] = [
    ...candles.slice(0, -1),
    {
      time: lastTime + 15 * 60 * 1000,
      open: rev1.zoneHigh,
      high: rev1.breakoutUp + 18,
      low: rev1.zoneHigh - 1,
      close: rev1.breakoutUp + 10, // real CLOSED breakout!
      volume: 350,
    },
    {
      time: lastTime + 30 * 60 * 1000,
      open: rev1.breakoutUp + 10,
      high: rev1.breakoutUp + 15,
      low: rev1.breakoutUp + 6,
      close: rev1.breakoutUp + 12,
      volume: 200,
    },
  ];
  const brokenRes = resolveZoneLock({
    symbol: 'XAUUSD',
    timeframe: 'M15',
    candles: withBreakout,
    spotPrice: rev1.breakoutUp + 12,
    report: cleanReport,
    previous: heldRes.nextRecord,
    nowMs: 1_700_000_300_000,
  });
  assert.equal(brokenRes.state.history.length, 1);
  assert.equal(brokenRes.state.history[0].revision, 1);
  assert.equal(brokenRes.state.history[0].direction, 'UP');
  assert.ok(brokenRes.state.revisionCount >= 2 || brokenRes.state.status === 'BROKEN_RECONFIRMING');
  assert.ok(brokenRes.state.grade && ['A+', 'A', 'B', 'WAIT'].includes(brokenRes.state.grade));
  assert.ok(typeof brokenRes.state.convictionPct === 'number' && brokenRes.state.convictionPct >= 10 && brokenRes.state.convictionPct <= 98);
  assert.ok(brokenRes.state.demandZone && brokenRes.state.demandZone.high >= brokenRes.state.demandZone.low);
  assert.ok(brokenRes.state.supplyZone && brokenRes.state.supplyZone.high >= brokenRes.state.supplyZone.low);
  assert.ok((heldRes.state.barsHeld ?? 0) >= 0);
});

test('K Trend deep analyzer detects uptrend vs range chop, computes range exhaustion, magnet targets, and KTR respect matrix', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const upCandles = makeTrendingCandles(160, 3500, 2.2);
  const upReport = buildFiveRuleSystem(upCandles, 'XAUUSD', upCandles[upCandles.length - 1].close, 25, 'H1');
  const ktUp = upReport.kTrend!;
  assert.ok(ktUp, 'kTrend report should be populated');
  assert.ok(ktUp.regime === 'STRONG_UPTREND' || ktUp.regime === 'UPTREND', `Expected bullish K Trend, got ${ktUp.regime}`);
  assert.ok(ktUp.score > 20, `Expected positive K Trend score, got ${ktUp.score}`);
  assert.equal(ktUp.ma30Slope, 'RISING');
  assert.equal(ktUp.levelMatrix.length, 5);
  assert.ok(ktUp.nextUpLevel.price > ktUp.nextDownLevel.price);
  assert.ok(ktUp.dailyRangeUsedPct >= 0);

  const baseTime = Date.UTC(2026, 2, 1);
  const flatCandles: Candle[] = Array.from({ length: 120 }, (_, i) => {
    const close = 3600 + Math.sin(i * 0.9) * 1.2;
    const open = 3600 - Math.sin(i * 0.9) * 0.8;
    return {
      time: baseTime + i * 3600 * 1000,
      open,
      high: Math.max(open, close) + 1.0,
      low: Math.min(open, close) - 1.0,
      close,
      volume: 100,
    };
  });
  const flatReport = buildFiveRuleSystem(flatCandles, 'XAUUSD', flatCandles[flatCandles.length - 1].close, 0, 'H1');
  const ktFlat = flatReport.kTrend!;
  assert.equal(ktFlat.ma30Slope, 'FLAT');
  assert.equal(ktFlat.regime, 'RANGE_CHOP');
});

test('5-rule synergy engine builds 6-pair matrix, enforces 0x risk on news blackout, runs zero-lookahead backtest, and aligns M5 diamondAudit', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const trendCandles = makeTrendingCandles(160);
  const lastPrice = trendCandles[trendCandles.length - 1].close;

  const normalM15 = buildFiveRuleSystem(trendCandles, 'XAUUSD', lastPrice, 0.5, 'M15');
  assert.ok(normalM15.synergy, 'synergy report should be generated');
  assert.equal(normalM15.synergy.pairs.length, 6);
  assert.ok(normalM15.synergy.weightedScore >= 10 && normalM15.synergy.weightedScore <= 98);
  assert.equal(normalM15.synergy.backtest.buckets.length, 3);
  assert.ok(normalM15.synergy.backtest.totalSamples >= 0);
  assert.ok(normalM15.diamondAudit!.note.includes('5-bar'));

  const m5Report = buildFiveRuleSystem(trendCandles, 'XAUUSD', lastPrice, 0.5, 'M5');
  assert.ok(m5Report.diamondAudit!.note.includes('7-bar M5'));
  assert.ok(m5Report.rules.find((r) => r.key === 'diamond')!.description.includes('7-bar'));

  const blackoutReport = buildFiveRuleSystem(trendCandles, 'XAUUSD', lastPrice, 0.5, 'M15', {
    score: -50,
    highImpactActive: true,
    noTradeWindow: true,
    noTradeReason: 'FOMC Rate Decision blackout',
  });
  assert.equal(blackoutReport.synergy!.riskMultiplier, 0);
  assert.equal(blackoutReport.synergy!.riskLabel, 'STAND ASIDE (0.0×)');
  assert.equal(blackoutReport.synergy!.archetype, 'DEAD_CHOP');
});

test('12-tool signal counter sums cleanly, reacts to live spot overrides, and enforces WAIT on news blackout', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const { computeSignalToolTally } = await import('../src/lib/signal-counter.ts');

  const candles = makeTrendingCandles(160, 3500, 2.2);
  const spot = candles[candles.length - 1].close;
  const report = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: 20,
    highImpactActive: false,
    noTradeWindow: false,
  });

  const liveTally = computeSignalToolTally(report, spot);
  assert.equal(liveTally.total, 12);
  assert.equal(liveTally.buyCount + liveTally.sellCount + liveTally.waitCount, 12);
  assert.equal(liveTally.coreBuy + liveTally.coreSell + liveTally.coreWait, 5);
  assert.equal(liveTally.dominant, 'BUY');
  assert.ok(liveTally.buyCount >= 6, `Expected bullish tally >= 6 BUY, got ${liveTally.compactTag}`);

  // Dropping live spot below OP, MLP, and 30MA must flip those 3 dynamic tools to SELL instantaneously
  const lowSpot = Math.min(report.op.price, report.mlp.price, report.ccry.ma30) - 25;
  const droppedTally = computeSignalToolTally(report, lowSpot);
  assert.equal(droppedTally.tools.find((t) => t.id === 'op')?.vote, 'SELL');
  assert.equal(droppedTally.tools.find((t) => t.id === 'mlp')?.vote, 'SELL');
  assert.equal(droppedTally.tools.find((t) => t.id === 'ma30')?.vote, 'SELL');
  assert.equal(droppedTally.buyCount + droppedTally.sellCount + droppedTally.waitCount, 12);

  // News blackout must force dominant === WAIT
  const blackoutReport = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: -30,
    highImpactActive: true,
    noTradeWindow: true,
    noTradeReason: 'NFP release',
  });
  const blackoutTally = computeSignalToolTally(blackoutReport, spot);
  assert.equal(blackoutTally.total, 12);
  assert.equal(blackoutTally.dominant, 'WAIT');
  assert.equal(blackoutTally.tools.find((t) => t.id === 'macro')?.value, 'BLACKOUT');
});

test('chart entry signals never repaint rightmost forming candle, emit valid readiness checklist, and block entries on blackout', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const { buildChartEntrySignals } = await import('../src/lib/entry-signals.ts');

  const candles = makeTrendingCandles(160, 3500, 2.2);
  const prevTop = Math.max(...candles.slice(-48, -2).map((c) => c.high));
  const tLast = candles[candles.length - 1].time;
  candles[candles.length - 2] = {
    time: tLast - 3600 * 1000,
    open: prevTop - 1.5,
    high: prevTop + 2.5,
    low: prevTop - 2.0,
    close: prevTop + 2.0,
    volume: 180,
  };
  candles[candles.length - 1] = {
    time: tLast,
    open: prevTop + 2.0,
    high: prevTop + 6.0,
    low: prevTop + 1.5,
    close: prevTop + 5.5,
    volume: 210,
  };
  const spot = candles[candles.length - 1].close;
  const report = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: 20,
    highImpactActive: false,
    noTradeWindow: false,
  });

  const res = buildChartEntrySignals(report, 'XAUUSD', 'M15', spot);
  assert.equal(res.readiness.checklist.length, 5);
  assert.ok(res.readiness.scorePct >= 0 && res.readiness.scorePct <= 100);
  // Rightmost forming candle must never carry an entry/prep marker
  const lastIdx = report.bars.length - 1;
  assert.equal(
    res.markers.some((m) => m.barIndex === lastIdx),
    false,
    'Forming bar must never repaint Entry or Prep marker'
  );
  // Strong uptrend should produce bullish readiness (READY_BUY or TRIGGERED_BUY)
  assert.ok(
    res.readiness.stage === 'READY_BUY' || res.readiness.stage === 'TRIGGERED_BUY',
    `Expected bullish readiness stage, got ${res.readiness.stage}`
  );

  // News blackout must force NO_TRADE stage and cap readiness score
  const blackoutReport = buildFiveRuleSystem(candles, 'XAUUSD', spot, 25, 'M15', {
    score: -25,
    highImpactActive: true,
    noTradeWindow: true,
    noTradeReason: 'CPI release blackout',
  });
  const blockedRes = buildChartEntrySignals(blackoutReport, 'XAUUSD', 'M15', spot);
  assert.equal(blockedRes.readiness.stage, 'NO_TRADE');
  assert.ok(blockedRes.readiness.scorePct <= 28);
});

test('Diamond scanner extracts BULL Diamond & BEAR Yellow Diamond setups and filters accurately', async () => {
  const { buildFiveRuleSystem } = await import('../src/lib/five-rule-system.ts');
  const { extractDiamondSetup, filterDiamondSetups } = await import('../src/lib/diamond-scanner.ts');

  const upCandles = makeTrendingCandles(160, 3500, 2.2);
  const upReport = buildFiveRuleSystem(upCandles, 'XAUUSD', upCandles[upCandles.length - 1].close, 25, 'H1');
  const downCandles = makeTrendingCandles(160, 95000, -140);
  const downReport = buildFiveRuleSystem(downCandles, 'BTCUSD', downCandles[downCandles.length - 1].close, -25, 'M15');

  const itemA = extractDiamondSetup({
    report: upReport,
    symbol: 'XAUUSD',
    timeframe: 'H1',
    spotPrice: upCandles[upCandles.length - 1].close,
    change24hPct: 1.2,
  });
  const itemB = extractDiamondSetup({
    report: downReport,
    symbol: 'BTCUSD',
    timeframe: 'M15',
    spotPrice: downCandles[downCandles.length - 1].close,
    change24hPct: -2.4,
  });

  assert.equal(itemA.id, 'XAUUSD_H1');
  assert.equal(itemB.id, 'BTCUSD_M15');
  assert.equal(itemA.tallyTotal, 12);
  assert.equal(itemB.tallyTotal, 12);

  // Symbol & timeframe filter checks
  const onlyXau = filterDiamondSetups([itemA, itemB], {
    type: 'ALL',
    symbol: 'XAUUSD',
    timeframes: [],
    alignedOnly: false,
    freshOnly: false,
    sortBy: 'fresh',
  });
  assert.equal(onlyXau.length, 1);
  assert.equal(onlyXau[0].symbol, 'XAUUSD');

  const onlyM15 = filterDiamondSetups([itemA, itemB], {
    type: 'ALL',
    symbol: 'ALL',
    timeframes: ['M15'],
    alignedOnly: false,
    freshOnly: false,
    sortBy: 'score',
  });
  assert.equal(onlyM15.length, 1);
  assert.equal(onlyM15[0].timeframe, 'M15');

  // Force a clear synthetic BULL item and BEAR item to test type + alignedOnly filters deterministically
  const bullMock = { ...itemA, latestDiamond: 'BULL' as const, alignedWithTrend: true, barsAgo: 3, diamondScore: 90 };
  const bearMock = { ...itemB, latestDiamond: 'BEAR' as const, alignedWithTrend: false, barsAgo: 12, diamondScore: 75 };
  const onlyBull = filterDiamondSetups([bullMock, bearMock], {
    type: 'BULL',
    symbol: 'ALL',
    timeframes: [],
    alignedOnly: true,
    freshOnly: true,
    maxFreshBars: 8,
    sortBy: 'fresh',
  });
  assert.equal(onlyBull.length, 1);
  assert.equal(onlyBull[0].latestDiamond, 'BULL');

  const onlyBear = filterDiamondSetups([bullMock, bearMock], {
    type: 'BEAR',
    symbol: 'ALL',
    timeframes: [],
    alignedOnly: false,
    freshOnly: false,
    sortBy: 'agreement',
  });
  assert.equal(onlyBear.length, 1);
  assert.equal(onlyBear[0].latestDiamond, 'BEAR');
});



