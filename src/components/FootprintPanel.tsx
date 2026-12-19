import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { FootprintReport, SymbolPair } from '../lib/types.ts';

function fmt(val: number, symbol: SymbolPair) {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

export function FootprintPanel({
  report,
  symbol,
}: {
  report: FootprintReport;
  symbol: SymbolPair;
}) {
  const maxTotal = Math.max(...report.levels.map((l) => l.totalVolume), 1);

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-white">
            Order-Flow Footprint
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            {report.source}
            {report.isProxy ? ' · Proxy' : ' · Live Tape'}
          </p>
        </div>
        <span
          className={`font-mono text-lg font-bold tabular-nums ${
            report.score > 5
              ? 'text-emerald-400'
              : report.score < -5
              ? 'text-rose-400'
              : 'text-sky-400'
          }`}
        >
          {report.score > 0 ? `+${report.score}` : report.score}
        </span>
      </div>

      <p className="mt-2.5 text-xs text-slate-300 leading-relaxed">{report.summary}</p>
      {report.proxyLabel && (
        <p className="mt-1.5 text-[11px] text-amber-300/90 leading-snug">
          Note: {report.proxyLabel}
        </p>
      )}

      <div className="mt-4 grid grid-cols-3 gap-3 text-xs font-mono tabular-nums border-y border-white/[0.06] py-2.5">
        <div>
          <div className="text-[11px] text-slate-500 font-sans">Session Delta</div>
          <div
            className={
              report.sessionDelta >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'
            }
          >
            {report.sessionDelta >= 0 ? '+' : ''}
            {report.sessionDelta.toFixed(2)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 font-sans">Buy Imbalances</div>
          <div className="text-emerald-400 font-semibold">{report.buyImbalanceCount}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 font-sans">Sell Imbalances</div>
          <div className="text-rose-400 font-semibold">{report.sellImbalanceCount}</div>
        </div>
      </div>

      {/* Price-level Bid x Ask footprint ladder */}
      <div className="mt-4 overflow-x-auto">
        <div className="min-w-[300px] space-y-1 font-mono text-[11px] tabular-nums">
          <div className="grid grid-cols-[74px_1fr_1fr_64px] gap-2 text-slate-500 pb-1">
            <span>Price</span>
            <span className="text-right">Bid Vol</span>
            <span className="text-left">Ask Vol</span>
            <span className="text-right">Delta</span>
          </div>
          {report.levels.slice(0, 10).map((lvl, idx) => {
            const bidW = (lvl.bidVolume / maxTotal) * 100;
            const askW = (lvl.askVolume / maxTotal) * 100;
            return (
              <div
                key={idx}
                className={`grid grid-cols-[74px_1fr_1fr_64px] items-center gap-2 rounded px-1 py-0.5 ${
                  lvl.imbalance === 'BUY_IMBALANCE'
                    ? 'bg-emerald-500/[0.08]'
                    : lvl.imbalance === 'SELL_IMBALANCE'
                    ? 'bg-rose-500/[0.08]'
                    : ''
                }`}
              >
                <span className="text-slate-300">{fmt(lvl.price, symbol)}</span>
                <div className="relative flex items-center justify-end pr-1.5 h-4 overflow-hidden rounded-sm bg-white/[0.03]">
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-rose-500/35"
                    style={{ width: `${Math.min(100, bidW)}%` }}
                  />
                  <span className="relative z-10 text-rose-200">{lvl.bidVolume.toFixed(2)}</span>
                </div>
                <div className="relative flex items-center justify-start pl-1.5 h-4 overflow-hidden rounded-sm bg-white/[0.03]">
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-emerald-500/35"
                    style={{ width: `${Math.min(100, askW)}%` }}
                  />
                  <span className="relative z-10 text-emerald-200">{lvl.askVolume.toFixed(2)}</span>
                </div>
                <span
                  className={`text-right ${
                    lvl.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {lvl.delta >= 0 ? '+' : ''}
                  {lvl.delta.toFixed(2)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Cumulative Volume Delta Curve */}
      {report.cumulativeDeltaSeries.length > 2 && (
        <div className="mt-4 pt-3 border-t border-white/[0.06]">
          <div className="text-xs font-medium text-slate-300 mb-2">Cumulative Volume Delta (CVD)</div>
          <div className="h-[110px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={report.cumulativeDeltaSeries} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={`cvdGrad-${symbol}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#38BDF8" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="label" tick={{ fill: '#64748B', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis hide domain={['auto', 'auto']} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D1117',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    fontSize: '11px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cvd"
                  stroke="#38BDF8"
                  strokeWidth={2}
                  fill={`url(#cvdGrad-${symbol})`}
                  name="CVD"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}
