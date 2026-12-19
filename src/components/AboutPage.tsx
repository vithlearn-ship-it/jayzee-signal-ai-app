export function AboutPage() {
  const modules = [
    {
      num: '01',
      title: 'Technical Confirmation',
      desc: 'Computes RSI(14), MACD(12,26,9), EMA stack (20/50/100/200), ATR(14), swing structure (HH/HL/LH/LL), Break of Structure (BOS), Change of Character (CHoCH), and clustered support/resistance zones directly from OHLCV candles.',
    },
    {
      num: '02',
      title: 'Liquidity Heatmap',
      desc: 'Maps live bid and ask depth walls across price buckets with session volatility profiles (Asia, London, New York). Uses real order-book data for BTC and clearly labeled price-volume/PAXG proxies for FX gold when broker depth is absent.',
    },
    {
      num: '03',
      title: 'Order-Flow Footprint',
      desc: 'Aggregates aggressive buying vs selling volume per price level, session delta, cumulative volume delta (CVD), and directional imbalances from real trade tapes (or candle-delta proxies labeled explicitly).',
    },
    {
      num: '04',
      title: 'Macro News Sentiment',
      desc: 'Scans allowlisted financial RSS feeds for Fed, FOMC, CPI, NFP, gold, and crypto keywords. Flags high-impact headlines and automatically activates NO TRADE windows during clustered macro releases.',
    },
    {
      num: '05',
      title: 'Schema-Validated AI Synthesis',
      desc: 'Sends structured metrics from modules 1–4 to the configured LLM (Anthropic Claude or Gemini) and validates every output field with Zod. Price levels drifting outside ±8% of live spot are automatically snapped to computed structure.',
    },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
          About JayZee Signal AI
        </h1>
        <p className="text-base text-slate-300 leading-relaxed">
          JayZee Signal AI combines live market feeds, quantitative technical structure, liquidity
          depth, order-flow delta, macro news sentiment, and risk-managed position sizing into a
          single auditable decision engine focused on XAUUSD and BTCUSD.
        </p>
      </div>

      <div className="space-y-4">
        <h2 className="font-display text-xl font-semibold text-white">Five-Module Engine Architecture</h2>
        <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#11151B]">
          {modules.map((m) => (
            <div key={m.num} className="p-5 flex gap-4">
              <span className="font-mono text-sm font-semibold text-amber-400 shrink-0">{m.num}.</span>
              <div>
                <h3 className="font-display text-base font-semibold text-white">{m.title}</h3>
                <p className="mt-1 text-sm text-slate-400 leading-relaxed">{m.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#11151B] p-6 space-y-3">
        <h2 className="font-display text-lg font-semibold text-white">Data Transparency &amp; Proxies</h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          BTCUSD pulls real-time spot prices, order book depth, OHLCV candles, and aggregated trade
          tapes from Binance public APIs (with Coinbase Exchange fallback if geo-restricted).
        </p>
        <p className="text-sm text-slate-300 leading-relaxed">
          Because spot FX gold (XAUUSD) trades over-the-counter without a single centralized exchange
          order book, JayZee Signal AI abstracts gold data behind a swappable provider supporting
          OANDA, Twelve Data, and Polygon via environment variables. When no FX broker API key is
          configured, it streams real-time PAXG (1:1 LBMA physical-gold-backed token) data and labels
          it explicitly as a spot-gold proxy.
        </p>
      </div>

      <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.05] p-6 space-y-2">
        <h2 className="font-display text-lg font-semibold text-amber-300">Risk &amp; Financial Disclaimer</h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          JayZee Signal AI provides automated quantitative research and educational market analysis
          only. Nothing displayed on this platform constitutes investment, legal, or financial advice,
          nor a solicitation to buy or sell any security, commodity, or digital asset. Leveraged
          trading in XAUUSD and BTCUSD involves significant risk of loss. Always verify levels on
          your broker terminal and never risk capital you cannot afford to lose.
        </p>
      </div>
    </div>
  );
}
