import { useEffect, useId, useRef } from 'react';
import type { SymbolPair, Timeframe } from '../lib/types.ts';

const TV_INTERVAL: Record<Timeframe, string> = {
  M5: '5',
  M15: '15',
  H1: '60',
  H4: '240',
  D1: 'D',
};

const TV_SYMBOL: Record<SymbolPair, string> = {
  XAUUSD: 'OANDA:XAUUSD',
  BTCUSD: 'BINANCE:BTCUSDT',
};

declare global {
  interface Window {
    TradingView?: {
      widget: new (config: Record<string, unknown>) => unknown;
    };
  }
}

export function TradingViewChart({
  symbol,
  timeframe,
  onTimeframeChange,
}: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const containerId = `tv-chart-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useEffect(() => {
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !containerRef.current || !window.TradingView) return;
      containerRef.current.innerHTML = '';
      try {
        new window.TradingView.widget({
          autosize: true,
          symbol: TV_SYMBOL[symbol],
          interval: TV_INTERVAL[timeframe],
          timezone: 'Etc/UTC',
          theme: 'dark',
          style: '1',
          locale: 'en',
          backgroundColor: '#11151B',
          gridColor: 'rgba(255, 255, 255, 0.04)',
          hide_top_toolbar: false,
          hide_legend: false,
          allow_symbol_change: true,
          save_image: false,
          calendar: false,
          support_host: 'https://www.tradingview.com',
          studies: ['MASimple@tv-basicstudies', 'RSI@tv-basicstudies'],
          container_id: containerId,
        });
      } catch {
        // Ignore transient third-party script initialization errors
      }
    };

    if (window.TradingView) {
      mountWidget();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://s3.tradingview.com/tv.js"]'
    );
    if (existing) {
      existing.addEventListener('load', mountWidget);
      return () => {
        cancelled = true;
        existing.removeEventListener('load', mountWidget);
      };
    }

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/tv.js';
    script.async = true;
    script.onload = mountWidget;
    document.head.appendChild(script);

    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe, containerId]);

  const timeframes: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
        <div className="flex items-center gap-2.5 text-sm">
          <h2 className="font-display font-semibold text-white">
            TradingView Chart
          </h2>
          <span className="text-slate-500">·</span>
          <span className="font-mono text-xs text-slate-400">
            {TV_SYMBOL[symbol]}
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1">
          {timeframes.map((tf) => {
            const active = tf === timeframe;
            return (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? symbol === 'XAUUSD'
                      ? 'bg-amber-400 text-neutral-950'
                      : 'bg-orange-500 text-neutral-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>
      </div>
      <div className="relative h-[440px] w-full bg-[#11151B]">
        <div ref={containerRef} id={containerId} className="h-full w-full" />
      </div>
    </section>
  );
}
