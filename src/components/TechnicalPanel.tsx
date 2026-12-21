import type { SymbolPair, TechnicalReport } from '../lib/types.ts';

function fmt(val: number, symbol: SymbolPair) {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

export function TechnicalPanel({
  report,
  symbol,
  spotPrice,
}: {
  report: TechnicalReport;
  symbol: SymbolPair;
  spotPrice: number;
}) {
  const emaRows = [
    { label: 'EMA 20', value: report.ema.ema20 },
    { label: 'EMA 50', value: report.ema.ema50 },
    { label: 'EMA 100', value: report.ema.ema100 },
    { label: 'EMA 200', value: report.ema.ema200 },
  ];

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-white">
            Technical Confirmation
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Trend {report.trend} · EMA Stack {report.emaAlignment} · Confidence {report.confidence}%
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

      {/* Momentum & Volatility Row */}
      <div className="mt-4 grid grid-cols-3 gap-3 border-y border-white/[0.06] py-3.5">
        <div>
          <div className="text-[11px] text-slate-400">RSI (14)</div>
          <div
            className={`mt-1 font-mono text-base font-semibold tabular-nums ${
              report.rsi14 >= 60
                ? 'text-emerald-400'
                : report.rsi14 <= 40
                ? 'text-rose-400'
                : 'text-white'
            }`}
          >
            {report.rsi14.toFixed(1)}
          </div>
          <div className="text-[11px] text-slate-500">
            {report.rsi14 > 70
              ? 'Overbought'
              : report.rsi14 < 30
              ? 'Oversold'
              : 'Neutral range'}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">MACD Hist</div>
          <div
            className={`mt-1 font-mono text-base font-semibold tabular-nums ${
              report.macd.histogram >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {report.macd.histogram >= 0 ? '+' : ''}
            {report.macd.histogram}
          </div>
          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
            Sig {report.macd.signal}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">ATR (14)</div>
          <div className="mt-1 font-mono text-base font-semibold tabular-nums text-white">
            {fmt(report.atr14, symbol)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
            {report.atrPct.toFixed(2)}% of spot
          </div>
        </div>
      </div>

      {/* Strategy Filters: Supertrend & VWAP */}
      {report.supertrend && report.vwap && (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div
            className={`rounded-lg border p-3 ${
              report.supertrend.direction === 'BULLISH'
                ? 'border-emerald-500/25 bg-emerald-500/[0.05]'
                : 'border-rose-500/25 bg-rose-500/[0.05]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400">
                Supertrend ({report.supertrend.period}, {report.supertrend.multiplier})
              </span>
              {report.supertrend.flippedRecently && (
                <span className="font-mono text-[10px] font-semibold text-amber-300">
                  NEW FLIP
                </span>
              )}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span
                className={`font-display text-sm font-bold ${
                  report.supertrend.direction === 'BULLISH'
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }`}
              >
                {report.supertrend.direction}
              </span>
              <span className="font-mono text-xs font-semibold text-white tabular-nums">
                {fmt(report.supertrend.value, symbol)}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-slate-400 tabular-nums">
              {report.supertrend.distancePct >= 0 ? '+' : ''}
              {report.supertrend.distancePct.toFixed(2)}% vs trailing line
            </div>
          </div>

          <div
            className={`rounded-lg border p-3 ${
              report.vwap.position === 'ABOVE'
                ? 'border-emerald-500/25 bg-emerald-500/[0.05]'
                : report.vwap.position === 'BELOW'
                ? 'border-rose-500/25 bg-rose-500/[0.05]'
                : 'border-white/[0.08] bg-white/[0.02]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400">
                VWAP ({report.vwap.anchorType === 'SESSION_UTC' ? 'Session' : 'Rolling'})
              </span>
              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                {report.vwap.barsInSession} bars
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span
                className={`font-display text-sm font-bold ${
                  report.vwap.position === 'ABOVE'
                    ? 'text-emerald-400'
                    : report.vwap.position === 'BELOW'
                    ? 'text-rose-400'
                    : 'text-sky-400'
                }`}
              >
                {report.vwap.position.replace('_', ' ')}
              </span>
              <span className="font-mono text-xs font-semibold text-white tabular-nums">
                {fmt(report.vwap.value, symbol)}
              </span>
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
              <span>
                {report.vwap.deviationPct >= 0 ? '+' : ''}
                {report.vwap.deviationPct.toFixed(2)}%
              </span>
              <span>
                ±1σ {fmt(report.vwap.lowerBand1, symbol)}–{fmt(report.vwap.upperBand1, symbol)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* EMA Stack */}
      <div className="mt-4">
        <div className="text-xs font-medium text-slate-300 mb-2">EMA Stack</div>
        <div className="grid grid-cols-2 gap-2">
          {emaRows.map((row) => {
            const above = spotPrice >= row.value;
            return (
              <div
                key={row.label}
                className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2 text-xs font-mono tabular-nums"
              >
                <span className="text-slate-400">{row.label}</span>
                <span className={above ? 'text-emerald-400' : 'text-rose-400'}>
                  {fmt(row.value, symbol)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Support / Resistance & Structure */}
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div>
          <div className="text-xs font-medium text-slate-300 mb-1.5">Support Levels</div>
          <div className="space-y-1 font-mono text-xs tabular-nums">
            {report.supports.length > 0 ? (
              report.supports.map((s, i) => (
                <div key={i} className="flex justify-between text-emerald-400">
                  <span className="text-slate-500">S{i + 1}</span>
                  <span>{fmt(s, symbol)}</span>
                </div>
              ))
            ) : (
              <span className="text-slate-500">No nearby swing lows</span>
            )}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-300 mb-1.5">Resistance Levels</div>
          <div className="space-y-1 font-mono text-xs tabular-nums">
            {report.resistances.length > 0 ? (
              report.resistances.map((r, i) => (
                <div key={i} className="flex justify-between text-rose-400">
                  <span className="text-slate-500">R{i + 1}</span>
                  <span>{fmt(r, symbol)}</span>
                </div>
              ))
            ) : (
              <span className="text-slate-500">No nearby swing highs</span>
            )}
          </div>
        </div>
      </div>

      {report.structureEvents.length > 0 && (
        <div className="mt-4 pt-3 border-t border-white/[0.06]">
          <div className="text-xs font-medium text-slate-300 mb-2">Recent Structure (HH/HL/LH/LL · BOS/CHoCH)</div>
          <div className="divide-y divide-white/[0.05] text-xs">
            {report.structureEvents.slice(0, 4).map((ev, idx) => (
              <div key={idx} className="flex items-center justify-between py-1.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono font-semibold ${
                      ev.direction === 'BULLISH' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {ev.type}
                  </span>
                  <span className="text-slate-400">{ev.label}</span>
                </div>
                <span className="font-mono tabular-nums text-slate-300">
                  {fmt(ev.price, symbol)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
