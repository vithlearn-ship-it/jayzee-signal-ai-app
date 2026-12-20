import {
  Activity,
  BookOpen,
  BrainCircuit,
  Droplets,
  Newspaper,
  Plus,
  Trash2,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  AIModuleKind,
  AIModuleResult,
  LLMProvider,
  SymbolPair,
  Timeframe,
  TradeJournalEntry,
} from '../lib/types.ts';

interface ModuleMeta {
  id: AIModuleKind;
  label: string;
  shortDesc: string;
  icon: typeof BrainCircuit;
  accent: string;
}

const MODULES: ModuleMeta[] = [
  {
    id: 'market_analyst',
    label: 'AI Market Analyst',
    shortDesc: 'Multi-timeframe regime, EMA/RSI/MACD synthesis & trigger levels.',
    icon: BrainCircuit,
    accent: 'text-amber-400',
  },
  {
    id: 'order_flow',
    label: 'Order Flow AI',
    shortDesc: 'Footprint delta, CVD slope, aggressive absorption & timing.',
    icon: Activity,
    accent: 'text-emerald-400',
  },
  {
    id: 'news_sentiment',
    label: 'News Sentiment AI',
    shortDesc: 'Macro & crypto catalysts, Fed/CPI/NFP risk & narrative shift.',
    icon: Newspaper,
    accent: 'text-sky-400',
  },
  {
    id: 'liquidity',
    label: 'Liquidity AI',
    shortDesc: 'Order-book walls, stop-sweep magnets & session volatility.',
    icon: Droplets,
    accent: 'text-orange-400',
  },
  {
    id: 'trade_journal',
    label: 'AI Trade Journal',
    shortDesc: 'Log trades & run AI coaching against your real tracked outcomes.',
    icon: BookOpen,
    accent: 'text-violet-400',
  },
];

const TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];

function stanceTone(stance: AIModuleResult['stance']): string {
  if (stance === 'BULLISH') return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
  if (stance === 'BEARISH') return 'text-rose-400 border-rose-500/30 bg-rose-500/10';
  if (stance === 'CAUTION') return 'text-amber-400 border-amber-500/30 bg-amber-500/10';
  return 'text-sky-400 border-sky-500/30 bg-sky-500/10';
}

export function AISuitePage({
  symbol,
  onSymbolChange,
  initialModule = 'market_analyst',
}: {
  symbol: SymbolPair;
  onSymbolChange: (sym: SymbolPair) => void;
  initialModule?: AIModuleKind;
}) {
  const [activeModule, setActiveModule] = useState<AIModuleKind>(initialModule);
  const [timeframe, setTimeframe] = useState<Timeframe>('H1');
  const [llmStatus, setLlmStatus] = useState<{
    anthropic: boolean;
    groq: boolean;
    openrouter: boolean;
    gemini: boolean;
    activeProvider: LLMProvider | 'none';
  } | null>(null);

  const [results, setResults] = useState<Partial<Record<AIModuleKind, AIModuleResult>>>({});
  const [loadingModule, setLoadingModule] = useState<AIModuleKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoRun, setAutoRun] = useState(true);
  const inFlightKeyRef = useRef<string | null>(null);
  const completedKeysRef = useRef<Set<string>>(new Set());

  // Trade Journal state
  const [journalEntries, setJournalEntries] = useState<TradeJournalEntry[]>([]);
  const [journalNote, setJournalNote] = useState('');
  const journalNoteRef = useRef('');
  journalNoteRef.current = journalNote;
  const [entryDirection, setEntryDirection] = useState<TradeJournalEntry['direction']>('BUY');
  const [entryOutcome, setEntryOutcome] = useState<TradeJournalEntry['outcome']>('OPEN');
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setActiveModule(initialModule);
  }, [initialModule]);

  const loadStatusAndJournal = useCallback(async () => {
    try {
      const [statusRes, journalRes] = await Promise.all([
        fetch('/api/ai/status'),
        fetch('/api/journal'),
      ]);
      if (statusRes.ok) {
        setLlmStatus(await statusRes.json());
      }
      if (journalRes.ok) {
        const data = (await journalRes.json()) as { entries: TradeJournalEntry[] };
        setJournalEntries(data.entries);
      }
    } catch {
      // handled gracefully by UI state
    }
  }, []);

  useEffect(() => {
    void loadStatusAndJournal();
  }, [loadStatusAndJournal]);

  const handleRunModule = useCallback(
    async (mod: AIModuleKind, force = false) => {
      if (!llmStatus) return;
      const key = `${mod}:${symbol}:${timeframe}:${llmStatus.activeProvider}`;
      if (!force && (inFlightKeyRef.current === key || completedKeysRef.current.has(key))) {
        return;
      }
      inFlightKeyRef.current = key;
      setLoadingModule(mod);
      setError(null);
      const useQuant = llmStatus.activeProvider === 'none';
      const endpoint = useQuant ? '/api/quant/module' : '/api/ai/module';
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            module: mod,
            symbol,
            timeframe,
            journalNote:
              mod === 'trade_journal' && journalNoteRef.current.trim()
                ? journalNoteRef.current.trim()
                : undefined,
          }),
        });
        const body = (await res.json()) as AIModuleResult & { error?: string };
        if (!res.ok) {
          throw new Error(body.error || 'Failed to run analysis module.');
        }
        completedKeysRef.current.add(key);
        setResults((prev) => ({ ...prev, [mod]: body }));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to execute analysis module.');
      } finally {
        if (inFlightKeyRef.current === key) {
          inFlightKeyRef.current = null;
        }
        setLoadingModule(null);
      }
    },
    [llmStatus, symbol, timeframe]
  );

  // Clear cached module outputs whenever pair or timeframe changes
  useEffect(() => {
    setResults({});
    completedKeysRef.current.clear();
  }, [symbol, timeframe]);

  // Automatically execute the active module when ready or switched
  useEffect(() => {
    if (!autoRun || !llmStatus) return;
    void handleRunModule(activeModule, false);
  }, [autoRun, llmStatus, activeModule, symbol, timeframe, handleRunModule]);

  // Background auto-refresh every 3 minutes while tab is visible
  useEffect(() => {
    if (!autoRun || !llmStatus) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void handleRunModule(activeModule, true);
      }
    }, 180_000);
    return () => window.clearInterval(timer);
  }, [autoRun, llmStatus, activeModule, handleRunModule]);

  const handleSaveJournal = async (e: FormEvent) => {
    e.preventDefault();
    if (journalNote.trim().length < 5) {
      setError('Please enter at least 5 characters for your trade journal note.');
      return;
    }
    setSavingNote(true);
    setError(null);
    try {
      const res = await fetch('/api/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          direction: entryDirection,
          outcome: entryOutcome,
          note: journalNote.trim(),
        }),
      });
      const body = (await res.json()) as { entry?: TradeJournalEntry; error?: string };
      if (!res.ok || !body.entry) {
        throw new Error(body.error || 'Failed to save trade journal entry.');
      }
      setJournalEntries((prev) => [body.entry!, ...prev]);
      setJournalNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save journal entry.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteJournal = async (id: string) => {
    const res = await fetch(`/api/journal/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setJournalEntries((prev) => prev.filter((j) => j.id !== id));
    }
  };

  const activeMeta = MODULES.find((m) => m.id === activeModule) ?? MODULES[0];
  const currentResult = results[activeModule];
  const isUnconfigured = llmStatus?.activeProvider === 'none';

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header & Pair/Timeframe Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-white/[0.08] pb-5">
        <div>
          <p className="text-xs font-medium tracking-wide text-amber-400">
            JayZee AI Intelligence Suite
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Five Specialized AI Desk Modules
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Schema-validated analysis powered strictly by live market feeds, order-book walls,
            footprint flow, RSS headlines, and your real tracked outcomes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1 border border-white/[0.06]">
            {(['XAUUSD', 'BTCUSD'] as const).map((pair) => (
              <button
                key={pair}
                type="button"
                onClick={() => onSymbolChange(pair)}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  symbol === pair
                    ? pair === 'XAUUSD'
                      ? 'bg-amber-400 text-neutral-950'
                      : 'bg-orange-500 text-neutral-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {pair}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1 border border-white/[0.06]">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-white/[0.14] text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Free Built-in Quantitative Engine Notice (No Card / API Key Required) */}
      {isUnconfigured && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3 text-xs text-emerald-100">
          <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
          <div className="space-y-0.5">
            <p className="font-semibold text-emerald-300">
              Free Built-in Quantitative Engine Active (No Credit Card Needed)
            </p>
            <p className="text-emerald-100/80">
              All 5 modules run live right now using deterministic calculations from real market
              data, order-book walls, footprint delta, RSS news, and your stored outcomes. Optional
              free LLM keys (<code className="font-mono text-emerald-300">GROQ_API_KEY</code> or{' '}
              <code className="font-mono text-emerald-300">OPENROUTER_API_KEY</code>) or paid keys
              can be added anytime.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Module Selector Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {MODULES.map((mod) => {
          const Icon = mod.icon;
          const active = activeModule === mod.id;
          return (
            <button
              key={mod.id}
              type="button"
              onClick={() => {
                setActiveModule(mod.id);
                setError(null);
              }}
              className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                active
                  ? 'border-amber-400/50 bg-[#151A22]'
                  : 'border-white/[0.08] bg-[#11151B] hover:border-white/[0.16]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon className={`h-4 w-4 ${mod.accent}`} />
                {results[mod.id] && (
                  <span className="font-mono text-[10px] text-emerald-400">Ready</span>
                )}
              </div>
              <div className="mt-2.5 font-display text-sm font-semibold text-white">
                {mod.label}
              </div>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">{mod.shortDesc}</p>
            </button>
          );
        })}
      </div>

      {/* Active Module Workspace */}
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr] items-start">
        {/* Left: Structured AI Result Panel */}
        <section className="rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
            <div className="flex items-center gap-3">
              <activeMeta.icon className={`h-5 w-5 ${activeMeta.accent}`} />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  {activeMeta.label} · {symbol} {timeframe}
                </h2>
                <p className="text-xs text-slate-400">{activeMeta.shortDesc}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAutoRun((v) => !v)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  autoRun
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
                }`}
              >
                Auto-Run: {autoRun ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() => void handleRunModule(activeModule, true)}
                disabled={loadingModule === activeModule}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-neutral-950 transition-colors hover:bg-amber-300 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {loadingModule === activeModule
                  ? 'Running...'
                  : currentResult
                  ? 'Refresh Now'
                  : isUnconfigured
                  ? `Run ${activeMeta.label} (Free)`
                  : `Run ${activeMeta.label}`}
              </button>
            </div>
          </div>

          <div className="p-5">
            {loadingModule === activeModule ? (
              <div className="space-y-4 animate-pulse">
                <div className="h-7 w-2/3 rounded bg-white/[0.06]" />
                <div className="h-16 rounded bg-white/[0.05]" />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="h-14 rounded bg-white/[0.05]" />
                  <div className="h-14 rounded bg-white/[0.05]" />
                  <div className="h-14 rounded bg-white/[0.05]" />
                </div>
                <div className="h-24 rounded bg-white/[0.04]" />
              </div>
            ) : currentResult ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${stanceTone(
                        currentResult.stance
                      )}`}
                    >
                      {currentResult.stance}
                    </span>
                    <span className="font-mono text-xs text-slate-300 tabular-nums">
                      Score: {currentResult.score > 0 ? `+${currentResult.score}` : currentResult.score}
                    </span>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      Confidence: {currentResult.confidence}%
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {currentResult.provider === 'quant_engine'
                      ? 'QUANT ENGINE · Free Rule-Based'
                      : `${currentResult.provider.toUpperCase()} · ${currentResult.model}`}
                  </span>
                </div>

                <div>
                  <h3 className="font-display text-lg font-bold text-white">
                    {currentResult.headline}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                    {currentResult.summary}
                  </p>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {currentResult.metrics.map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5"
                    >
                      <div className="text-[11px] text-slate-400">{metric.label}</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-white tabular-nums">
                        {metric.value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Findings */}
                <div className="space-y-2">
                  <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Key Findings
                  </h4>
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-300">
                    {currentResult.findings.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Action Plan */}
                <div className="space-y-2">
                  <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Execution &amp; Action Plan
                  </h4>
                  <ol className="space-y-1.5 text-xs sm:text-sm text-slate-200">
                    {currentResult.actionPlan.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="font-mono text-xs font-semibold text-emerald-400 pt-0.5 shrink-0">
                          {idx + 1}.
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Risk Warnings */}
                {currentResult.riskWarnings.length > 0 && (
                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-4 py-3 space-y-1">
                    <div className="text-[11px] font-semibold text-amber-300">Risk Warnings</div>
                    {currentResult.riskWarnings.map((w, idx) => (
                      <p key={idx} className="text-xs text-amber-100/80">
                        {w}
                      </p>
                    ))}
                  </div>
                )}

                <div className="text-[11px] font-mono text-slate-500">
                  Generated {new Date(currentResult.generatedAt).toISOString().replace('T', ' ').slice(0, 19)} UTC
                </div>
              </div>
            ) : (
              <div className="py-12 text-center space-y-2">
                <activeMeta.icon className={`mx-auto h-8 w-8 ${activeMeta.accent} opacity-75`} />
                <h3 className="font-display text-sm font-semibold text-white">
                  Ready to run {activeMeta.label}
                </h3>
                <p className="mx-auto max-w-md text-xs text-slate-400 leading-relaxed">
                  Click <strong className="text-slate-200">Run {activeMeta.label}</strong> to pull
                  the latest live {symbol} {timeframe} snapshot and synthesize structured JSON
                  analysis.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Right: Trade Journal Logger & Saved Notes */}
        <section className="rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden">
          <div className="border-b border-white/[0.08] px-5 py-4">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-violet-400" />
              Trade Journal Log
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Saved notes are fed into AI Trade Journal coaching alongside real signal results.
            </p>
          </div>

          <form onSubmit={(e) => void handleSaveJournal(e)} className="p-5 space-y-3 border-b border-white/[0.06]">
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-400 space-y-1">
                <span>Direction</span>
                <select
                  value={entryDirection}
                  onChange={(e) => setEntryDirection(e.target.value as TradeJournalEntry['direction'])}
                  className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="BUY">BUY</option>
                  <option value="SELL">SELL</option>
                  <option value="OBSERVATION">Observation</option>
                </select>
              </label>

              <label className="text-xs text-slate-400 space-y-1">
                <span>Outcome</span>
                <select
                  value={entryOutcome}
                  onChange={(e) => setEntryOutcome(e.target.value as TradeJournalEntry['outcome'])}
                  className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="WIN">WIN</option>
                  <option value="LOSS">LOSS</option>
                  <option value="BREAKEVEN">BREAKEVEN</option>
                </select>
              </label>
            </div>

            <label className="block text-xs text-slate-400 space-y-1">
              <span>Trade Setup / Lesson Note</span>
              <textarea
                rows={3}
                value={journalNote}
                onChange={(e) => setJournalNote(e.target.value)}
                placeholder="e.g. Entered XAUUSD H1 pullback after liquidity sweep below Asian low..."
                className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none resize-none"
              />
            </label>

            <button
              type="submit"
              disabled={savingNote}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/[0.12] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {savingNote ? 'Saving...' : 'Save Journal Note'}
            </button>
          </form>

          <div className="divide-y divide-white/[0.05] max-h-[380px] overflow-y-auto">
            {journalEntries.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                No journal notes yet. Save your first {symbol} observation above.
              </div>
            ) : (
              journalEntries.map((entry) => (
                <div key={entry.id} className="px-5 py-3.5 space-y-1.5 hover:bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-white">{entry.symbol}</span>
                      <span className="text-slate-500">{entry.timeframe}</span>
                      <span
                        className={
                          entry.direction === 'BUY'
                            ? 'text-emerald-400'
                            : entry.direction === 'SELL'
                            ? 'text-rose-400'
                            : 'text-sky-400'
                        }
                      >
                        {entry.direction}
                      </span>
                      <span className="text-amber-300">{entry.outcome}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteJournal(entry.id)}
                      aria-label="Delete journal entry"
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{entry.note}</p>
                  <div className="font-mono text-[10px] text-slate-500">
                    {new Date(entry.createdAt).toISOString().replace('T', ' ').slice(0, 16)} UTC
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
