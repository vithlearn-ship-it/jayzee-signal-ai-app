import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { calculateRiskReward } from './src/lib/risk.ts';
import { computePerformanceStats } from './src/lib/tracking.ts';
import {
  GenerateSignalRequestSchema,
  RiskCalcInputSchema,
  SymbolSchema,
  TimeframeSchema,
  UpdateSignalOutcomeSchema,
  WeightsSchema,
} from './src/lib/validation.ts';
import {
  AIModuleRequestSchema,
  JournalEntryInputSchema,
  runSpecializedAIModule,
} from './src/server/ai-modules.ts';
import {
  FiveRuleAskRequestSchema,
  runFiveRuleAssistant,
} from './src/server/five-rule-assistant.ts';
import { runDiamondScanner } from './src/server/diamond-scanner.ts';
import { answerFiveRuleQuant } from './src/server/five-rule-quant-qa.ts';
import { getLLMConfigStatus, runLLMAutoAnalysis } from './src/server/llm.ts';
import {
  buildQuantMarketAnalysis,
  buildQuantModuleReport,
} from './src/server/quant-modules.ts';
import { log } from './src/server/logger.ts';
import { fetchNewsReport } from './src/server/news.ts';
import { getGoldProviderStatus } from './src/server/providers/gold.ts';
import {
  deleteJournalEntry,
  deleteSignal,
  getJournalEntries,
  getSignalById,
  getSignals,
  getWeights,
  saveJournalEntry,
  setWeights,
  updateSignal,
} from './src/server/store.ts';
import {
  addSSEClient,
  buildMarketSnapshot,
  evaluateAndOptionallySaveSignal,
  getLastTickers,
  startBackgroundWorker,
} from './src/server/worker.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint for Docker / Railway / Render / PM2
  app.get('/api/health', (_req, res) => {
    const tickers = getLastTickers();
    res.json({
      status: 'ok',
      service: 'JayZee Signal AI',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      llm: getLLMConfigStatus(),
      goldProvider: getGoldProviderStatus(),
      liveFeeds: {
        BTCUSD: tickers.BTCUSD?.status ?? 'WARMING',
        XAUUSD: tickers.XAUUSD?.status ?? 'WARMING',
      },
      storedSignals: getSignals().length,
    });
  });

  // Real-time Server-Sent Events stream (live prices, signals, outcomes)
  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const tickers = getLastTickers();
    if (tickers.BTCUSD) {
      res.write(`event: ticker\ndata: ${JSON.stringify(tickers.BTCUSD)}\n\n`);
    }
    if (tickers.XAUUSD) {
      res.write(`event: ticker\ndata: ${JSON.stringify(tickers.XAUUSD)}\n\n`);
    }

    addSSEClient(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(heartbeat);
    });
  });

  // Full live market + multi-module snapshot
  app.get('/api/market', async (req, res) => {
    try {
      const symbolParsed = SymbolSchema.safeParse(req.query.symbol ?? 'XAUUSD');
      const tfParsed = TimeframeSchema.safeParse(req.query.timeframe ?? 'H1');
      if (!symbolParsed.success || !tfParsed.success) {
        res.status(400).json({ error: 'Invalid symbol or timeframe parameter.' });
        return;
      }
      const snapshot = await buildMarketSnapshot(symbolParsed.data, tfParsed.data);
      res.json(snapshot);
    } catch (err) {
      log('error', 'api_market_failed', { error: err instanceof Error ? err.message : String(err) });
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Upstream market data unavailable.',
      });
    }
  });

  // Real-time multi-timeframe Diamond (BULL) & Yellow Diamond (BEAR) scanner
  app.get('/api/scanner/diamonds', async (req, res) => {
    try {
      const force = req.query.force === '1' || req.query.force === 'true';
      const scan = await runDiamondScanner({ force });
      res.json(scan);
    } catch (err) {
      log('error', 'api_diamond_scanner_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Diamond scanner unavailable.',
      });
    }
  });

  // Real news sentiment scanner
  app.get('/api/news', async (req, res) => {
    try {
      const rawSym = req.query.symbol;
      const sym = rawSym ? SymbolSchema.safeParse(rawSym) : null;
      if (sym && !sym.success) {
        res.status(400).json({ error: 'Invalid symbol parameter.' });
        return;
      }
      const report = await fetchNewsReport(sym?.data);
      res.json(report);
    } catch (err) {
      log('error', 'api_news_failed', { error: err instanceof Error ? err.message : String(err) });
      res.status(502).json({ error: 'News feed scan temporarily unavailable.' });
    }
  });

  // Run full AI Signal Engine (+ optional LLM analysis & persistence)
  app.post('/api/signals/generate', async (req, res) => {
    try {
      const parsed = GenerateSignalRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid signal request payload.', details: parsed.error.flatten() });
        return;
      }
      const result = await evaluateAndOptionallySaveSignal(parsed.data);
      res.json(result);
    } catch (err) {
      log('error', 'api_generate_signal_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate trading signal.',
      });
    }
  });

  // Dedicated server-side LLM auto analysis endpoint
  app.post('/api/analyze', async (req, res) => {
    try {
      const symbolParsed = SymbolSchema.safeParse(req.body?.symbol ?? 'XAUUSD');
      const tfParsed = TimeframeSchema.safeParse(req.body?.timeframe ?? 'H1');
      if (!symbolParsed.success || !tfParsed.success) {
        res.status(400).json({ error: 'Invalid symbol or timeframe.' });
        return;
      }
      const snapshot = await buildMarketSnapshot(symbolParsed.data, tfParsed.data);
      const analysis = await runLLMAutoAnalysis({
        symbol: symbolParsed.data,
        timeframe: tfParsed.data,
        spotPrice: snapshot.ticker.price,
        technical: snapshot.technical,
        heatmap: snapshot.heatmap,
        footprint: snapshot.footprint,
        news: snapshot.news,
      });
      res.json(analysis);
    } catch (err) {
      log('error', 'api_analyze_failed', { error: err instanceof Error ? err.message : String(err) });
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI analysis request failed.',
      });
    }
  });

  // LLM configuration status for AI Suite
  app.get('/api/ai/status', (_req, res) => {
    res.json(getLLMConfigStatus());
  });

  // Specialized 5-module AI runner (Market Analyst, Order Flow, News Sentiment, Liquidity, Trade Journal)
  app.post('/api/ai/module', async (req, res) => {
    try {
      const parsed = AIModuleRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid AI module request payload.', details: parsed.error.flatten() });
        return;
      }
      const { module, symbol, timeframe, journalNote } = parsed.data;
      const snapshot = await buildMarketSnapshot(symbol, timeframe);
      const result = await runSpecializedAIModule({
        module,
        snapshot,
        signals: getSignals(),
        journalEntries: getJournalEntries(),
        journalNote,
      });
      res.json(result);
    } catch (err) {
      log('error', 'api_ai_module_failed', { error: err instanceof Error ? err.message : String(err) });
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI module request failed.',
      });
    }
  });

  // Live 5-Rule Trading System AI Assistant Q&A
  app.post('/api/five-rule/ask', async (req, res) => {
    try {
      const parsed = FiveRuleAskRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please enter a valid question for the 5-Rule AI Assistant.' });
        return;
      }
      const { symbol, timeframe, question, history } = parsed.data;
      const snapshot = await buildMarketSnapshot(symbol, timeframe);
      const reply = await runFiveRuleAssistant({ snapshot, question, history });
      res.json(reply);
    } catch (err) {
      log('error', 'api_five_rule_ask_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to reach the 5-Rule AI Assistant right now.',
      });
    }
  });

  // Free built-in Live Quant 5-Rule Q&A (deterministic live math, no LLM key needed)
  app.post('/api/five-rule/quant-ask', async (req, res) => {
    try {
      const parsed = FiveRuleAskRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please enter a valid question.' });
        return;
      }
      const { symbol, timeframe, question } = parsed.data;
      const snapshot = await buildMarketSnapshot(symbol, timeframe);
      res.json(answerFiveRuleQuant(snapshot, question));
    } catch (err) {
      log('error', 'api_five_rule_quant_ask_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to analyze live market data right now.',
      });
    }
  });

  // Free built-in deterministic Quantitative Engine (no credit card / API key needed)
  app.post('/api/quant/analyze', async (req, res) => {
    try {
      const symbolParsed = SymbolSchema.safeParse(req.body?.symbol ?? 'XAUUSD');
      const tfParsed = TimeframeSchema.safeParse(req.body?.timeframe ?? 'H1');
      if (!symbolParsed.success || !tfParsed.success) {
        res.status(400).json({ error: 'Invalid symbol or timeframe.' });
        return;
      }
      const snapshot = await buildMarketSnapshot(symbolParsed.data, tfParsed.data);
      res.json(buildQuantMarketAnalysis(snapshot));
    } catch (err) {
      log('error', 'api_quant_analyze_failed', { error: err instanceof Error ? err.message : String(err) });
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Quant analysis request failed.',
      });
    }
  });

  app.post('/api/quant/module', async (req, res) => {
    try {
      const parsed = AIModuleRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid module request payload.', details: parsed.error.flatten() });
        return;
      }
      const { module, symbol, timeframe, journalNote } = parsed.data;
      const snapshot = await buildMarketSnapshot(symbol, timeframe);
      res.json(
        buildQuantModuleReport({
          module,
          snapshot,
          signals: getSignals(),
          journalEntries: getJournalEntries(),
          journalNote,
        })
      );
    } catch (err) {
      log('error', 'api_quant_module_failed', { error: err instanceof Error ? err.message : String(err) });
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Quant module request failed.',
      });
    }
  });

  // Trade Journal CRUD endpoints
  app.get('/api/journal', (_req, res) => {
    res.json({ entries: getJournalEntries() });
  });

  app.post('/api/journal', (req, res) => {
    const parsed = JournalEntryInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid journal entry payload.', details: parsed.error.flatten() });
      return;
    }
    const entry = saveJournalEntry({
      id: globalThis.crypto.randomUUID(),
      createdAt: Date.now(),
      ...parsed.data,
    });
    res.status(201).json({ entry });
  });

  app.delete('/api/journal/:id', (req, res) => {
    const removed = deleteJournalEntry(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Journal entry not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Dual-Timeframe Confluence Signal Confirmation endpoint (combines 2 live timeframes)
  app.get('/api/signals/confluence', async (req, res) => {
    try {
      const symbolParsed = SymbolSchema.safeParse(req.query.symbol ?? 'XAUUSD');
      const primaryParsed = TimeframeSchema.safeParse(req.query.primary ?? 'H1');
      const confirmParsed = TimeframeSchema.safeParse(req.query.confirm ?? 'H4');
      if (!symbolParsed.success || !primaryParsed.success || !confirmParsed.success) {
        res.status(400).json({ error: 'Invalid symbol or timeframe parameters.' });
        return;
      }

      const symbol = symbolParsed.data;
      const primaryTf = primaryParsed.data;
      const confirmTf = confirmParsed.data;

      const primarySnap = await buildMarketSnapshot(symbol, primaryTf);
      const confirmSnap =
        primaryTf === confirmTf
          ? primarySnap
          : await buildMarketSnapshot(symbol, confirmTf);

      const pSig = primarySnap.latestSignal;
      const cSig = confirmSnap.latestSignal;
      const pTech = primarySnap.technical;
      const cTech = confirmSnap.technical;

      const confluenceScore = Math.max(
        -100,
        Math.min(100, Math.round(pSig.combinedScore * 0.45 + cSig.combinedScore * 0.55))
      );

      let status:
        | 'STRONG_BUY'
        | 'STRONG_SELL'
        | 'PARTIAL_BULL'
        | 'PARTIAL_BEAR'
        | 'CONFLICT'
        | 'NEUTRAL' = 'NEUTRAL';
      let aligned = false;
      let confAdjust = 0;
      let summary = '';

      if (pSig.direction === 'BUY' && cSig.direction === 'BUY') {
        status = 'STRONG_BUY';
        aligned = true;
        confAdjust = 14;
        summary = `Both ${primaryTf} and ${confirmTf} confirm BUY momentum. High-conviction bullish alignment (${confluenceScore > 0 ? `+${confluenceScore}` : confluenceScore}).`;
      } else if (pSig.direction === 'SELL' && cSig.direction === 'SELL') {
        status = 'STRONG_SELL';
        aligned = true;
        confAdjust = 14;
        summary = `Both ${primaryTf} and ${confirmTf} confirm SELL momentum. High-conviction bearish alignment (${confluenceScore}).`;
      } else if (
        (pSig.direction === 'BUY' && cSig.direction === 'SELL') ||
        (pSig.direction === 'SELL' && cSig.direction === 'BUY')
      ) {
        status = 'CONFLICT';
        aligned = false;
        confAdjust = -22;
        summary = `${primaryTf} (${pSig.direction}) conflicts with ${confirmTf} (${cSig.direction}). Wait for both timeframes to agree before entering.`;
      } else if (
        (pSig.direction === 'BUY' && cSig.direction === 'NO_TRADE') ||
        (pSig.direction === 'NO_TRADE' && cSig.direction === 'BUY')
      ) {
        status = 'PARTIAL_BULL';
        aligned = false;
        confAdjust = -4;
        summary = `One timeframe favors BUY while the other is neutral. Look for confirmation before risking full size.`;
      } else if (
        (pSig.direction === 'SELL' && cSig.direction === 'NO_TRADE') ||
        (pSig.direction === 'NO_TRADE' && cSig.direction === 'SELL')
      ) {
        status = 'PARTIAL_BEAR';
        aligned = false;
        confAdjust = -4;
        summary = `One timeframe favors SELL while the other is neutral. Look for confirmation before risking full size.`;
      } else {
        status = 'NEUTRAL';
        aligned = false;
        confAdjust = -10;
        summary = `Both ${primaryTf} and ${confirmTf} are currently neutral / ranging. Patience is preferred until a clean breakout aligns.`;
      }

      const avgConf = pSig.confidence * 0.45 + cSig.confidence * 0.55;
      const confluenceConfidence = Math.max(15, Math.min(98, Math.round(avgConf + confAdjust)));

      const rsiSide = (rsi: number) => (rsi >= 55 ? 'Bull' : rsi <= 45 ? 'Bear' : 'Neutral');
      const checklist = [
        {
          label: 'Signal Direction',
          primaryVal: pSig.direction.replace('_', ' '),
          confirmVal: cSig.direction.replace('_', ' '),
          matched: pSig.direction !== 'NO_TRADE' && pSig.direction === cSig.direction,
        },
        {
          label: 'Market Trend',
          primaryVal: pTech.trend,
          confirmVal: cTech.trend,
          matched: pTech.trend !== 'RANGING' && pTech.trend === cTech.trend,
        },
        {
          label: 'EMA Alignment',
          primaryVal: pTech.emaAlignment,
          confirmVal: cTech.emaAlignment,
          matched: pTech.emaAlignment !== 'MIXED' && pTech.emaAlignment === cTech.emaAlignment,
        },
        {
          label: 'RSI Momentum',
          primaryVal: `${pTech.rsi14.toFixed(1)} (${rsiSide(pTech.rsi14)})`,
          confirmVal: `${cTech.rsi14.toFixed(1)} (${rsiSide(cTech.rsi14)})`,
          matched: rsiSide(pTech.rsi14) !== 'Neutral' && rsiSide(pTech.rsi14) === rsiSide(cTech.rsi14),
        },
        {
          label: 'Supertrend (10,3)',
          primaryVal: pTech.supertrend.direction,
          confirmVal: cTech.supertrend.direction,
          matched: pTech.supertrend.direction === cTech.supertrend.direction,
        },
        {
          label: 'VWAP Bias',
          primaryVal: pTech.vwap.position.replace('_', ' '),
          confirmVal: cTech.vwap.position.replace('_', ' '),
          matched: pTech.vwap.position !== 'AT_VWAP' && pTech.vwap.position === cTech.vwap.position,
        },
      ];

      res.json({
        symbol,
        primaryTf,
        confirmTf,
        primary: {
          timeframe: primaryTf,
          direction: pSig.direction,
          score: pSig.combinedScore,
          confidence: pSig.confidence,
          trend: pTech.trend,
          emaAlignment: pTech.emaAlignment,
          rsi14: pTech.rsi14,
          supertrend: pTech.supertrend.direction,
          vwapPosition: pTech.vwap.position,
          entryPrice: pSig.tradePlan.entryPrice,
          stopLoss: pSig.tradePlan.stopLoss,
          tp1: pSig.tradePlan.tp1,
          tp2: pSig.tradePlan.tp2,
        },
        confirm: {
          timeframe: confirmTf,
          direction: cSig.direction,
          score: cSig.combinedScore,
          confidence: cSig.confidence,
          trend: cTech.trend,
          emaAlignment: cTech.emaAlignment,
          rsi14: cTech.rsi14,
          supertrend: cTech.supertrend.direction,
          vwapPosition: cTech.vwap.position,
          entryPrice: cSig.tradePlan.entryPrice,
          stopLoss: cSig.tradePlan.stopLoss,
          tp1: cSig.tradePlan.tp1,
          tp2: cSig.tradePlan.tp2,
        },
        status,
        aligned,
        confluenceScore,
        confluenceConfidence,
        summary,
        checklist,
        updatedAt: Date.now(),
      });
    } catch (err) {
      log('error', 'api_confluence_failed', { error: err instanceof Error ? err.message : String(err) });
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Dual-timeframe confluence check failed.',
      });
    }
  });

  // Signal history & filters
  app.get('/api/signals', (req, res) => {
    const symbolFilter = typeof req.query.symbol === 'string' ? req.query.symbol : undefined;
    const tfFilter = typeof req.query.timeframe === 'string' ? req.query.timeframe : undefined;
    const outcomeFilter = typeof req.query.outcome === 'string' ? req.query.outcome : undefined;

    let signals = getSignals();
    if (symbolFilter && symbolFilter !== 'ALL') {
      signals = signals.filter((s) => s.symbol === symbolFilter);
    }
    if (tfFilter && tfFilter !== 'ALL') {
      signals = signals.filter((s) => s.timeframe === tfFilter);
    }
    if (outcomeFilter && outcomeFilter !== 'ALL') {
      signals = signals.filter((s) => s.outcome === outcomeFilter);
    }
    res.json({ signals });
  });

  // Update signal outcome manually (e.g., mark cancelled or manually close)
  app.patch('/api/signals/:id', (req, res) => {
    const existing = getSignalById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Signal not found.' });
      return;
    }
    const parsed = UpdateSignalOutcomeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid outcome update payload.' });
      return;
    }
    const updated = updateSignal(req.params.id, {
      outcome: parsed.data.outcome,
      exitPrice: parsed.data.exitPrice ?? existing.exitPrice,
      closedAt: parsed.data.outcome === 'OPEN' ? undefined : Date.now(),
    });
    res.json({ signal: updated });
  });

  app.delete('/api/signals/:id', (req, res) => {
    const removed = deleteSignal(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Signal not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Real performance metrics calculated strictly from stored outcomes
  app.get('/api/performance', (_req, res) => {
    const signals = getSignals();
    const stats = computePerformanceStats(signals);
    res.json({ stats, recentCount: signals.length });
  });

  // Configurable signal engine weights
  app.get('/api/weights', (_req, res) => {
    res.json({ weights: getWeights() });
  });

  app.put('/api/weights', (req, res) => {
    const parsed = WeightsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid module weights.' });
      return;
    }
    res.json({ weights: setWeights(parsed.data) });
  });

  // Risk & R:R calculator endpoint
  app.post('/api/risk/calculate', (req, res) => {
    const parsed = RiskCalcInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid risk calculator inputs.' });
      return;
    }
    res.json(calculateRiskReward(parsed.data));
  });

  // Mount Vite middlewares in development or static dist in production
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    log('info', 'server_listening', { port: PORT, mode: isProd ? 'production' : 'development' });
    startBackgroundWorker();
  });
}

bootstrap().catch((err) => {
  log('error', 'server_boot_failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
