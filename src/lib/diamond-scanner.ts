import { buildChartEntrySignals, type ReadinessStage } from './entry-signals.ts';
import { computeSignalToolTally } from './signal-counter.ts';
import type {
  FiveRuleSystemReport,
  FiveRuleVerdict,
  SymbolPair,
  Timeframe,
} from './types.ts';

export type DiamondKind = 'BULL' | 'BEAR';

export type DiamondSetupRole =
  | 'TREND_ENTRY_BUY'
  | 'TREND_ENTRY_SELL'
  | 'COUNTER_TREND_TP'
  | 'BLOCKED'
  | 'WATCH';

export interface DiamondEventBrief {
  kind: DiamondKind;
  price: number;
  closePrice: number;
  time: number;
  barsAgo: number;
  score: number;
  reason: string;
}

export interface DiamondScannerItem {
  id: string; // `${symbol}_${timeframe}`
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
  change24hPct: number;
  latestDiamond: DiamondKind | null;
  latestPrice: number | null;
  latestTime: number | null;
  barsAgo: number | null;
  distancePct: number | null;
  diamondScore: number;
  diamondReason: string;
  bullCount: number;
  bearCount: number;
  filteredFakeCount: number;
  alignedWithTrend: boolean;
  setupRole: DiamondSetupRole;
  verdict: FiveRuleVerdict;
  readinessStage: ReadinessStage;
  readinessScore: number;
  readinessLabel: string;
  readinessLabelKm: string;
  tallyBuy: number;
  tallySell: number;
  tallyWait: number;
  tallyTotal: number;
  tallyCompact: string;
  tallyDominant: 'BUY' | 'SELL' | 'WAIT';
  opPrice: number;
  mlpPrice: number;
  pivot01: number;
  kcbLevel: number;
  invalidationSL: number | null;
  tp1: number | null;
  zoneStatus: 'LOCKED_LONG' | 'LOCKED_SHORT' | 'ANALYZING';
  zoneRevision: number | null;
  m5Locked: boolean;
  newsBlocked: boolean;
  trapWarning: string | null;
  recentDiamonds: DiamondEventBrief[];
  scannedAt: number;
}

export interface DiamondScannerResponse {
  items: DiamondScannerItem[];
  summary: {
    totalScanned: number;
    bullDiamonds: number;
    bearYellowDiamonds: number;
    alignedSetups: number;
    freshSetups: number;
    blockedCount: number;
  };
  scannedAt: number;
  cached: boolean;
  failedPairs: string[];
}

export interface DiamondScannerFilters {
  type: 'ALL' | 'BULL' | 'BEAR';
  symbol: 'ALL' | SymbolPair;
  timeframes: Timeframe[];
  alignedOnly: boolean;
  freshOnly: boolean;
  maxFreshBars?: number;
  sortBy: 'fresh' | 'score' | 'agreement';
}

export function extractDiamondSetup(params: {
  report: FiveRuleSystemReport;
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
  change24hPct?: number;
  scannedAt?: number;
}): DiamondScannerItem {
  const { report, symbol, timeframe, spotPrice, change24hPct = 0 } = params;
  const scannedAt = params.scannedAt ?? Date.now();
  const bars = report.bars;
  const lastIdx = Math.max(0, bars.length - 1);

  const recentDiamonds: DiamondEventBrief[] = [];
  let bullCount = 0;
  let bearCount = 0;

  for (let i = bars.length - 1; i >= 0; i--) {
    const b = bars[i];
    if (b.diamondMarker === 'BULL' || b.diamondMarker === 'BEAR') {
      if (b.diamondMarker === 'BULL') bullCount += 1;
      else bearCount += 1;
      if (recentDiamonds.length < 4) {
        recentDiamonds.push({
          kind: b.diamondMarker,
          price: b.diamondMarker === 'BULL' ? b.low : b.high,
          closePrice: b.close,
          time: b.time,
          barsAgo: Math.max(0, lastIdx - i),
          score: b.diamondScore ?? report.diamond.qualityScore ?? 0,
          reason: b.diamondReason ?? 'Confirmed non-repainting closed fractal',
        });
      }
    }
  }

  const latest = recentDiamonds[0] ?? null;
  const tally = computeSignalToolTally(report, spotPrice);
  const entrySignals = buildChartEntrySignals(report, symbol, timeframe, spotPrice);

  const newsBlocked = report.newsGate?.status === 'BLACKOUT';
  const m5Locked =
    Boolean(report.m5Guard?.active) && report.m5Guard?.status === 'NOISE_LOCKOUT';
  const trapWarning = report.diamond.trapWarning ?? null;
  const hardBlocked = newsBlocked || m5Locked || Boolean(trapWarning?.toLowerCase().includes('trap'));

  const aboveOp = spotPrice > report.op.price;
  const aboveMa30 = report.ccry.ma30 > 0 ? spotPrice > report.ccry.ma30 : aboveOp;
  const bullTrend =
    (aboveOp || aboveMa30) && (report.ccry.color === 'YELLOW' || report.ksi.bias === 'GREEN');
  const bearTrend =
    (!aboveOp || !aboveMa30) && (report.ccry.color === 'RED' || report.ksi.bias === 'RED');

  const alignedWithTrend =
    latest === null
      ? false
      : latest.kind === 'BULL'
      ? bullTrend && !bearTrend
      : bearTrend && !bullTrend;

  let setupRole: DiamondSetupRole = 'WATCH';
  if (hardBlocked) {
    setupRole = 'BLOCKED';
  } else if (latest?.kind === 'BULL' && alignedWithTrend) {
    setupRole = 'TREND_ENTRY_BUY';
  } else if (latest?.kind === 'BEAR' && alignedWithTrend) {
    setupRole = 'TREND_ENTRY_SELL';
  } else if (latest !== null) {
    setupRole = 'COUNTER_TREND_TP';
  }

  const distancePct =
    latest && latest.price > 0
      ? Number((((spotPrice - latest.price) / latest.price) * 100).toFixed(2))
      : null;

  const isSellingNow = report.ksi.bias === 'RED' || spotPrice < report.op.price;
  const kcbLevel = isSellingNow
    ? report.diamond.supportLine
    : report.diamond.resistanceLine;

  const z = report.zoneLock?.activeZone ?? null;
  const zoneStatus: DiamondScannerItem['zoneStatus'] = z
    ? z.bias === 'LONG'
      ? 'LOCKED_LONG'
      : 'LOCKED_SHORT'
    : 'ANALYZING';

  return {
    id: `${symbol}_${timeframe}`,
    symbol,
    timeframe,
    spotPrice,
    change24hPct,
    latestDiamond: latest?.kind ?? null,
    latestPrice: latest?.price ?? null,
    latestTime: latest?.time ?? null,
    barsAgo: latest?.barsAgo ?? null,
    distancePct,
    diamondScore: latest?.score ?? report.diamond.qualityScore ?? 0,
    diamondReason:
      latest?.reason ??
      (report.diamond.trapWarning ? report.diamond.trapWarning : 'No confirmed Diamond in lookback'),
    bullCount,
    bearCount,
    filteredFakeCount: report.diamond.filteredFakeCount ?? 0,
    alignedWithTrend,
    setupRole,
    verdict: report.verdict,
    readinessStage: entrySignals.readiness.stage,
    readinessScore: entrySignals.readiness.scorePct,
    readinessLabel: entrySignals.readiness.stageLabel,
    readinessLabelKm: entrySignals.readiness.stageLabelKm,
    tallyBuy: tally.buyCount,
    tallySell: tally.sellCount,
    tallyWait: tally.waitCount,
    tallyTotal: tally.total,
    tallyCompact: tally.compactTag,
    tallyDominant: tally.dominant,
    opPrice: report.op.price,
    mlpPrice: report.mlp.price,
    pivot01: report.diamond.activeLine,
    kcbLevel,
    invalidationSL: z ? z.invalidation : report.tradeMap?.stopLoss ?? report.diamond.invalidation ?? null,
    tp1: z ? z.tp1 : report.tradeMap?.tp1 ?? null,
    zoneStatus,
    zoneRevision: z?.revision ?? null,
    m5Locked,
    newsBlocked,
    trapWarning,
    recentDiamonds,
    scannedAt,
  };
}

export function filterDiamondSetups(
  items: DiamondScannerItem[],
  filters: DiamondScannerFilters
): DiamondScannerItem[] {
  const maxFresh = filters.maxFreshBars ?? 8;
  const filtered = items.filter((item) => {
    if (filters.symbol !== 'ALL' && item.symbol !== filters.symbol) return false;
    if (filters.timeframes.length > 0 && !filters.timeframes.includes(item.timeframe)) {
      return false;
    }
    if (filters.type !== 'ALL' && item.latestDiamond !== filters.type) return false;
    if (filters.alignedOnly && !item.alignedWithTrend) return false;
    if (filters.freshOnly && (item.barsAgo === null || item.barsAgo > maxFresh)) {
      return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (filters.sortBy === 'score') {
      return (
        b.diamondScore - a.diamondScore ||
        (a.barsAgo ?? 999) - (b.barsAgo ?? 999)
      );
    }
    if (filters.sortBy === 'agreement') {
      const aDom = Math.max(a.tallyBuy, a.tallySell);
      const bDom = Math.max(b.tallyBuy, b.tallySell);
      return bDom - aDom || b.readinessScore - a.readinessScore;
    }
    // Default: freshest confirmed Diamond first (nulls last)
    return (
      (a.barsAgo ?? 999) - (b.barsAgo ?? 999) ||
      b.diamondScore - a.diamondScore
    );
  });
}
