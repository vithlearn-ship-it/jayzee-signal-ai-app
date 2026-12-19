import type {
  FootprintReport,
  HeatmapReport,
  LLMAnalysis,
  ModuleScoreBreakdown,
  ModuleWeightConfig,
  NewsReport,
  SignalDirection,
  StoredSignal,
  SymbolPair,
  TechnicalReport,
  Timeframe,
} from './types.ts';
import { clamp } from './indicators.ts';
import { buildTradePlan } from './risk.ts';

export const DEFAULT_WEIGHTS: ModuleWeightConfig = {
  technical: 0.35,
  heatmap: 0.15,
  footprint: 0.15,
  news: 0.15,
  llm: 0.2,
};

export function normalizeWeights(weights: ModuleWeightConfig): ModuleWeightConfig {
  const sum =
    weights.technical +
    weights.heatmap +
    weights.footprint +
    weights.news +
    weights.llm;
  if (sum <= 0) return DEFAULT_WEIGHTS;
  return {
    technical: weights.technical / sum,
    heatmap: weights.heatmap / sum,
    footprint: weights.footprint / sum,
    news: weights.news / sum,
    llm: weights.llm / sum,
  };
}

export function mergeModuleScores(params: {
  technical: TechnicalReport;
  heatmap: HeatmapReport;
  footprint: FootprintReport;
  news: NewsReport;
  llm?: LLMAnalysis | null;
  weights?: ModuleWeightConfig;
}): {
  combinedScore: number;
  confidence: number;
  modules: ModuleScoreBreakdown[];
  direction: SignalDirection;
} {
  const rawWeights = params.weights ?? DEFAULT_WEIGHTS;
  const activeWeights: ModuleWeightConfig = {
    technical: rawWeights.technical,
    heatmap: rawWeights.heatmap,
    footprint: rawWeights.footprint,
    news: rawWeights.news,
    llm: params.llm ? rawWeights.llm : 0,
  };
  const w = normalizeWeights(activeWeights);

  const modules: ModuleScoreBreakdown[] = [
    {
      key: 'technical',
      label: 'Technical Confirmation',
      score: params.technical.score,
      confidence: params.technical.confidence,
      weight: Number(w.technical.toFixed(3)),
      weightedContribution: Number((params.technical.score * w.technical).toFixed(2)),
      summary: params.technical.summary[0] ?? 'EMA, RSI, MACD & structure analysis.',
    },
    {
      key: 'heatmap',
      label: 'Liquidity Heatmap',
      score: params.heatmap.score,
      confidence: params.heatmap.confidence,
      weight: Number(w.heatmap.toFixed(3)),
      weightedContribution: Number((params.heatmap.score * w.heatmap).toFixed(2)),
      summary: params.heatmap.summary,
      isProxy: params.heatmap.isProxy,
    },
    {
      key: 'footprint',
      label: 'Order-Flow Footprint',
      score: params.footprint.score,
      confidence: params.footprint.confidence,
      weight: Number(w.footprint.toFixed(3)),
      weightedContribution: Number((params.footprint.score * w.footprint).toFixed(2)),
      summary: params.footprint.summary,
      isProxy: params.footprint.isProxy,
    },
    {
      key: 'news',
      label: 'News Sentiment',
      score: params.news.score,
      confidence: params.news.confidence,
      weight: Number(w.news.toFixed(3)),
      weightedContribution: Number((params.news.score * w.news).toFixed(2)),
      summary: params.news.summary,
    },
  ];

  if (params.llm) {
    modules.push({
      key: 'llm',
      label: `AI Analysis (${params.llm.provider === 'anthropic' ? 'Claude' : 'Gemini'})`,
      score: params.llm.score,
      confidence: params.llm.confidence,
      weight: Number(w.llm.toFixed(3)),
      weightedContribution: Number((params.llm.score * w.llm).toFixed(2)),
      summary: params.llm.scenario,
    });
  }

  const combinedScore = Math.round(
    clamp(
      modules.reduce((acc, m) => acc + m.score * m.weight, 0),
      -100,
      100
    )
  );

  // Confidence combines weighted module confidence + directional consensus
  const weightedConfidence = modules.reduce((acc, m) => acc + m.confidence * m.weight, 0);
  const nonNeutral = modules.filter((m) => Math.abs(m.score) >= 8);
  const bullCount = nonNeutral.filter((m) => m.score > 0).length;
  const bearCount = nonNeutral.filter((m) => m.score < 0).length;
  const consensus =
    nonNeutral.length > 0 ? Math.max(bullCount, bearCount) / nonNeutral.length : 0.5;

  const confidence = Math.round(
    clamp(weightedConfidence * 0.65 + consensus * 25 + Math.abs(combinedScore) * 0.12, 18, 96)
  );

  let direction: SignalDirection = 'NO_TRADE';
  if (combinedScore >= 18) direction = 'BUY';
  else if (combinedScore <= -18) direction = 'SELL';

  return {
    combinedScore,
    confidence,
    modules,
    direction,
  };
}

export function generateFinalSignal(params: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
  dataSource: string;
  isProxy: boolean;
  technical: TechnicalReport;
  heatmap: HeatmapReport;
  footprint: FootprintReport;
  news: NewsReport;
  llm?: LLMAnalysis | null;
  weights?: ModuleWeightConfig;
  minRR?: number;
  expiryHours?: number;
}): StoredSignal {
  const {
    symbol,
    timeframe,
    spotPrice,
    dataSource,
    isProxy,
    technical,
    heatmap,
    footprint,
    news,
    llm = null,
    weights = DEFAULT_WEIGHTS,
    minRR = 1.5,
    expiryHours = 24,
  } = params;

  const merged = mergeModuleScores({
    technical,
    heatmap,
    footprint,
    news,
    llm,
    weights,
  });

  const warnings: string[] = [];
  let finalDirection = merged.direction;

  if (news.noTradeWindow) {
    warnings.push(
      news.noTradeReason ?? 'High-impact macro event window active — signal downgraded to NO TRADE.'
    );
    finalDirection = 'NO_TRADE';
  }

  const highVolThreshold = symbol === 'XAUUSD' ? 0.9 : 2.8;
  if (technical.atrPct >= highVolThreshold) {
    warnings.push(
      `Elevated volatility (ATR ${technical.atrPct.toFixed(2)}% of spot). Reduce position sizing.`
    );
  }

  if (isProxy) {
    warnings.push('One or more data streams use a clearly labeled spot proxy.');
  }

  const tradePlan = buildTradePlan({
    symbol,
    direction: finalDirection,
    spotPrice,
    technical,
    minRR,
  });

  if (finalDirection !== 'NO_TRADE' && !tradePlan.passesMinRR) {
    warnings.push(
      `Setup rejected: projected R:R below minimum 1:${minRR.toFixed(1)} filter.`
    );
    finalDirection = 'NO_TRADE';
  }

  const reasons: string[] = [];
  if (finalDirection === 'BUY') {
    reasons.push(
      `Combined score +${merged.combinedScore} exceeds bullish threshold (+18) with ${merged.confidence}% confidence.`
    );
  } else if (finalDirection === 'SELL') {
    reasons.push(
      `Combined score ${merged.combinedScore} breaches bearish threshold (-18) with ${merged.confidence}% confidence.`
    );
  } else {
    reasons.push(
      `Combined score ${merged.combinedScore >= 0 ? '+' : ''}${merged.combinedScore} stays inside the neutral filter zone (-18 to +18). Standing aside.`
    );
  }

  for (const mod of merged.modules) {
    const sign = mod.score > 0 ? '+' : '';
    reasons.push(`${mod.label}: ${sign}${mod.score} (${Math.round(mod.weight * 100)}% wt) — ${mod.summary}`);
  }

  const now = Date.now();
  return {
    id: globalThis.crypto.randomUUID(),
    createdAt: now,
    expiresAt: now + expiryHours * 3600 * 1000,
    symbol,
    timeframe,
    direction: finalDirection,
    confidence: merged.confidence,
    combinedScore: merged.combinedScore,
    dataSource,
    isProxy,
    spotPrice,
    tradePlan,
    modules: merged.modules,
    reasons,
    warnings,
    outcome: finalDirection === 'NO_TRADE' ? 'CANCELLED' : 'OPEN',
    llmBias: llm?.bias,
    llmScenario: llm?.scenario,
  };
}
