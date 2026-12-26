import { computeSignalToolTally } from './signal-counter.ts';
import type { FiveRuleSystemReport, SymbolPair, Timeframe } from './types.ts';

export type ChartMarkerType =
  | 'READY_BUY'
  | 'READY_SELL'
  | 'ENTRY_BUY'
  | 'ENTRY_SELL'
  | 'TP_BUY'
  | 'TP_SELL';

export interface ChartEntryMarker {
  barIndex: number; // index inside report.bars
  time: number;
  price: number; // candle low (for buy/ready_buy/tp_sell) or high (for sell/ready_sell/tp_buy)
  closePrice: number;
  type: ChartMarkerType;
  label: string;
  labelKm: string;
  score: number;
  reason: string;
  reasonKm: string;
  suggestedSL?: number;
  suggestedTP?: number;
}

export type ReadinessStage =
  | 'NO_TRADE'
  | 'WATCHING'
  | 'READY_BUY'
  | 'READY_SELL'
  | 'TRIGGERED_BUY'
  | 'TRIGGERED_SELL';

export interface ReadinessCheckItem {
  id: 'trend' | 'momentum' | 'trigger' | 'zone' | 'shield';
  label: string;
  labelKm: string;
  status: 'PASS' | 'PREP' | 'WAIT';
  value: string;
}

export interface ChartEntrySignalsResult {
  markers: ChartEntryMarker[];
  recentEntries: Array<ChartEntryMarker & { barsAgo: number }>;
  readiness: {
    stage: ReadinessStage;
    stageLabel: string;
    stageLabelKm: string;
    direction: 'BUY' | 'SELL' | 'NEUTRAL';
    scorePct: number;
    passCount: number;
    checklist: ReadinessCheckItem[];
    nextTrigger: string;
    nextTriggerKm: string;
    blockReason: string | null;
    invalidationPrice: number | null;
    entryLow: number | null;
    entryHigh: number | null;
    stopLoss: number | null;
    tp1: number | null;
    tp2: number | null;
    rrTp2: number | null;
    distanceToEntryPct: number | null;
    latestEntry: (ChartEntryMarker & { barsAgo: number }) | null;
    totalBuyEntries: number;
    totalSellEntries: number;
    totalPrepAlerts: number;
  };
}

function fmtPrice(val: number, symbol: SymbolPair): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function roundP(val: number, symbol: SymbolPair): number {
  const digits = symbol === 'XAUUSD' ? 2 : 1;
  return Number(val.toFixed(digits));
}

export function buildChartEntrySignals(
  report: FiveRuleSystemReport | undefined,
  symbol: SymbolPair,
  timeframe: Timeframe = 'M15',
  liveSpot?: number
): ChartEntrySignalsResult {
  if (!report || report.bars.length < 8) {
    return {
      markers: [],
      recentEntries: [],
      readiness: {
        stage: 'WATCHING',
        stageLabel: 'WATCHING',
        stageLabelKm: 'កំពុងរង់ចាំទិន្នន័យ',
        direction: 'NEUTRAL',
        scorePct: 0,
        passCount: 0,
        checklist: [],
        nextTrigger: 'Waiting for enough closed bars.',
        nextTriggerKm: 'កំពុងរង់ចាំទៀនបិទគ្រប់គ្រាន់។',
        blockReason: null,
        invalidationPrice: null,
        entryLow: null,
        entryHigh: null,
        stopLoss: null,
        tp1: null,
        tp2: null,
        rrTp2: null,
        distanceToEntryPct: null,
        latestEntry: null,
        totalBuyEntries: 0,
        totalSellEntries: 0,
        totalPrepAlerts: 0,
      },
    };
  }

  const bars = report.bars;
  const spot =
    typeof liveSpot === 'number' && Number.isFinite(liveSpot) && liveSpot > 0
      ? liveSpot
      : bars[bars.length - 1].close;

  const isM5 = timeframe === 'M5';
  const entryCooldown = isM5 ? 8 : 6;
  const prepCooldown = isM5 ? 7 : 5;
  const opPrice = report.op.price;
  const mlpPrice = report.mlp.price;

  // Compute simple rolling ATR from report.bars for SL/TP previews on historical markers
  const rangeAvg =
    bars
      .slice(-20)
      .reduce((acc, b) => acc + Math.max(b.high - b.low, 0), 0) /
    Math.max(Math.min(bars.length, 20), 1);
  const safeAtr = Math.max(rangeAvg, spot * 0.0012);

  const markers: ChartEntryMarker[] = [];
  let lastBullDiamondIdx = -999;
  let lastBearDiamondIdx = -999;
  let lastEntryIdx = -999;
  let lastPrepIdx = -999;
  let openTrade: 'BUY' | 'SELL' | null = null;

  // Scan strictly CLOSED bars only (never repaint forming rightmost candle bars.length - 1)
  const lastClosedIdx = bars.length - 2;
  for (let i = 4; i <= lastClosedIdx; i++) {
    const b = bars[i];
    const prev = bars[i - 1];

    // Record confirmed non-repainting Diamonds & emit TP warning on opposite Diamond
    if (b.diamondMarker === 'BULL') {
      lastBullDiamondIdx = i;
      if (openTrade === 'SELL') {
        markers.push({
          barIndex: i,
          time: b.time,
          price: b.low,
          closePrice: b.close,
          type: 'TP_SELL',
          label: 'TP',
          labelKm: 'TP',
          score: b.diamondScore ?? 70,
          reason: 'Opposite BULL Diamond — consider taking SELL profit',
          reasonKm: 'Diamond ខៀវលេចឡើង — គួរបិទយកប្រាក់ចំណេញ SELL ខ្លះ',
        });
        openTrade = null;
      }
    } else if (b.diamondMarker === 'BEAR') {
      lastBearDiamondIdx = i;
      if (openTrade === 'BUY') {
        markers.push({
          barIndex: i,
          time: b.time,
          price: b.high,
          closePrice: b.close,
          type: 'TP_BUY',
          label: 'TP',
          labelKm: 'TP',
          score: b.diamondScore ?? 70,
          reason: 'Opposite BEAR Diamond — consider taking BUY profit',
          reasonKm: 'Diamond លឿង/ទឹកក្រូចលេចឡើង — គួរបិទយកប្រាក់ចំណេញ BUY ខ្លះ',
        });
        openTrade = null;
      }
    }

    const recentBullDiamond =
      i - lastBullDiamondIdx <= 10 && lastBullDiamondIdx >= lastBearDiamondIdx;
    const recentBearDiamond =
      i - lastBearDiamondIdx <= 10 && lastBearDiamondIdx >= lastBullDiamondIdx;

    const crossedUp =
      (prev.close <= opPrice && b.close > opPrice) ||
      (prev.close <= mlpPrice && b.close > mlpPrice) ||
      (prev.close <= prev.ma30 && b.close > b.ma30);
    const crossedDn =
      (prev.close >= opPrice && b.close < opPrice) ||
      (prev.close >= mlpPrice && b.close < mlpPrice) ||
      (prev.close >= prev.ma30 && b.close < b.ma30);

    let bullScore = 0;
    const bullReasons: string[] = [];
    if (b.candleColor === 'YELLOW' || b.bullMaCount >= 6) {
      bullScore += 25;
      bullReasons.push(`YELLOW ${b.bullMaCount}/10`);
    }
    if (b.close > b.ma30) {
      bullScore += 15;
      bullReasons.push('>30MA');
    }
    if (b.close > opPrice) {
      bullScore += 15;
      bullReasons.push('>OP');
    } else if (b.close > mlpPrice) {
      bullScore += 10;
      bullReasons.push('>MLP');
    }
    if (b.ksiBias === 'GREEN') {
      bullScore += 20;
      bullReasons.push('KSI+');
    } else if (b.ksiValue > prev.ksiValue + 3) {
      bullScore += 10;
    }
    if (recentBullDiamond) {
      bullScore += 25;
      bullReasons.push('◆BULL');
    } else if (crossedUp) {
      bullScore += 18;
      bullReasons.push('Break Up');
    }

    let bearScore = 0;
    const bearReasons: string[] = [];
    if (b.candleColor === 'RED' || b.bullMaCount <= 4) {
      bearScore += 25;
      bearReasons.push(`RED ${b.bullMaCount}/10`);
    }
    if (b.close < b.ma30) {
      bearScore += 15;
      bearReasons.push('<30MA');
    }
    if (b.close < opPrice) {
      bearScore += 15;
      bearReasons.push('<OP');
    } else if (b.close < mlpPrice) {
      bearScore += 10;
      bearReasons.push('<MLP');
    }
    if (b.ksiBias === 'RED') {
      bearScore += 20;
      bearReasons.push('KSI-');
    } else if (b.ksiValue < prev.ksiValue - 3) {
      bearScore += 10;
    }
    if (recentBearDiamond) {
      bearScore += 25;
      bearReasons.push('◆BEAR');
    } else if (crossedDn) {
      bearScore += 18;
      bearReasons.push('Break Dn');
    }

    // Confirmed non-repainting BUY / SELL Entry trigger
    if (
      bullScore >= 75 &&
      bearScore <= 35 &&
      b.close > b.ma30 &&
      b.bullMaCount >= 6 &&
      b.close >= prev.close &&
      i - lastEntryIdx >= entryCooldown
    ) {
      const clampedScore = Math.min(99, bullScore);
      markers.push({
        barIndex: i,
        time: b.time,
        price: b.low,
        closePrice: b.close,
        type: 'ENTRY_BUY',
        label: 'BUY',
        labelKm: 'BUY',
        score: clampedScore,
        reason: `Entry BUY (${clampedScore}%): ${bullReasons.slice(0, 4).join(' + ')}`,
        reasonKm: `ចូល BUY (${clampedScore}%): ${bullReasons.slice(0, 4).join(' + ')}`,
        suggestedSL: roundP(b.low - safeAtr * 1.15, symbol),
        suggestedTP: roundP(b.close + safeAtr * 2.2, symbol),
      });
      lastEntryIdx = i;
      lastPrepIdx = i;
      openTrade = 'BUY';
    } else if (
      bearScore >= 75 &&
      bullScore <= 35 &&
      b.close < b.ma30 &&
      b.bullMaCount <= 4 &&
      b.close <= prev.close &&
      i - lastEntryIdx >= entryCooldown
    ) {
      const clampedScore = Math.min(99, bearScore);
      markers.push({
        barIndex: i,
        time: b.time,
        price: b.high,
        closePrice: b.close,
        type: 'ENTRY_SELL',
        label: 'SELL',
        labelKm: 'SELL',
        score: clampedScore,
        reason: `Entry SELL (${clampedScore}%): ${bearReasons.slice(0, 4).join(' + ')}`,
        reasonKm: `ចូល SELL (${clampedScore}%): ${bearReasons.slice(0, 4).join(' + ')}`,
        suggestedSL: roundP(b.high + safeAtr * 1.15, symbol),
        suggestedTP: roundP(b.close - safeAtr * 2.2, symbol),
      });
      lastEntryIdx = i;
      lastPrepIdx = i;
      openTrade = 'SELL';
    } else if (
      openTrade !== 'BUY' &&
      bullScore >= 52 &&
      bullScore < 75 &&
      bearScore < 42 &&
      i - lastPrepIdx >= prepCooldown &&
      i - lastEntryIdx >= 3
    ) {
      markers.push({
        barIndex: i,
        time: b.time,
        price: b.low,
        closePrice: b.close,
        type: 'READY_BUY',
        label: 'PREP',
        labelKm: 'ត្រៀម B',
        score: bullScore,
        reason: `Get Ready BUY (${bullScore}%): ${bullReasons.slice(0, 3).join(' + ')}`,
        reasonKm: `ត្រៀម BUY (${bullScore}%): ${bullReasons.slice(0, 3).join(' + ')}`,
      });
      lastPrepIdx = i;
    } else if (
      openTrade !== 'SELL' &&
      bearScore >= 52 &&
      bearScore < 75 &&
      bullScore < 42 &&
      i - lastPrepIdx >= prepCooldown &&
      i - lastEntryIdx >= 3
    ) {
      markers.push({
        barIndex: i,
        time: b.time,
        price: b.high,
        closePrice: b.close,
        type: 'READY_SELL',
        label: 'PREP',
        labelKm: 'ត្រៀម S',
        score: bearScore,
        reason: `Get Ready SELL (${bearScore}%): ${bearReasons.slice(0, 3).join(' + ')}`,
        reasonKm: `ត្រៀម SELL (${bearScore}%): ${bearReasons.slice(0, 3).join(' + ')}`,
      });
      lastPrepIdx = i;
    }
  }

  // Real-time Trade Readiness Radar (live spot + 12-tool tally + guards)
  const tally = computeSignalToolTally(report, spot);
  const lastBar = bars[bars.length - 1];
  const aboveOp = spot > opPrice;
  const aboveMlp = spot > mlpPrice;
  const aboveMa30 = report.ccry.ma30 > 0 ? spot > report.ccry.ma30 : aboveOp;

  const buyBiasPoints =
    (aboveOp ? 1 : 0) +
    (aboveMlp ? 1 : 0) +
    (aboveMa30 ? 1 : 0) +
    (report.ccry.color === 'YELLOW' ? 1 : 0) +
    (report.ksi.bias === 'GREEN' ? 1 : 0) +
    (tally.buyCount > tally.sellCount ? 1 : 0);
  const sellBiasPoints =
    (!aboveOp ? 1 : 0) +
    (!aboveMlp ? 1 : 0) +
    (!aboveMa30 ? 1 : 0) +
    (report.ccry.color === 'RED' ? 1 : 0) +
    (report.ksi.bias === 'RED' ? 1 : 0) +
    (tally.sellCount > tally.buyCount ? 1 : 0);

  const direction: 'BUY' | 'SELL' | 'NEUTRAL' =
    buyBiasPoints >= sellBiasPoints + 2
      ? 'BUY'
      : sellBiasPoints >= buyBiasPoints + 2
      ? 'SELL'
      : tally.dominant === 'BUY'
      ? 'BUY'
      : tally.dominant === 'SELL'
      ? 'SELL'
      : 'NEUTRAL';

  // Hard safety lockouts
  const newsBlocked = report.newsGate?.status === 'BLACKOUT';
  const m5Blocked =
    Boolean(report.m5Guard?.active) && report.m5Guard?.status === 'NOISE_LOCKOUT';
  const trapBlocked = Boolean(report.diamond.trapWarning?.toLowerCase().includes('trap'));
  const blockReason = newsBlocked
    ? report.newsGate?.reason || 'High-impact news blackout'
    : m5Blocked
    ? 'M5 Anti-Fakeout Shield: NOISE LOCKOUT'
    : trapBlocked
    ? report.diamond.trapWarning ?? 'Liquidity trap detected'
    : null;

  // 5-Point Live Readiness Checklist
  const isBuy = direction === 'BUY';
  const isSell = direction === 'SELL';

  const trendAlignedCount = isBuy
    ? (aboveOp ? 1 : 0) + (aboveMlp ? 1 : 0) + (aboveMa30 ? 1 : 0)
    : isSell
    ? (!aboveOp ? 1 : 0) + (!aboveMlp ? 1 : 0) + (!aboveMa30 ? 1 : 0)
    : 0;
  const trendStatus: ReadinessCheckItem['status'] =
    trendAlignedCount === 3 ? 'PASS' : trendAlignedCount >= 2 ? 'PREP' : 'WAIT';

  const maOk = isBuy
    ? report.ccry.color === 'YELLOW'
    : isSell
    ? report.ccry.color === 'RED'
    : false;
  const ksiOk = isBuy
    ? report.ksi.bias === 'GREEN'
    : isSell
    ? report.ksi.bias === 'RED'
    : false;
  const momentumStatus: ReadinessCheckItem['status'] =
    maOk && ksiOk ? 'PASS' : maOk || ksiOk ? 'PREP' : 'WAIT';

  const recentEntries = markers
    .filter((m) => m.type === 'ENTRY_BUY' || m.type === 'ENTRY_SELL' || m.type === 'READY_BUY' || m.type === 'READY_SELL')
    .map((m) => ({ ...m, barsAgo: Math.max(0, bars.length - 1 - m.barIndex) }))
    .reverse();

  const latestConfirmedEntry =
    recentEntries.find((m) => m.type === 'ENTRY_BUY' || m.type === 'ENTRY_SELL') ?? null;

  const diamondMatches = isBuy
    ? lastBullDiamondIdx >= lastBearDiamondIdx && bars.length - 1 - lastBullDiamondIdx <= 12
    : isSell
    ? lastBearDiamondIdx >= lastBullDiamondIdx && bars.length - 1 - lastBearDiamondIdx <= 12
    : false;
  const entryMatches =
    latestConfirmedEntry !== null &&
    latestConfirmedEntry.barsAgo <= 8 &&
    ((isBuy && latestConfirmedEntry.type === 'ENTRY_BUY') ||
      (isSell && latestConfirmedEntry.type === 'ENTRY_SELL'));
  const triggerStatus: ReadinessCheckItem['status'] =
    trapBlocked
      ? 'WAIT'
      : entryMatches || (diamondMatches && report.diamond.position === (isBuy ? 'ABOVE' : 'BELOW'))
      ? 'PASS'
      : diamondMatches || (report.diamond.qualityScore ?? 0) >= 65
      ? 'PREP'
      : 'WAIT';

  const z = report.zoneLock?.activeZone;
  const zoneAligned =
    Boolean(z) && ((isBuy && z!.bias === 'LONG') || (isSell && z!.bias === 'SHORT'));
  const kTrendOk = isBuy
    ? (report.kTrend?.score ?? 0) >= 20
    : isSell
    ? (report.kTrend?.score ?? 0) <= -20
    : false;
  const zoneStatus: ReadinessCheckItem['status'] =
    zoneAligned && kTrendOk
      ? 'PASS'
      : zoneAligned || kTrendOk || (report.zoneLock?.preEmissionPassed ?? 0) >= 4
      ? 'PREP'
      : 'WAIT';

  const tallyDomCount = isBuy ? tally.buyCount : isSell ? tally.sellCount : 0;
  const shieldStatus: ReadinessCheckItem['status'] =
    newsBlocked || m5Blocked
      ? 'WAIT'
      : tallyDomCount >= 8 && (report.m5Guard?.passedCount ?? 7) >= 5
      ? 'PASS'
      : tallyDomCount >= 5
      ? 'PREP'
      : 'WAIT';

  const checklist: ReadinessCheckItem[] = [
    {
      id: 'trend',
      label: 'OP / MLP / 30MA',
      labelKm: 'ទិស OP/MLP/30MA',
      status: trendStatus,
      value: `${trendAlignedCount}/3 ${isBuy ? 'ABOVE' : isSell ? 'BELOW' : 'MIX'}`,
    },
    {
      id: 'momentum',
      label: '10-MA & KSI',
      labelKm: 'ពណ៌ទៀន & KSI',
      status: momentumStatus,
      value: `${report.ccry.color} · ${report.ksi.bias}`,
    },
    {
      id: 'trigger',
      label: 'Diamond / Entry',
      labelKm: 'Diamond / Entry',
      status: triggerStatus,
      value: trapBlocked
        ? 'TRAP'
        : entryMatches
        ? `${latestConfirmedEntry!.label} (${latestConfirmedEntry!.barsAgo}b)`
        : diamondMatches
        ? `◆ ${isBuy ? 'BULL' : 'BEAR'}`
        : `${report.diamond.qualityScore ?? 0}%`,
    },
    {
      id: 'zone',
      label: 'Zone & K-Trend',
      labelKm: 'Zone & K-Trend',
      status: zoneStatus,
      value: z
        ? `R#${z.revision} ${z.bias}`
        : `KT ${report.kTrend ? (report.kTrend.score >= 0 ? `+${report.kTrend.score}` : report.kTrend.score) : '—'}`,
    },
    {
      id: 'shield',
      label: 'Shield & 12-Tool',
      labelKm: 'ការពារ & 12-Tool',
      status: shieldStatus,
      value: newsBlocked
        ? 'BLACKOUT'
        : m5Blocked
        ? 'LOCKOUT'
        : `${tally.buyCount}B·${tally.sellCount}S`,
    },
  ];

  const passCount = checklist.filter((c) => c.status === 'PASS').length;
  const rawScore = checklist.reduce(
    (sum, c) => sum + (c.status === 'PASS' ? 20 : c.status === 'PREP' ? 10 : 0),
    0
  );
  const scorePct =
    newsBlocked || m5Blocked
      ? Math.min(rawScore, 28)
      : direction === 'NEUTRAL'
      ? Math.min(rawScore, 40)
      : rawScore;

  let stage: ReadinessStage = 'WATCHING';
  let stageLabel = 'WATCHING';
  let stageLabelKm = 'កំពុងតាមដាន';

  if (newsBlocked || m5Blocked || trapBlocked) {
    stage = 'NO_TRADE';
    stageLabel = newsBlocked ? 'NEWS BLOCK' : m5Blocked ? 'M5 LOCKOUT' : 'TRAP GUARD';
    stageLabelKm = newsBlocked
      ? 'ផ្អាកព័ត៌មាន'
      : m5Blocked
      ? 'ផ្អាក Noise M5'
      : 'ប្រយ័ត្ន Trap';
  } else if (
    isBuy &&
    scorePct >= 80 &&
    (report.verdict === 'BUY_BIG' || report.verdict === 'BUY_SETUP' || (entryMatches && latestConfirmedEntry!.barsAgo <= 4))
  ) {
    stage = 'TRIGGERED_BUY';
    stageLabel = 'ENTRY BUY';
    stageLabelKm = 'ចូល BUY បាន';
  } else if (
    isSell &&
    scorePct >= 80 &&
    (report.verdict === 'SELL_BIG' || report.verdict === 'SELL_SETUP' || (entryMatches && latestConfirmedEntry!.barsAgo <= 4))
  ) {
    stage = 'TRIGGERED_SELL';
    stageLabel = 'ENTRY SELL';
    stageLabelKm = 'ចូល SELL បាន';
  } else if (isBuy && scorePct >= 50) {
    stage = 'READY_BUY';
    stageLabel = 'READY BUY';
    stageLabelKm = 'ត្រៀម BUY';
  } else if (isSell && scorePct >= 50) {
    stage = 'READY_SELL';
    stageLabel = 'READY SELL';
    stageLabelKm = 'ត្រៀម SELL';
  }

  // Entry plan: strictly prefer immutable activeZone when LOCKED
  const tm = report.tradeMap;
  const entryLow = z ? z.zoneLow : tm ? tm.entryZoneLow : null;
  const entryHigh = z ? z.zoneHigh : tm ? tm.entryZoneHigh : null;
  const stopLoss = z ? z.invalidation : tm ? tm.stopLoss : report.diamond.invalidation ?? null;
  const tp1 = z ? z.tp1 : tm ? tm.tp1 : null;
  const tp2 = z ? z.tp2 : tm ? tm.tp2 : null;
  const rrTp2 = z ? z.rrToTp2 : tm ? tm.rrToTp2 : null;
  const midEntry =
    entryLow !== null && entryHigh !== null ? (entryLow + entryHigh) / 2 : null;
  const distanceToEntryPct =
    midEntry !== null && midEntry > 0
      ? Number((((spot - midEntry) / midEntry) * 100).toFixed(2))
      : null;

  // Crisp next actionable trigger string
  let nextTrigger = `Wait for close above ${fmtPrice(report.op.price, symbol)} (OP) or clear breakdown below ${fmtPrice(report.diamond.supportLine, symbol)}.`;
  let nextTriggerKm = `រង់ចាំទៀនបិទលើ ${fmtPrice(report.op.price, symbol)} (OP) ឬបំបែកក្រោម ${fmtPrice(report.diamond.supportLine, symbol)}។`;

  if (stage === 'NO_TRADE') {
    nextTrigger = blockReason || 'Wait until market guard clears.';
    nextTriggerKm = `ផ្អាកចូលសិន: ${blockReason || 'រង់ចាំសញ្ញាការពារបើកវិញ'}។`;
  } else if (stage === 'TRIGGERED_BUY') {
    nextTrigger = `Aligned BUY! Look for pullback into ${entryLow !== null && entryHigh !== null ? `${fmtPrice(entryLow, symbol)}–${fmtPrice(entryHigh, symbol)}` : fmtPrice(lastBar.close, symbol)} · SL ${stopLoss !== null ? fmtPrice(stopLoss, symbol) : '—'}`;
    nextTriggerKm = `សញ្ញា BUY គ្រប់គ្រាន់! រង់ចាំ pullback ចូល ${entryLow !== null && entryHigh !== null ? `${fmtPrice(entryLow, symbol)}–${fmtPrice(entryHigh, symbol)}` : fmtPrice(lastBar.close, symbol)} · SL ${stopLoss !== null ? fmtPrice(stopLoss, symbol) : '—'}`;
  } else if (stage === 'TRIGGERED_SELL') {
    nextTrigger = `Aligned SELL! Look for retest into ${entryLow !== null && entryHigh !== null ? `${fmtPrice(entryLow, symbol)}–${fmtPrice(entryHigh, symbol)}` : fmtPrice(lastBar.close, symbol)} · SL ${stopLoss !== null ? fmtPrice(stopLoss, symbol) : '—'}`;
    nextTriggerKm = `សញ្ញា SELL គ្រប់គ្រាន់! រង់ចាំ retest ចូល ${entryLow !== null && entryHigh !== null ? `${fmtPrice(entryLow, symbol)}–${fmtPrice(entryHigh, symbol)}` : fmtPrice(lastBar.close, symbol)} · SL ${stopLoss !== null ? fmtPrice(stopLoss, symbol) : '—'}`;
  } else if (stage === 'READY_BUY') {
    const missing = checklist.filter((c) => c.status !== 'PASS').map((c) => c.label).slice(0, 2).join(', ');
    nextTrigger = `Prepare BUY above ${fmtPrice(report.diamond.activeLine, symbol)} (Pivot) — waiting: ${missing || 'closed bar confirm'}`;
    nextTriggerKm = `ត្រៀម BUY លើ ${fmtPrice(report.diamond.activeLine, symbol)} (Pivot) — កំពុងរង់ចាំ: ${missing || 'ទៀនបិទបញ្ជាក់'}`;
  } else if (stage === 'READY_SELL') {
    const missing = checklist.filter((c) => c.status !== 'PASS').map((c) => c.label).slice(0, 2).join(', ');
    nextTrigger = `Prepare SELL below ${fmtPrice(report.diamond.activeLine, symbol)} (Pivot) — waiting: ${missing || 'closed bar confirm'}`;
    nextTriggerKm = `ត្រៀម SELL ក្រោម ${fmtPrice(report.diamond.activeLine, symbol)} (Pivot) — កំពុងរង់ចាំ: ${missing || 'ទៀនបិទបញ្ជាក់'}`;
  }

  return {
    markers,
    recentEntries,
    readiness: {
      stage,
      stageLabel,
      stageLabelKm,
      direction,
      scorePct,
      passCount,
      checklist,
      nextTrigger,
      nextTriggerKm,
      blockReason,
      invalidationPrice: stopLoss,
      entryLow,
      entryHigh,
      stopLoss,
      tp1,
      tp2,
      rrTp2,
      distanceToEntryPct,
      latestEntry: latestConfirmedEntry,
      totalBuyEntries: markers.filter((m) => m.type === 'ENTRY_BUY').length,
      totalSellEntries: markers.filter((m) => m.type === 'ENTRY_SELL').length,
      totalPrepAlerts: markers.filter((m) => m.type === 'READY_BUY' || m.type === 'READY_SELL').length,
    },
  };
}
