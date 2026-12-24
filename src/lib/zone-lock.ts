import { calcATR } from './indicators.ts';
import type {
  Candle,
  FiveRuleSystemReport,
  LockedZone,
  SymbolPair,
  Timeframe,
  ZoneBand,
  ZoneBreakRecord,
  ZoneLockCheck,
  ZoneLockState,
} from './types.ts';

export interface ZoneLockRecord {
  activeZone: LockedZone | null;
  revisionCount: number;
  lastBrokenAt?: number;
  lastBrokenDir?: 'UP' | 'DOWN';
  history: ZoneBreakRecord[];
}

function roundPrice(val: number, symbol: SymbolPair): number {
  const digits = symbol === 'XAUUSD' ? 2 : 1;
  return Number(val.toFixed(digits));
}

function evaluatePreEmissionChecks(
  candles: Candle[],
  report: FiveRuleSystemReport,
  timeframe: Timeframe
): {
  checks: ZoneLockCheck[];
  passedCount: number;
  total: number;
  score: number;
  allPassed: boolean;
  candidateBias: 'LONG' | 'SHORT' | null;
} {
  const closedCandles = candles.length >= 2 ? candles.slice(0, -1) : candles;
  const lastClosed = closedCandles[closedCandles.length - 1];
  const candidateBias: 'LONG' | 'SHORT' | null =
    report.bullCount >= 4
      ? 'LONG'
      : report.bearCount >= 4
      ? 'SHORT'
      : null;

  const hasTrap = Boolean(report.diamond.trapWarning);
  const hasDivergence = (report.warnings ?? []).some((w) =>
    w.toLowerCase().includes('divergen')
  );
  const qualityScore = report.diamond.qualityScore ?? 0;
  const closedOpOk =
    lastClosed && candidateBias
      ? candidateBias === 'LONG'
        ? lastClosed.close > report.op.price
        : lastClosed.close < report.op.price
      : false;
  const newsOk = report.newsGate ? report.newsGate.status !== 'BLACKOUT' : true;
  const tfShieldOk =
    timeframe === 'M5'
      ? report.m5Guard
        ? report.m5Guard.status !== 'NOISE_LOCKOUT'
        : false
      : report.htfGate
      ? report.htfGate.alignment !== 'COUNTER_TREND'
      : true;

  const checks: ZoneLockCheck[] = [
    {
      label: 'Rule Consensus (≥ 4/5)',
      passed: candidateBias !== null,
      value: `${report.alignedCount}/5`,
      detail:
        candidateBias !== null
          ? `${candidateBias} bias confirmed by ${report.alignedCount}/5 aligned rules.`
          : 'Mixed rules — waiting for ≥ 4/5 directional consensus before emitting zone.',
    },
    {
      label: 'No Liquidity Trap / Divergence',
      passed: !hasTrap && !hasDivergence,
      value: !hasTrap && !hasDivergence ? 'CLEAN' : 'TRAP RISK',
      detail:
        !hasTrap && !hasDivergence
          ? 'No active sweep trap or KSI divergence detected.'
          : report.diamond.trapWarning ?? 'Active divergence detected — hold off locking zone.',
    },
    {
      label: 'Diamond Quality (≥ 67%)',
      passed: qualityScore >= 67,
      value: `${qualityScore}%`,
      detail:
        qualityScore >= 67
          ? `Verified quality score (${report.diamond.qualityLabel ?? 'VERIFIED'}).`
          : 'Diamond filter score below 67% — insufficient confirmation to lock.',
    },
    {
      label: 'Closed-Bar OP Confirmation',
      passed: closedCandles.length >= 18 && closedOpOk,
      value: closedOpOk ? 'CONFIRMED' : 'UNCONFIRMED',
      detail: closedOpOk
        ? `Latest closed candle agrees with ${candidateBias} side of OP.`
        : 'Waiting for a fully closed candle to confirm beyond Opening Price.',
    },
    {
      label: 'Macro News Guard',
      passed: newsOk,
      value: report.newsGate?.status ?? 'CLEAR',
      detail: newsOk
        ? 'No active macro news blackout window.'
        : report.newsGate?.reason ?? 'High-impact news blackout active.',
    },
    {
      label: timeframe === 'M5' ? 'M5 Anti-Fakeout Shield' : 'HTF Alignment Guard',
      passed: tfShieldOk,
      value:
        timeframe === 'M5'
          ? report.m5Guard?.status.replace('_', ' ') ?? 'CHECK'
          : report.htfGate?.alignment.replace('_', ' ') ?? 'ALIGNED',
      detail: tfShieldOk
        ? timeframe === 'M5'
          ? 'M5 Noise Shield permits emitting a locked zone.'
          : 'Higher-timeframe trend does not oppose this zone.'
        : timeframe === 'M5'
        ? 'M5 NOISE LOCKOUT active — refusing to emit a noisy M5 zone.'
        : 'Counter-trend to higher timeframe — refusing to lock against HTF.',
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const total = checks.length;
  const score = Math.round((passedCount / total) * 100);
  const allPassed = passedCount === total && candidateBias !== null;

  return { checks, passedCount, total, score, allPassed, candidateBias };
}

function buildLockedZoneFromClosedBars(params: {
  candles: Candle[];
  report: FiveRuleSystemReport;
  symbol: SymbolPair;
  timeframe: Timeframe;
  bias: 'LONG' | 'SHORT';
  revision: number;
  nowMs: number;
}): LockedZone {
  const { candles, report, symbol, timeframe, bias, revision, nowMs } = params;
  const closedCandles = candles.length >= 2 ? candles.slice(0, -1) : candles;
  const lastClosed = closedCandles[closedCandles.length - 1];
  const closedSpot = lastClosed.close;
  const atr = Math.max(calcATR(closedCandles, 14), closedSpot * 0.0014);

  // Anchor strictly on closed-candle structure (midpoint of closed spot & key OP/Pivot anchor)
  const pivotRef = report.diamond.activeLine > 0 ? report.diamond.activeLine : report.op.price;
  const structuralAnchor =
    Math.abs(closedSpot - pivotRef) <= atr * 1.4
      ? (closedSpot + pivotRef) / 2
      : closedSpot;

  const halfBand = Math.max(atr * 0.65, closedSpot * (symbol === 'XAUUSD' ? 0.0008 : 0.0016));
  const zoneLow = roundPrice(structuralAnchor - halfBand, symbol);
  const zoneHigh = roundPrice(structuralAnchor + halfBand, symbol);
  const span = Math.max(zoneHigh - zoneLow, atr * 0.5);
  const breakBuffer = roundPrice(Math.max(atr * 0.25, span * 0.12), symbol);
  const breakoutUp = roundPrice(zoneHigh + breakBuffer, symbol);
  const breakoutDown = roundPrice(zoneLow - breakBuffer, symbol);

  const riskDist = Math.max(span * 0.85, atr * 0.9);
  const invalidation = roundPrice(
    bias === 'LONG' ? breakoutDown : breakoutUp,
    symbol
  );
  const tp1 = roundPrice(
    bias === 'LONG' ? zoneHigh + riskDist * 1.2 : zoneLow - riskDist * 1.2,
    symbol
  );
  const tp2 = roundPrice(
    bias === 'LONG' ? zoneHigh + riskDist * 2.0 : zoneLow - riskDist * 2.0,
    symbol
  );
  const tp3 = roundPrice(
    bias === 'LONG' ? zoneHigh + riskDist * 3.0 : zoneLow - riskDist * 3.0,
    symbol
  );
  const rrBase = bias === 'LONG' ? (tp2 - closedSpot) / Math.max(closedSpot - invalidation, 1e-6) : (closedSpot - tp2) / Math.max(invalidation - closedSpot, 1e-6);

  return {
    id: `${symbol}-${timeframe}-R${revision}-${lastClosed.time}`,
    revision,
    symbol,
    timeframe,
    bias,
    lockedAt: nowMs,
    lockedBarTime: lastClosed.time,
    zoneLow,
    zoneHigh,
    pivot: roundPrice(structuralAnchor, symbol),
    breakoutUp,
    breakoutDown,
    breakBuffer,
    invalidation,
    tp1,
    tp2,
    tp3,
    rrToTp2: Number(Math.max(1.2, Math.abs(rrBase)).toFixed(2)),
    confidenceAtLock: report.confidence,
    alignedAtLock: report.alignedCount,
    reason: `Confirmed ${bias} Rev #${revision} (${report.alignedCount}/5 rules, Diamond ${report.diamond.qualityScore ?? 0}%). Locked until candle close breaks ${breakoutDown}–${breakoutUp}.`,
  };
}

function buildDemandSupplyZones(params: {
  candles: Candle[];
  report: FiveRuleSystemReport;
  symbol: SymbolPair;
  spotPrice: number;
}): { demandZone: ZoneBand; supplyZone: ZoneBand } {
  const { candles, report, symbol, spotPrice } = params;
  const closed = candles.length >= 2 ? candles.slice(0, -1) : candles;
  const atr = Math.max(calcATR(closed, 14), spotPrice * 0.0014);
  const half = Math.max(atr * 0.35, spotPrice * (symbol === 'XAUUSD' ? 0.00045 : 0.0009));

  // Collect real structural levels strictly from the 5-Rule engine
  const candidates: Array<{ price: number; source: string }> = [
    { price: report.diamond.supportLine, source: 'Diamond Support' },
    { price: report.diamond.resistanceLine, source: 'Diamond Resistance' },
    { price: report.op.price, source: 'OP Anchor' },
    { price: report.mlp.price, source: 'MLP Midpoint' },
    { price: report.op.ktrLevels.down1, source: 'KTR-1' },
    { price: report.op.ktrLevels.down2, source: 'KTR-2' },
    { price: report.op.ktrLevels.up1, source: 'KTR+1' },
    { price: report.op.ktrLevels.up2, source: 'KTR+2' },
  ].filter((c) => Number.isFinite(c.price) && c.price > 0);

  const below = candidates
    .filter((c) => c.price <= spotPrice - atr * 0.1)
    .sort((a, b) => b.price - a.price);
  const above = candidates
    .filter((c) => c.price >= spotPrice + atr * 0.1)
    .sort((a, b) => a.price - b.price);

  const bestDemand = below[0] ?? {
    price: report.op.ktrLevels.down1 || spotPrice - atr * 1.4,
    source: 'KTR-1',
  };
  const bestSupply = above[0] ?? {
    price: report.op.ktrLevels.up1 || spotPrice + atr * 1.4,
    source: 'KTR+1',
  };

  return {
    demandZone: {
      low: roundPrice(bestDemand.price - half, symbol),
      high: roundPrice(bestDemand.price + half, symbol),
      mid: roundPrice(bestDemand.price, symbol),
      label: `DEMAND (${bestDemand.source})`,
      source: bestDemand.source,
    },
    supplyZone: {
      low: roundPrice(bestSupply.price - half, symbol),
      high: roundPrice(bestSupply.price + half, symbol),
      mid: roundPrice(bestSupply.price, symbol),
      label: `SUPPLY (${bestSupply.source})`,
      source: bestSupply.source,
    },
  };
}

export function resolveZoneLock(params: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  candles: Candle[];
  spotPrice: number;
  report: FiveRuleSystemReport;
  previous: ZoneLockRecord;
  nowMs?: number;
}): {
  state: ZoneLockState;
  nextRecord: ZoneLockRecord;
  changed: boolean;
} {
  const { symbol, timeframe, candles, spotPrice, report, previous } = params;
  const nowMs = params.nowMs ?? Date.now();
  const closedCandles = candles.length >= 2 ? candles.slice(0, -1) : candles;
  const pre = evaluatePreEmissionChecks(candles, report, timeframe);

  let activeZone = previous.activeZone ? { ...previous.activeZone } : null;
  let revisionCount = previous.revisionCount ?? 0;
  let lastBrokenAt = previous.lastBrokenAt;
  let lastBrokenDir = previous.lastBrokenDir;
  const history = Array.isArray(previous.history) ? [...previous.history] : [];
  let changed = false;

  let lastEvent: ZoneLockState['lastEvent'] = 'WAITING_CONFIRM';
  let lastEventMessage = `Analyzing ${symbol} ${timeframe} (${pre.passedCount}/${pre.total} checks passed) — waiting for full confirmation before locking a zone.`;

  // 1) If a zone is currently LOCKED, ONLY a REAL CLOSED-CANDLE BREAKOUT after lockedBarTime can unlock it!
  if (activeZone) {
    const barsAfterLock = closedCandles.filter((c) => c.time > activeZone!.lockedBarTime);
    const brokenBar = barsAfterLock.find(
      (c) => c.close > activeZone!.breakoutUp || c.close < activeZone!.breakoutDown
    );

    if (brokenBar) {
      const direction: 'UP' | 'DOWN' =
        brokenBar.close > activeZone.breakoutUp ? 'UP' : 'DOWN';

      history.unshift({
        revision: activeZone.revision,
        bias: activeZone.bias,
        zoneLow: activeZone.zoneLow,
        zoneHigh: activeZone.zoneHigh,
        lockedAt: activeZone.lockedAt,
        brokenAt: brokenBar.time,
        breakPrice: roundPrice(brokenBar.close, symbol),
        direction,
      });

      lastBrokenAt = brokenBar.time;
      lastBrokenDir = direction;
      lastEvent = direction === 'UP' ? 'BROKEN_UP' : 'BROKEN_DOWN';
      lastEventMessage = `Rev #${activeZone.revision} broken ${direction} by closed candle at ${roundPrice(brokenBar.close, symbol)} — unlocked for revision.`;
      activeZone = null;
      changed = true;
    } else {
      // STRICT IMMUTABILITY: Zone stays 100% locked with ZERO drift or repainting!
      lastEvent = 'HELD_IMMUTABLE';
      lastEventMessage = `Rev #${activeZone.revision} (${activeZone.bias}) is LOCKED & immutable. Only a closed candle outside ${activeZone.breakoutDown}–${activeZone.breakoutUp} can revise it.`;
    }
  }

  // 2) Only emit & lock a NEW zone if none is active AND ALL 6 pre-emission verification checks pass!
  if (!activeZone && pre.allPassed && pre.candidateBias) {
    const nextRev = revisionCount + 1;
    activeZone = buildLockedZoneFromClosedBars({
      candles,
      report,
      symbol,
      timeframe,
      bias: pre.candidateBias,
      revision: nextRev,
      nowMs,
    });
    revisionCount = nextRev;
    lastEvent = 'LOCKED';
    lastEventMessage = activeZone.reason;
    changed = true;
  }

  const status: ZoneLockState['status'] = activeZone
    ? 'LOCKED'
    : lastBrokenAt
    ? 'BROKEN_RECONFIRMING'
    : 'ANALYZING';

  const insideZone = activeZone
    ? spotPrice >= activeZone.zoneLow && spotPrice <= activeZone.zoneHigh
    : false;
  const distanceToBreakUpPct =
    activeZone && spotPrice > 0
      ? Number((((activeZone.breakoutUp - spotPrice) / spotPrice) * 100).toFixed(3))
      : null;
  const distanceToBreakDownPct =
    activeZone && spotPrice > 0
      ? Number((((spotPrice - activeZone.breakoutDown) / spotPrice) * 100).toFixed(3))
      : null;

  // Compute real held duration & TP1/TP2 hits strictly from closed candles after lock
  let barsHeld = 0;
  let tp1Hit = false;
  let tp2Hit = false;
  if (activeZone) {
    const afterLock = closedCandles.filter((c) => c.time > activeZone!.lockedBarTime);
    barsHeld = afterLock.length;
    if (activeZone.bias === 'LONG') {
      tp1Hit = afterLock.some((c) => c.high >= activeZone!.tp1) || spotPrice >= activeZone.tp1;
      tp2Hit = afterLock.some((c) => c.high >= activeZone!.tp2) || spotPrice >= activeZone.tp2;
    } else {
      tp1Hit = afterLock.some((c) => c.low <= activeZone!.tp1) || spotPrice <= activeZone.tp1;
      tp2Hit = afterLock.some((c) => c.low <= activeZone!.tp2) || spotPrice <= activeZone.tp2;
    }
  }

  // Holistic objective Zone Confidence Grade (A+ / A / B / WAIT)
  const alignPart = (report.alignedCount / 5) * 25;
  const gatePart = (pre.score / 100) * 35;
  const dmPart = ((report.diamond.qualityScore ?? 0) / 100) * 20;
  const htfBonus =
    report.htfGate?.alignment === 'ALIGNED'
      ? 12
      : report.htfGate?.alignment === 'COUNTER_TREND'
      ? 0
      : 6;
  const sessionBonus =
    report.sessionGate?.liquidity === 'PRIME' || report.sessionGate?.liquidity === 'HIGH'
      ? 8
      : report.sessionGate?.liquidity === 'MODERATE'
      ? 5
      : 2;
  const rawConviction = Math.round(alignPart + gatePart + dmPart + htfBonus + sessionBonus);
  const convictionPct = Math.max(10, Math.min(98, activeZone ? Math.max(rawConviction, 78) : rawConviction));

  const grade: 'A+' | 'A' | 'B' | 'WAIT' =
    activeZone && convictionPct >= 86
      ? 'A+'
      : activeZone || convictionPct >= 75
      ? 'A'
      : convictionPct >= 58 && pre.passedCount >= 4
      ? 'B'
      : 'WAIT';

  const { demandZone, supplyZone } = buildDemandSupplyZones({
    candles,
    report,
    symbol,
    spotPrice,
  });

  const nextRecord: ZoneLockRecord = {
    activeZone,
    revisionCount,
    lastBrokenAt,
    lastBrokenDir,
    history: history.slice(0, 12),
  };

  return {
    state: {
      status,
      activeZone,
      revisionCount,
      lastEvent,
      lastEventMessage,
      distanceToBreakUpPct,
      distanceToBreakDownPct,
      insideZone,
      preEmissionScore: pre.score,
      preEmissionPassed: pre.passedCount,
      preEmissionTotal: pre.total,
      grade,
      convictionPct,
      barsHeld,
      tp1Hit,
      tp2Hit,
      demandZone,
      supplyZone,
      checks: pre.checks,
      history: history.slice(0, 12),
    },
    nextRecord,
    changed,
  };
}
