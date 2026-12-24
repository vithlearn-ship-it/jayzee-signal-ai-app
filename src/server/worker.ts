import type { Response } from 'express';
import { buildFootprintReport } from '../lib/footprint.ts';
import { buildHeatmapReport } from '../lib/heatmap.ts';
import { runTechnicalConfirmation } from '../lib/indicators.ts';
import { generateFinalSignal } from '../lib/engine.ts';
import { buildFiveRuleSystem } from '../lib/five-rule-system.ts';
import { resolveZoneLock } from '../lib/zone-lock.ts';
import { evaluateSignalOutcome } from '../lib/tracking.ts';
import type {
  MarketSnapshotResponse,
  ModuleWeightConfig,
  StoredSignal,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
} from '../lib/types.ts';
import { alertNewSignal } from './alerts.ts';
import { getLLMConfigStatus, runLLMAutoAnalysis } from './llm.ts';
import { log } from './logger.ts';
import { fetchNewsReport } from './news.ts';
import { btcProvider } from './providers/binance.ts';
import { goldProvider } from './providers/gold.ts';
import {
  getLastCandleRun,
  getSignals,
  getWeights,
  getZoneLock,
  saveSignal,
  setLastCandleRun,
  setZoneLock,
  updateSignal,
} from './store.ts';

export function getProvider(symbol: SymbolPair) {
  return symbol === 'BTCUSD' ? btcProvider : goldProvider;
}

const sseClients = new Set<Response>();

export function addSSEClient(res: Response): void {
  sseClients.add(res);
  res.on('close', () => {
    sseClients.delete(res);
  });
}

export function broadcastSSE(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

export async function buildMarketSnapshot(
  symbol: SymbolPair,
  timeframe: Timeframe
): Promise<MarketSnapshotResponse> {
  const provider = getProvider(symbol);

  const [ticker, candles, orderBook, trades, news] = await Promise.all([
    provider.getTicker(),
    provider.getCandles(timeframe, 180),
    provider.getOrderBook(50),
    provider.getRecentTrades(220),
    fetchNewsReport(symbol),
  ]);

  const technical = runTechnicalConfirmation(candles, symbol);
  const heatmap = buildHeatmapReport(symbol, orderBook, candles);
  const footprint = buildFootprintReport(
    symbol,
    trades,
    candles,
    orderBook?.source ?? provider.name,
    provider.isProxy || trades.length < 20,
    provider.isProxy
      ? provider.proxyNote
      : trades.length < 20
      ? 'Candle-delta proxy used while trade tape warms up.'
      : undefined
  );

  const weights = getWeights();
  const minRR = Number(process.env.MIN_RISK_REWARD ?? 1.5) || 1.5;

  const latestSignal = generateFinalSignal({
    symbol,
    timeframe,
    spotPrice: ticker.price,
    dataSource: ticker.source,
    isProxy: ticker.isProxy || heatmap.isProxy || footprint.isProxy,
    technical,
    heatmap,
    footprint,
    news,
    llm: null,
    weights,
    minRR,
  });

  const stored = getSignals();
  const activeSignal =
    stored.find((s) => s.symbol === symbol && s.timeframe === timeframe && s.outcome === 'OPEN') ??
    stored.find((s) => s.symbol === symbol && s.outcome === 'OPEN') ??
    null;

  const baseFiveRule = buildFiveRuleSystem(
    candles,
    symbol,
    ticker.price,
    footprint.sessionDelta,
    timeframe,
    news
  );

  // Enforce strict pre-emission verification + immutable locked zone (breakout-only revision)
  const lockKey = `${symbol}:${timeframe}`;
  const prevLock = getZoneLock(lockKey);
  const { state: zoneLock, nextRecord, changed: lockChanged } = resolveZoneLock({
    symbol,
    timeframe,
    candles,
    spotPrice: ticker.price,
    report: baseFiveRule,
    previous: prevLock,
  });

  if (lockChanged) {
    setZoneLock(lockKey, nextRecord);
    log('info', 'zone_lock_updated', {
      symbol,
      timeframe,
      event: zoneLock.lastEvent,
      revision: zoneLock.activeZone?.revision ?? zoneLock.revisionCount,
      bias: zoneLock.activeZone?.bias,
    });
  }

  const active = zoneLock.activeZone;
  const fiveRuleSystem = active
    ? {
        ...baseFiveRule,
        zoneLock,
        diamond: {
          ...baseFiveRule.diamond,
          activeLine: active.pivot,
          invalidation: active.invalidation,
          upsideTarget: active.tp2,
          downsideTarget: active.invalidation,
        },
        tradeMap: {
          bias: active.bias,
          entryZoneLow: active.zoneLow,
          entryZoneHigh: active.zoneHigh,
          stopLoss: active.invalidation,
          tp1: active.tp1,
          tp2: active.tp2,
          tp3: active.tp3,
          rrToTp2: active.rrToTp2,
          riskAtrMultiple: baseFiveRule.tradeMap?.riskAtrMultiple ?? 1.2,
        },
      }
    : {
        ...baseFiveRule,
        zoneLock,
      };

  return {
    symbol,
    timeframe,
    ticker,
    candles,
    technical,
    heatmap,
    footprint,
    news,
    activeSignal,
    latestSignal,
    fiveRuleSystem,
    weights,
    llmConfigured: getLLMConfigStatus(),
  };
}

export async function evaluateAndOptionallySaveSignal(params: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  includeLLM: boolean;
  saveToHistory: boolean;
  minRR?: number;
  weights?: ModuleWeightConfig;
}) {
  const snapshot = await buildMarketSnapshot(params.symbol, params.timeframe);
  let llm = null;
  let llmError: string | undefined;

  if (params.includeLLM && snapshot.llmConfigured.activeProvider !== 'none') {
    try {
      llm = await runLLMAutoAnalysis({
        symbol: params.symbol,
        timeframe: params.timeframe,
        spotPrice: snapshot.ticker.price,
        technical: snapshot.technical,
        heatmap: snapshot.heatmap,
        footprint: snapshot.footprint,
        news: snapshot.news,
      });
    } catch (err) {
      llmError = err instanceof Error ? err.message : 'LLM analysis unavailable';
      log('warn', 'llm_analysis_skipped', { error: llmError });
    }
  }

  const finalSignal: StoredSignal = generateFinalSignal({
    symbol: params.symbol,
    timeframe: params.timeframe,
    spotPrice: snapshot.ticker.price,
    dataSource: snapshot.ticker.source,
    isProxy:
      snapshot.ticker.isProxy ||
      snapshot.heatmap.isProxy ||
      snapshot.footprint.isProxy,
    technical: snapshot.technical,
    heatmap: snapshot.heatmap,
    footprint: snapshot.footprint,
    news: snapshot.news,
    llm,
    weights: params.weights ?? snapshot.weights,
    minRR: params.minRR ?? (Number(process.env.MIN_RISK_REWARD ?? 1.5) || 1.5),
    expiryHours: Number(process.env.SIGNAL_EXPIRY_HOURS ?? 24) || 24,
  });

  if (params.saveToHistory) {
    saveSignal(finalSignal);
    broadcastSSE('signal', finalSignal);
    if (finalSignal.direction !== 'NO_TRADE') {
      void alertNewSignal(finalSignal);
    }
  }

  return {
    signal: finalSignal,
    llm,
    llmError,
    snapshot,
  };
}

let workerTimer: ReturnType<typeof setInterval> | null = null;
let candleTimer: ReturnType<typeof setInterval> | null = null;
let lastTickers: Partial<Record<SymbolPair, TickerSnapshot>> = {};

export function getLastTickers() {
  return lastTickers;
}

async function runPriceTickAndOutcomes() {
  for (const symbol of ['BTCUSD', 'XAUUSD'] as const) {
    try {
      const ticker = await getProvider(symbol).getTicker();
      lastTickers[symbol] = ticker;
      broadcastSSE('ticker', ticker);

      // Check OPEN signals for TP/SL/Expiry hits against real live price
      const openSignals = getSignals().filter(
        (s) => s.symbol === symbol && s.outcome === 'OPEN'
      );
      for (const sig of openSignals) {
        const result = evaluateSignalOutcome(sig, ticker.price);
        if (result.changed) {
          const updated = updateSignal(sig.id, {
            outcome: result.outcome,
            exitPrice: result.exitPrice,
            realizedRR: result.realizedRR,
            closedAt: Date.now(),
          });
          if (updated) {
            log('info', 'signal_outcome_updated', {
              id: updated.id,
              symbol,
              outcome: result.outcome,
              exitPrice: result.exitPrice,
            });
            broadcastSSE('outcome', updated);
          }
        }
      }
    } catch (err) {
      log('warn', 'worker_tick_error', {
        symbol,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

async function runCandleCloseScheduler() {
  const now = Date.now();
  const schedules: Array<{ tf: Timeframe; intervalMs: number }> = [
    { tf: 'M15', intervalMs: 15 * 60 * 1000 },
    { tf: 'H1', intervalMs: 60 * 60 * 1000 },
    { tf: 'H4', intervalMs: 4 * 60 * 60 * 1000 },
  ];

  for (const { tf, intervalMs } of schedules) {
    const bucket = Math.floor(now / intervalMs) * intervalMs;
    for (const symbol of ['BTCUSD', 'XAUUSD'] as const) {
      const key = `${symbol}:${tf}`;
      if (getLastCandleRun(key) < bucket) {
        setLastCandleRun(key, bucket);
        // Only auto-save if no duplicate OPEN signal exists for this pair/tf
        const hasOpen = getSignals().some(
          (s) => s.symbol === symbol && s.timeframe === tf && s.outcome === 'OPEN'
        );
        if (!hasOpen) {
          try {
            const { signal } = await evaluateAndOptionallySaveSignal({
              symbol,
              timeframe: tf,
              includeLLM: false,
              saveToHistory: true,
            });
            log('info', 'candle_close_signal_evaluated', {
              symbol,
              tf,
              direction: signal.direction,
              score: signal.combinedScore,
            });
          } catch (err) {
            log('error', 'candle_close_error', {
              symbol,
              tf,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
    }
  }
}

export function startBackgroundWorker(): void {
  if (process.env.SIGNAL_WORKER_ENABLED === 'false') {
    log('info', 'worker_disabled', {});
    return;
  }
  if (workerTimer) return;

  log('info', 'worker_started', { intervalMs: 5000 });
  void runPriceTickAndOutcomes();
  void runCandleCloseScheduler();

  workerTimer = setInterval(() => {
    void runPriceTickAndOutcomes();
  }, 5000);

  candleTimer = setInterval(() => {
    void runCandleCloseScheduler();
  }, 60_000);
}
