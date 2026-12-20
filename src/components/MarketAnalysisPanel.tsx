import { AlertCircle, RefreshCw, Sparkles } from 'lucide-react';
import type { LLMAnalysis, LLMProvider, SymbolPair } from '../lib/types.ts';

const PROVIDER_LABELS: Record<LLMProvider, string> = {
  anthropic: 'Anthropic Claude',
  groq: 'Groq (Free)',
  openrouter: 'OpenRouter (Free)',
  gemini: 'Gemini',
};

function fmt(val: number, symbol: SymbolPair) {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

export function MarketAnalysisPanel({
  analysis,
  loading,
  error,
  symbol,
  activeProvider,
  onRunAnalysis,
}: {
  analysis: LLMAnalysis | null;
  loading: boolean;
  error: string | null;
  symbol: SymbolPair;
  activeProvider: LLMProvider | 'none';
  onRunAnalysis: () => void;
}) {
  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-white">
            AI Market Analysis
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Structured synthesis validated against live spot levels
            {activeProvider !== 'none'
              ? ` · Provider: ${PROVIDER_LABELS[activeProvider]}`
              : ' · Free Built-in Quant Engine'}
          </p>
        </div>

        <button
          type="button"
          onClick={onRunAnalysis}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/[0.09] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {loading ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          )}
          {loading
            ? 'Analyzing...'
            : activeProvider !== 'none'
            ? 'Run AI Analysis'
            : 'Run Quant Analysis (Free)'}
        </button>
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {!analysis && !loading && !error && (
        <div className="mt-4 rounded-lg border border-dashed border-white/[0.1] p-5 text-center">
          <p className="text-sm text-slate-300">
            {activeProvider !== 'none'
              ? 'Send live technical, liquidity, order-flow, and news telemetry to generate a structured JSON thesis.'
              : 'Click Run Quant Analysis (Free) to synthesize live technical, liquidity, order-flow, and news telemetry without needing a credit card or API key.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            All levels are computed and grounded directly from live market spot data.
          </p>
        </div>
      )}

      {loading && (
        <div className="mt-4 space-y-2.5 animate-pulse">
          <div className="h-4 w-1/3 rounded bg-white/[0.07]" />
          <div className="h-3 w-full rounded bg-white/[0.05]" />
          <div className="h-3 w-5/6 rounded bg-white/[0.05]" />
          <div className="grid grid-cols-3 gap-2 pt-2">
            <div className="h-12 rounded bg-white/[0.05]" />
            <div className="h-12 rounded bg-white/[0.05]" />
            <div className="h-12 rounded bg-white/[0.05]" />
          </div>
        </div>
      )}

      {analysis && !loading && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs border-y border-white/[0.06] py-2.5">
            <span
              className={`font-display font-bold text-sm ${
                analysis.bias === 'BULLISH'
                  ? 'text-emerald-400'
                  : analysis.bias === 'BEARISH'
                  ? 'text-rose-400'
                  : 'text-sky-400'
              }`}
            >
              Bias: {analysis.bias}
            </span>
            <span className="text-slate-600">·</span>
            <span className="font-mono tabular-nums text-slate-300">
              Score {analysis.score > 0 ? `+${analysis.score}` : analysis.score}
            </span>
            <span className="text-slate-600">·</span>
            <span className="font-mono tabular-nums text-slate-300">
              Confidence {analysis.confidence}%
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">
              {analysis.provider === 'quant_engine'
                ? 'Built-in Quant Engine (Free)'
                : analysis.priceGrounded
                ? 'Levels grounded to spot'
                : 'Levels snapped to structure'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-400">Primary Scenario</div>
            <p className="text-sm text-slate-200 leading-relaxed">{analysis.scenario}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-white/[0.03] p-3">
              <div className="font-sans text-[11px] text-slate-400">Key Supports</div>
              <div className="mt-1 text-emerald-400 space-y-0.5">
                {analysis.keyLevels.support.map((s, i) => (
                  <div key={i}>{fmt(s, symbol)}</div>
                ))}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.03] p-3">
              <div className="font-sans text-[11px] text-slate-400">Pivot</div>
              <div className="mt-1 text-white text-sm font-semibold">
                {fmt(analysis.keyLevels.pivot, symbol)}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.03] p-3">
              <div className="font-sans text-[11px] text-slate-400">Key Resistances</div>
              <div className="mt-1 text-rose-400 space-y-0.5">
                {analysis.keyLevels.resistance.map((r, i) => (
                  <div key={i}>{fmt(r, symbol)}</div>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-400 mb-1">Invalidation Condition</div>
            <p className="text-xs text-rose-300 leading-relaxed">{analysis.invalidation}</p>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-400 mb-1.5">Reasoning</div>
            <ul className="space-y-1.5 text-xs text-slate-300">
              {analysis.reasoning.map((r, idx) => (
                <li key={idx} className="leading-relaxed">
                  {idx + 1}. {r}
                </li>
              ))}
            </ul>
          </div>

          {analysis.riskWarnings.length > 0 && (
            <div className="pt-2 border-t border-white/[0.06] text-[11px] text-amber-300/90 space-y-1">
              {analysis.riskWarnings.map((w, idx) => (
                <div key={idx}>Risk note: {w}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
