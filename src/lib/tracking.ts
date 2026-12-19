import type { PerformanceStats, SignalOutcome, StoredSignal, SymbolPair, Timeframe } from './types.ts';

export function evaluateSignalOutcome(
  signal: StoredSignal,
  livePrice: number,
  now = Date.now()
): { outcome: SignalOutcome; exitPrice?: number; realizedRR?: number; changed: boolean } {
  if (signal.outcome !== 'OPEN' || signal.direction === 'NO_TRADE') {
    return { outcome: signal.outcome, changed: false };
  }

  const { entryPrice, stopLoss, tp1, tp2, tp3, rrTp1, rrTp2, rrTp3 } = signal.tradePlan;
  const isBuy = signal.direction === 'BUY';

  if (isBuy) {
    if (livePrice <= stopLoss) {
      return { outcome: 'SL_HIT', exitPrice: stopLoss, realizedRR: -1, changed: true };
    }
    if (livePrice >= tp3) {
      return { outcome: 'TP3_HIT', exitPrice: tp3, realizedRR: rrTp3, changed: true };
    }
    if (livePrice >= tp2) {
      return { outcome: 'TP2_HIT', exitPrice: tp2, realizedRR: rrTp2, changed: true };
    }
    if (livePrice >= tp1) {
      return { outcome: 'TP1_HIT', exitPrice: tp1, realizedRR: rrTp1, changed: true };
    }
  } else {
    if (livePrice >= stopLoss) {
      return { outcome: 'SL_HIT', exitPrice: stopLoss, realizedRR: -1, changed: true };
    }
    if (livePrice <= tp3) {
      return { outcome: 'TP3_HIT', exitPrice: tp3, realizedRR: rrTp3, changed: true };
    }
    if (livePrice <= tp2) {
      return { outcome: 'TP2_HIT', exitPrice: tp2, realizedRR: rrTp2, changed: true };
    }
    if (livePrice <= tp1) {
      return { outcome: 'TP1_HIT', exitPrice: tp1, realizedRR: rrTp1, changed: true };
    }
  }

  if (now >= signal.expiresAt && entryPrice > 0) {
    return { outcome: 'EXPIRED', exitPrice: livePrice, realizedRR: 0, changed: true };
  }

  return { outcome: 'OPEN', changed: false };
}

function isWinOutcome(outcome: SignalOutcome): boolean {
  return outcome === 'TP1_HIT' || outcome === 'TP2_HIT' || outcome === 'TP3_HIT';
}

export function computePerformanceStats(signals: StoredSignal[]): PerformanceStats {
  const actionable = signals.filter((s) => s.direction !== 'NO_TRADE');
  const openSignals = actionable.filter((s) => s.outcome === 'OPEN').length;
  const winsList = actionable.filter((s) => isWinOutcome(s.outcome));
  const lossesList = actionable.filter((s) => s.outcome === 'SL_HIT');
  const closedList = [...winsList, ...lossesList].sort((a, b) => (a.closedAt ?? a.createdAt) - (b.closedAt ?? b.createdAt));
  const expiredOrCancelled = signals.filter(
    (s) => s.outcome === 'EXPIRED' || s.outcome === 'CANCELLED'
  ).length;

  const wins = winsList.length;
  const losses = lossesList.length;
  const closedCount = wins + losses;
  const winRatePct = closedCount > 0 ? (wins / closedCount) * 100 : 0;

  let grossProfitR = 0;
  let grossLossR = 0;
  let cumulativeR = 0;
  let peakR = 0;
  let maxDrawdownR = 0;

  const equityCurve: PerformanceStats['equityCurve'] = [];

  closedList.forEach((s, idx) => {
    const r =
      typeof s.realizedRR === 'number'
        ? s.realizedRR
        : isWinOutcome(s.outcome)
        ? s.outcome === 'TP3_HIT'
          ? s.tradePlan.rrTp3
          : s.outcome === 'TP2_HIT'
          ? s.tradePlan.rrTp2
          : s.tradePlan.rrTp1
        : -1;

    if (r > 0) grossProfitR += r;
    else grossLossR += Math.abs(r);

    cumulativeR += r;
    if (cumulativeR > peakR) peakR = cumulativeR;
    const dd = peakR - cumulativeR;
    if (dd > maxDrawdownR) maxDrawdownR = dd;

    const dt = new Date(s.closedAt ?? s.createdAt);
    equityCurve.push({
      index: idx + 1,
      time: s.closedAt ?? s.createdAt,
      label: `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`,
      symbol: s.symbol,
      signalR: Number(r.toFixed(2)),
      cumulativeR: Number(cumulativeR.toFixed(2)),
    });
  });

  const avgRR = wins > 0 ? grossProfitR / wins : 0;
  const profitFactor =
    grossLossR > 0 ? grossProfitR / grossLossR : grossProfitR > 0 ? grossProfitR : 0;

  const buildSymbolBucket = (symbol: SymbolPair) => {
    const sub = actionable.filter((s) => s.symbol === symbol);
    const w = sub.filter((s) => isWinOutcome(s.outcome)).length;
    const l = sub.filter((s) => s.outcome === 'SL_HIT').length;
    const netR = sub.reduce((acc, s) => acc + (s.realizedRR ?? 0), 0);
    return {
      symbol,
      total: sub.length,
      wins: w,
      losses: l,
      winRatePct: w + l > 0 ? Number(((w / (w + l)) * 100).toFixed(1)) : 0,
      netR: Number(netR.toFixed(2)),
    };
  };

  const timeframes: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];
  const byTimeframe = timeframes.map((tf) => {
    const sub = actionable.filter((s) => s.timeframe === tf);
    const w = sub.filter((s) => isWinOutcome(s.outcome)).length;
    const l = sub.filter((s) => s.outcome === 'SL_HIT').length;
    const netR = sub.reduce((acc, s) => acc + (s.realizedRR ?? 0), 0);
    return {
      timeframe: tf,
      total: sub.length,
      wins: w,
      losses: l,
      winRatePct: w + l > 0 ? Number(((w / (w + l)) * 100).toFixed(1)) : 0,
      netR: Number(netR.toFixed(2)),
    };
  });

  const monthMap = new Map<string, { total: number; wins: number; losses: number; netR: number }>();
  for (const s of actionable) {
    const d = new Date(s.createdAt);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const bucket = monthMap.get(key) ?? { total: 0, wins: 0, losses: 0, netR: 0 };
    bucket.total++;
    if (isWinOutcome(s.outcome)) bucket.wins++;
    else if (s.outcome === 'SL_HIT') bucket.losses++;
    bucket.netR += s.realizedRR ?? 0;
    monthMap.set(key, bucket);
  }

  const byMonth = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, v]) => ({
      month,
      total: v.total,
      wins: v.wins,
      losses: v.losses,
      winRatePct: v.wins + v.losses > 0 ? Number(((v.wins / (v.wins + v.losses)) * 100).toFixed(1)) : 0,
      netR: Number(v.netR.toFixed(2)),
    }));

  return {
    totalSignals: signals.length,
    actionableSignals: actionable.length,
    closedSignals: closedCount,
    openSignals,
    wins,
    losses,
    expiredOrCancelled,
    winRatePct: Number(winRatePct.toFixed(1)),
    avgRR: Number(avgRR.toFixed(2)),
    profitFactor: Number(profitFactor.toFixed(2)),
    maxDrawdownR: Number(maxDrawdownR.toFixed(2)),
    netR: Number(cumulativeR.toFixed(2)),
    equityCurve,
    bySymbol: [buildSymbolBucket('XAUUSD'), buildSymbolBucket('BTCUSD')],
    byTimeframe,
    byMonth,
  };
}
