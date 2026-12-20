import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { computePerformanceStats } from '../lib/tracking.ts';
import type {
  AIModuleKind,
  AIModuleResult,
  MarketSnapshotResponse,
  StoredSignal,
  TradeJournalEntry,
} from '../lib/types.ts';
import { callOpenAICompatibleJSON, getLLMConfigStatus } from './llm.ts';
import { log } from './logger.ts';

export const AIModuleRequestSchema = z.object({
  module: z.enum([
    'market_analyst',
    'order_flow',
    'news_sentiment',
    'liquidity',
    'trade_journal',
  ]),
  symbol: z.enum(['XAUUSD', 'BTCUSD']),
  timeframe: z.enum(['M5', 'M15', 'H1', 'H4', 'D1']),
  journalNote: z.string().max(1500).optional(),
});

export const JournalEntryInputSchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSD']),
  timeframe: z.enum(['M5', 'M15', 'H1', 'H4', 'D1']),
  direction: z.enum(['BUY', 'SELL', 'OBSERVATION']),
  outcome: z.enum(['WIN', 'LOSS', 'BREAKEVEN', 'OPEN']),
  note: z.string().min(5).max(1500),
});

const AIModuleOutputSchema = z.object({
  stance: z.enum(['BULLISH', 'BEARISH', 'NEUTRAL', 'CAUTION']),
  score: z.number().min(-100).max(100),
  confidence: z.number().min(0).max(100),
  headline: z.string().min(5).max(140),
  summary: z.string().min(10).max(600),
  metrics: z
    .array(
      z.object({
        label: z.string().min(1).max(40),
        value: z.string().min(1).max(60),
      })
    )
    .min(2)
    .max(6),
  findings: z.array(z.string().min(4).max(260)).min(2).max(6),
  actionPlan: z.array(z.string().min(4).max(240)).min(1).max(5),
  riskWarnings: z.array(z.string().min(4).max(220)).max(4),
});

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    stance: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL', 'CAUTION'] },
    score: { type: 'number' },
    confidence: { type: 'number' },
    headline: { type: 'string' },
    summary: { type: 'string' },
    metrics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' },
        },
        required: ['label', 'value'],
      },
    },
    findings: { type: 'array', items: { type: 'string' } },
    actionPlan: { type: 'array', items: { type: 'string' } },
    riskWarnings: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'stance',
    'score',
    'confidence',
    'headline',
    'summary',
    'metrics',
    'findings',
    'actionPlan',
    'riskWarnings',
  ],
};

const MODULE_META: Record<
  AIModuleKind,
  { title: string; role: string }
> = {
  market_analyst: {
    title: 'AI Market Analyst',
    role: 'Institutional multi-timeframe desk strategist. Classify the current market regime (Trending, Range-Bound, Breakout, or Compression), synthesize EMA/RSI/MACD/structure levels, and propose concrete execution triggers strictly grounded in the provided data.',
  },
  order_flow: {
    title: 'Order Flow AI',
    role: 'Specialist order-flow & tape analyst. Evaluate real footprint delta, cumulative volume delta (CVD) slope, buy vs sell imbalance counts, aggressive absorption, exhaustion signs, and micro-entry timing.',
  },
  news_sentiment: {
    title: 'News Sentiment AI',
    role: 'Macro & crypto news desk analyst. Summarize headline catalysts affecting XAUUSD and BTCUSD, assess Fed/CPI/NFP/hawkish-dovish risk, detect narrative divergence vs price action, and specify whether macro event risk warrants caution.',
  },
  liquidity: {
    title: 'Liquidity AI',
    role: 'Market microstructure & liquidity analyst. Inspect real order-book depth walls, bid/ask imbalance %, likely stop-sweep magnet zones, thin-liquidity slippage risks, and session volatility profiles (Asia, London, New York).',
  },
  trade_journal: {
    title: 'AI Trade Journal',
    role: 'Quantitative trading coach and performance auditor. Review the trader’s REAL stored signal outcomes, win rate, profit factor, drawdown, and personal journal note to uncover behavioral mistakes, best-performing setups, and strict risk-discipline rules.',
  },
};

function buildModulePayload(params: {
  module: AIModuleKind;
  snapshot: MarketSnapshotResponse;
  signals: StoredSignal[];
  journalEntries: TradeJournalEntry[];
  journalNote?: string;
}): string {
  const { module, snapshot, signals, journalEntries, journalNote } = params;
  const base = {
    module,
    symbol: snapshot.symbol,
    timeframe: snapshot.timeframe,
    spotPrice: snapshot.ticker.price,
    change24hPct: snapshot.ticker.change24hPct,
    source: snapshot.ticker.source,
    isProxy: snapshot.ticker.isProxy,
  };

  if (module === 'market_analyst') {
    return JSON.stringify({
      ...base,
      technical: {
        rsi14: snapshot.technical.rsi14,
        macd: snapshot.technical.macd,
        ema: snapshot.technical.ema,
        emaAlignment: snapshot.technical.emaAlignment,
        atr14: snapshot.technical.atr14,
        atrPct: snapshot.technical.atrPct,
        trend: snapshot.technical.trend,
        supports: snapshot.technical.supports,
        resistances: snapshot.technical.resistances,
        recentStructure: snapshot.technical.structureEvents.slice(0, 5),
        score: snapshot.technical.score,
      },
      latestEngineSignal: {
        direction: snapshot.latestSignal.direction,
        combinedScore: snapshot.latestSignal.combinedScore,
        confidence: snapshot.latestSignal.confidence,
        tradePlan: snapshot.latestSignal.tradePlan,
      },
    });
  }

  if (module === 'order_flow') {
    return JSON.stringify({
      ...base,
      footprint: {
        source: snapshot.footprint.source,
        isProxy: snapshot.footprint.isProxy,
        totalBidVolume: snapshot.footprint.totalBidVolume,
        totalAskVolume: snapshot.footprint.totalAskVolume,
        sessionDelta: snapshot.footprint.sessionDelta,
        buyImbalanceCount: snapshot.footprint.buyImbalanceCount,
        sellImbalanceCount: snapshot.footprint.sellImbalanceCount,
        score: snapshot.footprint.score,
        topLevels: snapshot.footprint.levels.slice(0, 8),
        recentCVD: snapshot.footprint.cumulativeDeltaSeries.slice(-6),
      },
    });
  }

  if (module === 'news_sentiment') {
    return JSON.stringify({
      ...base,
      news: {
        score: snapshot.news.score,
        highImpactActive: snapshot.news.highImpactActive,
        noTradeWindow: snapshot.news.noTradeWindow,
        sourceStatus: snapshot.news.sourceStatus,
        headlines: snapshot.news.items.slice(0, 12).map((n) => ({
          title: n.title,
          source: n.source,
          sentiment: n.sentiment,
          sentimentScore: n.sentimentScore,
          impact: n.impact,
          symbols: n.symbols,
        })),
      },
    });
  }

  if (module === 'liquidity') {
    return JSON.stringify({
      ...base,
      heatmap: {
        source: snapshot.heatmap.source,
        isProxy: snapshot.heatmap.isProxy,
        imbalancePct: snapshot.heatmap.imbalancePct,
        strongestBidWall: snapshot.heatmap.strongestBidWall,
        strongestAskWall: snapshot.heatmap.strongestAskWall,
        volatilityBySession: snapshot.heatmap.volatilityBySession,
        score: snapshot.heatmap.score,
        topDepthRows: snapshot.heatmap.rows.slice(0, 10),
      },
      structureSR: {
        supports: snapshot.technical.supports,
        resistances: snapshot.technical.resistances,
      },
    });
  }

  // trade_journal
  const stats = computePerformanceStats(signals);
  return JSON.stringify({
    ...base,
    performanceStats: {
      totalSignals: stats.totalSignals,
      closedSignals: stats.closedSignals,
      openSignals: stats.openSignals,
      wins: stats.wins,
      losses: stats.losses,
      winRatePct: stats.winRatePct,
      avgRR: stats.avgRR,
      profitFactor: stats.profitFactor,
      maxDrawdownR: stats.maxDrawdownR,
      netR: stats.netR,
      bySymbol: stats.bySymbol,
      byTimeframe: stats.byTimeframe,
    },
    recentSignals: signals.slice(0, 12).map((s) => ({
      symbol: s.symbol,
      timeframe: s.timeframe,
      direction: s.direction,
      outcome: s.outcome,
      combinedScore: s.combinedScore,
      confidence: s.confidence,
      realizedRR: s.realizedRR,
    })),
    recentJournalEntries: journalEntries.slice(0, 8).map((j) => ({
      symbol: j.symbol,
      timeframe: j.timeframe,
      direction: j.direction,
      outcome: j.outcome,
      note: j.note,
    })),
    currentTraderNote: journalNote?.trim() || 'No extra note provided.',
  });
}

function parseJson(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function normalizeAIModuleOutput(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, unknown>;
  const rawStance = String(obj.stance ?? obj.bias ?? 'NEUTRAL').toUpperCase();
  const stance = rawStance.includes('BULL')
    ? 'BULLISH'
    : rawStance.includes('BEAR')
    ? 'BEARISH'
    : rawStance.includes('CAUT') || rawStance.includes('WARN')
    ? 'CAUTION'
    : 'NEUTRAL';

  const toNum = (v: unknown, fb: number) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^0-9.-]/g, '')) : NaN;
    return Number.isFinite(n) ? n : fb;
  };
  const toStrArr = (v: unknown, max: number) =>
    Array.isArray(v)
      ? v.map((x) => (typeof x === 'string' ? x.trim() : String(x))).filter(Boolean).slice(0, max)
      : typeof v === 'string' && v.trim()
      ? [v.trim()]
      : [];

  const rawMetrics = Array.isArray(obj.metrics) ? obj.metrics : [];
  const metrics = rawMetrics
    .map((m) => {
      if (!m || typeof m !== 'object') return null;
      const item = m as Record<string, unknown>;
      const label = String(item.label ?? item.name ?? item.key ?? '').trim().slice(0, 40);
      const value = String(item.value ?? item.val ?? '').trim().slice(0, 60);
      return label && value ? { label, value } : null;
    })
    .filter((x): x is { label: string; value: string } => x !== null)
    .slice(0, 6);

  return {
    stance,
    score: Math.max(-100, Math.min(100, Math.round(toNum(obj.score, 0)))),
    confidence: Math.max(0, Math.min(100, Math.round(toNum(obj.confidence, 50)))),
    headline: String(obj.headline ?? obj.title ?? '').trim().slice(0, 140),
    summary: String(obj.summary ?? obj.analysis ?? obj.overview ?? '').trim().slice(0, 600),
    metrics,
    findings: toStrArr(obj.findings ?? obj.keyFindings ?? obj.key_findings ?? obj.insights, 6),
    actionPlan: toStrArr(obj.actionPlan ?? obj.action_plan ?? obj.actions ?? obj.recommendations, 5),
    riskWarnings: toStrArr(obj.riskWarnings ?? obj.risk_warnings ?? obj.warnings ?? obj.risks, 4),
  };
}

export async function runSpecializedAIModule(params: {
  module: AIModuleKind;
  snapshot: MarketSnapshotResponse;
  signals: StoredSignal[];
  journalEntries: TradeJournalEntry[];
  journalNote?: string;
}): Promise<AIModuleResult> {
  const { anthropic, groq, openrouter, gemini } = getLLMConfigStatus();
  const meta = MODULE_META[params.module];
  const systemInstruction = `You are the "${meta.title}" inside JayZee Signal AI. ${meta.role} Never invent prices or fake historical statistics. Respond strictly with a single valid JSON object matching this exact template:
{
  "stance": "BULLISH" | "BEARISH" | "NEUTRAL" | "CAUTION",
  "score": <integer -100 to 100>,
  "confidence": <integer 0 to 100>,
  "headline": "<concise headline>",
  "summary": "<concise summary paragraph>",
  "metrics": [{"label": "<short label>", "value": "<short value>"}],
  "findings": ["<finding 1>", "<finding 2>"],
  "actionPlan": ["<step 1>", "<step 2>"],
  "riskWarnings": ["<warning 1>"]
}
Keep tone objective, crisp, and actionable with explicit risk warnings.`;
  const inputPayload = buildModulePayload(params);
  let lastError: unknown = null;

  if (anthropic) {
    const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5';
    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY!.trim(),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1000,
          system: systemInstruction,
          messages: [{ role: 'user', content: inputPayload }],
        }),
      });
      if (!response.ok) throw new Error(`Anthropic API HTTP ${response.status}`);
      const body = (await response.json()) as {
        content?: Array<{ type: string; text?: string }>;
      };
      const text = body.content?.find((c) => c.type === 'text')?.text ?? '';
      const parsed = AIModuleOutputSchema.parse(normalizeAIModuleOutput(parseJson(text)));
      return {
        module: params.module,
        title: meta.title,
        provider: 'anthropic',
        model,
        symbol: params.snapshot.symbol,
        timeframe: params.snapshot.timeframe,
        ...parsed,
        score: Math.round(parsed.score),
        confidence: Math.round(parsed.confidence),
        generatedAt: Date.now(),
      };
    } catch (err) {
      lastError = err;
      log('warn', 'ai_module_anthropic_failed', {
        module: params.module,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (groq) {
    const model = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    try {
      const { text, modelUsed } = await callOpenAICompatibleJSON({
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: process.env.GROQ_API_KEY!,
        model,
        system: systemInstruction,
        prompt: inputPayload,
      });
      const parsed = AIModuleOutputSchema.parse(normalizeAIModuleOutput(parseJson(text)));
      return {
        module: params.module,
        title: meta.title,
        provider: 'groq',
        model: modelUsed,
        symbol: params.snapshot.symbol,
        timeframe: params.snapshot.timeframe,
        ...parsed,
        score: Math.round(parsed.score),
        confidence: Math.round(parsed.confidence),
        generatedAt: Date.now(),
      };
    } catch (err) {
      lastError = err;
      log('warn', 'ai_module_groq_failed', {
        module: params.module,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (openrouter) {
    const model = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
    try {
      const { text, modelUsed } = await callOpenAICompatibleJSON({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: process.env.OPENROUTER_API_KEY!,
        model,
        system: systemInstruction,
        prompt: inputPayload,
        extraHeaders: {
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
          'X-Title': 'JayZee Signal AI',
        },
      });
      const parsed = AIModuleOutputSchema.parse(normalizeAIModuleOutput(parseJson(text)));
      return {
        module: params.module,
        title: meta.title,
        provider: 'openrouter',
        model: modelUsed,
        symbol: params.snapshot.symbol,
        timeframe: params.snapshot.timeframe,
        ...parsed,
        score: Math.round(parsed.score),
        confidence: Math.round(parsed.confidence),
        generatedAt: Date.now(),
      };
    } catch (err) {
      lastError = err;
      log('warn', 'ai_module_openrouter_failed', {
        module: params.module,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (gemini) {
    const model = 'gemini-helium';
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: inputPayload,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: JSON_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) throw new Error('Empty response returned by AI module.');
    const parsed = AIModuleOutputSchema.parse(normalizeAIModuleOutput(parseJson(text)));

    return {
      module: params.module,
      title: meta.title,
      provider: 'gemini',
      model,
      symbol: params.snapshot.symbol,
      timeframe: params.snapshot.timeframe,
      ...parsed,
      score: Math.round(parsed.score),
      confidence: Math.round(parsed.confidence),
      generatedAt: Date.now(),
    };
  }

  if (lastError) throw lastError;

  throw new Error(
    'No LLM API key is configured on the server. Configure GROQ_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY in environment variables.'
  );
}
