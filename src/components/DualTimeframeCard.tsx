import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  GitMerge,
  Minus,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DualTimeframeReport,
  DualTimeframeStatus,
  SignalDirection,
  SymbolPair,
  Timeframe,
  TimeframeSignalSummary,
} from '../lib/types.ts';

const TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];

const PRESET_PAIRS: Array<{ label: string; primary: Timeframe; confirm: Timeframe }> = [
  { label: 'M5 + M15', primary: 'M5', confirm: 'M15' },
  { label: 'M15 + H1', primary: 'M15', confirm: 'H1' },
  { label: 'H1 + H4', primary: 'H1', confirm: 'H4' },
  { label: 'H4 + D1', primary: 'H4', confirm: 'D1' },
];

function defaultConfirmFor(tf: Timeframe): Timeframe {
  switch (tf) {
    case 'M5':
      return 'M15';
    case 'M15':
      return 'H1';
    case 'H1':
      return 'H4';
    case 'H4':
      return 'D1';
    case 'D1':
      return 'H4';
  }
}

function formatPrice(val: number, symbol: SymbolPair): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function statusMeta(status: DualTimeframeStatus) {
  switch (status) {
    case 'STRONG_BUY':
      return {
        label: 'STRONG BUY',
        accent: 'text-emerald-400',
        border: 'border-emerald-500/35',
        topBar: 'from-emerald-500/80 via-emerald-400 to-amber-300/60',
        bgGlow: 'bg-emerald-500/[0.06]',
        barColor: 'bg-emerald-400',
        Icon: ArrowUpRight,
      };
    case 'STRONG_SELL':
      return {
        label: 'STRONG SELL',
        accent: 'text-rose-400',
        border: 'border-rose-500/35',
        topBar: 'from-rose-500/80 via-rose-400 to-orange-400/60',
        bgGlow: 'bg-rose-500/[0.06]',
        barColor: 'bg-rose-400',
        Icon: ArrowDownRight,
      };
    case 'PARTIAL_BULL':
      return {
        label: 'PARTIAL BULL',
        accent: 'text-emerald-300',
        border: 'border-emerald-500/20',
        topBar: 'from-emerald-500/60 via-sky-400/50 to-transparent',
        bgGlow: 'bg-emerald-500/[0.03]',
        barColor: 'bg-emerald-400/80',
        Icon: ArrowUpRight,
      };
    case 'PARTIAL_BEAR':
      return {
        label: 'PARTIAL BEAR',
        accent: 'text-rose-300',
        border: 'border-rose-500/20',
        topBar: 'from-rose-500/60 via-sky-400/50 to-transparent',
        bgGlow: 'bg-rose-500/[0.03]',
        barColor: 'bg-rose-400/80',
        Icon: ArrowDownRight,
      };
    case 'CONFLICT':
      return {
        label: 'CONFLICT · WAIT',
        accent: 'text-amber-400',
        border: 'border-amber-500/30',
        topBar: 'from-amber-500/80 via-orange-400/70 to-rose-500/40',
        bgGlow: 'bg-amber-500/[0.05]',
        barColor: 'bg-amber-400',
        Icon: ShieldAlert,
      };
    case 'NEUTRAL':
    default:
      return {
        label: 'NEUTRAL',
        accent: 'text-sky-400',
        border: 'border-white/[0.1]',
        topBar: 'from-sky-400/60 via-slate-500/40 to-transparent',
        bgGlow: 'bg-sky-500/[0.03]',
        barColor: 'bg-sky-400',
        Icon: Minus,
      };
  }
}

function directionTextClass(dir: SignalDirection): string {
  if (dir === 'BUY') return 'text-emerald-400';
  if (dir === 'SELL') return 'text-rose-400';
  return 'text-sky-400';
}

function TimeframeBox({
  role,
  summary,
  symbol,
}: {
  role: string;
  summary: TimeframeSignalSummary;
  symbol: SymbolPair;
}) {
  return (
    <div className="rounded-lg border border-white/[0.07] bg-[#0C1016] p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[11px] font-medium text-slate-400">{role}</div>
          <div className="mt-0.5 flex items-baseline gap-2.5">
            <span className="font-mono text-base font-bold text-white">
              {summary.timeframe}
            </span>
            <span
              className={`font-mono text-sm font-bold ${directionTextClass(
                summary.direction
              )}`}
            >
              {summary.direction === 'NO_TRADE' ? 'NO TRADE' : summary.direction}
            </span>
          </div>
        </div>
        <div className="text-right font-mono tabular-nums">
          <div className="text-[11px] text-slate-400">Score</div>
          <div
            className={`text-sm font-bold ${
              summary.score > 10
                ? 'text-emerald-400'
                : summary.score < -10
                ? 'text-rose-400'
                : 'text-sky-400'
            }`}
          >
            {summary.score >= 0 ? '+' : ''}
            {summary.score}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2.5 text-[11px]">
        <div>
          <div className="text-slate-500">Trend</div>
          <div className="mt-0.5 font-medium text-slate-200">{summary.trend}</div>
        </div>
        <div>
          <div className="text-slate-500">EMA Stack</div>
          <div className="mt-0.5 font-medium text-slate-200">
            {summary.emaAlignment}
          </div>
        </div>
        <div>
          <div className="text-slate-500">RSI 14</div>
          <div className="mt-0.5 font-mono tabular-nums text-slate-200">
            {summary.rsi14.toFixed(1)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
        <div>
          <div className="font-sans text-slate-500">Entry</div>
          <div className="text-slate-200">{formatPrice(summary.entryPrice, symbol)}</div>
        </div>
        <div>
          <div className="font-sans text-slate-500">SL</div>
          <div className="text-rose-400">{formatPrice(summary.stopLoss, symbol)}</div>
        </div>
        <div>
          <div className="font-sans text-slate-500">TP1</div>
          <div className="text-emerald-400">{formatPrice(summary.tp1, symbol)}</div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span>TF Confidence</span>
        <span className="font-mono font-semibold text-white tabular-nums">
          {summary.confidence}%
        </span>
      </div>

      {(summary.supertrend || summary.vwapPosition) && (
        <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2 text-[10px] font-mono tabular-nums">
          <div className="flex items-center justify-between">
            <span className="font-sans text-slate-500">ST</span>
            <span
              className={
                summary.supertrend === 'BULLISH'
                  ? 'text-emerald-400 font-semibold'
                  : 'text-rose-400 font-semibold'
              }
            >
              {summary.supertrend ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-sans text-slate-500">VWAP</span>
            <span
              className={
                summary.vwapPosition === 'ABOVE'
                  ? 'text-emerald-400 font-semibold'
                  : summary.vwapPosition === 'BELOW'
                  ? 'text-rose-400 font-semibold'
                  : 'text-sky-400 font-semibold'
              }
            >
              {summary.vwapPosition ? summary.vwapPosition.replace('_', ' ') : '—'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function DualTimeframeCard({
  symbol,
  primaryTf,
  onPrimaryTfChange,
  onReportUpdate,
}: {
  symbol: SymbolPair;
  primaryTf: Timeframe;
  onPrimaryTfChange?: (tf: Timeframe) => void;
  onReportUpdate?: (report: DualTimeframeReport | null) => void;
}) {
  const [confirmTf, setConfirmTf] = useState<Timeframe>(() =>
    defaultConfirmFor(primaryTf)
  );
  const [report, setReport] = useState<DualTimeframeReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const prevPrimaryRef = useRef<Timeframe>(primaryTf);
  const onReportUpdateRef = useRef(onReportUpdate);
  onReportUpdateRef.current = onReportUpdate;

  // Automatically re-pair higher confirmation timeframe when main dashboard TF changes
  useEffect(() => {
    if (prevPrimaryRef.current !== primaryTf) {
      prevPrimaryRef.current = primaryTf;
      setConfirmTf(defaultConfirmFor(primaryTf));
    }
  }, [primaryTf]);

  const fetchConfluence = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/signals/confluence?symbol=${symbol}&primary=${primaryTf}&confirm=${confirmTf}`
      );
      const data = (await res.json()) as DualTimeframeReport & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not compute dual-timeframe confirmation.');
      }
      setReport(data);
      onReportUpdateRef.current?.(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach confluence engine.'
      );
      onReportUpdateRef.current?.(null);
    } finally {
      setLoading(false);
    }
  }, [symbol, primaryTf, confirmTf]);

  useEffect(() => {
    void fetchConfluence();
  }, [fetchConfluence]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchConfluence();
    }, 180_000);
    return () => window.clearInterval(timer);
  }, [fetchConfluence]);

  const handlePreset = (p: Timeframe, c: Timeframe) => {
    if (p !== primaryTf) {
      prevPrimaryRef.current = p;
      onPrimaryTfChange?.(p);
    }
    setConfirmTf(c);
  };

  const meta = statusMeta(report?.status ?? 'NEUTRAL');
  const StatusIcon = meta.Icon;
  const scorePct = report
    ? Math.max(0, Math.min(100, ((report.confluenceScore + 100) / 200) * 100))
    : 50;
  const matchedCount = report
    ? report.checklist.filter((c) => c.matched).length
    : 0;

  return (
    <section
      className={`relative overflow-hidden rounded-xl border ${meta.border} bg-[#11151B]`}
    >
      <div className={`h-0.5 w-full bg-gradient-to-r ${meta.topBar}`} />

      <div className="p-5 sm:p-6 space-y-5">
        {/* Header & Pair Selector */}
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between border-b border-white/[0.07] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <GitMerge className="h-4 w-4 shrink-0" />
              <span>Dual-Timeframe Signal Confirmation</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              {symbol} · {primaryTf} Entry + {confirmTf} Confirmation
            </h2>
            <p className="text-xs text-slate-400">
              Combines 45% primary + 55% confirmation TF across Direction, Trend, EMA, RSI, Supertrend &amp; VWAP.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Combo Presets */}
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white/[0.04] p-1 border border-white/[0.06]">
              {PRESET_PAIRS.map((pair) => {
                const active =
                  pair.primary === primaryTf && pair.confirm === confirmTf;
                return (
                  <button
                    key={pair.label}
                    type="button"
                    onClick={() => handlePreset(pair.primary, pair.confirm)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-amber-400 text-neutral-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {pair.label}
                  </button>
                );
              })}
            </div>

            {/* Custom Confirm TF dropdown */}
            <label className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0C1016] px-2.5 py-1 text-[11px] text-slate-400">
              <span>Confirm</span>
              <select
                value={confirmTf}
                onChange={(e) => setConfirmTf(e.target.value as Timeframe)}
                className="bg-transparent font-mono font-semibold text-white outline-none cursor-pointer"
              >
                {TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf} className="bg-[#11151B] text-white">
                    {tf}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => void fetchConfluence()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-white/[0.06] cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              Sync
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {loading && !report ? (
          <div className="grid gap-4 lg:grid-cols-3 animate-pulse">
            <div className="h-44 rounded-lg bg-white/[0.04]" />
            <div className="h-44 rounded-lg bg-white/[0.04]" />
            <div className="h-44 rounded-lg bg-white/[0.04]" />
          </div>
        ) : report ? (
          <div className="space-y-5">
            {/* Combined Verdict Banner */}
            <div
              className={`flex flex-col gap-4 md:flex-row md:items-center md:justify-between rounded-lg border border-white/[0.07] ${meta.bgGlow} p-4 sm:p-5`}
            >
              <div className="space-y-1.5 max-w-xl">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 font-display text-2xl sm:text-[26px] font-bold tracking-tight ${meta.accent}`}
                  >
                    <StatusIcon className="h-6 w-6" />
                    {meta.label}
                  </span>
                  <span className="font-mono text-xs font-semibold text-slate-200 border-l border-white/[0.15] pl-3 tabular-nums">
                    {report.aligned ? '2/2 ALIGNED' : `${matchedCount}/4 FACTORS MATCH`}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {report.summary}
                </p>
              </div>

              <div className="flex items-center gap-6 shrink-0 border-t md:border-t-0 md:border-l border-white/[0.08] pt-3 md:pt-0 md:pl-6">
                <div>
                  <div className="text-[11px] text-slate-400">Combined Score</div>
                  <div
                    className={`font-mono text-2xl font-bold tabular-nums ${meta.accent}`}
                  >
                    {report.confluenceScore >= 0 ? '+' : ''}
                    {report.confluenceScore}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Confidence</div>
                  <div className="font-mono text-2xl font-bold text-white tabular-nums">
                    {report.confluenceConfidence}%
                  </div>
                </div>
              </div>
            </div>

            {/* Bipolar Score Meter */}
            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                <span>−100 Strong Bearish</span>
                <span>0 Neutral</span>
                <span>+100 Strong Bullish</span>
              </div>
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div className="absolute left-1/2 top-0 h-full w-px bg-white/25" />
                {report.confluenceScore >= 0 ? (
                  <div
                    className={`absolute top-0 left-1/2 h-full rounded-r-full transition-all duration-500 ${meta.barColor}`}
                    style={{ width: `${Math.max(2, scorePct - 50)}%` }}
                  />
                ) : (
                  <div
                    className={`absolute top-0 h-full rounded-l-full transition-all duration-500 ${meta.barColor}`}
                    style={{
                      left: `${scorePct}%`,
                      width: `${Math.max(2, 50 - scorePct)}%`,
                    }}
                  />
                )}
              </div>
            </div>

            {/* Primary vs Confirm Breakdown + 4-Row Checklist */}
            <div className="grid gap-4 lg:grid-cols-[1fr_1fr_1.15fr] items-stretch">
              <TimeframeBox
                role="Primary Execution (45%)"
                summary={report.primary}
                symbol={symbol}
              />
              <TimeframeBox
                role="Confirmation Filter (55%)"
                summary={report.confirm}
                symbol={symbol}
              />

              <div className="rounded-lg border border-white/[0.07] bg-[#0C1016] p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between border-b border-white/[0.06] pb-2.5 mb-2">
                    <span className="text-xs font-semibold text-white">
                      Confirmation Checklist
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-amber-400 tabular-nums">
                      {matchedCount} / {report.checklist.length}
                    </span>
                  </div>
                  <div className="divide-y divide-white/[0.05]">
                    {report.checklist.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-center justify-between gap-2 py-2.5 text-[11px]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {item.matched ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                          )}
                          <span className="text-slate-300 truncate">
                            {item.label}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] tabular-nums text-right whitespace-nowrap">
                          <span
                            className={
                              item.matched ? 'text-emerald-300' : 'text-slate-400'
                            }
                          >
                            {item.primaryVal}
                          </span>
                          <span className="mx-1 text-slate-600">/</span>
                          <span
                            className={
                              item.matched ? 'text-emerald-300' : 'text-rose-300'
                            }
                          >
                            {item.confirmVal}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-white/[0.05] text-[10px] font-mono text-slate-500 tabular-nums">
                  Synced {new Date(report.updatedAt).toISOString().slice(11, 19)} UTC
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
