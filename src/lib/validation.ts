import { z } from 'zod';

export const SymbolSchema = z.enum(['XAUUSD', 'BTCUSD']);
export const TimeframeSchema = z.enum(['M5', 'M15', 'H1', 'H4', 'D1']);

export const WeightsSchema = z.object({
  technical: z.number().min(0).max(1),
  heatmap: z.number().min(0).max(1),
  footprint: z.number().min(0).max(1),
  news: z.number().min(0).max(1),
  llm: z.number().min(0).max(1),
});

export const GenerateSignalRequestSchema = z.object({
  symbol: SymbolSchema,
  timeframe: TimeframeSchema,
  includeLLM: z.boolean().optional().default(true),
  saveToHistory: z.boolean().optional().default(true),
  minRR: z.number().min(0.5).max(10).optional().default(1.5),
  weights: WeightsSchema.optional(),
});

export const RiskCalcInputSchema = z.object({
  symbol: SymbolSchema,
  balance: z.number().positive().max(100_000_000),
  riskPct: z.number().positive().max(25),
  entry: z.number().positive(),
  stopLoss: z.number().positive(),
  takeProfit: z.number().positive(),
  dailyLossPct: z.number().min(0).max(100).optional(),
  maxRiskPct: z.number().positive().max(25).optional().default(2),
  minRR: z.number().positive().max(20).optional().default(1.5),
  volatilityHigh: z.boolean().optional().default(false),
  newsRiskHigh: z.boolean().optional().default(false),
});

export const LLMAnalysisOutputSchema = z.object({
  bias: z.enum(['BULLISH', 'BEARISH', 'NEUTRAL']),
  score: z.number().min(-100).max(100),
  confidence: z.number().min(0).max(100),
  keyLevels: z.object({
    support: z.array(z.number().positive()).max(5),
    resistance: z.array(z.number().positive()).max(5),
    pivot: z.number().positive(),
  }),
  scenario: z.string().min(10).max(500),
  invalidation: z.string().min(5).max(300),
  reasoning: z.array(z.string().min(3).max(240)).min(1).max(6),
  riskWarnings: z.array(z.string().min(3).max(200)).max(5),
});

export const UpdateSignalOutcomeSchema = z.object({
  outcome: z.enum(['OPEN', 'TP1_HIT', 'TP2_HIT', 'TP3_HIT', 'SL_HIT', 'EXPIRED', 'CANCELLED']),
  exitPrice: z.number().positive().optional(),
});

export function assertPricesGrounded(
  values: number[],
  referencePrice: number,
  tolerancePct = 0.08
): boolean {
  if (!Number.isFinite(referencePrice) || referencePrice <= 0) return false;
  return values.every((val) => {
    if (!Number.isFinite(val) || val <= 0) return false;
    const deviation = Math.abs(val - referencePrice) / referencePrice;
    return deviation <= tolerancePct;
  });
}

export function sanitizeExternalUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}
