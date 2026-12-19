import { AlertTriangle, ExternalLink, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { NewsReport, SymbolPair } from '../lib/types.ts';
import { sanitizeExternalUrl } from '../lib/validation.ts';

function timeAgo(ts: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.round(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function NewsPanel({
  report,
  onRefresh,
  refreshing,
  fullPage = false,
}: {
  report: NewsReport | null;
  onRefresh?: () => void;
  refreshing?: boolean;
  fullPage?: boolean;
}) {
  const [symFilter, setSymFilter] = useState<'ALL' | SymbolPair>('ALL');
  const [impactFilter, setImpactFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM'>('ALL');

  const items = (report?.items ?? []).filter((item) => {
    if (symFilter !== 'ALL' && !item.symbols.includes(symFilter)) return false;
    if (impactFilter !== 'ALL' && item.impact !== impactFilter) return false;
    return true;
  });

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-white">
            News Sentiment Scanner
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            {report ? `Feed status: ${report.sourceStatus} · ${report.items.length} articles` : 'Loading live headlines...'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {report && (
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
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>
      </div>

      {report?.noTradeWindow && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
          <span>
            No-trade window flagged: {report.noTradeReason ?? 'High-impact macro event risk active.'}
          </span>
        </div>
      )}

      {report && (
        <p className="mt-2.5 text-xs text-slate-300 leading-relaxed">{report.summary}</p>
      )}

      {fullPage && (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/[0.06] pt-4">
          <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1">
            {(['ALL', 'XAUUSD', 'BTCUSD'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSymFilter(s)}
                className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                  symFilter === s ? 'bg-amber-400 text-neutral-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                {s === 'ALL' ? 'All Markets' : s}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1">
            {(['ALL', 'HIGH', 'MEDIUM'] as const).map((imp) => (
              <button
                key={imp}
                type="button"
                onClick={() => setImpactFilter(imp)}
                className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                  impactFilter === imp ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {imp === 'ALL' ? 'All Impact' : `${imp} Impact`}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 divide-y divide-white/[0.06]">
        {items.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            No matching live headlines available from upstream RSS feeds.
          </div>
        ) : (
          items.slice(0, fullPage ? 24 : 6).map((item) => {
            const safeUrl = sanitizeExternalUrl(item.url);
            return (
              <article key={item.id} className="py-3 flex flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-medium text-slate-200 hover:text-amber-300 transition-colors leading-snug inline-flex items-start gap-1.5"
                  >
                    <span>{item.title}</span>
                    {safeUrl !== '#' && (
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-1 text-slate-500" />
                    )}
                  </a>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                      item.sentiment === 'BULLISH'
                        ? 'text-emerald-400'
                        : item.sentiment === 'BEARISH'
                        ? 'text-rose-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {item.sentimentScore > 0 ? `+${item.sentimentScore}` : item.sentimentScore}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                  <span>{item.source}</span>
                  <span aria-hidden="true">·</span>
                  <span>{timeAgo(item.publishedAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className={item.impact === 'HIGH' ? 'text-amber-400 font-medium' : ''}>
                    {item.impact} impact
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.symbols.join(' / ')}</span>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
