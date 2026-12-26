import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type { LLMProvider, MarketSnapshotResponse } from '../lib/types.ts';
import { SymbolSchema, TimeframeSchema } from '../lib/validation.ts';
import { buildChartEntrySignals } from '../lib/entry-signals.ts';
import { computeSignalToolTally } from '../lib/signal-counter.ts';
import { getLLMConfigStatus } from './llm.ts';
import { log } from './logger.ts';

export const FiveRuleAskRequestSchema = z.object({
  symbol: SymbolSchema,
  timeframe: TimeframeSchema,
  question: z.string().trim().min(1).max(1200),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(3000),
      })
    )
    .max(12)
    .optional(),
});

export interface FiveRuleAskResponse {
  answer: string;
  provider: LLMProvider;
  model: string;
  symbol: string;
  timeframe: string;
  spotPrice: number;
  verdict: string;
  answeredAt: number;
}

const SYSTEM_INSTRUCTION = `You are the JayZee Signal AI Assistant — an expert institutional trading mentor embedded directly inside the Unified 5-Rule Trading System for XAUUSD (Gold) and BTCUSD (Bitcoin).

Language rule:
- Always reply in the SAME language the user writes in. If the user writes in Khmer (ភាសាខ្មែរ), reply clearly in natural, easy-to-read Khmer while keeping standard trading symbols/acronyms (OP, MLP, KTR+1, KTR-1, KCB, CCRY, 30MA, KSI, Diamond, M5 Shield, BUY_BIG, SELL_BIG, WAIT, SL, TP1, TP2, R:R) in Latin characters so charts remain easy to read.

Strict grounding rules:
- Use ONLY the live JSON market snapshot provided in the user context below. Never invent prices, fake win rates, or numbers not present in the snapshot.
- Explain clearly how the 5 Rules interact:
  01. Opening Price (OP) & KTR ladder (Buy above OP, Sell below OP, respect OP chop deadzone)
  02. Candlestick Colour (CCRY 10-MA ribbon + 30MA trend guide)
  03. Mid-Level Price (MLP prior-day midpoint & dual OP+MLP confluence)
  04. K Sentiment Indicator (KSI green/red institutional flow & Bullishness oscillator)
  05. Diamond Lines (Pivot 01, KCB, non-repainting closed-fractal Diamonds, 6-point anti-fakeout filter, liquidity traps, divergences)
- Always factor in K Trend deep analysis (regime, score -100..+100, 30MA slope, ATR squeeze/expansion, daily range exhaustion %, historical KTR respect rates, next magnet target), M5 Anti-Fakeout Shield (7-bar closed fractal & 7-point Noise Lockout on M5), Zone Lock (immutable confirmed zone that ONLY revises after a real closed-candle breakout past breakoutUp/breakoutDown), HTF Gate, Session Liquidity, News Guard, Diamond Audit, and Execution Plan (Entry/SL/TP1-3/R:R) when relevant.
- Never guarantee profits. Give disciplined, objective risk reminders (invalidations, stop loss, waiting on NOISE_LOCKOUT/BLACKOUT).
- Keep responses well-structured, practical, and concise (short paragraphs or bullet lines, under ~220 words unless asked for deep detail). Do not use markdown code blocks or raw JSON.`;

function buildLiveContext(snapshot: MarketSnapshotResponse): string {
  const f = snapshot.fiveRuleSystem;
  const spot = snapshot.ticker.price;
  const tally = computeSignalToolTally(f, spot);
  const entrySignals = buildChartEntrySignals(f, snapshot.symbol, snapshot.timeframe, spot);
  const fmt = (n: number | undefined) =>
    typeof n === 'number' && Number.isFinite(n)
      ? Number(n.toFixed(snapshot.symbol === 'XAUUSD' ? 2 : 1))
      : null;

  return JSON.stringify(
    {
      symbol: snapshot.symbol,
      timeframe: snapshot.timeframe,
      spotPrice: fmt(spot),
      change24hPct: Number(snapshot.ticker.change24hPct.toFixed(2)),
      feedSource: snapshot.ticker.source,
      verdict: f?.verdict ?? 'WAIT',
      confidence: f?.confidence ?? 0,
      alignedCount: f ? `${f.alignedCount}/5 (Bull ${f.bullCount}, Bear ${f.bearCount})` : '0/5',
      signalToolTally: {
        summary: tally.compactTag,
        total: tally.total,
        buyCount: tally.buyCount,
        sellCount: tally.sellCount,
        waitCount: tally.waitCount,
        core5: `${tally.coreBuy}B/${tally.coreSell}S/${tally.coreWait}W`,
        dominant: tally.dominant,
        agreementPct: tally.agreementPct,
        strengthLabel: tally.strengthLabel,
        tools: tally.tools.map((t) => ({
          label: t.label,
          group: t.group,
          vote: t.vote,
          value: t.value,
        })),
      },
      entryReadiness: {
        stage: entrySignals.readiness.stage,
        direction: entrySignals.readiness.direction,
        scorePct: entrySignals.readiness.scorePct,
        passCount: entrySignals.readiness.passCount,
        nextTrigger: entrySignals.readiness.nextTrigger,
        checklist: entrySignals.readiness.checklist,
        recentEntries: entrySignals.recentEntries.slice(0, 3).map((m) => ({
          type: m.type,
          price: m.closePrice,
          barsAgo: m.barsAgo,
          score: m.score,
        })),
      },
      headline: f?.headline,
      explanation: f?.explanation,
      warnings: f?.warnings ?? [],
      rule01_OP: f
        ? {
            opPrice: fmt(f.op.price),
            position: f.op.position,
            distancePct: f.op.distancePct,
            ktrUp2: fmt(f.op.ktrLevels.up2),
            ktrUp1: fmt(f.op.ktrLevels.up1),
            ktrDown1: fmt(f.op.ktrLevels.down1),
            ktrDown2: fmt(f.op.ktrLevels.down2),
          }
        : null,
      rule02_CCRY: f
        ? {
            candleColor: f.ccry.color,
            bullMaCount: `${f.ccry.bullMaCount}/10`,
            ma30: fmt(f.ccry.ma30),
            ma30Bias: f.ccry.ma30Bias,
            bigMoveAlert: f.ccry.bigMoveAlert,
          }
        : null,
      rule03_MLP: f
        ? {
            mlpPrice: fmt(f.mlp.price),
            position: f.mlp.position,
            prevDayHigh: fmt(f.mlp.prevDayHigh),
            prevDayLow: fmt(f.mlp.prevDayLow),
            dualConfluence: f.mlp.dualConfluence,
            distancePct: f.mlp.distancePct,
          }
        : null,
      rule04_KSI: f
        ? {
            bias: f.ksi.bias,
            score: f.ksi.score,
            bullishnessPct: f.ksi.bullishness,
            strengthLabel: f.ksi.strengthLabel,
          }
        : null,
      rule05_Diamond: f
        ? {
            pivot01ActiveLine: fmt(f.diamond.activeLine),
            resistanceLine: fmt(f.diamond.resistanceLine),
            supportLine: fmt(f.diamond.supportLine),
            position: f.diamond.position,
            upsideTarget: fmt(f.diamond.upsideTarget),
            downsideTarget: fmt(f.diamond.downsideTarget),
            invalidationSL: fmt(f.diamond.invalidation),
            confirmedDiamonds: f.diamond.confirmedCount,
            filteredFakeDiamonds: f.diamond.filteredFakeCount,
            qualityScore: f.diamond.qualityScore,
            qualityLabel: f.diamond.qualityLabel,
            trapWarning: f.diamond.trapWarning ?? null,
            sixPointFilters: (f.diamond.filters ?? []).map((flt) => ({
              label: flt.label,
              passed: flt.passed,
              detail: flt.detail,
            })),
          }
        : null,
      m5Shield: f?.m5Guard
        ? {
            active: f.m5Guard.active,
            status: f.m5Guard.status,
            score: `${f.m5Guard.passedCount}/${f.m5Guard.totalChecks}`,
            opCrossingsLast20Bars: f.m5Guard.opCrossings20,
            bodyEfficiencyPct: f.m5Guard.bodyEfficiencyPct,
            m15Bias: f.m5Guard.m15Bias,
            h1Bias: f.m5Guard.h1Bias,
            twoCloseConfirmed: f.m5Guard.twoCloseConfirmed,
            spikeDetected: f.m5Guard.spikeDetected,
            summary: f.m5Guard.summary,
            checks: f.m5Guard.checks.map((c) => ({
              label: c.label,
              passed: c.passed,
              value: c.value,
            })),
          }
        : null,
      htfGate: f?.htfGate ?? null,
      sessionGate: f?.sessionGate ?? null,
      newsGate: f?.newsGate ?? null,
      diamondAudit: f?.diamondAudit ?? null,
      executionPlan: f?.tradeMap ?? null,
      zoneLock: f?.zoneLock
        ? {
            status: f.zoneLock.status,
            lastEvent: f.zoneLock.lastEvent,
            message: f.zoneLock.lastEventMessage,
            revisionCount: f.zoneLock.revisionCount,
            preEmissionScore: `${f.zoneLock.preEmissionPassed}/${f.zoneLock.preEmissionTotal}`,
            insideZone: f.zoneLock.insideZone,
            distanceToBreakUpPct: f.zoneLock.distanceToBreakUpPct,
            distanceToBreakDownPct: f.zoneLock.distanceToBreakDownPct,
            activeZone: f.zoneLock.activeZone
              ? {
                  revision: f.zoneLock.activeZone.revision,
                  bias: f.zoneLock.activeZone.bias,
                  zoneLow: f.zoneLock.activeZone.zoneLow,
                  zoneHigh: f.zoneLock.activeZone.zoneHigh,
                  breakoutUp: f.zoneLock.activeZone.breakoutUp,
                  breakoutDown: f.zoneLock.activeZone.breakoutDown,
                  invalidation: f.zoneLock.activeZone.invalidation,
                  tp1: f.zoneLock.activeZone.tp1,
                  tp2: f.zoneLock.activeZone.tp2,
                  tp3: f.zoneLock.activeZone.tp3,
                  lockedAt: new Date(f.zoneLock.activeZone.lockedAt).toISOString(),
                }
              : null,
            recentBreaks: f.zoneLock.history.slice(0, 3),
          }
        : null,
      kTrend: f?.kTrend
        ? {
            regime: f.kTrend.regime,
            score: f.kTrend.score,
            activeBand: f.kTrend.activeBandLabel,
            ma30Slope: `${f.kTrend.ma30Slope} (${f.kTrend.ma30SlopePct}%)`,
            atrRegime: `${f.kTrend.atrRegime} (${f.kTrend.atrRatio}x)`,
            dailyRangeUsedPct: f.kTrend.dailyRangeUsedPct,
            exhaustionState: f.kTrend.exhaustionState,
            reactionBias: f.kTrend.reactionBias,
            nextUpTarget: f.kTrend.nextUpLevel,
            nextDownTarget: f.kTrend.nextDownLevel,
            warnings: f.kTrend.warnings,
            actionSummary: f.kTrend.actionSummary,
            levelRespectMatrix: f.kTrend.levelMatrix.map((l) => ({
              id: l.id,
              price: l.price,
              role: l.role,
              touches: l.touches,
              respectRatePct: l.respectRatePct,
            })),
          }
        : null,
      synergyPlaybook: f?.synergy
        ? {
            archetype: f.synergy.archetypeLabel,
            weightedBias: `${f.synergy.weightedBias} (${f.synergy.weightedScore}/100)`,
            netSynergy: f.synergy.synergyScore,
            riskSize: f.synergy.riskLabel,
            riskReasons: f.synergy.riskReasons,
            nextTrigger: f.synergy.nextTrigger,
            pairMatrix: f.synergy.pairs.map((p) => ({
              pair: p.pair,
              status: p.status,
              impact: p.impact,
              summary: p.summary,
            })),
            alignmentBacktest: f.synergy.backtest.buckets,
          }
        : null,
      topNews: snapshot.news.items.slice(0, 3).map((n) => ({
        title: n.title,
        sentiment: n.sentiment,
        impact: n.impact,
      })),
    },
    null,
    2
  );
}

async function callOpenAICompatibleChat(params: {
  url: string;
  apiKey: string;
  model: string;
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  extraHeaders?: Record<string, string>;
}): Promise<{ text: string; modelUsed: string }> {
  const response = await fetch(params.url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${params.apiKey.trim()}`,
      ...params.extraHeaders,
    },
    body: JSON.stringify({
      model: params.model,
      temperature: 0.25,
      messages: [{ role: 'system', content: params.system }, ...params.messages],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`LLM HTTP ${response.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Empty response returned by AI provider.');
  return { text, modelUsed: params.model };
}

export async function runFiveRuleAssistant(params: {
  snapshot: MarketSnapshotResponse;
  question: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<FiveRuleAskResponse> {
  const { snapshot, question, history = [] } = params;
  const { gemini, groq, openrouter, anthropic } = getLLMConfigStatus();
  const contextBlock = buildLiveContext(snapshot);
  const fullUserPrompt = `LIVE 5-RULE MARKET SNAPSHOT (${snapshot.symbol} · ${snapshot.timeframe}):\n${contextBlock}\n\nUSER QUESTION:\n${question}`;

  const baseResp = {
    symbol: snapshot.symbol,
    timeframe: snapshot.timeframe,
    spotPrice: snapshot.ticker.price,
    verdict: snapshot.fiveRuleSystem?.verdict ?? 'WAIT',
    answeredAt: Date.now(),
  };

  let lastError: unknown = null;

  // Primary: Gemini Interactions API (fast, strong Khmer & English reasoning)
  if (gemini) {
    const model = 'gemini-helium';
    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const transcript =
        history.length > 0
          ? `RECENT CONVERSATION:\n${history
              .slice(-8)
              .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content}`)
              .join('\n')}\n\n`
          : '';

      const interaction = await ai.interactions.create({
        model,
        system_instruction: SYSTEM_INSTRUCTION,
        input: `${transcript}${fullUserPrompt}`,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        throw new Error('Empty response received from Gemini.');
      }
      return {
        ...baseResp,
        answer,
        provider: 'gemini',
        model,
      };
    } catch (err) {
      lastError = err;
      log('error', 'five_rule_gemini_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Fallback providers for deployments configured with alternative keys
  const chatMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [
    ...history.slice(-8),
    { role: 'user', content: fullUserPrompt },
  ];

  if (groq) {
    const model = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    try {
      const { text, modelUsed } = await callOpenAICompatibleChat({
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: process.env.GROQ_API_KEY!,
        model,
        system: SYSTEM_INSTRUCTION,
        messages: chatMessages,
      });
      return { ...baseResp, answer: text, provider: 'groq', model: modelUsed };
    } catch (err) {
      lastError = err;
      log('error', 'five_rule_groq_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (openrouter) {
    const model = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
    try {
      const { text, modelUsed } = await callOpenAICompatibleChat({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: process.env.OPENROUTER_API_KEY!,
        model,
        system: SYSTEM_INSTRUCTION,
        messages: chatMessages,
        extraHeaders: {
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
          'X-Title': 'JayZee Signal AI',
        },
      });
      return { ...baseResp, answer: text, provider: 'openrouter', model: modelUsed };
    } catch (err) {
      lastError = err;
      log('error', 'five_rule_openrouter_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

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
          messages: chatMessages,
        }),
      });
      if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}`);
      const data = (await response.json()) as {
        content?: Array<{ type: string; text?: string }>;
      };
      const text = data.content?.find((c) => c.type === 'text')?.text?.trim();
      if (!text) throw new Error('Empty response returned by Anthropic.');
      return { ...baseResp, answer: text, provider: 'anthropic', model };
    } catch (err) {
      lastError = err;
      log('error', 'five_rule_anthropic_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (lastError) throw lastError;

  throw new Error(
    'No AI provider key is configured on the server. Set GEMINI_API_KEY (or GROQ_API_KEY / OPENROUTER_API_KEY / ANTHROPIC_API_KEY) in environment secrets.'
  );
}
