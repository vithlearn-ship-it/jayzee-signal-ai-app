import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PerformanceStats, StoredSignal } from '../lib/types.ts';

export function PerformancePage({
  onGoDashboard,
}: {
  onGoDashboard: () => void;
}) {
  const [stats, setStats] = useState<PerformanceStats | null>(null);
  const [signals, setSignals] = useState<StoredSignal[]>([]);
  const [loading, setLoading] = useState(true);
  const [symbolFilter, setSymbolFilter] = useState<'ALL' | 'XAUUSD' | 'BTCUSD'>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('ALL');

  const loadData = async () => {
    setLoading(true);
    try {
      const [perfRes, sigRes] = await Promise.all([
        fetch('/api/performance'),
        fetch(
          `/api/signals?symbol=${encodeURIComponent(symbolFilter)}&outcome=${encodeURIComponent(outcomeFilter)}`
        ),
      ]);
      if (perfRes.ok) {
        const p = (await perfRes.json()) as { stats: PerformanceStats };
        setStats(p.stats);
      }
      if (sigRes.ok) {
        const s = (await sigRes.json()) as { signals: StoredSignal[] };
        setSignals(s.signals);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [symbolFilter, outcomeFilter]);

  const handleOutcomeChange = async (id: string, outcome: StoredSignal['outcome']) => {
    const res = await fetch(`/api/signals/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome }),
    });
    if (res.ok) await loadData();
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/signals/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) await loadData();
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Performance &amp; Win-Rate Tracking
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            All metrics are calculated strictly from real stored signal outcomes checked against live prices.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoDashboard}
          className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.06] cursor-pointer whitespace-nowrap"
        >
          Generate New Signal
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiBox label="Win Rate" value={stats ? `${stats.winRatePct}%` : '—'} sub={`${stats?.wins ?? 0}W / ${stats?.losses ?? 0}L closed`} />
        <KpiBox label="Average R:R" value={stats ? `1:${stats.avgRR.toFixed(2)}` : '—'} sub="Winning trades" />
        <KpiBox label="Profit Factor" value={stats ? stats.profitFactor.toFixed(2) : '—'} sub="Gross R / Loss R" />
        <KpiBox label="Max Drawdown" value={stats ? `-${stats.maxDrawdownR.toFixed(2)}R` : '—'} sub="Peak-to-trough" accent="rose" />
        <KpiBox
          label="Cumulative Net R"
          value={stats ? `${stats.netR >= 0 ? '+' : ''}${stats.netR.toFixed(2)}R` : '—'}
          sub={`${stats?.openSignals ?? 0} open signals`}
          accent={stats && stats.netR >= 0 ? 'emerald' : 'rose'}
        />
      </div>

      {/* Equity Curve */}
      <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
        <h2 className="font-display text-base font-semibold text-white">Equity Curve (Cumulative R)</h2>
        {stats && stats.equityCurve.length > 0 ? (
          <div className="mt-4 h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.equityCurve}>
                <defs>
                  <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D1117',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area type="monotone" dataKey="cumulativeR" stroke="#10B981" strokeWidth={2} fill="url(#eqGrad)" name="Cumulative R" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-dashed border-white/[0.1] p-10 text-center text-sm text-slate-400">
            No closed TP/SL outcomes recorded yet. Signals evaluated on the dashboard are tracked automatically by the background worker against live prices.
          </div>
        )}
      </section>

      {/* Breakdown tables */}
      {stats && (
        <div className="grid gap-4 lg:grid-cols-3">
          <BreakdownCard title="By Symbol" rows={stats.bySymbol.map((r) => ({ key: r.symbol, total: r.total, wl: `${r.wins}W/${r.losses}L`, wr: `${r.winRatePct}%`, netR: r.netR }))} />
          <BreakdownCard title="By Timeframe" rows={stats.byTimeframe.map((r) => ({ key: r.timeframe, total: r.total, wl: `${r.wins}W/${r.losses}L`, wr: `${r.winRatePct}%`, netR: r.netR }))} />
          <BreakdownCard
            title="By Month"
            rows={
              stats.byMonth.length > 0
                ? stats.byMonth.map((r) => ({ key: r.month, total: r.total, wl: `${r.wins}W/${r.losses}L`, wr: `${r.winRatePct}%`, netR: r.netR }))
                : [{ key: 'No data yet', total: 0, wl: '0W/0L', wr: '0%', netR: 0 }]
            }
          />
        </div>
      )}

      {/* Full Signal History Table */}
      <section className="rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <h2 className="font-display text-base font-semibold text-white">Signal History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1">
              {(['ALL', 'XAUUSD', 'BTCUSD'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSymbolFilter(s)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    symbolFilter === s ? 'bg-amber-400 text-neutral-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <select
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
              className="rounded-lg border border-white/10 bg-[#0D1117] px-3 py-1.5 text-xs text-slate-200 outline-none"
            >
              <option value="ALL">All Outcomes</option>
              <option value="OPEN">OPEN</option>
              <option value="TP1_HIT">TP1 HIT</option>
              <option value="TP2_HIT">TP2 HIT</option>
              <option value="TP3_HIT">TP3 HIT</option>
              <option value="SL_HIT">SL HIT</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.06] bg-white/[0.02] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Time (UTC)</th>
                <th className="px-4 py-3 font-medium">Pair / TF</th>
                <th className="px-4 py-3 font-medium">Direction</th>
                <th className="px-4 py-3 font-medium text-right">Entry</th>
                <th className="px-4 py-3 font-medium text-right">SL</th>
                <th className="px-4 py-3 font-medium text-right">TP1 / TP2</th>
                <th className="px-4 py-3 font-medium text-right">Score</th>
                <th className="px-4 py-3 font-medium">Outcome</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center font-sans text-slate-500">
                    Loading stored signals...
                  </td>
                </tr>
              ) : signals.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center font-sans text-slate-400">
                    No stored signals match the selected filters yet.
                  </td>
                </tr>
              ) : (
                signals.map((sig) => (
                  <tr key={sig.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                      {new Date(sig.createdAt).toISOString().replace('T', ' ').slice(0, 16)}
                    </td>
                    <td className="px-4 py-3 text-white whitespace-nowrap">
                      {sig.symbol} <span className="text-slate-500">{sig.timeframe}</span>
                    </td>
                    <td
                      className={`px-4 py-3 font-semibold ${
                        sig.direction === 'BUY'
                          ? 'text-emerald-400'
                          : sig.direction === 'SELL'
                          ? 'text-rose-400'
                          : 'text-sky-400'
                      }`}
                    >
                      {sig.direction === 'NO_TRADE' ? 'NO TRADE' : sig.direction}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-200">
                      {sig.tradePlan.entryPrice.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-400">
                      {sig.tradePlan.stopLoss.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-400">
                      {sig.tradePlan.tp1.toLocaleString()} / {sig.tradePlan.tp2.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-200">
                      {sig.combinedScore > 0 ? `+${sig.combinedScore}` : sig.combinedScore} ({sig.confidence}%)
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={sig.outcome}
                        onChange={(e) =>
                          void handleOutcomeChange(sig.id, e.target.value as StoredSignal['outcome'])
                        }
                        className="rounded border border-white/10 bg-[#0D1117] px-2 py-1 text-[11px] text-slate-200"
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="TP1_HIT">TP1_HIT</option>
                        <option value="TP2_HIT">TP2_HIT</option>
                        <option value="TP3_HIT">TP3_HIT</option>
                        <option value="SL_HIT">SL_HIT</option>
                        <option value="EXPIRED">EXPIRED</option>
                        <option value="CANCELLED">CANCELLED</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDelete(sig.id)}
                        aria-label="Delete signal"
                        className="rounded p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function KpiBox({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: 'emerald' | 'rose';
}) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#11151B] p-4">
      <div className="text-xs text-slate-400">{label}</div>
      <div
        className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
          accent === 'emerald'
            ? 'text-emerald-400'
            : accent === 'rose'
            ? 'text-rose-400'
            : 'text-white'
        }`}
      >
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}

function BreakdownCard({
  title,
  rows,
}: {
  title: string;
  rows: Array<{ key: string; total: number; wl: string; wr: string; netR: number }>;
}) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
      <h3 className="font-display text-sm font-semibold text-white mb-3">{title}</h3>
      <div className="divide-y divide-white/[0.05] text-xs font-mono tabular-nums">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center justify-between py-2">
            <span className="text-slate-200 font-medium">{r.key}</span>
            <div className="flex items-center gap-3">
              <span className="text-slate-500">{r.wl}</span>
              <span className="text-slate-300">{r.wr}</span>
              <span className={r.netR >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {r.netR >= 0 ? '+' : ''}
                {r.netR.toFixed(2)}R
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
