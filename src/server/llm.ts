import { GoogleGenAI } from '@google/genai';
import type {
  FootprintReport,
  HeatmapReport,
  LLMAnalysis,
  LLMProvider,
  NewsReport,
  SymbolPair,
  TechnicalReport,
  Timeframe,
} from '../lib/types.ts';
import { assertPricesGrounded, LLMAnalysisOutputSchema } from '../lib/validation.ts';
import { log } from './logger.ts';

export function getLLMConfigStatus() {
  const anthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const groq = Boolean(process.env.GROQ_API_KEY?.trim());
  const openrouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const gemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const activeProvider: LLMProvider | 'none' = anthropic
    ? 'anthropic'
    : groq
    ? 'groq'
    : openrouter
    ? 'openrouter'
    : gemini
    ? 'gemini'
    : 'none';
  return { anthropic, groq, openrouter, gemini, activeProvider };
}

function pickBestChatModel(modelIds: string[], isOpenRouter: boolean): string | null {
  const skip = /whisper|guard|tts|audio|speech|embed|vision|orpheus|playai|distil|compound-beta/i;
  const candidates = modelIds.filter((id) => !skip.test(id));
  if (candidates.length === 0) return null;

  if (isOpenRouter) {
    const free = candidates.filter((id) => id.endsWith(':free'));
    if (free.length > 0) {
      return (
        free.find((id) => /llama-3\.3-70b|llama-4|qwen|gemma|deepseek/i.test(id)) ??
        free[0]
      );
    }
  }

  return (
    candidates.find((id) => /llama-3\.3-70b-versatile/i.test(id)) ??
    candidates.find((id) => /llama-3\.3|llama-4|gpt-oss|qwen3|llama-3\.1-70b|llama-3\.1-8b/i.test(id)) ??
    candidates[0]
  );
}

async function fetchAvailableModels(
  baseUrl: string,
  apiKey: string,
  extraHeaders?: Record<string, string>
): Promise<string[]> {
  try {
    const modelsUrl = baseUrl.replace(/\/chat\/completions$/, '/models');
    const res = await fetch(modelsUrl, {
      headers: {
        authorization: `Bearer ${apiKey.trim()}`,
        ...extraHeaders,
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    return (data.data ?? []).map((m) => m.id).filter((id): id is string => Boolean(id));
  } catch {
    return [];
  }
}

export async function callOpenAICompatibleJSON(params: {
  url: string;
  apiKey: string;
  model: string;
  system: string;
  prompt: string;
  extraHeaders?: Record<string, string>;
}): Promise<{ text: string; modelUsed: string }> {
  const send = async (model: string, useJsonMode: boolean) => {
    const body: Record<string, unknown> = {
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: params.system },
        { role: 'user', content: params.prompt },
      ],
    };
    if (useJsonMode) {
      body.response_format = { type: 'json_object' };
    }
    return fetch(params.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${params.apiKey.trim()}`,
        ...params.extraHeaders,
      },
      body: JSON.stringify(body),
    });
  };

  let activeModel = params.model;
  let response = await send(activeModel, true);

  // If the configured model returned 404/decommissioned, dynamically query the provider's /models endpoint
  if (response.status === 404 || response.status === 400) {
    const errText = await response.text().catch(() => '');
    const isModelMissing =
      response.status === 404 || /model_not_found|does not exist|decommissioned|not found/i.test(errText);
    const isJsonModeUnsupported =
      response.status === 400 && /response_format|json_object|json mode/i.test(errText);

    if (isJsonModeUnsupported) {
      response = await send(activeModel, false);
    } else if (isModelMissing) {
      const available = await fetchAvailableModels(params.url, params.apiKey, params.extraHeaders);
      const fallback = pickBestChatModel(
        available.filter((id) => id !== activeModel),
        params.url.includes('openrouter.ai')
      );
      if (fallback) {
        log('info', 'llm_model_auto_fallback', { from: activeModel, to: fallback });
        activeModel = fallback;
        response = await send(activeModel, true);
        if (response.status === 400) {
          const retryErr = await response.text().catch(() => '');
          if (/response_format|json_object|json mode/i.test(retryErr)) {
            response = await send(activeModel, false);
          } else {
            throw new Error(`LLM API HTTP 400 (${activeModel}): ${retryErr.slice(0, 180)}`);
          }
        }
      } else {
        throw new Error(
          `LLM API HTTP ${response.status}: ${errText.slice(0, 180) || 'Requested model not available.'}`
        );
      }
    } else {
      throw new Error(
        `LLM API HTTP ${response.status}: ${errText.slice(0, 180) || 'Request rejected by provider.'}`
      );
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `LLM API HTTP ${response.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Empty response returned by LLM provider.');
  return { text, modelUsed: activeModel };
}

function buildPrompt(params: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
  technical: TechnicalReport;
  heatmap: HeatmapReport;
  footprint: FootprintReport;
  news: NewsReport;
}): string {
  const { symbol, timeframe, spotPrice, technical, heatmap, footprint, news } = params;
  return JSON.stringify(
    {
      task: 'Analyze the structured quantitative market data below and return a concise JSON trading assessment.',
      rules: [
        'Return strict JSON only matching the schema.',
        `All price levels (support, resistance, pivot) MUST be realistic and strictly within ±5% of spotPrice (${spotPrice}). Never invent unrelated prices.`,
        'Never guarantee profits. Include objective invalidation and risk warnings.',
        'score must be an integer between -100 (strong bearish) and +100 (strong bullish).',
        'confidence must be an integer between 0 and 100.',
      ],
      market: {
        symbol,
        timeframe,
        spotPrice,
        technical: {
          rsi14: technical.rsi14,
          macd: technical.macd,
          ema: technical.ema,
          emaAlignment: technical.emaAlignment,
          atr14: technical.atr14,
          atrPct: technical.atrPct,
          trend: technical.trend,
          supports: technical.supports,
          resistances: technical.resistances,
          recentStructure: technical.structureEvents.slice(0, 4).map((e) => ({
            type: e.type,
            direction: e.direction,
            price: e.price,
          })),
          score: technical.score,
        },
        heatmap: {
          isProxy: heatmap.isProxy,
          imbalancePct: heatmap.imbalancePct,
          strongestBidWall: heatmap.strongestBidWall,
          strongestAskWall: heatmap.strongestAskWall,
          score: heatmap.score,
        },
        footprint: {
          isProxy: footprint.isProxy,
          sessionDelta: footprint.sessionDelta,
          buyImbalanceCount: footprint.buyImbalanceCount,
          sellImbalanceCount: footprint.sellImbalanceCount,
          score: footprint.score,
        },
        news: {
          score: news.score,
          highImpactActive: news.highImpactActive,
          noTradeWindow: news.noTradeWindow,
          topHeadlines: news.items.slice(0, 5).map((n) => ({
            title: n.title,
            sentiment: n.sentiment,
            impact: n.impact,
          })),
        },
      },
    },
    null,
    2
  );
}

const SYSTEM_INSTRUCTION = `You are an institutional quantitative analyst for JayZee Signal AI. Synthesize multi-module market telemetry into objective, risk-disciplined JSON analysis. Never invent price levels outside the provided spot range.
Respond strictly with a single valid JSON object matching this exact structure and key names (camelCase):
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "score": <number between -100 and 100>,
  "confidence": <number between 0 and 100>,
  "keyLevels": {
    "support": [<number>, <number>],
    "resistance": [<number>, <number>],
    "pivot": <number near spotPrice>
  },
  "scenario": "<concise 1-2 sentence market scenario>",
  "invalidation": "<specific price/structure condition that invalidates the bias>",
  "reasoning": ["<point 1>", "<point 2>", "<point 3>"],
  "riskWarnings": ["<risk note 1>"]
}`;

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    bias: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
    score: { type: 'number' },
    confidence: { type: 'number' },
    keyLevels: {
      type: 'object',
      properties: {
        support: { type: 'array', items: { type: 'number' } },
        resistance: { type: 'array', items: { type: 'number' } },
        pivot: { type: 'number' },
      },
      required: ['support', 'resistance', 'pivot'],
    },
    scenario: { type: 'string' },
    invalidation: { type: 'string' },
    reasoning: { type: 'array', items: { type: 'string' } },
    riskWarnings: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'bias',
    'score',
    'confidence',
    'keyLevels',
    'scenario',
    'invalidation',
    'reasoning',
    'riskWarnings',
  ],
};

function asNum(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^0-9.-]/g, '')) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function asNumArray(v: unknown, fallback: number[]): number[] {
  if (Array.isArray(v)) {
    const nums = v
      .map((x) => asNum(x, NaN))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length > 0) return nums;
  }
  return fallback;
}

function asStrArray(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .map((x) => (typeof x === 'string' ? x.trim() : typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x)))
      .filter((s) => s.length > 0);
  }
  if (typeof v === 'string' && v.trim()) return [v.trim()];
  return [];
}

function normalizeRawLLMAnalysis(
  raw: unknown,
  spotPrice: number,
  technical: TechnicalReport
): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, unknown>;
  const rawLevels = (obj.keyLevels ?? obj.key_levels ?? obj.levels ?? {}) as Record<string, unknown>;

  const rawBias = String(obj.bias ?? obj.stance ?? obj.direction ?? 'NEUTRAL').toUpperCase();
  const bias = rawBias.includes('BULL') || rawBias === 'BUY'
    ? 'BULLISH'
    : rawBias.includes('BEAR') || rawBias === 'SELL'
    ? 'BEARISH'
    : 'NEUTRAL';

  const score = Math.max(-100, Math.min(100, Math.round(asNum(obj.score, technical.score))));
  const confidence = Math.max(0, Math.min(100, Math.round(asNum(obj.confidence, technical.confidence))));

  const scenario =
    (typeof obj.scenario === 'string' && obj.scenario.trim()) ||
    (typeof obj.primaryScenario === 'string' && obj.primaryScenario.trim()) ||
    (typeof obj.primary_scenario === 'string' && obj.primary_scenario.trim()) ||
    (typeof obj.summary === 'string' && obj.summary.trim()) ||
    (typeof obj.analysis === 'string' && obj.analysis.trim()) ||
    undefined;

  const invalidation =
    (typeof obj.invalidation === 'string' && obj.invalidation.trim()) ||
    (typeof obj.invalidationCondition === 'string' && obj.invalidationCondition.trim()) ||
    (typeof obj.invalidation_condition === 'string' && obj.invalidation_condition.trim()) ||
    undefined;

  const reasoningArr = asStrArray(obj.reasoning ?? obj.reasons ?? obj.findings ?? obj.keyPoints);
  const warningsArr = asStrArray(obj.riskWarnings ?? obj.risk_warnings ?? obj.warnings ?? obj.risks);

  return {
    bias,
    score,
    confidence,
    keyLevels: {
      support: asNumArray(rawLevels.support ?? rawLevels.supports ?? obj.support ?? obj.supports, technical.supports.slice(0, 2)),
      resistance: asNumArray(rawLevels.resistance ?? rawLevels.resistances ?? obj.resistance ?? obj.resistances, technical.resistances.slice(0, 2)),
      pivot: asNum(rawLevels.pivot ?? obj.pivot, spotPrice),
    },
    scenario,
    invalidation,
    reasoning: reasoningArr,
    riskWarnings: warningsArr,
  };
}

function sanitizeLLMOutput(
  parsedRaw: unknown,
  spotPrice: number,
  technical: TechnicalReport,
  provider: LLMProvider,
  model: string
): LLMAnalysis {
  const normalized = normalizeRawLLMAnalysis(parsedRaw, spotPrice, technical);
  const parsed = LLMAnalysisOutputSchema.parse(normalized);

  const allPrices = [
    parsed.keyLevels.pivot,
    ...parsed.keyLevels.support,
    ...parsed.keyLevels.resistance,
  ];
  const priceGrounded = assertPricesGrounded(allPrices, spotPrice, 0.08);

  const safeLevels = priceGrounded
    ? parsed.keyLevels
    : {
        support: technical.supports.slice(0, 2),
        resistance: technical.resistances.slice(0, 2),
        pivot: spotPrice,
      };

  const warnings = [...parsed.riskWarnings];
  if (!priceGrounded) {
    warnings.unshift(
      'One or more AI-suggested price levels drifted beyond ±8% of live spot and were snapped to computed structure levels.'
    );
  }

  return {
    provider,
    model,
    bias: parsed.bias,
    score: Math.round(parsed.score),
    confidence: Math.round(parsed.confidence),
    keyLevels: safeLevels,
    scenario: parsed.scenario,
    invalidation: parsed.invalidation,
    reasoning: parsed.reasoning,
    riskWarnings: warnings,
    priceGrounded,
    generatedAt: Date.now(),
  };
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const clean = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  return JSON.parse(clean);
}

export async function runLLMAutoAnalysis(params: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
  technical: TechnicalReport;
  heatmap: HeatmapReport;
  footprint: FootprintReport;
  news: NewsReport;
}): Promise<LLMAnalysis> {
  const { anthropic, groq, openrouter, gemini } = getLLMConfigStatus();
  const prompt = buildPrompt(params);
  let lastError: unknown = null;

  // Option 1: Anthropic Claude API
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
          max_tokens: 900,
          system: SYSTEM_INSTRUCTION,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!response.ok) {
        throw new Error(`Anthropic API HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        content?: Array<{ type: string; text?: string }>;
      };
      const text = data.content?.find((c) => c.type === 'text')?.text ?? '';
      const rawJson = extractJsonObject(text);
      return sanitizeLLMOutput(rawJson, params.spotPrice, params.technical, 'anthropic', model);
    } catch (err) {
      lastError = err;
      log('error', 'anthropic_analysis_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Option 2: Groq Free Tier (no credit card required)
  if (groq) {
    const model = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    try {
      const { text, modelUsed } = await callOpenAICompatibleJSON({
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: process.env.GROQ_API_KEY!,
        model,
        system: SYSTEM_INSTRUCTION,
        prompt,
      });
      const rawJson = extractJsonObject(text);
      return sanitizeLLMOutput(rawJson, params.spotPrice, params.technical, 'groq', modelUsed);
    } catch (err) {
      lastError = err;
      log('error', 'groq_analysis_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Option 3: OpenRouter Free Tier (no credit card required)
  if (openrouter) {
    const model = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
    try {
      const { text, modelUsed } = await callOpenAICompatibleJSON({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: process.env.OPENROUTER_API_KEY!,
        model,
        system: SYSTEM_INSTRUCTION,
        prompt,
        extraHeaders: {
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
          'X-Title': 'JayZee Signal AI',
        },
      });
      const rawJson = extractJsonObject(text);
      return sanitizeLLMOutput(rawJson, params.spotPrice, params.technical, 'openrouter', modelUsed);
    } catch (err) {
      lastError = err;
      log('error', 'openrouter_analysis_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Option 4: Gemini Interactions API
  if (gemini) {
    const model = 'gemini-helium';
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model,
      system_instruction: SYSTEM_INSTRUCTION,
      input: prompt,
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

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      throw new Error('Empty response received from AI analysis model.');
    }
    const rawJson = extractJsonObject(jsonText);
    return sanitizeLLMOutput(rawJson, params.spotPrice, params.technical, 'gemini', model);
  }

  if (lastError) throw lastError;

  throw new Error(
    'No LLM API key is configured on the server. Configure GROQ_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY in environment variables.'
  );
}
