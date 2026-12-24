import {
  AlertCircle,
  Check,
  Copy,
  Loader2,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SymbolPair, Timeframe } from '../lib/types.ts';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
  engine?: 'quant' | 'llm';
}

const QUICK_PROMPTS = [
  'សង្ខេបស្ថានភាព 5 Rules ពេលនេះ',
  'វិភាគ Synergy, Risk Size & Backtest',
  'វិភាគ K Trend & តំបន់ KTR ពេលនេះ',
  'តើ Diamond ចេញនេះគួរទុកចិត្តទេ?',
  'ពិនិត្យ M5 Shield & Fakeout Risk',
  'Entry / SL / TP ល្អបំផុតពេលនេះ?',
];

function renderFormattedLine(line: string, lineIdx: number) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return (
    <span key={lineIdx}>
      {parts.map((part, idx) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={idx} className="font-semibold text-white">
            {part.slice(2, -2)}
          </strong>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </span>
  );
}

function FormattedAnswer({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-xs sm:text-[13px] leading-relaxed text-slate-200">
      {lines.map((raw, idx) => {
        const trimmed = raw.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        const isBullet = /^[-*•]\s+/.test(trimmed);
        const clean = isBullet ? trimmed.replace(/^[-*•]\s+/, '') : trimmed;
        if (isBullet) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1 w-1 rounded-full bg-amber-400 shrink-0" />
              <div className="min-w-0 flex-1">{renderFormattedLine(clean, idx)}</div>
            </div>
          );
        }
        return <p key={idx}>{renderFormattedLine(clean, idx)}</p>;
      })}
    </div>
  );
}

export function FiveRuleAssistant({
  symbol,
  timeframe,
  spotPrice,
  verdict,
}: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
  verdict: string;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mode, setMode] = useState<'quant' | 'llm'>('quant');
  const [llmProvider, setLlmProvider] = useState<string>('none');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/ai/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { activeProvider?: string } | null) => {
        if (!active || !d?.activeProvider) return;
        setLlmProvider(d.activeProvider);
        if (d.activeProvider !== 'none') {
          setMode('llm');
        }
      })
      .catch(() => {
        // Leave default Live Quant mode active
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || loading) return;
    if (mode === 'llm' && llmProvider === 'none') {
      setError('មិនទាន់មាន AI Key នៅលើ Server ឡើយ។ សូមចុច "ប្តូរទៅ Live Quant" ដើម្បីវិភាគភ្លាមៗ ឬដាក់ GEMINI_API_KEY នៅក្នុង Settings → Secrets។');
      return;
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: question,
    };

    const historyPayload = messages.slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setError(null);
    setLoading(true);

    try {
      const endpoint = mode === 'llm' ? '/api/five-rule/ask' : '/api/five-rule/quant-ask';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          question,
          history: historyPayload,
        }),
      });
      const data = (await res.json()) as {
        answer?: string;
        provider?: string;
        model?: string;
        spotPrice?: number;
        verdict?: string;
        error?: string;
      };
      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'Unable to get an answer right now.');
      }

      const engineTag =
        data.provider === 'quant_engine'
          ? 'Live Quant'
          : data.provider
          ? data.provider.toUpperCase()
          : 'AI';

      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.answer,
        engine: data.provider === 'quant_engine' ? 'quant' : 'llm',
        meta: `${engineTag} · ${symbol} ${timeframe} · $${Number(data.spotPrice ?? spotPrice).toLocaleString('en-US', {
          minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
          maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
        })} · ${(data.verdict ?? verdict).replace('_', ' ')}`,
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach the 5-Rule Assistant.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
            <span className="font-display text-sm font-bold text-white">
              5-Rule AI Assistant
            </span>
            <span className="text-slate-600">·</span>
            <span className="font-mono text-[10.5px] text-amber-300 tabular-nums">
              {symbol} {timeframe} Live Context
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            {mode === 'quant'
              ? `កំពុងប្រើ Built-in Live Quant Engine (ឥតគិតថ្លៃ មិនត្រូវការ Key)។ ${llmProvider === 'none' ? 'ដាក់ GEMINI_API_KEY / GROQ_API_KEY ក្នុង Secrets ដើម្បីបើក AI LLM។' : 'ចុច AI (LLM) ដើម្បីប្រើម៉ូដែល AI ពេញលេញ។'}`
              : `កំពុងប្រើ AI LLM (${llmProvider.toUpperCase()}) ភ្ជាប់ជាមួយទិន្នន័យ 5 Rules, K Trend, Zone Lock និង M5 Shield។`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-md border border-white/[0.1] bg-[#080A0F] p-0.5 text-[10.5px] font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('quant');
                setError(null);
              }}
              className={`rounded px-2.5 py-1 transition-colors cursor-pointer ${
                mode === 'quant'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Live Quant
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('llm');
                setError(null);
              }}
              className={`rounded px-2.5 py-1 transition-colors cursor-pointer ${
                mode === 'llm'
                  ? 'bg-amber-400 text-neutral-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              AI (LLM)
            </button>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 py-1 text-[11px] text-slate-400 hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Unconfigured LLM Notice */}
      {mode === 'llm' && llmProvider === 'none' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400/30 bg-amber-400/[0.07] px-3.5 py-3 text-xs text-amber-100">
          <div className="space-y-1 min-w-0 flex-1">
            <p className="font-semibold text-amber-300">
              AI (LLM) មិនទាន់បានភ្ជាប់ API Key នៅលើ Server ឡើយ
            </p>
            <p className="text-[11px] leading-relaxed text-amber-100/80">
              ដើម្បីប្រើ AI (LLM) សូមដាក់ <strong className="text-white">GEMINI_API_KEY</strong> (ឬ <strong className="text-white">GROQ_API_KEY</strong> / <strong className="text-white">OPENROUTER_API_KEY</strong>) នៅក្នុង <strong className="text-white">AI Studio → Settings → Secrets</strong> ឬ <strong className="text-white">Render → Environment</strong>។ ឬប្រើ <strong className="text-emerald-300">Live Quant</strong> ភ្លាមៗដោយឥតគិតថ្លៃ។
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setMode('quant');
              setError(null);
            }}
            className="shrink-0 rounded-md bg-emerald-500/20 border border-emerald-400/40 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30 transition-colors cursor-pointer"
          >
            ប្តូរទៅ Live Quant
          </button>
        </div>
      )}

      {/* Quick Khmer Prompts */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={loading || (mode === 'llm' && llmProvider === 'none')}
            onClick={() => void sendQuestion(prompt)}
            className="rounded-md border border-white/[0.09] bg-white/[0.025] px-2.5 py-1.5 text-[11px] text-slate-300 hover:border-amber-400/40 hover:bg-amber-400/[0.07] hover:text-amber-200 transition-colors disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Message Stream */}
      {messages.length > 0 && (
        <div
          ref={scrollRef}
          className="max-h-[340px] overflow-y-auto space-y-3 border-y border-white/[0.06] py-3 pr-1"
        >
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={
                msg.role === 'user'
                  ? 'ml-auto max-w-[88%] rounded-lg border border-amber-400/25 bg-amber-400/[0.08] px-3.5 py-2.5 text-xs sm:text-[13px] text-amber-50'
                  : 'mr-auto max-w-[96%] rounded-lg border border-white/[0.08] bg-[#080A0F] px-3.5 py-3 space-y-2'
              }
            >
              {msg.role === 'assistant' ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                    <span className="inline-flex items-center gap-1.5 text-amber-400 font-semibold">
                      <Sparkles className="h-3 w-3" />
                      {(msg.engine ?? mode) === 'quant' ? 'JayZee Quant Engine' : 'JayZee 5-Rule AI'}
                    </span>
                    <div className="flex items-center gap-2">
                      {msg.meta && <span className="tabular-nums">{msg.meta}</span>}
                      <button
                        type="button"
                        onClick={() => void handleCopy(msg.id, msg.content)}
                        title="Copy answer"
                        className="inline-flex items-center text-slate-400 hover:text-white transition-colors cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                  <FormattedAnswer text={msg.content} />
                </>
              ) : (
                <div>{msg.content}</div>
              )}
            </div>
          ))}

          {loading && (
            <div className="inline-flex items-center gap-2 rounded-lg border border-white/[0.07] bg-[#080A0F] px-3.5 py-2.5 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              កំពុងវិភាគទិន្នន័យ {symbol} {timeframe} ទាំង 5 Rules...
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] px-3.5 py-2.5 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion(input);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading || (mode === 'llm' && llmProvider === 'none')}
          placeholder={
            mode === 'llm' && llmProvider === 'none'
              ? 'សូមប្តូរទៅ Live Quant ឬដាក់ GEMINI_API_KEY ជាមុន...'
              : `សួរអំពី ${symbol} ${timeframe} (ឧ. វិភាគ K Trend? ឬ Diamond នេះ fakeout អត់?)`
          }
          className="flex-1 min-w-0 rounded-lg border border-white/[0.1] bg-[#080A0F] px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-amber-400/55 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={loading || !input.trim() || (mode === 'llm' && llmProvider === 'none')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-2.5 text-xs font-semibold text-neutral-950 transition-colors hover:bg-amber-300 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed shrink-0"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
          {mode === 'quant' ? 'Analyze' : 'Ask AI'}
        </button>
      </form>
    </div>
  );
}
