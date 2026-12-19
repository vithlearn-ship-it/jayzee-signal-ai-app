import { GoogleGenAI } from '@google/genai';
import type {
  FootprintReport,
  HeatmapReport,
  LLMAnalysis,
  NewsReport,
  SymbolPair,
  TechnicalReport,
  Timeframe,
} from '../lib/types.ts';
import { assertPricesGrounded, LLMAnalysisOutputSchema } from '../lib/validation.ts';
import { log } from './logger.ts';

export function getLLMConfigStatus() {
  const anthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const gemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const activeProvider: 'anthropic' | 'gemini' | 'none' = anthropic
    ? 'anthropic'
    : gemini
    ? 'gemini'
    : 'none';
  return { anthropic, gemini, activeProvider };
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

const SYSTEM_INSTRUCTION =
  'You are an institutional quantitative analyst for JayZee Signal AI. Synthesize multi-module market telemetry into objective, risk-disciplined JSON analysis. Never invent price levels outside the provided spot range.';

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

function sanitizeLLMOutput(
  parsedRaw: unknown,
  spotPrice: number,
  technical: TechnicalReport,
  provider: 'anthropic' | 'gemini',
  model: string
): LLMAnalysis {
  const parsed = LLMAnalysisOutputSchema.parse(parsedRaw);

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
  const { anthropic, gemini } = getLLMConfigStatus();
  const prompt = buildPrompt(params);

  // Option 1: Anthropic Claude API when ANTHROPIC_API_KEY is explicitly configured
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
      log('error', 'anthropic_analysis_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      if (!gemini) throw err;
    }
  }

  // Option 2: Gemini Interactions API (default in AI Studio runtime)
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

  throw new Error(
    'No LLM API key is configured on the server. Configure GEMINI_API_KEY or ANTHROPIC_API_KEY in environment variables.'
  );
}
