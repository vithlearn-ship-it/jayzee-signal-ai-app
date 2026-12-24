import {
  Activity,
  AlertTriangle,
  BookOpen,
  BrainCircuit,
  Droplets,
  Newspaper,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AIModuleKind,
  DualTimeframeReport,
  LLMAnalysis,
  MarketSnapshotResponse,
  ModuleWeightConfig,
  StoredSignal,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
} from '../lib/types.ts';
import { DualTimeframeCard } from './DualTimeframeCard.tsx';
import { FiveRuleSystemPanel } from './FiveRuleSystemPanel.tsx';
import { FootprintPanel } from './FootprintPanel.tsx';
import { HeatmapPanel } from './HeatmapPanel.tsx';
import { LiveSignalCard } from './LiveSignalCard.tsx';
import { MarketAnalysisPanel } from './MarketAnalysisPanel.tsx';
import { MarketScene3D } from './MarketScene3D.tsx';
import { NewsPanel } from './NewsPanel.tsx';
import { RiskCalculator, type RiskPreset } from './RiskCalculator.tsx';
import { TechnicalPanel } from './TechnicalPanel.tsx';
import { TradingViewChart } from './TradingViewChart.tsx';

function formatPrice(val: number, symbol: SymbolPair) {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

export function DashboardPage({
  symbol,
  onSymbolChange,
  liveTickers,
  sseConnected,
  onOpenPerformance,
  onOpenAIModule,
  onOpenFiveRuleTerminal,
}: {
  symbol: SymbolPair;
  onSymbolChange: (sym: SymbolPair) => void;
  liveTickers: Partial<Record<SymbolPair, TickerSnapshot>>;
  sseConnected: boolean;
  onOpenPerformance: () => void;
  onOpenAIModule?: (mod: AIModuleKind) => void;
  onOpenFiveRuleTerminal?: () => void;
}) {
  const [timeframe, setTimeframe] = useState<Timeframe>('H1');
  const [snapshot, setSnapshot] = useState<MarketSnapshotResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [llmAnalysis, setLlmAnalysis] = useState<LLMAnalysis | null>(null);
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  const [recentSignals, setRecentSignals] = useState<StoredSignal[]>([]);
  const [riskPreset, setRiskPreset] = useState<RiskPreset | null>(null);
  const [showWeights, setShowWeights] = useState(false);
  const [weightsDraft, setWeightsDraft] = useState<ModuleWeightConfig | null>(null);
  const [autoSignal, setAutoSignal] = useState(true);
  const [confluenceReport, setConfluenceReport] = useState<DualTimeframeReport | null>(null);
  const lastAutoSignalRef = useRef<string | null>(null);
  const recentSignalsRef = useRef<StoredSignal[]>([]);
  recentSignalsRef.current = recentSignals;

  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const prevPriceRef = useRef<number | null>(null);
  const riskSectionRef = useRef<HTMLDivElement>(null);

  const liveTicker = liveTickers[symbol] ?? snapshot?.ticker ?? null;

  useEffect(() => {
    if (!liveTicker) return;
    if (prevPriceRef.current !== null && prevPriceRef.current !== liveTicker.price) {
      setPriceFlash(liveTicker.price > prevPriceRef.current ? 'up' : 'down');
      const timer = setTimeout(() => setPriceFlash(null), 650);
      prevPriceRef.current = liveTicker.price;
      return () => clearTimeout(timer);
    }
    prevPriceRef.current = liveTicker.price;
  }, [liveTicker?.price, symbol]);

  useEffect(() => {
    prevPriceRef.current = null;
    lastAutoAnalysisRef.current = null;
    lastAutoSignalRef.current = null;
    setLlmAnalysis(null);
    setLlmError(null);
    setSavedNotice(null);
  }, [symbol, timeframe]);

  const fetchSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mktRes, sigRes] = await Promise.all([
        fetch(`/api/market?symbol=${symbol}&timeframe=${timeframe}`),
        fetch(`/api/signals?symbol=${symbol}`),
      ]);
      if (!mktRes.ok) {
        const body = (await mktRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Failed to load live market snapshot.');
      }
      const data = (await mktRes.json()) as MarketSnapshotResponse;
      setSnapshot(data);
      setWeightsDraft(data.weights);

      if (sigRes.ok) {
        const sData = (await sigRes.json()) as { signals: StoredSignal[] };
        setRecentSignals(sData.signals.slice(0, 6));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach market data API.');
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe]);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  const lastAutoAnalysisRef = useRef<string | null>(null);

  const handleRunAnalysis = useCallback(
    async (snap?: MarketSnapshotResponse) => {
      const target = snap ?? snapshot;
      setLlmLoading(true);
      setLlmError(null);
      const useQuant = !target || target.llmConfigured.activeProvider === 'none';
      const endpoint = useQuant ? '/api/quant/analyze' : '/api/analyze';
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol, timeframe }),
        });
        const data = (await res.json()) as LLMAnalysis & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Analysis request failed.');
        }
        setLlmAnalysis(data);
      } catch (err) {
        setLlmError(err instanceof Error ? err.message : 'Analysis failed.');
      } finally {
        setLlmLoading(false);
      }
    },
    [snapshot, symbol, timeframe]
  );

  // Auto-run analysis as soon as each live market snapshot finishes loading (when autoSignal is off)
  useEffect(() => {
    if (autoSignal) return;
    if (!snapshot || snapshot.symbol !== symbol || snapshot.timeframe !== timeframe) return;
    const key = `${symbol}:${timeframe}:${snapshot.llmConfigured.activeProvider}`;
    if (lastAutoAnalysisRef.current === key) return;
    lastAutoAnalysisRef.current = key;
    void handleRunAnalysis(snapshot);
  }, [autoSignal, snapshot, symbol, timeframe, handleRunAnalysis]);

  const handleGenerateAndSave = useCallback(
    async (isAuto = false, snapOverride?: MarketSnapshotResponse) => {
      const target = snapOverride ?? snapshot;
      setGenerating(true);
      if (!isAuto) setSavedNotice(null);
      try {
        const hasRecentSame =
          isAuto &&
          recentSignalsRef.current.some(
            (s) =>
              s.symbol === symbol &&
              s.timeframe === timeframe &&
              Date.now() - s.createdAt < 15 * 60_000
          );
        const saveToHistory = !isAuto || !hasRecentSame;
        const hasLLM = Boolean(target && target.llmConfigured.activeProvider !== 'none');

        const res = await fetch('/api/signals/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol,
            timeframe,
            includeLLM: hasLLM,
            saveToHistory,
            weights: weightsDraft ?? undefined,
          }),
        });
        const data = (await res.json()) as {
          signal?: StoredSignal;
          llm?: LLMAnalysis | null;
          snapshot?: MarketSnapshotResponse;
          error?: string;
        };
        if (!res.ok || !data.signal) {
          throw new Error(data.error || 'Could not evaluate signal.');
        }
        if (data.snapshot) {
          setSnapshot({ ...data.snapshot, latestSignal: data.signal });
        }
        if (data.llm) {
          setLlmAnalysis(data.llm);
        } else if (!hasLLM) {
          // If no external LLM key is set, also populate the free Quant Analysis panel automatically
          void handleRunAnalysis(data.snapshot ?? target ?? undefined);
        }
        if (saveToHistory) {
          setRecentSignals((prev) => [data.signal!, ...prev].slice(0, 6));
          setSavedNotice(
            `${isAuto ? 'Auto-saved' : 'Saved'} ${data.signal.symbol} ${data.signal.timeframe} ${data.signal.direction.replace('_', ' ')} signal (${data.signal.confidence}% confidence) to outcome tracker.`
          );
        }
      } catch (err) {
        if (isAuto) {
          setLlmError(err instanceof Error ? err.message : 'Auto signal evaluation failed.');
        } else {
          setError(err instanceof Error ? err.message : 'Signal evaluation failed.');
        }
      } finally {
        setGenerating(false);
      }
    },
    [snapshot, symbol, timeframe, weightsDraft, handleRunAnalysis]
  );

  // Auto-run signal evaluation + AI synthesis when each pair/timeframe snapshot loads
  useEffect(() => {
    if (!autoSignal) return;
    if (!snapshot || snapshot.symbol !== symbol || snapshot.timeframe !== timeframe) return;
    const key = `${symbol}:${timeframe}:${snapshot.llmConfigured.activeProvider}`;
    if (lastAutoSignalRef.current === key) return;
    lastAutoSignalRef.current = key;
    void handleGenerateAndSave(true, snapshot);
  }, [autoSignal, snapshot, symbol, timeframe, handleGenerateAndSave]);

  // Keep live Signal + Market Analysis auto-updated every 3 minutes while tab is visible
  useEffect(() => {
    if (!snapshot) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (autoSignal) {
        void handleGenerateAndSave(true);
      } else {
        void handleRunAnalysis();
      }
    }, 180_000);
    return () => window.clearInterval(timer);
  }, [snapshot, autoSignal, handleGenerateAndSave, handleRunAnalysis]);

  const handleSaveWeights = async () => {
    if (!weightsDraft) return;
    const res = await fetch('/api/weights', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(weightsDraft),
    });
    if (res.ok) {
      setShowWeights(false);
      await fetchSnapshot();
    }
  };

  const handleSendToRisk = (sig: StoredSignal) => {
    setRiskPreset({
      symbol: sig.symbol,
      entry: sig.tradePlan.entryPrice,
      stopLoss: sig.tradePlan.stopLoss,
      takeProfit: sig.tradePlan.tp2,
    });
    riskSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const displayedSignal = snapshot?.latestSignal ?? null;

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Workspace Header Toolbar: Symbol Switcher, Live Price, Data Source Status */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-white/[0.08] pb-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1 border border-white/[0.06]">
            {(['XAUUSD', 'BTCUSD'] as const).map((pair) => {
              const active = symbol === pair;
              return (
                <button
                  key={pair}
                  type="button"
                  onClick={() => onSymbolChange(pair)}
                  className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? pair === 'XAUUSD'
                        ? 'bg-amber-400 text-neutral-950'
                        : 'bg-orange-500 text-neutral-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {pair === 'XAUUSD' ? 'XAUUSD · Gold' : 'BTCUSD · Bitcoin'}
                </button>
              );
            })}
          </div>

          <div className="flex items-baseline gap-3">
            <span
              className={`rounded px-2 py-0.5 font-mono text-2xl sm:text-3xl font-bold tabular-nums transition-colors ${
                priceFlash === 'up'
                  ? 'price-flash-up text-emerald-300'
                  : priceFlash === 'down'
                  ? 'price-flash-down text-rose-300'
                  : symbol === 'XAUUSD'
                  ? 'text-amber-400'
                  : 'text-orange-400'
              }`}
            >
              {liveTicker ? `$${formatPrice(liveTicker.price, symbol)}` : '—'}
            </span>
            {liveTicker && (
              <span
                className={`font-mono text-sm font-semibold tabular-nums ${
                  liveTicker.change24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {liveTicker.change24hPct >= 0 ? '+' : ''}
                {liveTicker.change24hPct.toFixed(2)}%
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
          {/* Real streaming connection dot (strictly real SSE telemetry) */}
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-slate-200">
            <span
              className={`h-2 w-2 rounded-full ${
                sseConnected && !liveTicker?.delayed
                  ? 'bg-emerald-400 animate-pulse'
                  : liveTicker?.delayed
                  ? 'bg-amber-400'
                  : 'bg-slate-500'
              }`}
            />
            {liveTicker?.delayed ? 'DATA DELAYED' : sseConnected ? 'LIVE' : 'CONNECTING'}
          </span>
          <span className="text-slate-600">·</span>
          <span>Source: {liveTicker?.source ?? 'Connecting...'}</span>
          {liveTicker && (
            <>
              <span className="text-slate-600">·</span>
              <span className="font-mono tabular-nums">
                Updated {new Date(liveTicker.lastUpdated).toISOString().slice(11, 19)} UTC
              </span>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowWeights((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Weights
          </button>
          <button
            type="button"
            onClick={() => void fetchSnapshot()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Configurable Engine Weights Drawer */}
      {showWeights && weightsDraft && (
        <div className="rounded-xl border border-white/[0.1] bg-[#11151B] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Signal Engine Module Weights
              </h3>
              <p className="text-xs text-slate-400">
                Weights are automatically normalized to 100% when merging module scores.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveWeights()}
              className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-amber-300 cursor-pointer"
            >
              Apply Weights
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {(['technical', 'heatmap', 'footprint', 'news', 'llm'] as const).map((key) => (
              <label key={key} className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="capitalize text-slate-300">{key}</span>
                  <span className="font-mono tabular-nums text-amber-400">
                    {Math.round(weightsDraft[key] * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.05}
                  value={weightsDraft[key]}
                  onChange={(e) =>
                    setWeightsDraft((prev) =>
                      prev ? { ...prev, [key]: Number(e.target.value) } : prev
                    )
                  }
                  className="w-full accent-amber-400"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {liveTicker?.proxyNote && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-500/[0.05] px-4 py-2.5 text-xs text-amber-200/90">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
          <span>{liveTicker.proxyNote}</span>
        </div>
      )}

      {savedNotice && (
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {savedNotice}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading && !snapshot ? (
        <div className="space-y-5 animate-pulse">
          <div className="h-56 rounded-xl bg-white/[0.04]" />
          <div className="h-96 rounded-xl bg-white/[0.04]" />
        </div>
      ) : snapshot && displayedSignal ? (
        <>
          {/* Hero Live Signal Card */}
          <LiveSignalCard
            signal={displayedSignal}
            generating={generating}
            onGenerate={() => void handleGenerateAndSave(false)}
            onSendToRisk={handleSendToRisk}
            llmProvider={snapshot.llmConfigured.activeProvider}
            autoSignal={autoSignal}
            onToggleAutoSignal={() => setAutoSignal((v) => !v)}
          />

          {/* 2-Timeframe Confirmation (Dual-Timeframe Confluence) */}
          <DualTimeframeCard
            symbol={symbol}
            primaryTf={timeframe}
            onPrimaryTfChange={setTimeframe}
            onReportUpdate={setConfluenceReport}
          />

          {/* Unified 5-Rule Institutional System & Live Real-Price Chart */}
          <FiveRuleSystemPanel
            report={snapshot.fiveRuleSystem}
            symbol={symbol}
            timeframe={timeframe}
            spotPrice={liveTicker?.price ?? snapshot.ticker.price}
            liveTicker={liveTicker}
            sourceLabel={snapshot.ticker.source}
            onOpenTerminal={onOpenFiveRuleTerminal}
          />

          {/* TradingView Chart + Market Analysis Side-by-Side */}
          <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr] items-start">
            <TradingViewChart
              symbol={symbol}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
            />
            <MarketAnalysisPanel
              analysis={llmAnalysis}
              loading={llmLoading}
              error={llmError}
              symbol={symbol}
              activeProvider={snapshot.llmConfigured.activeProvider}
              onRunAnalysis={() => void handleRunAnalysis()}
            />
          </div>

          {/* 3-Column Quantitative Modules: Technical, Heatmap, Footprint */}
          <div className="grid gap-6 lg:grid-cols-3">
            <TechnicalPanel
              report={snapshot.technical}
              symbol={symbol}
              spotPrice={snapshot.ticker.price}
            />
            <HeatmapPanel report={snapshot.heatmap} symbol={symbol} />
            <FootprintPanel report={snapshot.footprint} symbol={symbol} />
          </div>

          {/* Interactive 3D Liquidity Depth Terrain & 5 AI Modules Launch Strip */}
          <section className="grid gap-6 xl:grid-cols-[1.55fr_1fr] items-stretch">
            <div className="flex flex-col space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Live 3D Order-Book &amp; Footprint Depth ({symbol})
                  </h3>
                  <p className="text-xs text-slate-400">
                    Green = bids · Red = asks · Gold caps = walls · Beacon ring = 2-TF confluence ({confluenceReport?.status?.replace('_', ' ') ?? 'syncing'})
                  </p>
                </div>
              </div>
              <MarketScene3D
                mode="liquidity"
                symbol={symbol}
                heatmap={snapshot.heatmap}
                footprint={snapshot.footprint}
                spotPrice={snapshot.ticker.price}
                confluenceStatus={confluenceReport?.status}
                className="h-[380px] lg:h-[420px] w-full"
              />
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
              <div className="space-y-1">
                <h3 className="font-display text-base font-semibold text-white">
                  AI Intelligence Suite
                </h3>
                <p className="text-xs text-slate-400">
                  Launch any specialized AI module grounded in this live {symbol} {timeframe} snapshot.
                </p>
              </div>

              <div className="mt-4 divide-y divide-white/[0.06] border-y border-white/[0.06]">
                {(
                  [
                    { id: 'market_analyst', label: 'AI Market Analyst', desc: 'Regime & trigger synthesis', icon: BrainCircuit, color: 'text-amber-400' },
                    { id: 'order_flow', label: 'Order Flow AI', desc: 'Delta, CVD & absorption', icon: Activity, color: 'text-emerald-400' },
                    { id: 'news_sentiment', label: 'News Sentiment AI', desc: 'Fed/CPI/NFP macro risk', icon: Newspaper, color: 'text-sky-400' },
                    { id: 'liquidity', label: 'Liquidity AI', desc: 'Walls & stop-sweep magnets', icon: Droplets, color: 'text-orange-400' },
                    { id: 'trade_journal', label: 'AI Trade Journal', desc: 'Log trades & AI coaching', icon: BookOpen, color: 'text-violet-400' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenAIModule?.(item.id)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-white/[0.03] px-2 rounded-lg cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <item.icon className={`h-4 w-4 ${item.color} shrink-0`} />
                      <div>
                        <div className="text-sm font-medium text-white">{item.label}</div>
                        <div className="text-xs text-slate-400">{item.desc}</div>
                      </div>
                    </div>
                    <span className="text-xs font-medium text-amber-400">Open</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Risk Calculator + News Sentiment */}
          <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]" ref={riskSectionRef}>
            <RiskCalculator
              defaultSymbol={symbol}
              preset={riskPreset}
              volatilityHigh={snapshot.technical.atrPct >= (symbol === 'XAUUSD' ? 0.9 : 2.8)}
              newsRiskHigh={snapshot.news.highImpactActive}
              compact
            />
            <NewsPanel
              report={snapshot.news}
              onRefresh={() => void fetchSnapshot()}
              refreshing={loading}
            />
          </div>

          {/* Recent Stored Signal History Preview */}
          <section className="rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5">
              <h3 className="font-display text-sm font-semibold text-white">
                Recent {symbol} Signals
              </h3>
              <button
                type="button"
                onClick={onOpenPerformance}
                className="text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
              >
                Open Full Performance &amp; History
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.05] text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Time (UTC)</th>
                    <th className="px-4 py-2.5 font-medium">TF</th>
                    <th className="px-4 py-2.5 font-medium">Direction</th>
                    <th className="px-4 py-2.5 font-medium text-right">Entry</th>
                    <th className="px-4 py-2.5 font-medium text-right">SL</th>
                    <th className="px-4 py-2.5 font-medium text-right">TP1</th>
                    <th className="px-4 py-2.5 font-medium text-right">Conf</th>
                    <th className="px-4 py-2.5 font-medium text-right">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04] font-mono tabular-nums">
                  {recentSignals.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center font-sans text-slate-500">
                        Click "Run AI Signal &amp; Save" above to record your first tracked signal for {symbol}.
                      </td>
                    </tr>
                  ) : (
                    recentSignals.map((sig) => (
                      <tr key={sig.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                          {new Date(sig.createdAt).toISOString().replace('T', ' ').slice(5, 16)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{sig.timeframe}</td>
                        <td
                          className={`px-4 py-2.5 font-semibold ${
                            sig.direction === 'BUY'
                              ? 'text-emerald-400'
                              : sig.direction === 'SELL'
                              ? 'text-rose-400'
                              : 'text-sky-400'
                          }`}
                        >
                          {sig.direction === 'NO_TRADE' ? 'NO TRADE' : sig.direction}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-200">
                          {formatPrice(sig.tradePlan.entryPrice, sig.symbol)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-rose-400">
                          {formatPrice(sig.tradePlan.stopLoss, sig.symbol)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-emerald-400">
                          {formatPrice(sig.tradePlan.tp1, sig.symbol)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-300">
                          {sig.confidence}%
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-300">
                          {sig.outcome}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
