import { ArrowRight } from 'lucide-react';
import type { SymbolPair, TickerSnapshot } from '../lib/types.ts';
import { MarketScene3D } from './MarketScene3D.tsx';
import type { PageId } from './TopBar.tsx';

function formatTicker(ticker?: TickerSnapshot): string {
  if (!ticker) return 'Loading...';
  return `$${ticker.price.toLocaleString('en-US', {
    minimumFractionDigits: ticker.symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: ticker.symbol === 'XAUUSD' ? 2 : 1,
  })}`;
}

export function LandingPage({
  tickers,
  onNavigate,
  onSelectSymbol,
}: {
  tickers: Partial<Record<SymbolPair, TickerSnapshot>>;
  onNavigate: (page: PageId) => void;
  onSelectSymbol: (sym: SymbolPair) => void;
}) {
  const openDesk = (sym?: SymbolPair) => {
    if (sym) onSelectSymbol(sym);
    onNavigate('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-20">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-white/[0.08]">
        <img
          src="/src/assets/images/hero_trading_terminal_1797658606809.jpg"
          alt="Obsidian stone surface with brushed gold rim light representing institutional market precision"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#090B0E] via-[#090B0E]/88 to-[#090B0E]/45" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B0E] via-transparent to-transparent" />

        <div className="relative mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid gap-10 lg:grid-cols-[1.15fr_1fr] items-center">
            <div className="max-w-2xl space-y-6">
              <p className="text-xs font-medium tracking-wide text-amber-400">
                Quantitative Signal Intelligence · XAUUSD &amp; BTCUSD
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold leading-[1.08] tracking-tight text-white">
                One disciplined signal from live market intelligence.
              </h1>
              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                JayZee Signal AI combines dual-timeframe confirmation signals, interactive 3D
                order-book liquidity depth, volume footprints, macro news sentiment, and five
                specialized AI desk modules into risk-managed BUY, SELL, or NO TRADE setups.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => openDesk('XAUUSD')}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-6 py-3 text-sm font-semibold text-neutral-950 transition-all hover:bg-amber-300 shadow-[0_10px_28px_-10px_rgba(251,191,36,0.55)] cursor-pointer whitespace-nowrap"
                >
                  Open Live Trading Desk
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('op_terminal');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] px-5 py-3 text-sm font-medium text-amber-200 transition-colors hover:bg-amber-400/[0.14] hover:text-white cursor-pointer whitespace-nowrap"
                >
                  5-Rule Live Chart
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('ai');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/[0.03] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-white/[0.08] cursor-pointer whitespace-nowrap"
                >
                  5 AI Modules
                </button>
              </div>
            </div>

            {/* Interactive 3D XAUUSD & BTCUSD Sculpture with Ambient Studio Halo */}
            <div className="relative w-full">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-4 rounded-2xl bg-[radial-gradient(ellipse_at_center,rgba(251,191,36,0.16),rgba(56,189,248,0.08)_48%,transparent_76%)] blur-2xl"
              />
              <MarketScene3D
                mode="hero"
                symbol="XAUUSD"
                className="relative h-[360px] sm:h-[420px] lg:h-[450px] w-full"
              />
            </div>
          </div>

          {/* Full-width live pair strip below headline */}
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 border-t border-white/[0.1] pt-6">
            <button
              type="button"
              onClick={() => openDesk('XAUUSD')}
              className="text-left group cursor-pointer"
            >
              <div className="text-xs text-slate-400">Gold Spot · XAUUSD</div>
              <div className="mt-1 flex items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-2xl font-bold text-amber-400 group-hover:text-amber-300 transition-colors">
                  {formatTicker(tickers.XAUUSD)}
                </span>
                {tickers.XAUUSD && (
                  <span
                    className={`text-xs font-medium ${
                      tickers.XAUUSD.change24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {tickers.XAUUSD.change24hPct >= 0 ? '+' : ''}
                    {tickers.XAUUSD.change24hPct.toFixed(2)}%
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {tickers.XAUUSD?.isProxy ? 'PAXG 1:1 spot proxy' : tickers.XAUUSD?.source ?? 'Live market stream'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => openDesk('BTCUSD')}
              className="text-left group cursor-pointer"
            >
              <div className="text-xs text-slate-400">Bitcoin · BTCUSD</div>
              <div className="mt-1 flex items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-2xl font-bold text-orange-400 group-hover:text-orange-300 transition-colors">
                  {formatTicker(tickers.BTCUSD)}
                </span>
                {tickers.BTCUSD && (
                  <span
                    className={`text-xs font-medium ${
                      tickers.BTCUSD.change24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {tickers.BTCUSD.change24hPct >= 0 ? '+' : ''}
                    {tickers.BTCUSD.change24hPct.toFixed(2)}%
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {tickers.BTCUSD?.source ?? 'Live exchange stream'}
              </div>
            </button>

            <div>
              <div className="text-xs text-slate-400">Timeframes Scanned</div>
              <div className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                5 TFs
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">M5 · M15 · H1 · H4 · D1</div>
            </div>

            <div>
              <div className="text-xs text-slate-400">Risk Enforcement</div>
              <div className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                1:1.5+
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">ATR stops &amp; macro no-trade guard</div>
            </div>
          </div>
        </div>
      </section>

      {/* Split Showcase: Gold & Bitcoin Focus */}
      <section className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-2 items-stretch">
          <div className="overflow-hidden rounded-xl border border-white/[0.1] bg-[#11151B] shadow-[0_20px_60px_-20px_rgba(0,0,0,0.75)] transition-transform duration-300 hover:-translate-y-0.5">
            <img
              src="/src/assets/images/gold_btc_still_1797658606668.jpg"
              alt="Brushed 24k gold bullion bar beside matte black anodized geometric disc on dark volcanic slate"
              referrerPolicy="no-referrer"
              className="h-72 lg:h-full w-full object-cover"
            />
          </div>

          <div className="flex flex-col justify-center space-y-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Built strictly around real market data and auditable risk math.
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-400 leading-relaxed">
                No fabricated win rates, no black-box arrows, and no invented price targets.
                Every module returns a normalized score between −100 and +100 that feeds into one
                transparent final decision.
              </p>
            </div>

            <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
              {[
                {
                  num: '01',
                  title: 'Technical Structure Engine',
                  text: 'EMA 20/50/100/200 alignment, RSI, MACD, ATR volatility, HH/HL/LH/LL pivots, and BOS/CHoCH detection.',
                },
                {
                  num: '02',
                  title: 'Liquidity & Footprint Flow',
                  text: 'Order-book bid/ask depth walls, session volatility heatmaps, aggressive delta, and cumulative volume delta.',
                },
                {
                  num: '03',
                  title: 'Macro Sentiment & AI Synthesis',
                  text: 'Live RSS scanning for Fed, CPI, NFP, and crypto headlines paired with price-grounded JSON thesis generation.',
                },
                {
                  num: '04',
                  title: 'Automated Risk & Outcome Tracking',
                  text: 'ATR/structure SL, TP1–TP3 targets, XAUUSD lot / BTC unit sizing, and background TP/SL outcome tracking.',
                },
              ].map((item) => (
                <div key={item.num} className="py-4 flex gap-4">
                  <span className="font-mono text-xs font-semibold text-amber-400 pt-1 shrink-0">
                    {item.num}.
                  </span>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">{item.title}</h3>
                    <p className="mt-1 text-xs sm:text-sm text-slate-400 leading-relaxed">
                      {item.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <button
                type="button"
                onClick={() => openDesk('BTCUSD')}
                className="inline-flex items-center gap-2 text-sm font-medium text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
              >
                Explore the live workspace
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Unified 5-Rule System & M5 Anti-Fakeout Architecture */}
      <section className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 pb-8">
        <div className="border-t border-white/[0.08] pt-14 space-y-10">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs uppercase tracking-widest text-amber-400">
                Unified 5-Rule Engine · Real API Candles
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Engineered to filter M5 noise before you ever click buy or sell.
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                onNavigate('op_terminal');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="inline-flex items-center gap-2 text-sm font-semibold text-amber-400 hover:text-amber-300 transition-colors cursor-pointer shrink-0"
            >
              Launch 5-Rule Chart Terminal
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4 border-t border-white/[0.08] pt-8">
            {[
              {
                step: '01',
                title: 'Opening Price & KTR Ladder',
                desc: 'UTC session OP anchor with ATR chop deadzone plus symmetric KTR+2 / KTR+1 / KTR-1 / KTR-2 intraday volatility targets.',
              },
              {
                step: '02',
                title: '10-MA Momentum & 30MA',
                desc: 'Real-time yellow/red ribbon candles confirm institutional momentum direction while warning against overextended entries.',
              },
              {
                step: '03',
                title: 'MLP & Institutional Flow',
                desc: 'Prior-day Mid-Level Price paired with KSI green/red order flow and Bullishness histogram to spot hidden divergences.',
              },
              {
                step: '04',
                title: 'M5 Shield & Diamond Filter',
                desc: '7-bar closed-fractal Diamonds on M5 plus a 7-point Noise Lockout blocking OP whipsaws, wick traps, spikes, and macro news.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="group space-y-2.5 border-b border-white/[0.06] pb-6 transition-colors hover:border-amber-400/35"
              >
                <div className="font-mono text-xs font-semibold text-amber-400/90 tabular-nums">
                  {item.step}
                </div>
                <h3 className="font-display text-base font-bold text-white group-hover:text-amber-200 transition-colors">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
