import type { HeatmapReport, SymbolPair } from '../lib/types.ts';

function fmt(val: number, symbol: SymbolPair) {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function compactUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

export function HeatmapPanel({
  report,
  symbol,
}: {
  report: HeatmapReport;
  symbol: SymbolPair;
}) {
  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-white">
            Liquidity Heatmap
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            {report.source}
            {report.isProxy ? ' · Proxy' : ' · Live Depth'}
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
          <div className="text-[11px] text-slate-500 font-sans">Imbalance</div>
          <div
            className={
              report.imbalancePct >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'
            }
          >
            {report.imbalancePct >= 0 ? '+' : ''}
            {report.imbalancePct}%
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 font-sans">Bid Wall</div>
          <div className="text-emerald-400">
            {report.strongestBidWall ? fmt(report.strongestBidWall, symbol) : '—'}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 font-sans">Ask Wall</div>
          <div className="text-rose-400">
            {report.strongestAskWall ? fmt(report.strongestAskWall, symbol) : '—'}
          </div>
        </div>
      </div>

      {/* Depth heatmap matrix */}
      <div className="mt-4 space-y-1">
        <div className="grid grid-cols-[88px_1fr_70px] gap-2 text-[11px] text-slate-500 pb-1">
          <span>Price Level</span>
          <span>Bid vs Ask Liquidity</span>
          <span className="text-right">Depth</span>
        </div>
        {report.rows.map((row, idx) => {
          const total = row.bidLiquidity + row.askLiquidity || 1;
          const bidPct = (row.bidLiquidity / total) * 100;
          const askPct = (row.askLiquidity / total) * 100;
          return (
            <div
              key={idx}
              className="grid grid-cols-[88px_1fr_70px] items-center gap-2 font-mono text-[11px] tabular-nums"
            >
              <span className="text-slate-300">{fmt(row.midPrice, symbol)}</span>
              <div className="flex h-4 w-full overflow-hidden rounded bg-white/[0.04]">
                <div
                  className="h-full bg-emerald-500/80 transition-all duration-300"
                  style={{
                    width: `${bidPct * row.intensity}%`,
                    opacity: 0.35 + row.intensity * 0.65,
                  }}
                />
                <div
                  className="h-full bg-rose-500/80 transition-all duration-300 ml-auto"
                  style={{
                    width: `${askPct * row.intensity}%`,
                    opacity: 0.35 + row.intensity * 0.65,
                  }}
                />
              </div>
              <span
                className={`text-right ${
                  row.zoneType === 'BID_WALL'
                    ? 'text-emerald-400'
                    : row.zoneType === 'ASK_WALL'
                    ? 'text-rose-400'
                    : 'text-slate-400'
                }`}
              >
                {compactUsd(row.totalLiquidity)}
              </span>
            </div>
          );
        })}
      </div>

      {/* Volatility by session */}
      <div className="mt-4 pt-3 border-t border-white/[0.06]">
        <div className="text-xs font-medium text-slate-300 mb-2">Average Range by Session</div>
        <div className="grid grid-cols-3 gap-2">
          {report.volatilityBySession.map((s) => (
            <div key={s.session} className="rounded-lg bg-white/[0.03] px-2.5 py-2">
              <div className="text-[11px] text-slate-400">{s.session}</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-white mt-0.5">
                {s.avgRangePct.toFixed(2)}%
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
