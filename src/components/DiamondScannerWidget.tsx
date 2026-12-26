import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Diamond,
  Filter,
  Lock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  filterDiamondSetups,
  type DiamondScannerItem,
  type DiamondScannerResponse,
} from '../lib/diamond-scanner.ts';
import type { UiLang } from '../lib/five-rule-i18n.ts';
import type { SymbolPair, TickerSnapshot, Timeframe } from '../lib/types.ts';

const ALL_TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];

function fmt(val: number | null, symbol: SymbolPair): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function roleMeta(role: DiamondScannerItem['setupRole'], lang: UiLang) {
  switch (role) {
    case 'TREND_ENTRY_BUY':
      return {
        label: lang === 'km' ? 'ចូល BUY តាម Trend' : 'Trend Entry BUY',
        cls: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10',
      };
    case 'TREND_ENTRY_SELL':
      return {
        label: lang === 'km' ? 'ចូល SELL តាម Trend' : 'Trend Entry SELL',
        cls: 'text-rose-300 border-rose-500/35 bg-rose-500/10',
      };
    case 'COUNTER_TREND_TP':
      return {
        label: lang === 'km' ? 'TP / ប្រឆាំង Trend' : 'Counter / TP',
        cls: 'text-amber-200 border-amber-400/30 bg-amber-500/10',
      };
    case 'BLOCKED':
      return {
        label: lang === 'km' ? 'ផ្អាក (Trap/Guard)' : 'Blocked / Guard',
        cls: 'text-rose-300 border-rose-500/40 bg-rose-500/15',
      };
    default:
      return {
        label: lang === 'km' ? 'តាមដាន' : 'Watch',
        cls: 'text-slate-300 border-white/[0.1] bg-white/[0.04]',
      };
  }
}

export function DiamondScannerWidget({
  liveTickers,
  activeTimeframe,
  activeSymbol,
  lang = 'en',
  onSelectSetup,
}: {
  liveTickers: Partial<Record<SymbolPair, TickerSnapshot>>;
  activeTimeframe: Timeframe;
  activeSymbol?: SymbolPair | 'ALL';
  lang?: UiLang;
  onSelectSetup: (symbol: SymbolPair, timeframe: Timeframe) => void;
}) {
  const [data, setData] = useState<DiamondScannerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  // Filter controls
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'BULL' | 'BEAR'>('ALL');
  const [symbolFilter, setSymbolFilter] = useState<'ALL' | SymbolPair>('ALL');
  const [tfFilter, setTfFilter] = useState<Timeframe[]>([]); // empty = all 5 timeframes
  const [alignedOnly, setAlignedOnly] = useState(false);
  const [freshOnly, setFreshOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'fresh' | 'score' | 'agreement'>('fresh');
  const inFlightRef = useRef(false);

  const fetchScan = useCallback(async (force = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/scanner/diamonds${force ? '?force=1' : ''}`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Scanner HTTP ${res.status}`);
      }
      const json = (await res.json()) as DiamondScannerResponse;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan Diamond setups.');
    } finally {
      setLoading(false);
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    void fetchScan(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchScan(false);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [fetchScan]);

  const toggleTimeframe = (tf: Timeframe) => {
    setTfFilter((prev) =>
      prev.includes(tf) ? prev.filter((item) => item !== tf) : [...prev, tf]
    );
  };

  // Overlay latest live SSE prices onto scanner rows so distance % stays live
  const liveItems = useMemo(() => {
    if (!data) return [];
    return data.items.map((item) => {
      const liveSpot = liveTickers[item.symbol]?.price;
      if (!liveSpot || liveSpot <= 0) return item;
      const dist =
        item.latestPrice && item.latestPrice > 0
          ? Number((((liveSpot - item.latestPrice) / item.latestPrice) * 100).toFixed(2))
          : item.distancePct;
      return {
        ...item,
        spotPrice: liveSpot,
        distancePct: dist,
      };
    });
  }, [data, liveTickers]);

  const filteredItems = useMemo(
    () =>
      filterDiamondSetups(liveItems, {
        type: typeFilter,
        symbol: symbolFilter,
        timeframes: tfFilter,
        alignedOnly,
        freshOnly,
        maxFreshBars: 8,
        sortBy,
      }),
    [liveItems, typeFilter, symbolFilter, tfFilter, alignedOnly, freshOnly, sortBy]
  );

  const summary = data?.summary;

  return (
    <section className="rounded-xl border border-white/[0.09] bg-[#0B0F17] overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0E131D] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/10">
              <Diamond className="h-3.5 w-3.5 text-cyan-300" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-white leading-tight">
                {lang === 'km'
                  ? 'ម៉ាស៊ីនស្កេន Diamond & Yellow Diamond ពហុ Timeframe'
                  : 'Diamond & Yellow Diamond Scanner'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'km'
                  ? 'ស្កេនសញ្ញាបិទទៀនពិត (M5–D1) លើ XAUUSD & BTCUSD — ចុចជួរដើម្បីបើកក្រាហ្វ'
                  : 'Real-time non-repainting setups across M5, M15, H1, H4, and D1 · click any row to jump'}
              </p>
            </div>
          </div>

          {summary && (
            <div className="hidden lg:flex items-center gap-3 border-l border-white/[0.08] pl-3 font-mono text-[11px] tabular-nums">
              <span className="text-cyan-300">
                ◆ {summary.bullDiamonds} {lang === 'km' ? 'ខៀវ' : 'Diamond'}
              </span>
              <span className="text-amber-300">
                ◆ {summary.bearYellowDiamonds} {lang === 'km' ? 'លឿង' : 'Yellow'}
              </span>
              <span className="text-emerald-400">
                {summary.alignedSetups}/{summary.totalScanned} {lang === 'km' ? 'តាម Trend' : 'Aligned'}
              </span>
              <span className="text-slate-400">
                {summary.freshSetups} {lang === 'km' ? 'ថ្មី ≤8b' : 'Fresh ≤8b'}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {data && (
            <span className="hidden sm:inline font-mono text-[10px] text-slate-500 tabular-nums">
              {new Date(data.scannedAt).toISOString().slice(11, 19)} UTC
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchScan(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/[0.09] transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            {lang === 'km' ? 'ស្កេន' : 'Scan'}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/[0.08] cursor-pointer"
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <>
          {/* Filter & Sort Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.06] bg-[#0A0D14] px-4 py-2.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-slate-500 font-mono text-[10px] uppercase tracking-wider">
                <Filter className="h-3 w-3" />
                {lang === 'km' ? 'តម្រង' : 'Filter'}
              </span>

              {/* Diamond Type */}
              <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-white/[0.02] p-0.5 font-mono text-[10.5px]">
                {([
                  { id: 'ALL', label: lang === 'km' ? 'ទាំងអស់' : 'All' },
                  { id: 'BULL', label: '◆ Diamond (BUY)' },
                  { id: 'BEAR', label: '◆ Yellow (SELL)' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTypeFilter(opt.id)}
                    className={`rounded px-2 py-0.5 font-semibold transition-colors cursor-pointer ${
                      typeFilter === opt.id
                        ? opt.id === 'BULL'
                          ? 'bg-cyan-400 text-neutral-950'
                          : opt.id === 'BEAR'
                          ? 'bg-amber-400 text-neutral-950'
                          : 'bg-white/[0.15] text-white'
                        : opt.id === 'BULL'
                        ? 'text-cyan-300/80 hover:text-cyan-200'
                        : opt.id === 'BEAR'
                        ? 'text-amber-300/80 hover:text-amber-200'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Symbol Filter */}
              <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-white/[0.02] p-0.5 font-mono text-[10.5px]">
                {(['ALL', 'XAUUSD', 'BTCUSD'] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => setSymbolFilter(sym)}
                    className={`rounded px-2 py-0.5 font-semibold transition-colors cursor-pointer ${
                      symbolFilter === sym
                        ? sym === 'XAUUSD'
                          ? 'bg-amber-400 text-neutral-950'
                          : sym === 'BTCUSD'
                          ? 'bg-orange-500 text-neutral-950'
                          : 'bg-white/[0.15] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sym === 'ALL' ? 'All Pairs' : sym === 'XAUUSD' ? 'XAU' : 'BTC'}
                  </button>
                ))}
              </div>

              {/* Timeframe Multi-Select */}
              <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-white/[0.02] p-0.5 font-mono text-[10.5px]">
                {ALL_TIMEFRAMES.map((tf) => {
                  const selected = tfFilter.includes(tf);
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => toggleTimeframe(tf)}
                      className={`rounded px-1.5 py-0.5 font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-emerald-400 text-neutral-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tf}
                    </button>
                  );
                })}
                {tfFilter.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTfFilter([])}
                    className="px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-white cursor-pointer"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
              <button
                type="button"
                onClick={() => setAlignedOnly((v) => !v)}
                className={`rounded border px-2 py-0.5 font-semibold transition-colors cursor-pointer ${
                  alignedOnly
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:text-white'
                }`}
              >
                {lang === 'km' ? 'តាម Trend ប៉ុណ្ណោះ' : 'Trend-Aligned'}
              </button>
              <button
                type="button"
                onClick={() => setFreshOnly((v) => !v)}
                className={`rounded border px-2 py-0.5 font-semibold transition-colors cursor-pointer ${
                  freshOnly
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                    : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:text-white'
                }`}
              >
                {lang === 'km' ? 'ថ្មី ≤8 ទៀន' : 'Fresh ≤8b'}
              </button>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'fresh' | 'score' | 'agreement')}
                aria-label="Sort setups"
                className="rounded border border-white/[0.1] bg-[#0D111A] px-2 py-0.5 text-[10.5px] text-slate-200 focus:outline-none focus:border-amber-400/50 cursor-pointer"
              >
                <option value="fresh">{lang === 'km' ? 'តម្រៀប: ថ្មីបំផុត' : 'Sort: Freshest'}</option>
                <option value="score">{lang === 'km' ? 'តម្រៀប: ពិន្ទុខ្ពស់' : 'Sort: Top Score'}</option>
                <option value="agreement">{lang === 'km' ? 'តម្រៀប: 12-Tool' : 'Sort: 12-Tool'}</option>
              </select>
            </div>
          </div>

          {error && (
            <div className="mx-4 my-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Live Scanner Results Table */}
          <div className="overflow-x-auto">
            {loading && !data ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400 animate-pulse">
                {lang === 'km'
                  ? 'កំពុងស្កេន Diamond & Yellow Diamond លើ XAUUSD & BTCUSD (M5–D1)...'
                  : 'Scanning real-time Diamond & Yellow Diamond setups across XAUUSD & BTCUSD (M5–D1)...'}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400">
                {lang === 'km'
                  ? 'គ្មានសញ្ញា Diamond ត្រូវនឹងតម្រងបច្ចុប្បន្នទេ។ សូមសាកល្បងបន្ធូរតម្រង។'
                  : 'No Diamond setups match your current filters. Clear a filter to view all timeframes.'}
              </div>
            ) : (
              <table className="w-full min-w-[820px] border-collapse text-left font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.06] bg-[#080B12] text-[9.5px] uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-2 font-semibold">{lang === 'km' ? 'គូ / TF' : 'Pair / TF'}</th>
                    <th className="px-3 py-2 font-semibold">{lang === 'km' ? 'តម្លៃផ្ទាល់' : 'Live Spot'}</th>
                    <th className="px-3 py-2 font-semibold">{lang === 'km' ? 'សញ្ញា Diamond' : 'Latest Signal'}</th>
                    <th className="px-3 py-2 font-semibold">{lang === 'km' ? 'តួនាទី' : 'Playbook Role'}</th>
                    <th className="px-3 py-2 font-semibold">{lang === 'km' ? 'ពិន្ទុ / Filter' : 'Score / Fakes'}</th>
                    <th className="px-3 py-2 font-semibold">12-Tool</th>
                    <th className="px-3 py-2 font-semibold">{lang === 'km' ? 'ត្រៀម Entry' : 'Readiness'}</th>
                    <th className="px-3 py-2 font-semibold">{lang === 'km' ? 'Pivot / SL' : 'Pivot / SL'}</th>
                    <th className="px-4 py-2 text-right font-semibold">{lang === 'km' ? 'បើក' : 'Open'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filteredItems.map((item) => {
                    const isBull = item.latestDiamond === 'BULL';
                    const isBear = item.latestDiamond === 'BEAR';
                    const role = roleMeta(item.setupRole, lang);
                    const isActive =
                      item.timeframe === activeTimeframe &&
                      (!activeSymbol || activeSymbol === 'ALL' || activeSymbol === item.symbol);

                    return (
                      <tr
                        key={item.id}
                        onClick={() => onSelectSetup(item.symbol, item.timeframe)}
                        className={`transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-amber-400/[0.05] hover:bg-amber-400/[0.09]'
                            : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        {/* Pair & TF */}
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-display text-xs font-bold ${
                                item.symbol === 'XAUUSD' ? 'text-amber-400' : 'text-orange-400'
                              }`}
                            >
                              {item.symbol}
                            </span>
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
                              {item.timeframe}
                            </span>
                            {item.zoneRevision !== null && (
                              <span
                                className={`inline-flex items-center gap-0.5 text-[9.5px] ${
                                  item.zoneStatus === 'LOCKED_LONG'
                                    ? 'text-emerald-400'
                                    : 'text-rose-400'
                                }`}
                              >
                                <Lock className="h-2.5 w-2.5" />
                                R#{item.zoneRevision}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Live Spot */}
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold text-white">
                            ${fmt(item.spotPrice, item.symbol)}
                          </div>
                          <div
                            className={`text-[9.5px] ${
                              item.change24hPct >= 0 ? 'text-emerald-400/85' : 'text-rose-400/85'
                            }`}
                          >
                            {item.change24hPct >= 0 ? '+' : ''}
                            {item.change24hPct.toFixed(2)}%
                          </div>
                        </td>

                        {/* Diamond / Yellow Diamond Signal */}
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {isBull ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-bold text-cyan-300">
                                <span className="inline-block h-2.5 w-2.5 rotate-45 rounded-[1px] bg-cyan-300 ring-1 ring-neutral-950" />
                                {lang === 'km' ? 'Diamond (BUY)' : 'Diamond (BUY)'}
                              </span>
                              <div className="text-[9.5px] text-slate-400">
                                {fmt(item.latestPrice, item.symbol)} · {item.barsAgo}b ago
                                {item.distancePct !== null && (
                                  <span className={item.distancePct >= 0 ? ' text-emerald-400' : ' text-rose-400'}>
                                    {' '}({item.distancePct >= 0 ? '+' : ''}{item.distancePct}%)
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : isBear ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-bold text-amber-300">
                                <span className="inline-block h-2.5 w-2.5 rotate-45 rounded-[1px] bg-orange-300 ring-1 ring-neutral-950" />
                                {lang === 'km' ? 'Yellow Diamond (SELL)' : 'Yellow Diamond (SELL)'}
                              </span>
                              <div className="text-[9.5px] text-slate-400">
                                {fmt(item.latestPrice, item.symbol)} · {item.barsAgo}b ago
                                {item.distancePct !== null && (
                                  <span className={item.distancePct >= 0 ? ' text-emerald-400' : ' text-rose-400'}>
                                    {' '}({item.distancePct >= 0 ? '+' : ''}{item.distancePct}%)
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>

                        {/* Playbook Role */}
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className={`inline-flex items-center rounded border px-2 py-0.5 font-sans text-[10px] font-semibold ${role.cls}`}>
                            {role.label}
                          </span>
                        </td>

                        {/* Quality Score / Filtered Fakeouts */}
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold text-white">
                            {item.diamondScore}%
                          </div>
                          <div className="text-[9.5px] text-slate-400">
                            <span className="text-cyan-300">{item.bullCount}B</span>
                            {' / '}
                            <span className="text-amber-300">{item.bearCount}Y</span>
                            {' · '}
                            <span className="text-rose-300">{item.filteredFakeCount}×</span>
                          </div>
                        </td>

                        {/* 12-Tool Live Tally */}
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <span className="text-emerald-400">{item.tallyBuy}B</span>
                            <span className="text-rose-400">{item.tallySell}S</span>
                            <span className="text-slate-500">{item.tallyWait}W</span>
                          </div>
                          <div className="mt-1 flex h-1 w-16 overflow-hidden rounded-full bg-white/[0.08]">
                            <div
                              className="h-full bg-emerald-400"
                              style={{ width: `${(item.tallyBuy / Math.max(item.tallyTotal, 1)) * 100}%` }}
                            />
                            <div
                              className="h-full bg-rose-400"
                              style={{ width: `${(item.tallySell / Math.max(item.tallyTotal, 1)) * 100}%` }}
                            />
                          </div>
                        </td>

                        {/* Readiness */}
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div
                            className={`font-sans text-[10.5px] font-semibold ${
                              item.readinessStage === 'TRIGGERED_BUY'
                                ? 'text-emerald-400'
                                : item.readinessStage === 'TRIGGERED_SELL'
                                ? 'text-rose-400'
                                : item.readinessStage === 'READY_BUY' || item.readinessStage === 'READY_SELL'
                                ? 'text-amber-300'
                                : item.readinessStage === 'NO_TRADE'
                                ? 'text-rose-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {lang === 'km' ? item.readinessLabelKm : item.readinessLabel}
                          </div>
                          <div className="text-[9.5px] text-slate-400">
                            {item.readinessScore}%
                          </div>
                        </td>

                        {/* Pivot / SL */}
                        <td className="px-3 py-2.5 whitespace-nowrap text-[10px]">
                          <div className="text-pink-300">P {fmt(item.pivot01, item.symbol)}</div>
                          <div className="text-amber-300/90">SL {fmt(item.invalidationSL, item.symbol)}</div>
                        </td>

                        {/* Jump Action */}
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-300">
                            {lang === 'km' ? 'ក្រាហ្វ' : 'Chart'}
                            <ArrowUpRight className="h-3 w-3" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}
