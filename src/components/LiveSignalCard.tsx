import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus, RefreshCw, Sparkles } from 'lucide-react';
import type { LLMProvider, StoredSignal } from '../lib/types.ts';
import { ConfidenceGauge } from './ConfidenceGauge.tsx';

function formatPrice(val: number, symbol: 'XAUUSD' | 'BTCUSD'): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

export function LiveSignalCard({
  signal,
  generating,
  onGenerate,
  onSendToRisk,
  llmProvider,
  autoSignal = true,
  onToggleAutoSignal,
}: {
  signal: StoredSignal;
  generating: boolean;
  onGenerate: () => void;
  onSendToRisk: (signal: StoredSignal) => void;
  llmProvider: LLMProvider | 'none';
  autoSignal?: boolean;
  onToggleAutoSignal?: () => void;
}) {
  const isBuy = signal.direction === 'BUY';
  const isSell = signal.direction === 'SELL';
  const accentText = isBuy
    ? 'text-emerald-400'
    : isSell
    ? 'text-rose-400'
    : 'text-sky-400';

  const DirIcon = isBuy ? ArrowUpRight : isSell ? ArrowDownRight : Minus;
  const plan = signal.tradePlan;

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5 sm:p-6">
      <AnimatePresence mode="wait">
        <motion.div
          key={`${signal.symbol}-${signal.timeframe}-${signal.direction}-${signal.combinedScore}`}
          initial={{ opacity: 0.4, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0.4, y: -4 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <ConfidenceGauge
                confidence={signal.confidence}
                direction={signal.direction}
                score={signal.combinedScore}
              />

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>{signal.symbol}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{signal.timeframe}</span>
                  <span aria-hidden="true">·</span>
                  <span>Smart Signal Engine</span>
                </div>

                <div className="flex items-center gap-2.5">
                  <DirIcon className={`h-7 w-7 ${accentText}`} />
                  <h2 className={`font-display text-3xl sm:text-4xl font-bold tracking-tight ${accentText}`}>
                    {signal.direction === 'NO_TRADE' ? 'NO TRADE' : signal.direction}
                  </h2>
                </div>

                <p className="text-sm text-slate-300 max-w-xl leading-relaxed">
                  {signal.reasons[0]}
                </p>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
                  <span>Entry Type: {plan.entryType}</span>
                  <span aria-hidden="true">·</span>
                  <span>ATR Risk: {plan.atrRiskMultiple}x</span>
                  <span aria-hidden="true">·</span>
                  <span>Min R:R Filter: 1:{plan.minRRRequired}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {onToggleAutoSignal && (
                <button
                  type="button"
                  onClick={onToggleAutoSignal}
                  className={`rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    autoSignal
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/12 bg-white/[0.03] text-slate-400 hover:text-white'
                  }`}
                >
                  Auto-Signal: {autoSignal ? 'ON' : 'OFF'}
                </button>
              )}
              <button
                type="button"
                onClick={onGenerate}
                disabled={generating}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-xs font-semibold text-neutral-950 transition-colors hover:bg-amber-300 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {generating ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {generating
                  ? 'Evaluating...'
                  : llmProvider !== 'none'
                  ? 'Refresh & Save Signal'
                  : 'Evaluate & Save Signal'}
              </button>
              <button
                type="button"
                onClick={() => onSendToRisk(signal)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.06] cursor-pointer whitespace-nowrap"
              >
                Size Position
              </button>
            </div>
          </div>

          {/* Entry / SL / TP Levels */}
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px overflow-hidden rounded-lg bg-white/[0.08] border border-white/[0.08]">
            <LevelCell
              label="Entry Zone"
              value={`${formatPrice(plan.entryZoneLow, signal.symbol)} – ${formatPrice(plan.entryZoneHigh, signal.symbol)}`}
              sub={plan.entryType}
              valueClass="text-white"
            />
            <LevelCell
              label="Stop Loss"
              value={formatPrice(plan.stopLoss, signal.symbol)}
              sub="ATR + Structure"
              valueClass="text-rose-400"
            />
            <LevelCell
              label="Invalidation"
              value={formatPrice(plan.invalidationPrice, signal.symbol)}
              sub="Close beyond"
              valueClass="text-slate-300"
            />
            <LevelCell
              label="Take Profit 1"
              value={formatPrice(plan.tp1, signal.symbol)}
              sub={`R:R 1:${plan.rrTp1}`}
              valueClass="text-emerald-400"
            />
            <LevelCell
              label="Take Profit 2"
              value={formatPrice(plan.tp2, signal.symbol)}
              sub={`R:R 1:${plan.rrTp2}`}
              valueClass="text-emerald-400"
            />
            <LevelCell
              label="Take Profit 3"
              value={formatPrice(plan.tp3, signal.symbol)}
              sub={`R:R 1:${plan.rrTp3}`}
              valueClass="text-emerald-300"
            />
          </div>

          {/* Per-module weighted score breakdown */}
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {signal.modules.map((m) => {
              const positive = m.score > 0;
              const neutral = Math.abs(m.score) < 6;
              const widthPct = Math.min(100, Math.abs(m.score));
              return (
                <div
                  key={m.key}
                  className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-200 truncate">
                      {m.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {Math.round(m.weight * 100)}%
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between font-mono tabular-nums">
                    <span
                      className={`text-lg font-semibold ${
                        neutral
                          ? 'text-sky-400'
                          : positive
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {m.score > 0 ? `+${m.score}` : m.score}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Conf {m.confidence}%
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        neutral
                          ? 'bg-sky-400'
                          : positive
                          ? 'bg-emerald-400'
                          : 'bg-rose-400'
                      }`}
                      style={{ width: `${Math.max(4, widthPct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {signal.warnings.length > 0 && (
            <div className="mt-4 flex flex-col gap-1.5 rounded-lg bg-amber-500/[0.07] border border-amber-400/20 px-3.5 py-2.5 text-xs text-amber-200">
              {signal.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}

function LevelCell({
  label,
  value,
  sub,
  valueClass,
}: {
  label: string;
  value: string;
  sub: string;
  valueClass: string;
}) {
  return (
    <div className="bg-[#0D1117] px-3.5 py-3">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className={`mt-1 font-mono text-xs sm:text-sm font-semibold tabular-nums ${valueClass}`}>
        {value}
      </div>
      <div className="mt-0.5 font-mono text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}
