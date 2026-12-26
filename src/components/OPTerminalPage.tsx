import {
  ArrowDownRight,
  ArrowUpRight,
  Columns2,
  Minus,
  RefreshCw,
  Rows2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getSavedUiLang,
  localizeArchetype,
  localizeRiskLabel,
  localizeVerdict,
  saveUiLang,
  type UiLang,
} from '../lib/five-rule-i18n.ts';
import { computeSignalToolTally } from '../lib/signal-counter.ts';
import type {
  FiveRuleVerdict,
  MarketSnapshotResponse,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
} from '../lib/types.ts';
import { DiamondScannerWidget } from './DiamondScannerWidget.tsx';
import { FiveRuleSystemPanel } from './FiveRuleSystemPanel.tsx';

const TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];

function fmt(val: number, symbol: SymbolPair): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function verdictPill(verdict?: FiveRuleVerdict) {
  switch (verdict) {
    case 'BUY_BIG':
      return { label: 'BUY BIG', cls: 'text-emerald-400', Icon: ArrowUpRight };
    case 'SELL_BIG':
      return { label: 'SELL BIG', cls: 'text-rose-400', Icon: ArrowDownRight };
    case 'BUY_SETUP':
      return { label: 'BUY SETUP', cls: 'text-yellow-300', Icon: ArrowUpRight };
    case 'SELL_SETUP':
      return { label: 'SELL SETUP', cls: 'text-rose-300', Icon: ArrowDownRight };
    default:
      return { label: 'WAIT', cls: 'text-sky-400', Icon: Minus };
  }
}

export function OPTerminalPage({
  liveTickers,
  sseConnected,
}: {
  liveTickers: Partial<Record<SymbolPair, TickerSnapshot>>;
  sseConnected: boolean;
}) {
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');
  const [viewMode, setViewMode] = useState<
    'dual_stack' | 'dual_split' | 'XAUUSD' | 'BTCUSD'
  >('dual_stack');
  const [lang, setLang] = useState<UiLang>(() => getSavedUiLang());
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [snapshots, setSnapshots] = useState<
    Partial<Record<SymbolPair, MarketSnapshotResponse>>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const fetchingRef = useRef(false);
  const chartsRef = useRef<HTMLDivElement | null>(null);

  const handleSelectScannerSetup = useCallback(
    (sym: SymbolPair, tf: Timeframe) => {
      setTimeframe(tf);
      setViewMode(sym);
      window.requestAnimationFrame(() => {
        chartsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    []
  );

  const toggleLang = (next: UiLang) => {
    setLang(next);
    saveUiLang(next);
  };

  const loadBoth = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const [xauRes, btcRes] = await Promise.all([
        fetch(`/api/market?symbol=XAUUSD&timeframe=${timeframe}`),
        fetch(`/api/market?symbol=BTCUSD&timeframe=${timeframe}`),
      ]);
      const next: Partial<Record<SymbolPair, MarketSnapshotResponse>> = {};
      if (xauRes.ok) next.XAUUSD = (await xauRes.json()) as MarketSnapshotResponse;
      if (btcRes.ok) next.BTCUSD = (await btcRes.json()) as MarketSnapshotResponse;
      if (!next.XAUUSD && !next.BTCUSD) {
        throw new Error('Could not load live XAUUSD or BTCUSD market feeds.');
      }
      setSnapshots((prev) => ({ ...prev, ...next }));
      setLastSync(Date.now());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach market data API.'
      );
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  }, [timeframe]);

  useEffect(() => {
    void loadBoth();
  }, [loadBoth]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadBoth();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadBoth]);

  const showXAU = viewMode !== 'BTCUSD';
  const showBTC = viewMode !== 'XAUUSD';
  const isSplit = viewMode === 'dual_split';

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-amber-400">
            <span
              className={`h-2 w-2 rounded-full ${
                sseConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span>{sseConnected ? 'LIVE API STREAM ACTIVE' : 'SYNCING STREAM'}</span>
            {lastSync && (
              <span className="text-slate-500">
                · Synced {new Date(lastSync).toISOString().slice(11, 19)} UTC
              </span>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {lang === 'km'
              ? 'ប្រព័ន្ធជួញដូរ 5 Rules (តម្លៃពិត)'
              : '5-Rule Live Trading Chart Terminal'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            {lang === 'km'
              ? 'រួមបញ្ចូល OP, 10-MA, MLP, KSI, Diamond, K Trend, Zone Lock និង Playbook នៅលើក្រាហ្វផ្សារផ្ទាល់ XAUUSD & BTCUSD។'
              : 'One unified real-price system combining OP, 10-MA Momentum Candles, MLP/Pivot 02, KSI Flow, Diamond Lines, K Trend, Zone Lock, and Playbook for XAUUSD & BTCUSD.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Timeframe Selector */}
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] p-1">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`rounded-md px-2.5 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-amber-400 text-neutral-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Layout Mode */}
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => setViewMode('dual_stack')}
              title="Stacked dual view"
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                viewMode === 'dual_stack'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Rows2 className="h-3.5 w-3.5" />
              Stack
            </button>
            <button
              type="button"
              onClick={() => setViewMode('dual_split')}
              title="Side-by-side dual view"
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                viewMode === 'dual_split'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              Split
            </button>
            <button
              type="button"
              onClick={() => setViewMode('XAUUSD')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                viewMode === 'XAUUSD'
                  ? 'bg-amber-400 text-neutral-950'
                  : 'text-amber-300/80 hover:text-amber-300'
              }`}
            >
              XAU
            </button>
            <button
              type="button"
              onClick={() => setViewMode('BTCUSD')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                viewMode === 'BTCUSD'
                  ? 'bg-orange-500 text-neutral-950'
                  : 'text-orange-300/80 hover:text-orange-300'
              }`}
            >
              BTC
            </button>
          </div>

          {/* Language Switcher: Khmer / English */}
          <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => toggleLang('km')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                lang === 'km'
                  ? 'bg-amber-400 text-neutral-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              ខ្មែរ
            </button>
            <button
              type="button"
              onClick={() => toggleLang('en')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                lang === 'en'
                  ? 'bg-amber-400 text-neutral-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-mono font-semibold transition-colors cursor-pointer ${
              autoRefresh
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-white/[0.1] bg-white/[0.03] text-slate-400'
            }`}
          >
            Auto: {autoRefresh ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => void loadBoth()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {/* Dual Market Quick Summary Cards */}
      <div className="grid gap-3 md:grid-cols-2">
        {(['XAUUSD', 'BTCUSD'] as const).map((sym) => {
          const snap = snapshots[sym];
          const ticker = liveTickers[sym] ?? snap?.ticker ?? null;
          const report = snap?.fiveRuleSystem;
          const v = verdictPill(report?.verdict);
          const Icon = v.Icon;
          const isFocused = viewMode === sym;
          const tally = computeSignalToolTally(report, ticker?.price);
          return (
            <button
              key={sym}
              type="button"
              onClick={() =>
                setViewMode((prev) => (prev === sym ? 'dual_stack' : sym))
              }
              className={`relative overflow-hidden flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-all duration-200 cursor-pointer ${
                isFocused
                  ? sym === 'XAUUSD'
                    ? 'border-amber-400/50 bg-[radial-gradient(ellipse_at_top_left,rgba(251,191,36,0.11),#11151B_72%)]'
                    : 'border-orange-500/50 bg-[radial-gradient(ellipse_at_top_left,rgba(249,115,22,0.11),#11151B_72%)]'
                  : 'border-white/[0.08] bg-[#11151B] hover:border-white/[0.18] hover:bg-[#141921]'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`font-display text-sm font-bold ${
                      sym === 'XAUUSD' ? 'text-amber-400' : 'text-orange-400'
                    }`}
                  >
                    {sym}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {timeframe}
                  </span>
                  {ticker?.source && (
                    <span className="hidden sm:inline truncate text-[11px] text-slate-500">
                      · {ticker.source}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 font-mono tabular-nums">
                  <span className="text-xl font-bold text-white">
                    {ticker ? `$${fmt(ticker.price, sym)}` : '—'}
                  </span>
                  {ticker && (
                    <span
                      className={`text-xs font-semibold ${
                        ticker.change24hPct >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {ticker.change24hPct >= 0 ? '+' : ''}
                      {ticker.change24hPct.toFixed(2)}%
                    </span>
                  )}
                  {tally.total > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-[10.5px]">
                      <span className="text-slate-600">·</span>
                      <span className="text-emerald-400 font-bold">{tally.buyCount}B</span>
                      <span className="text-rose-400 font-bold">{tally.sellCount}S</span>
                      <span className="text-slate-400">{tally.waitCount}W</span>
                    </span>
                  )}
                </div>
                {tally.total > 0 && (
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="flex h-1 w-28 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full bg-emerald-400"
                        style={{ width: `${(tally.buyCount / tally.total) * 100}%` }}
                      />
                      <div
                        className="h-full bg-rose-400"
                        style={{ width: `${(tally.sellCount / tally.total) * 100}%` }}
                      />
                    </div>
                    <span className="font-mono text-[9.5px] text-slate-400 tabular-nums">
                      {lang === 'km' ? tally.strengthLabelKm : tally.strengthLabel} ({tally.dominantCount}/{tally.total})
                    </span>
                  </div>
                )}
              </div>

              <div className="text-right font-mono tabular-nums space-y-0.5">
                <div className={`inline-flex items-center gap-1 font-display text-sm font-bold ${v.cls}`}>
                  <Icon className="h-4 w-4" />
                  {localizeVerdict(report?.verdict, lang)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {report
                    ? `${report.alignedCount}/5 · ${report.confidence}%${
                        report.synergy
                          ? ` · ${localizeRiskLabel(
                              report.synergy.riskMultiplier,
                              report.synergy.riskLabel,
                              lang
                            )}`
                          : ''
                      }`
                    : loading
                    ? 'Loading API...'
                    : 'Waiting for feed'}
                </div>
                {report && (
                  <div className="text-[10.5px] text-slate-300 font-sans truncate max-w-[280px]">
                    {report.synergy
                      ? localizeArchetype(
                          report.synergy.archetype,
                          report.synergy.archetypeLabel,
                          lang
                        )
                      : ''}
                    {report.kTrend ? (
                      <>
                        {' · '}
                        <span
                          className={`font-mono font-semibold ${
                            report.kTrend.score >= 22
                              ? 'text-emerald-400'
                              : report.kTrend.score <= -22
                              ? 'text-rose-400'
                              : 'text-slate-300'
                          }`}
                        >
                          KT {report.kTrend.score >= 0 ? `+${report.kTrend.score}` : report.kTrend.score}
                        </span>
                      </>
                    ) : null}
                    {report.zoneLock?.activeZone ? (
                      <>
                        {' · '}
                        <span className="font-mono text-emerald-400">
                          R#{report.zoneLock.activeZone.revision}
                        </span>
                      </>
                    ) : null}
                    {timeframe === 'M5' && report.m5Guard ? (
                      <>
                        {' · '}
                        <span
                          className={`font-mono ${
                            report.m5Guard.status === 'NOISE_LOCKOUT'
                              ? 'text-rose-400 font-bold'
                              : 'text-amber-300'
                          }`}
                        >
                          M5 {report.m5Guard.passedCount}/{report.m5Guard.totalChecks}
                        </span>
                      </>
                    ) : null}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Multi-Timeframe Diamond & Yellow Diamond Scanner */}
      <DiamondScannerWidget
        liveTickers={liveTickers}
        activeTimeframe={timeframe}
        activeSymbol={viewMode === 'XAUUSD' || viewMode === 'BTCUSD' ? viewMode : 'ALL'}
        lang={lang}
        onSelectSetup={handleSelectScannerSetup}
      />

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Unified 5-Rule Real-Price Trading Charts */}
      <div ref={chartsRef} className={isSplit ? 'grid gap-6 xl:grid-cols-2 items-start' : 'space-y-6'}>
        {showXAU && (
          snapshots.XAUUSD?.fiveRuleSystem ? (
            <FiveRuleSystemPanel
              report={snapshots.XAUUSD.fiveRuleSystem}
              symbol="XAUUSD"
              timeframe={timeframe}
              spotPrice={liveTickers.XAUUSD?.price ?? snapshots.XAUUSD.ticker.price}
              liveTicker={liveTickers.XAUUSD ?? snapshots.XAUUSD.ticker}
              sourceLabel={snapshots.XAUUSD.ticker.source}
              compact={isSplit}
              lang={lang}
            />
          ) : (
            <div className="flex h-[420px] items-center justify-center rounded-xl border border-white/[0.08] bg-[#11151B] text-xs text-slate-400 animate-pulse">
              Loading live XAUUSD 5-Rule API data...
            </div>
          )
        )}

        {showBTC && (
          snapshots.BTCUSD?.fiveRuleSystem ? (
            <FiveRuleSystemPanel
              report={snapshots.BTCUSD.fiveRuleSystem}
              symbol="BTCUSD"
              timeframe={timeframe}
              spotPrice={liveTickers.BTCUSD?.price ?? snapshots.BTCUSD.ticker.price}
              liveTicker={liveTickers.BTCUSD ?? snapshots.BTCUSD.ticker}
              sourceLabel={snapshots.BTCUSD.ticker.source}
              compact={isSplit}
              lang={lang}
            />
          ) : (
            <div className="flex h-[420px] items-center justify-center rounded-xl border border-white/[0.08] bg-[#11151B] text-xs text-slate-400 animate-pulse">
              Loading live BTCUSD 5-Rule API data...
            </div>
          )
        )}
      </div>
    </div>
  );
}
