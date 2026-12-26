import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Diamond,
  Layers,
  Lock,
  Maximize2,
  Minus,
  Newspaper,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  getSavedUiLang,
  localizeArchetype,
  localizeRiskLabel,
  localizeRuleTagline,
  localizeRuleTitle,
  localizeVerdict,
  TAB_LABELS,
  type UiLang,
} from '../lib/five-rule-i18n.ts';
import { buildChartEntrySignals } from '../lib/entry-signals.ts';
import { computeSignalToolTally } from '../lib/signal-counter.ts';
import type {
  FiveRuleSystemReport,
  FiveRuleVerdict,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
} from '../lib/types.ts';
import { FiveRuleAssistant } from './FiveRuleAssistant.tsx';
import { FiveRuleTradingChart } from './FiveRuleTradingChart.tsx';

function fmt(val: number, symbol: SymbolPair): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function verdictStyle(verdict: FiveRuleVerdict) {
  switch (verdict) {
    case 'BUY_BIG':
      return {
        label: 'BUY BIG',
        accent: 'text-emerald-400',
        border: 'border-emerald-500/35',
        topBar: 'from-emerald-400 via-yellow-300 to-emerald-500/40',
        glow: 'bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.11),transparent_62%)]',
        Icon: ArrowUpRight,
      };
    case 'SELL_BIG':
      return {
        label: 'SELL BIG',
        accent: 'text-rose-400',
        border: 'border-rose-500/35',
        topBar: 'from-rose-500 via-amber-400 to-rose-500/40',
        glow: 'bg-[radial-gradient(ellipse_at_top_right,rgba(244,63,94,0.11),transparent_62%)]',
        Icon: ArrowDownRight,
      };
    case 'BUY_SETUP':
      return {
        label: 'BUY SETUP',
        accent: 'text-yellow-300',
        border: 'border-yellow-400/25',
        topBar: 'from-yellow-400/80 via-emerald-400/60 to-transparent',
        glow: 'bg-[radial-gradient(ellipse_at_top_right,rgba(250,204,21,0.08),transparent_62%)]',
        Icon: ArrowUpRight,
      };
    case 'SELL_SETUP':
      return {
        label: 'SELL SETUP',
        accent: 'text-rose-300',
        border: 'border-rose-400/25',
        topBar: 'from-rose-400/80 via-orange-400/60 to-transparent',
        glow: 'bg-[radial-gradient(ellipse_at_top_right,rgba(251,113,133,0.08),transparent_62%)]',
        Icon: ArrowDownRight,
      };
    default:
      return {
        label: 'WAIT',
        accent: 'text-sky-400',
        border: 'border-white/[0.1]',
        topBar: 'from-sky-400/50 via-slate-500/40 to-transparent',
        glow: 'bg-[radial-gradient(ellipse_at_top_right,rgba(56,189,248,0.07),transparent_62%)]',
        Icon: Minus,
      };
  }
}

function statusColor(status: 'BULLISH' | 'BEARISH' | 'NEUTRAL'): string {
  if (status === 'BULLISH') return 'text-emerald-400';
  if (status === 'BEARISH') return 'text-rose-400';
  return 'text-slate-400';
}

function statusDotBg(status: 'BULLISH' | 'BEARISH' | 'NEUTRAL'): string {
  if (status === 'BULLISH') return 'bg-emerald-400';
  if (status === 'BEARISH') return 'bg-rose-400';
  return 'bg-slate-500';
}

export function FiveRuleSystemPanel({
  report,
  symbol,
  timeframe,
  spotPrice,
  liveTicker,
  sourceLabel,
  compact = false,
  lang: propLang,
  onOpenTerminal,
}: {
  report?: FiveRuleSystemReport;
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
  liveTicker?: TickerSnapshot | null;
  sourceLabel?: string;
  compact?: boolean;
  lang?: UiLang;
  onOpenTerminal?: () => void;
}) {
  const [selectedId, setSelectedId] = useState<'01' | '02' | '03' | '04' | '05'>('01');
  const [studyTab, setStudyTab] = useState<
    'synergy' | 'rule' | 'zone' | 'ktrend' | 'm5' | 'gates' | 'audit' | 'assistant'
  >(timeframe === 'M5' ? 'm5' : 'synergy');
  const [localLang, setLocalLang] = useState<UiLang>(() => getSavedUiLang());
  const [copiedPlan, setCopiedPlan] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const lang: UiLang = propLang ?? localLang;

  useEffect(() => {
    setStudyTab((prev) =>
      prev === 'assistant' ? 'assistant' : timeframe === 'M5' ? 'm5' : 'synergy'
    );
  }, [timeframe]);

  const jumpToTab = (
    tab: 'synergy' | 'rule' | 'zone' | 'ktrend' | 'm5' | 'gates' | 'audit' | 'assistant'
  ) => {
    setStudyTab(tab);
    window.setTimeout(() => {
      drawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const openAssistant = () => jumpToTab('assistant');

  if (!report || report.rules.length === 0) return null;

  const activeRule =
    report.rules.find((r) => r.id === selectedId) ?? report.rules[0];
  const meta = verdictStyle(report.verdict);
  const VerdictIcon = meta.Icon;

  const effectiveSpot =
    liveTicker && liveTicker.price > 0 ? liveTicker.price : spotPrice;
  const tally = computeSignalToolTally(report, effectiveSpot);
  const entrySignals = buildChartEntrySignals(report, symbol, timeframe, effectiveSpot);
  const isBelowOp = effectiveSpot < report.op.price;
  const isSelling = report.ksi.bias === 'RED';
  const ktrUp2 = report.op.ktrLevels.up2;
  const ktrUp1 = report.op.ktrLevels.up1;
  const ktrDn1 = report.op.ktrLevels.down1;
  const ktrDn2 = report.op.ktrLevels.down2;
  const pivot01 = report.diamond.activeLine;
  const kcbLevel =
    isSelling || isBelowOp
      ? report.diamond.supportLine
      : report.diamond.resistanceLine;
  const neutralCount = Math.max(0, 5 - report.bullCount - report.bearCount);
  const resolvedSource = liveTicker?.source ?? sourceLabel;

  const handleCopyPlan = async () => {
    const tm = report.tradeMap;
    const syn = report.synergy;
    const lines = [
      `JayZee 5-Rule Plan · ${symbol} ${timeframe} · $${fmt(effectiveSpot, symbol)}`,
      `Verdict: ${localizeVerdict(report.verdict, lang)} (${report.alignedCount}/5 · ${report.confidence}%)`,
      syn ? `Playbook: ${localizeArchetype(syn.archetype, syn.archetypeLabel, lang)} | Risk: ${localizeRiskLabel(syn.riskMultiplier, syn.riskLabel, lang)}` : '',
      tm ? `Plan (${tm.bias}): Entry ${fmt(tm.entryZoneLow, symbol)}–${fmt(tm.entryZoneHigh, symbol)} | SL ${fmt(tm.stopLoss, symbol)} | TP1 ${fmt(tm.tp1, symbol)} | TP2 ${fmt(tm.tp2, symbol)} (R:R 1:${tm.rrToTp2})` : '',
      `OP: ${fmt(report.op.price, symbol)} | MLP: ${fmt(report.mlp.price, symbol)} | Pivot 01: ${fmt(pivot01, symbol)}`,
      report.zoneLock?.activeZone ? `Zone Lock: LOCKED ${report.zoneLock.activeZone.bias} R#${report.zoneLock.activeZone.revision} (${fmt(report.zoneLock.activeZone.zoneLow, symbol)}–${fmt(report.zoneLock.activeZone.zoneHigh, symbol)})` : '',
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedPlan(true);
      window.setTimeout(() => setCopiedPlan(false), 1600);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  return (
    <section
      className={`relative overflow-hidden rounded-xl border ${meta.border} bg-[#11151B] shadow-[0_22px_60px_-28px_rgba(0,0,0,0.9)] transition-colors`}
    >
      <div className={`pointer-events-none absolute inset-x-0 top-0 h-44 ${meta.glow}`} />
      <div className={`relative h-0.5 w-full bg-gradient-to-r ${meta.topBar}`} />

      <div className="relative p-4 sm:p-5 space-y-4">
        {/* Top Unified Banner */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-white/[0.07] pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-amber-400">
              <Layers className="h-4 w-4 shrink-0" />
              <span>Unified 5-Rule Trading System</span>
              {resolvedSource && (
                <span className="font-mono text-[10px] text-slate-400">
                  · {resolvedSource}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-display text-lg font-bold text-white">
                <span className={symbol === 'XAUUSD' ? 'text-amber-400' : 'text-orange-400'}>
                  {symbol}
                </span>{' '}
                · {timeframe}
              </h2>
              <span className="font-mono text-xl font-bold text-white tabular-nums">
                ${fmt(effectiveSpot, symbol)}
              </span>
              {liveTicker && (
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    liveTicker.change24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {liveTicker.change24hPct >= 0 ? '+' : ''}
                  {liveTicker.change24hPct.toFixed(2)}%
                </span>
              )}
              <button
                type="button"
                onClick={() => jumpToTab('synergy')}
                title={
                  lang === 'km'
                    ? 'ចុចមើលឧបករណ៍ផ្ដល់សញ្ញាទាំង 12'
                    : 'View all 12 signal tools'
                }
                className="inline-flex items-center gap-2 font-mono text-[11px] tabular-nums hover:opacity-85 transition-opacity cursor-pointer"
              >
                <span className="text-slate-600">·</span>
                <span className="text-emerald-400 font-bold">
                  {tally.buyCount} {lang === 'km' ? 'ទិញ' : 'B'}
                </span>
                <span className="text-rose-400 font-bold">
                  {tally.sellCount} {lang === 'km' ? 'លក់' : 'S'}
                </span>
                <span className="text-slate-400">
                  {tally.waitCount} {lang === 'km' ? 'រង់ចាំ' : 'W'}
                </span>
                <span className="flex h-1.5 w-14 overflow-hidden rounded-full bg-white/[0.08]">
                  <span
                    className="h-full bg-emerald-400"
                    style={{ width: `${(tally.buyCount / Math.max(tally.total, 1)) * 100}%` }}
                  />
                  <span
                    className="h-full bg-rose-400"
                    style={{ width: `${(tally.sellCount / Math.max(tally.total, 1)) * 100}%` }}
                  />
                </span>
                <span className="text-slate-500">({tally.total})</span>
              </button>
            </div>
            <p className="text-xs text-slate-400">{report.explanation}</p>
          </div>

          <div className="flex flex-wrap items-center gap-4 shrink-0">
            <div className="text-left lg:text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                {lang === 'km' ? 'សញ្ញាសរុប' : 'Verdict'}
              </div>
              <div
                className={`inline-flex items-center gap-1 font-display text-lg sm:text-xl font-bold tracking-tight ${meta.accent}`}
              >
                <VerdictIcon className="h-5 w-5" />
                {localizeVerdict(report.verdict, lang)}
              </div>
            </div>

            <div className="border-l border-white/[0.1] pl-4 text-left lg:text-right font-mono tabular-nums">
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                {lang === 'km' ? 'ក្បួនស្របគ្នា' : 'Rules Aligned'}
              </div>
              <div className="text-base sm:text-lg font-bold text-white">
                {report.alignedCount}/5 · {report.confidence}%
              </div>
              <div className="mt-1 flex items-center gap-1">
                {Array.from({ length: report.bullCount }).map((_, idx) => (
                  <span key={`b-${idx}`} className="h-1.5 w-3 rounded-full bg-emerald-400" />
                ))}
                {Array.from({ length: neutralCount }).map((_, idx) => (
                  <span key={`n-${idx}`} className="h-1.5 w-3 rounded-full bg-slate-600" />
                ))}
                {Array.from({ length: report.bearCount }).map((_, idx) => (
                  <span key={`r-${idx}`} className="h-1.5 w-3 rounded-full bg-rose-400" />
                ))}
              </div>
            </div>

            {!propLang && (
              <button
                type="button"
                onClick={() => setLocalLang((l) => (l === 'km' ? 'en' : 'km'))}
                className="rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap"
              >
                {lang === 'km' ? 'ខ្មែរ' : 'EN'}
              </button>
            )}

            <button
              type="button"
              onClick={openAssistant}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-400/20 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {lang === 'km' ? 'សួរ AI' : 'Ask AI'}
            </button>

            {onOpenTerminal && (
              <button
                type="button"
                onClick={onOpenTerminal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.14] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                {lang === 'km' ? 'ផ្ទាំងធំ' : 'Full Terminal'}
              </button>
            )}
          </div>
        </div>

        {/* Instant At-a-Glance Decision Strip (Playbook · Risk · Trade Plan · Copy · Jump Gates) */}
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between border-b border-white/[0.07] pb-3.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">
            {report.synergy && (
              <button
                type="button"
                onClick={() => jumpToTab('synergy')}
                className="text-left group cursor-pointer"
              >
                <span className="text-slate-500 mr-1.5">
                  {lang === 'km' ? 'ស្ថានភាព:' : 'Playbook:'}
                </span>
                <span className="font-semibold text-white group-hover:text-amber-300 transition-colors">
                  {localizeArchetype(report.synergy.archetype, report.synergy.archetypeLabel, lang)}
                </span>
                <span className="mx-2 text-slate-700">|</span>
                <span className="text-slate-500 mr-1.5">
                  {lang === 'km' ? 'ទំហំ Risk:' : 'Risk:'}
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    report.synergy.riskMultiplier === 1
                      ? 'text-emerald-400'
                      : report.synergy.riskMultiplier === 0.5
                      ? 'text-amber-300'
                      : report.synergy.riskMultiplier === 0.25
                      ? 'text-orange-300'
                      : 'text-rose-400'
                  }`}
                >
                  {localizeRiskLabel(report.synergy.riskMultiplier, report.synergy.riskLabel, lang)}
                </span>
              </button>
            )}

            {report.tradeMap && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums text-slate-300 xl:border-l xl:border-white/[0.08] xl:pl-4">
                <span className="font-sans text-slate-500">
                  {lang === 'km' ? 'គម្រោង:' : 'Plan:'}
                </span>
                <span
                  className={`font-bold ${
                    report.tradeMap.bias === 'LONG'
                      ? 'text-emerald-400'
                      : report.tradeMap.bias === 'SHORT'
                      ? 'text-rose-400'
                      : 'text-sky-400'
                  }`}
                >
                  {report.tradeMap.bias}
                </span>
                <span className="text-slate-500">
                  Entry <strong className="text-white">{fmt(report.tradeMap.entryZoneLow, symbol)}–{fmt(report.tradeMap.entryZoneHigh, symbol)}</strong>
                </span>
                <span className="text-slate-500">
                  SL <strong className="text-rose-300">{fmt(report.tradeMap.stopLoss, symbol)}</strong>
                </span>
                <span className="text-slate-500">
                  TP1 <strong className="text-emerald-300">{fmt(report.tradeMap.tp1, symbol)}</strong>
                </span>
                <span className="text-slate-500">
                  TP2 <strong className="text-emerald-400">{fmt(report.tradeMap.tp2, symbol)}</strong>
                </span>
                <span className="text-amber-300 font-semibold">1:{report.tradeMap.rrToTp2}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 shrink-0 font-mono text-[10.5px]">
            {report.kTrend && (
              <button
                type="button"
                onClick={() => jumpToTab('ktrend')}
                className={`hover:underline cursor-pointer ${
                  report.kTrend.score >= 22
                    ? 'text-emerald-400'
                    : report.kTrend.score <= -22
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }`}
              >
                K-Trend {report.kTrend.score >= 0 ? `+${report.kTrend.score}` : report.kTrend.score}
              </button>
            )}
            {report.zoneLock && (
              <button
                type="button"
                onClick={() => jumpToTab('zone')}
                className={`inline-flex items-center gap-1 hover:underline cursor-pointer ${
                  report.zoneLock.status === 'LOCKED'
                    ? 'text-emerald-400'
                    : report.zoneLock.status === 'BROKEN_RECONFIRMING'
                    ? 'text-amber-300'
                    : 'text-sky-400'
                }`}
              >
                <Lock className="h-2.5 w-2.5" />
                {report.zoneLock.activeZone
                  ? `R#${report.zoneLock.activeZone.revision}`
                  : lang === 'km'
                  ? 'កំពុងវិភាគ'
                  : 'Analyzing'}
              </button>
            )}
            {report.m5Guard && (
              <button
                type="button"
                onClick={() => jumpToTab('m5')}
                className={`hover:underline cursor-pointer ${
                  report.m5Guard.status === 'NOISE_LOCKOUT'
                    ? 'text-rose-400 font-bold'
                    : report.m5Guard.status === 'ARMED_CLEAN'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                M5 {report.m5Guard.passedCount}/{report.m5Guard.totalChecks}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyPlan()}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] bg-white/[0.04] px-2.5 py-1 font-sans text-[11px] font-semibold text-slate-200 hover:bg-white/[0.09] transition-colors cursor-pointer"
            >
              {copiedPlan ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  {lang === 'km' ? 'បានចម្លង' : 'Copied'}
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  {lang === 'km' ? 'ចម្លងគម្រោង' : 'Copy Plan'}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Active Trap / Divergence / Chop Guard Banner */}
        {report.warnings && report.warnings.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-400/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
            <div className="space-y-0.5">
              {report.warnings.map((w, idx) => (
                <div key={idx}>{w}</div>
              ))}
            </div>
          </div>
        )}

        {/* Prominent Clear Zone Confidence Card (always visible above chart) */}
        {report.zoneLock && (() => {
          const zl = report.zoneLock;
          const z = zl.activeZone;
          const grade = zl.grade ?? (z ? 'A' : 'WAIT');
          const conv = zl.convictionPct ?? zl.preEmissionScore;
          const gradeColor =
            grade === 'A+'
              ? 'text-emerald-300 border-emerald-400/50 bg-emerald-500/15'
              : grade === 'A'
              ? 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
              : grade === 'B'
              ? 'text-amber-300 border-amber-400/40 bg-amber-500/10'
              : 'text-slate-300 border-white/[0.15] bg-white/[0.04]';
          const barColor =
            conv >= 80
              ? 'bg-emerald-400'
              : conv >= 60
              ? 'bg-amber-400'
              : 'bg-sky-400';

          // Visual position marker (0%..100%) between lower boundary & upper boundary
          const lowBound = z
            ? Math.min(z.invalidation, z.zoneLow, z.tp1)
            : zl.demandZone?.low ?? report.op.ktrLevels.down1;
          const highBound = z
            ? Math.max(z.invalidation, z.zoneHigh, z.tp1)
            : zl.supplyZone?.high ?? report.op.ktrLevels.up1;
          const posPct = Math.max(
            3,
            Math.min(97, ((effectiveSpot - lowBound) / Math.max(highBound - lowBound, 1e-6)) * 100)
          );

          return (
            <div className="rounded-xl border border-white/[0.1] bg-[#0B0E14] p-3.5 sm:p-4 space-y-3">
              {/* Header: Status + Grade + Confidence Bar */}
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div
                    className={`flex h-9 w-11 items-center justify-center rounded-lg border font-mono text-sm font-extrabold tabular-nums ${gradeColor}`}
                  >
                    {grade}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-display font-bold text-white">
                        <Lock
                          className={`h-3.5 w-3.5 ${
                            z ? 'text-emerald-400' : 'text-sky-400'
                          }`}
                        />
                        {z
                          ? lang === 'km'
                            ? `តំបន់ចាក់សោរួច (${z.bias} · Rev #${z.revision})`
                            : `Locked Zone (${z.bias} · Rev #${z.revision})`
                          : lang === 'km'
                          ? 'ផែនទីតំបន់ច្បាស់លាស់ (រង់ចាំបញ្ជាក់)'
                          : 'Clear Structural Zones (Watching)'}
                      </span>
                      {z && (zl.barsHeld ?? 0) > 0 && (
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          · {zl.barsHeld} {lang === 'km' ? 'ទៀន' : 'bars'}
                        </span>
                      )}
                      {z && zl.tp1Hit && (
                        <span className="font-mono text-[10px] font-bold text-emerald-400">
                          · TP1 ✓
                        </span>
                      )}
                      {z && zl.tp2Hit && (
                        <span className="font-mono text-[10px] font-bold text-emerald-300">
                          · TP2 ✓
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {z
                        ? lang === 'km'
                          ? 'មិនផ្លាស់ប្តូរឡើយ រហូតទាល់តែទៀនបិទបំបែកក្រៅតំបន់'
                          : 'Strictly immutable until a closed candle breaks outside the band'
                        : lang === 'km'
                        ? `ឆ្លងកាត់លក្ខខណ្ឌ ${zl.preEmissionPassed}/${zl.preEmissionTotal} — បង្ហាញតំបន់ Demand & Supply ពិតសម្រាប់រង់ចាំ`
                        : `${zl.preEmissionPassed}/${zl.preEmissionTotal} checks passed — showing real Demand & Supply watch zones`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 min-w-[200px] lg:w-64">
                  <div className="flex-1 space-y-1">
                    <div className="flex justify-between text-[10px] font-mono tabular-nums">
                      <span className="font-sans text-slate-400">
                        {lang === 'km' ? 'ទំនុកចិត្តតំបន់' : 'Zone Confidence'}
                      </span>
                      <span className="font-bold text-white">{conv}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                        style={{ width: `${conv}%` }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => jumpToTab('zone')}
                    className="shrink-0 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-200 hover:bg-white/[0.08] cursor-pointer"
                  >
                    {lang === 'km' ? 'ពិនិត្យ' : 'Details'}
                  </button>
                </div>
              </div>

              {/* 3 Crystal-Clear Price Zones Side-by-Side */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono tabular-nums">
                {/* Demand / Buy Zone */}
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.045] px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-[10px] font-sans">
                    <span className="font-semibold text-emerald-300">
                      {lang === 'km' ? 'តំបន់ទិញ (DEMAND)' : 'DEMAND / BUY ZONE'}
                    </span>
                    <span className="text-slate-400">
                      {zl.demandZone?.source ?? 'Support'}
                    </span>
                  </div>
                  <div className="mt-1 text-sm sm:text-base font-bold text-white">
                    {zl.demandZone
                      ? `${fmt(zl.demandZone.low, symbol)} – ${fmt(zl.demandZone.high, symbol)}`
                      : fmt(report.diamond.supportLine, symbol)}
                  </div>
                </div>

                {/* Active Locked Zone OR Current Anchor */}
                <div
                  className={`rounded-lg border px-3.5 py-2.5 ${
                    z
                      ? z.bias === 'LONG'
                        ? 'border-emerald-400/45 bg-emerald-500/[0.08]'
                        : 'border-rose-400/45 bg-rose-500/[0.08]'
                      : 'border-amber-400/30 bg-amber-500/[0.05]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-sans">
                    <span className="font-semibold text-amber-300">
                      {z
                        ? lang === 'km'
                          ? `តំបន់សកម្ម (LOCKED ${z.bias})`
                          : `LOCKED ${z.bias} ZONE`
                        : lang === 'km'
                        ? 'តម្លៃកណ្តាល (OP / PIVOT)'
                        : 'ACTIVE PIVOT / OP'}
                    </span>
                    <span className="text-slate-400">
                      {z ? `SL ${fmt(z.invalidation, symbol)}` : `Spot $${fmt(effectiveSpot, symbol)}`}
                    </span>
                  </div>
                  <div className="mt-1 text-sm sm:text-base font-bold text-white">
                    {z
                      ? `${fmt(z.zoneLow, symbol)} – ${fmt(z.zoneHigh, symbol)}`
                      : `${fmt(report.op.price, symbol)} / ${fmt(pivot01, symbol)}`}
                  </div>
                </div>

                {/* Supply / Sell Zone */}
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/[0.045] px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-[10px] font-sans">
                    <span className="font-semibold text-rose-300">
                      {lang === 'km' ? 'តំបន់លក់ (SUPPLY)' : 'SUPPLY / SELL ZONE'}
                    </span>
                    <span className="text-slate-400">
                      {zl.supplyZone?.source ?? 'Resistance'}
                    </span>
                  </div>
                  <div className="mt-1 text-sm sm:text-base font-bold text-white">
                    {zl.supplyZone
                      ? `${fmt(zl.supplyZone.low, symbol)} – ${fmt(zl.supplyZone.high, symbol)}`
                      : fmt(report.diamond.resistanceLine, symbol)}
                  </div>
                </div>
              </div>

              {/* Live Price Position Gauge */}
              <div className="space-y-1 font-mono text-[10px] tabular-nums">
                <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-emerald-500/35 via-white/[0.08] to-rose-500/35">
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full bg-white border-2 border-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.7)] transition-all duration-300"
                    style={{ left: `${posPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>{fmt(lowBound, symbol)}</span>
                  <span className="text-amber-300 font-semibold">
                    {lang === 'km' ? 'តម្លៃឥឡូវ' : 'SPOT'} ${fmt(effectiveSpot, symbol)}
                  </span>
                  <span>{fmt(highBound, symbol)}</span>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Layout: Horizontal 5-rule bar in compact/split mode, vertical rail + chart otherwise */}
        {compact ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {report.rules.map((rule) => {
                const active = rule.id === activeRule.id;
                return (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => setSelectedId(rule.id)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-400/55 bg-white/[0.06]'
                        : 'border-white/[0.07] bg-[#0B0E14] hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                      <span className="text-amber-400 font-semibold">{rule.id}</span>
                      <span className={`h-1.5 w-1.5 rounded-full ${statusDotBg(rule.status)}`} />
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold text-white truncate">
                      {localizeRuleTitle(rule.id, rule.shortTitle, lang)}
                    </div>
                    <div className={`text-[9.5px] font-mono truncate ${statusColor(rule.status)}`}>
                      {rule.signalLabel}
                    </div>
                  </button>
                );
              })}
            </div>

            <FiveRuleTradingChart
              report={report}
              symbol={symbol}
              timeframe={timeframe}
              liveTicker={liveTicker}
              activeKey={activeRule.key}
              compact
              lang={lang}
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
              {[
                { label: 'Pivot 01', val: fmt(pivot01, symbol), cls: 'text-pink-400' },
                { label: 'OP Anchor', val: fmt(report.op.price, symbol), cls: 'text-white' },
                { label: 'MLP Mid', val: fmt(report.mlp.price, symbol), cls: 'text-amber-400' },
                { label: 'KCB Level', val: fmt(kcbLevel, symbol), cls: 'text-sky-300' },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-white/[0.07] bg-[#0B0E14] px-3 py-2">
                  <div className="font-sans text-[10px] text-slate-400">{item.label}</div>
                  <div className={`font-bold truncate ${item.cls}`}>{item.val}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[276px_1fr] items-start">
            {/* Left Rail: Clickable 01..05 Rules */}
            <div className="rounded-lg border border-white/[0.08] bg-[#0B0E14] divide-y divide-white/[0.06] overflow-hidden">
              {report.rules.map((rule) => {
                const active = rule.id === activeRule.id;
                return (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => setSelectedId(rule.id)}
                    className={`relative w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      active ? 'bg-white/[0.055]' : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    {active && (
                      <span className="absolute left-0 top-0 bottom-0 w-0.5 bg-amber-400" />
                    )}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-amber-400">
                            {rule.id}
                          </span>
                          <span className="text-[13px] font-semibold text-white truncate">
                            {localizeRuleTitle(rule.id, rule.title, lang)}
                          </span>
                        </div>
                        <p className="mt-1 pl-6 text-[11px] text-slate-400 leading-snug">
                          {localizeRuleTagline(rule.id, rule.tagline, lang)}
                        </p>
                      </div>
                      <span
                        className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${statusDotBg(rule.status)}`}
                      />
                    </div>
                    <div className="mt-2 pl-6 flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span className={`font-semibold ${statusColor(rule.status)}`}>
                        {rule.signalLabel}
                      </span>
                      <span className="text-slate-300">{rule.valueLabel}</span>
                    </div>
                  </button>
                );
              })}

              {/* Diamond Targets & Bias Summary inside Rail Footer */}
              <div className="p-3.5 bg-[#090B0E] space-y-2 text-[11px] font-mono tabular-nums">
                <div className="flex items-center justify-between gap-2 font-sans text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Diamond className="h-3 w-3 text-cyan-400" />
                    5-Rule Trade Map
                  </span>
                  {report.zoneLock?.activeZone && (
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] text-emerald-400">
                      <Lock className="h-2.5 w-2.5" />
                      R#{report.zoneLock.activeZone.revision}
                    </span>
                  )}
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Upside Target</span>
                  <span className="text-emerald-400 font-semibold">
                    {fmt(report.diamond.upsideTarget, symbol)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Downside Target</span>
                  <span className="text-rose-400 font-semibold">
                    {fmt(report.diamond.downsideTarget, symbol)}
                  </span>
                </div>
                {report.diamond.invalidation !== undefined && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Invalidation (SL)</span>
                    <span className="text-amber-300 font-semibold">
                      {fmt(report.diamond.invalidation, symbol)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-400">Diamond Filter</span>
                  <span className="text-cyan-300 font-semibold">
                    {report.diamond.confirmedCount ?? 0}✓ / {report.diamond.filteredFakeCount ?? 0}×
                  </span>
                </div>
              </div>
            </div>

            {/* Right Stage: Unified Real-Price 3-Pane Trading Chart */}
            <div className="space-y-3 min-w-0">
              <FiveRuleTradingChart
                report={report}
                symbol={symbol}
                timeframe={timeframe}
                liveTicker={liveTicker}
                activeKey={activeRule.key}
                lang={lang}
              />

              {/* 8-Column Numeric Key Levels Readout Strip with Live % Distance & Nearest S/R Highlight */}
              {(() => {
                const levels = [
                  { label: 'KTR+2', raw: ktrUp2, cls: 'text-yellow-300' },
                  { label: 'KTR+1', raw: ktrUp1, cls: 'text-green-400' },
                  { label: 'Pivot 01', raw: pivot01, cls: 'text-pink-400' },
                  { label: 'OP', raw: report.op.price, cls: 'text-white' },
                  { label: 'MLP', raw: report.mlp.price, cls: 'text-amber-300' },
                  { label: 'KCB', raw: kcbLevel, cls: 'text-sky-300' },
                  { label: 'KTR-1', raw: ktrDn1, cls: 'text-green-400' },
                  { label: 'KTR-2', raw: ktrDn2, cls: 'text-yellow-300' },
                ];
                const nearestAbove = levels
                  .filter((l) => l.raw > effectiveSpot)
                  .sort((a, b) => a.raw - b.raw)[0]?.label;
                const nearestBelow = levels
                  .filter((l) => l.raw <= effectiveSpot)
                  .sort((a, b) => b.raw - a.raw)[0]?.label;
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2 font-mono text-[11px] tabular-nums">
                    {levels.map((item) => {
                      const pct =
                        effectiveSpot > 0
                          ? ((item.raw - effectiveSpot) / effectiveSpot) * 100
                          : 0;
                      const isRes = item.label === nearestAbove;
                      const isSup = item.label === nearestBelow;
                      return (
                        <div
                          key={item.label}
                          className={`rounded-lg border px-3 py-2 transition-colors ${
                            isRes
                              ? 'border-rose-400/35 bg-rose-500/[0.04]'
                              : isSup
                              ? 'border-emerald-400/35 bg-emerald-500/[0.04]'
                              : 'border-white/[0.07] bg-[#0B0E14]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 font-sans text-[10px]">
                            <span className="text-slate-400">{item.label}</span>
                            {isRes ? (
                              <span className="text-[9px] font-semibold text-rose-300">R1</span>
                            ) : isSup ? (
                              <span className="text-[9px] font-semibold text-emerald-300">S1</span>
                            ) : null}
                          </div>
                          <div className={`mt-0.5 font-bold ${item.cls}`}>
                            {fmt(item.raw, symbol)}
                          </div>
                          <div
                            className={`text-[9.5px] ${
                              pct >= 0 ? 'text-emerald-400/80' : 'text-rose-400/80'
                            }`}
                          >
                            {pct >= 0 ? '↑ +' : '↓ '}
                            {pct.toFixed(2)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Trade Readiness & Recent Entry Signals Card */}
              {(() => {
                const rd = entrySignals.readiness;
                const recent = entrySignals.recentEntries.slice(0, 3);
                const stageAccent =
                  rd.stage === 'TRIGGERED_BUY'
                    ? 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10'
                    : rd.stage === 'TRIGGERED_SELL'
                    ? 'text-rose-300 border-rose-400/40 bg-rose-500/10'
                    : rd.stage === 'READY_BUY'
                    ? 'text-amber-200 border-amber-400/40 bg-amber-500/10'
                    : rd.stage === 'READY_SELL'
                    ? 'text-amber-200 border-amber-400/40 bg-amber-500/10'
                    : rd.stage === 'NO_TRADE'
                    ? 'text-rose-300 border-rose-500/35 bg-rose-500/10'
                    : 'text-slate-300 border-white/[0.1] bg-white/[0.03]';
                const barColor =
                  rd.stage === 'TRIGGERED_BUY'
                    ? 'bg-emerald-400'
                    : rd.stage === 'TRIGGERED_SELL'
                    ? 'bg-rose-400'
                    : rd.stage === 'READY_BUY' || rd.stage === 'READY_SELL'
                    ? 'bg-amber-400'
                    : rd.stage === 'NO_TRADE'
                    ? 'bg-rose-500/70'
                    : 'bg-slate-500';
                return (
                  <div className="rounded-lg border border-white/[0.08] bg-[#0B0E14] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                          {lang === 'km' ? 'ប្រព័ន្ធត្រៀមចូល Entry' : 'Entry Readiness Radar'}
                        </span>
                        <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10px] font-bold ${stageAccent}`}>
                          {lang === 'km' ? rd.stageLabelKm : rd.stageLabel}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-white tabular-nums">
                          {rd.scorePct}% ({rd.passCount}/5)
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] tabular-nums text-slate-400">
                        <span>
                          BUY <strong className="text-emerald-400">{rd.totalBuyEntries}</strong>
                        </span>
                        <span>
                          SELL <strong className="text-rose-400">{rd.totalSellEntries}</strong>
                        </span>
                        <span>
                          PREP <strong className="text-amber-300">{rd.totalPrepAlerts}</strong>
                        </span>
                      </div>
                    </div>

                    {/* Readiness Progress Bar */}
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className={`h-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${Math.max(4, rd.scorePct)}%` }}
                      />
                    </div>

                    {/* 5-Point Checklist */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {rd.checklist.map((item) => {
                        const cls =
                          item.status === 'PASS'
                            ? 'border-emerald-500/30 bg-emerald-500/[0.05]'
                            : item.status === 'PREP'
                            ? 'border-amber-400/30 bg-amber-500/[0.05]'
                            : 'border-white/[0.06] bg-[#090B0E]';
                        const dotCls =
                          item.status === 'PASS'
                            ? 'bg-emerald-400'
                            : item.status === 'PREP'
                            ? 'bg-amber-400'
                            : 'bg-slate-600';
                        return (
                          <div key={item.id} className={`rounded border px-2.5 py-1.5 ${cls}`}>
                            <div className="flex items-center justify-between gap-1 text-[9.5px] text-slate-400">
                              <span className="truncate">{lang === 'km' ? item.labelKm : item.label}</span>
                              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotCls}`} />
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] font-semibold text-white truncate tabular-nums">
                              {item.value}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Next Action + Recent Chart Signals */}
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px]">
                      <div className="text-slate-200">
                        <span className="text-slate-400 mr-1.5 font-semibold">
                          {lang === 'km' ? 'លក្ខខណ្ឌបន្ទាប់:' : 'Next Trigger:'}
                        </span>
                        {lang === 'km' ? rd.nextTriggerKm : rd.nextTrigger}
                      </div>
                      {recent.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums shrink-0">
                          {recent.map((m) => (
                            <span
                              key={`${m.type}-${m.time}`}
                              className={`rounded border px-2 py-0.5 ${
                                m.type === 'ENTRY_BUY'
                                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                  : m.type === 'ENTRY_SELL'
                                  ? 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                                  : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                              }`}
                            >
                              {lang === 'km' ? m.labelKm : m.label} · {fmt(m.closePrice, symbol)} ({m.barsAgo}b)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* Deep Study Drawer: 5 Tabs (Rule Breakdown / M5 Shield / HTF·Session·News Gates / Diamond Audit / AI Assistant) */}
        <div
          ref={drawerRef}
          className="rounded-lg border border-white/[0.08] bg-[#0B0E14] overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#090B0E] px-3 py-2">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5 sm:pb-0">
              {(
                [
                  'synergy',
                  'ktrend',
                  'zone',
                  'rule',
                  'm5',
                  'gates',
                  'audit',
                  'assistant',
                ] as const
              ).map((id) => {
                const label =
                  id === 'm5' && timeframe === 'M5'
                    ? `${TAB_LABELS[id][lang]} *`
                    : TAB_LABELS[id][lang];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setStudyTab(id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      studyTab === id
                        ? id === 'm5' && report.m5Guard?.status === 'NOISE_LOCKOUT'
                          ? 'bg-rose-500 text-white'
                          : 'bg-amber-400 text-neutral-950'
                        : id === 'assistant'
                        ? 'text-amber-300 hover:text-amber-200 hover:bg-amber-400/[0.08]'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    {id === 'assistant' && <Sparkles className="h-3 w-3" />}
                    {id === 'synergy' && <Layers className="h-3 w-3" />}
                    {id === 'zone' && <Lock className="h-3 w-3" />}
                    {id === 'ktrend' && <Activity className="h-3 w-3" />}
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Compact Live Gate Status Strip (zero-pill unboxed readouts) */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px]">
              {report.htfGate && (
                <span
                  className={
                    report.htfGate.alignment === 'ALIGNED'
                      ? 'text-emerald-400'
                      : report.htfGate.alignment === 'COUNTER_TREND'
                      ? 'text-rose-400'
                      : 'text-slate-400'
                  }
                >
                  {report.htfGate.targetTf}: {report.htfGate.alignment.replace('_', ' ')}
                </span>
              )}
              {report.sessionGate && (
                <span
                  className={
                    report.sessionGate.liquidity === 'PRIME'
                      ? 'text-emerald-400'
                      : report.sessionGate.liquidity === 'LOW'
                      ? 'text-amber-400'
                      : 'text-sky-400'
                  }
                >
                  {report.sessionGate.liquidity} LIQ
                </span>
              )}
              {report.newsGate && (
                <span
                  className={
                    report.newsGate.status === 'BLACKOUT'
                      ? 'text-rose-400 font-bold'
                      : report.newsGate.status === 'CAUTION'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }
                >
                  NEWS: {report.newsGate.status}
                </span>
              )}
            </div>
          </div>

          <div className="p-4 space-y-3">
            {studyTab === 'synergy' && report.synergy && (() => {
              const syn = report.synergy;
              const riskTone =
                syn.riskMultiplier === 1
                  ? 'text-emerald-300 border-emerald-500/35 bg-emerald-500/[0.08]'
                  : syn.riskMultiplier === 0.5
                  ? 'text-amber-300 border-amber-500/35 bg-amber-500/[0.08]'
                  : syn.riskMultiplier === 0.25
                  ? 'text-orange-300 border-orange-500/35 bg-orange-500/[0.08]'
                  : 'text-rose-300 border-rose-500/35 bg-rose-500/[0.08]';
              const biasColor =
                syn.weightedBias === 'BULLISH'
                  ? 'text-emerald-400'
                  : syn.weightedBias === 'BEARISH'
                  ? 'text-rose-400'
                  : 'text-slate-300';
              return (
                <div className="space-y-4">
                  {/* Live 12-Tool Signal Tally Matrix */}
                  <div className="space-y-2.5 border-b border-white/[0.07] pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-white">
                        {lang === 'km'
                          ? `រាប់ឧបករណ៍ផ្ដល់សញ្ញាសរុប (${tally.total} ឧបករណ៍)`
                          : `Live 12-Tool Signal Tally (${tally.dominantCount}/${tally.total} ${tally.dominant})`}
                      </span>
                      <div className="flex items-center gap-3 font-mono tabular-nums">
                        <span className="text-emerald-400 font-bold">
                          {tally.buyCount} {lang === 'km' ? 'ទិញ' : 'BUY'}
                        </span>
                        <span className="text-rose-400 font-bold">
                          {tally.sellCount} {lang === 'km' ? 'លក់' : 'SELL'}
                        </span>
                        <span className="text-slate-400">
                          {tally.waitCount} {lang === 'km' ? 'រង់ចាំ' : 'WAIT'}
                        </span>
                        <span className="text-amber-300 font-semibold">
                          {lang === 'km' ? tally.strengthLabelKm : tally.strengthLabel}
                        </span>
                      </div>
                    </div>

                    <div className="h-2 w-full flex overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-300"
                        style={{ width: `${(tally.buyCount / Math.max(tally.total, 1)) * 100}%` }}
                      />
                      <div
                        className="h-full bg-slate-600 transition-all duration-300"
                        style={{ width: `${(tally.waitCount / Math.max(tally.total, 1)) * 100}%` }}
                      />
                      <div
                        className="h-full bg-rose-400 transition-all duration-300"
                        style={{ width: `${(tally.sellCount / Math.max(tally.total, 1)) * 100}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2 font-mono text-[10.5px] tabular-nums">
                      {tally.tools.map((tool) => {
                        const cls =
                          tool.vote === 'BUY'
                            ? 'border-emerald-500/25 bg-emerald-500/[0.05]'
                            : tool.vote === 'SELL'
                            ? 'border-rose-500/25 bg-rose-500/[0.05]'
                            : 'border-white/[0.07] bg-white/[0.02]';
                        const vCls =
                          tool.vote === 'BUY'
                            ? 'text-emerald-400'
                            : tool.vote === 'SELL'
                            ? 'text-rose-400'
                            : 'text-slate-400';
                        return (
                          <div key={tool.id} className={`rounded-lg border px-2.5 py-2 ${cls}`}>
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-sans text-[10.5px] font-semibold text-white truncate">
                                {lang === 'km' ? tool.labelKm : tool.label}
                              </span>
                              <span className={`font-bold shrink-0 ${vCls}`}>
                                {tool.vote}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] text-slate-400 truncate">
                              {tool.value}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Playbook Header */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
                    <div className="space-y-1.5 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Layers className="h-4 w-4 text-amber-400 shrink-0" />
                        <span className="font-display text-sm font-bold text-white">
                          5-Rule Synergy & Playbook
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-[11px] font-bold text-amber-300">
                          {syn.archetypeLabel}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className={`font-mono text-[11px] font-semibold tabular-nums ${biasColor}`}>
                          {syn.weightedBias} {syn.weightedScore}/100
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-300">{syn.archetypeDetail}</p>
                      <p className="text-[11px] font-mono text-amber-200/90">
                        Next Trigger: {syn.nextTrigger}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 shrink-0 sm:border-l sm:border-white/[0.08] sm:pl-5 font-mono tabular-nums">
                      <div>
                        <div className="font-sans text-[10px] text-slate-400">Net Synergy</div>
                        <div
                          className={`mt-0.5 text-lg font-bold ${
                            syn.synergyScore >= 15
                              ? 'text-emerald-400'
                              : syn.synergyScore <= -10
                              ? 'text-rose-400'
                              : 'text-slate-200'
                          }`}
                        >
                          {syn.synergyScore >= 0 ? `+${syn.synergyScore}` : syn.synergyScore}
                        </div>
                      </div>
                      <div className={`rounded-lg border px-3 py-2 ${riskTone}`}>
                        <div className="font-sans text-[10px] opacity-80">Risk Size Guide</div>
                        <div className="mt-0.5 text-sm font-bold">{syn.riskLabel}</div>
                      </div>
                    </div>
                  </div>

                  {/* Risk Sizing Reasons */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                    <span className="font-semibold text-slate-300">Sizing Basis:</span>
                    {syn.riskReasons.map((r) => (
                      <span key={r} className="inline-flex items-center gap-1.5">
                        <span className="h-1 w-1 rounded-full bg-amber-400" />
                        {r}
                      </span>
                    ))}
                  </div>

                  {/* 6-Pair Rule Interaction Matrix */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-white">6-Pair Rule Synergy Matrix</span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        {syn.pairs.filter((p) => p.status === 'SYNERGY').length} synergy ·{' '}
                        {syn.pairs.filter((p) => p.status === 'CONFLICT').length} conflict
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {syn.pairs.map((pair) => {
                        const cls =
                          pair.status === 'SYNERGY'
                            ? 'border-emerald-500/25 bg-emerald-500/[0.04]'
                            : pair.status === 'CONFLICT'
                            ? 'border-rose-500/25 bg-rose-500/[0.04]'
                            : 'border-white/[0.07] bg-white/[0.02]';
                        const badgeCls =
                          pair.status === 'SYNERGY'
                            ? 'text-emerald-400'
                            : pair.status === 'CONFLICT'
                            ? 'text-rose-400'
                            : 'text-slate-400';
                        return (
                          <div key={pair.id} className={`rounded-lg border p-3 ${cls}`}>
                            <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                              <span className="font-bold text-white">{pair.pair}</span>
                              <span className={`font-semibold ${badgeCls}`}>
                                {pair.status} {pair.impact >= 0 ? `+${pair.impact}` : pair.impact}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] font-semibold text-slate-200">
                              {pair.title}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                              {pair.summary}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Zero-Lookahead Alignment Backtest Comparison */}
                  <div className="space-y-2 border-t border-white/[0.07] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-white">
                        Live Zero-Lookahead Backtest (Rule Alignment Edge)
                      </span>
                      <span className="font-mono text-emerald-300 tabular-nums">
                        Best Bucket: {syn.backtest.bestBucketLabel} · {syn.backtest.totalSamples} samples
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-[11px] tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-[10px] text-slate-400 font-sans">
                            <th className="py-1.5 pr-3 font-medium">Alignment Bucket</th>
                            <th className="py-1.5 px-2 font-medium text-right">Samples</th>
                            <th className="py-1.5 px-2 font-medium text-right">W / L</th>
                            <th className="py-1.5 px-3 font-medium w-44">Hit Rate (+1 ATR)</th>
                            <th className="py-1.5 px-2 font-medium text-right">Avg R</th>
                            <th className="py-1.5 pl-2 font-medium text-right">Profit Factor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {syn.backtest.buckets.map((bk) => (
                            <tr key={bk.label} className="hover:bg-white/[0.02]">
                              <td className="py-2 pr-3 font-semibold text-white">{bk.label}</td>
                              <td className="py-2 px-2 text-right text-slate-300">{bk.trades}</td>
                              <td className="py-2 px-2 text-right text-slate-300">
                                {bk.wins}W / {bk.losses}L
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 flex-1 rounded-full bg-white/[0.08] overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        bk.hitRatePct >= 55
                                          ? 'bg-emerald-400'
                                          : bk.hitRatePct >= 45
                                          ? 'bg-amber-400'
                                          : 'bg-rose-400'
                                      }`}
                                      style={{ width: `${Math.min(100, Math.max(0, bk.hitRatePct))}%` }}
                                    />
                                  </div>
                                  <span className="w-9 text-right text-white font-semibold">
                                    {bk.hitRatePct}%
                                  </span>
                                </div>
                              </td>
                              <td
                                className={`py-2 px-2 text-right font-semibold ${
                                  bk.avgR > 0
                                    ? 'text-emerald-400'
                                    : bk.avgR < 0
                                    ? 'text-rose-400'
                                    : 'text-slate-400'
                                }`}
                              >
                                {bk.avgR >= 0 ? `+${bk.avgR.toFixed(2)}` : bk.avgR.toFixed(2)}R
                              </td>
                              <td className="py-2 pl-2 text-right text-slate-200">
                                {bk.profitFactor.toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[10.5px] text-slate-500">{syn.backtest.note}</p>
                  </div>
                </div>
              );
            })()}

            {studyTab === 'ktrend' && report.kTrend && (() => {
              const kt = report.kTrend;
              const isBull = kt.score >= 22;
              const isBear = kt.score <= -22;
              const gaugeLeft = kt.score < 0 ? 50 + kt.score / 2 : 50;
              const gaugeWidth = Math.abs(kt.score) / 2;
              return (
                <div className="space-y-4">
                  {/* K Trend Header */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-white/[0.06] pb-3.5">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Activity
                          className={`h-4 w-4 shrink-0 ${
                            isBull ? 'text-emerald-400' : isBear ? 'text-rose-400' : 'text-amber-400'
                          }`}
                        />
                        <span className="font-display text-sm font-bold text-white">
                          K Trend Deep Analyzer
                        </span>
                        <span className="text-slate-600">·</span>
                        <span
                          className={`font-mono text-[11px] font-bold ${
                            isBull ? 'text-emerald-400' : isBear ? 'text-rose-400' : 'text-slate-300'
                          }`}
                        >
                          {kt.regime.replace('_', ' ')} ({kt.score >= 0 ? '+' : ''}
                          {kt.score})
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-[10.5px] text-amber-300">
                          {kt.reactionBias.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {kt.actionSummary}
                      </p>
                    </div>

                    {/* Strength Gauge & Exhaustion Fuel */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 shrink-0 sm:w-[320px] sm:border-l sm:border-white/[0.08] sm:pl-5">
                      <div className="space-y-1.5">
                        <div className="flex justify-between font-mono text-[10px] text-slate-400">
                          <span>Trend Force</span>
                          <span className={isBull ? 'text-emerald-400' : isBear ? 'text-rose-400' : 'text-slate-300'}>
                            {kt.score >= 0 ? '+' : ''}{kt.score}
                          </span>
                        </div>
                        <div className="relative h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
                          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30" />
                          <div
                            className={`absolute top-0 bottom-0 rounded-full ${
                              kt.score >= 0 ? 'bg-emerald-400' : 'bg-rose-400'
                            }`}
                            style={{ left: `${gaugeLeft}%`, width: `${gaugeWidth}%` }}
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex justify-between font-mono text-[10px] text-slate-400">
                          <span>Range Used</span>
                          <span
                            className={
                              kt.exhaustionState === 'EXHAUSTED'
                                ? 'text-rose-400 font-bold'
                                : kt.exhaustionState === 'MATURE'
                                ? 'text-amber-300'
                                : 'text-emerald-400'
                            }
                          >
                            {kt.dailyRangeUsedPct}% · {kt.exhaustionState}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              kt.exhaustionState === 'EXHAUSTED'
                                ? 'bg-rose-500'
                                : kt.exhaustionState === 'MATURE'
                                ? 'bg-amber-400'
                                : 'bg-emerald-400'
                            }`}
                            style={{ width: `${Math.min(100, kt.dailyRangeUsedPct)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4 Key K Trend Readouts */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-[11px] tabular-nums">
                    <div className="border-b border-white/[0.06] pb-2">
                      <div className="font-sans text-[10px] text-slate-400">Active Ladder Zone</div>
                      <div className="mt-0.5 font-sans text-xs font-semibold text-white truncate">
                        {kt.activeBandLabel}
                      </div>
                    </div>
                    <div className="border-b border-white/[0.06] pb-2">
                      <div className="font-sans text-[10px] text-slate-400">30MA Slope</div>
                      <div
                        className={`mt-0.5 font-bold ${
                          kt.ma30Slope === 'RISING'
                            ? 'text-emerald-400'
                            : kt.ma30Slope === 'FALLING'
                            ? 'text-rose-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {kt.ma30Slope} ({kt.ma30SlopePct >= 0 ? '+' : ''}
                        {kt.ma30SlopePct}%)
                      </div>
                    </div>
                    <div className="border-b border-white/[0.06] pb-2">
                      <div className="font-sans text-[10px] text-slate-400">ATR Volatility Regime</div>
                      <div
                        className={`mt-0.5 font-bold ${
                          kt.atrRegime === 'EXPANDING'
                            ? 'text-emerald-400'
                            : kt.atrRegime === 'COMPRESSED'
                            ? 'text-amber-300'
                            : 'text-sky-300'
                        }`}
                      >
                        {kt.atrRegime} ({kt.atrRatio}×)
                      </div>
                    </div>
                    <div className="border-b border-white/[0.06] pb-2">
                      <div className="font-sans text-[10px] text-slate-400">Next Magnet Targets</div>
                      <div className="mt-0.5 font-bold text-white truncate">
                        <span className="text-emerald-400">↑{kt.nextUpLevel.id}</span>
                        <span className="text-slate-600 mx-1">/</span>
                        <span className="text-rose-400">↓{kt.nextDownLevel.id}</span>
                      </div>
                    </div>
                  </div>

                  {/* Warnings (only when triggered) */}
                  {kt.warnings.length > 0 && (
                    <div className="space-y-1 text-xs text-amber-200 border-b border-amber-400/20 pb-2.5">
                      {kt.warnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* KTR Level Respect & Reaction Matrix */}
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      KTR Historical Touch &amp; Respect Matrix (Last 90 Closed Bars)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-[11px] tabular-nums">
                        <thead className="text-slate-500 border-b border-white/[0.06]">
                          <tr>
                            <th className="py-1.5 pr-3 font-medium">Level</th>
                            <th className="py-1.5 pr-3 font-medium">Price</th>
                            <th className="py-1.5 pr-3 font-medium">Role</th>
                            <th className="py-1.5 pr-3 font-medium">Dist</th>
                            <th className="py-1.5 pr-3 font-medium">Touches</th>
                            <th className="py-1.5 pr-3 font-medium">Bounce / Break</th>
                            <th className="py-1.5 font-medium">Respect %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05] text-slate-300">
                          {kt.levelMatrix.map((row) => (
                            <tr key={row.id}>
                              <td
                                className={`py-1.5 pr-3 font-bold ${
                                  row.id.includes('2')
                                    ? 'text-yellow-300'
                                    : row.id.includes('1')
                                    ? 'text-green-400'
                                    : 'text-white'
                                }`}
                              >
                                {row.id}
                              </td>
                              <td className="py-1.5 pr-3 text-white">{fmt(row.price, symbol)}</td>
                              <td
                                className={`py-1.5 pr-3 text-[10px] ${
                                  row.role === 'SUPPORT'
                                    ? 'text-emerald-400'
                                    : row.role === 'RESISTANCE'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                                }`}
                              >
                                {row.role}
                              </td>
                              <td className="py-1.5 pr-3">
                                {row.distancePct >= 0 ? '+' : ''}
                                {row.distancePct.toFixed(2)}% ({row.distanceAtr >= 0 ? '+' : ''}
                                {row.distanceAtr}×)
                              </td>
                              <td className="py-1.5 pr-3">{row.touches}</td>
                              <td className="py-1.5 pr-3">
                                <span className="text-emerald-400">{row.bounces}</span>
                                <span className="text-slate-600"> / </span>
                                <span className="text-rose-400">{row.breaks}</span>
                              </td>
                              <td
                                className={`py-1.5 font-bold ${
                                  row.touches === 0
                                    ? 'text-slate-500'
                                    : row.respectRatePct >= 60
                                    ? 'text-emerald-400'
                                    : row.respectRatePct >= 40
                                    ? 'text-amber-300'
                                    : 'text-rose-400'
                                }`}
                              >
                                {row.touches === 0 ? '—' : `${row.respectRatePct}%`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}

            {studyTab === 'zone' && report.zoneLock && (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-white/[0.06] pb-3.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Lock
                        className={`h-4 w-4 shrink-0 ${
                          report.zoneLock.status === 'LOCKED'
                            ? 'text-emerald-400'
                            : report.zoneLock.status === 'BROKEN_RECONFIRMING'
                            ? 'text-amber-400'
                            : 'text-sky-400'
                        }`}
                      />
                      <span className="font-display text-sm font-bold text-white">
                        Confirmed Zone Lock
                      </span>
                      <span className="text-slate-600">·</span>
                      <span
                        className={`font-mono text-[11px] font-bold ${
                          report.zoneLock.status === 'LOCKED'
                            ? 'text-emerald-400'
                            : report.zoneLock.status === 'BROKEN_RECONFIRMING'
                            ? 'text-amber-300'
                            : 'text-sky-400'
                        }`}
                      >
                        {report.zoneLock.activeZone
                          ? `LOCKED ${report.zoneLock.activeZone.bias} · Rev #${report.zoneLock.activeZone.revision}`
                          : report.zoneLock.status === 'BROKEN_RECONFIRMING'
                          ? 'BROKEN — RECONFIRMING'
                          : 'ANALYZING'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {report.zoneLock.lastEventMessage}
                    </p>
                  </div>

                  {report.zoneLock.activeZone && (
                    <div className="grid grid-cols-2 sm:flex sm:items-center gap-x-5 gap-y-2 shrink-0 font-mono tabular-nums text-[11px] sm:border-l sm:border-white/[0.08] sm:pl-5">
                      <div>
                        <div className="font-sans text-[10px] text-slate-400">To Break Up</div>
                        <div className="font-bold text-emerald-400">
                          {report.zoneLock.distanceToBreakUpPct !== null
                            ? `${report.zoneLock.distanceToBreakUpPct > 0 ? '+' : ''}${report.zoneLock.distanceToBreakUpPct.toFixed(2)}%`
                            : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-slate-400">To Break Down</div>
                        <div className="font-bold text-rose-400">
                          {report.zoneLock.distanceToBreakDownPct !== null
                            ? `${report.zoneLock.distanceToBreakDownPct > 0 ? '-' : '+'}${Math.abs(report.zoneLock.distanceToBreakDownPct).toFixed(2)}%`
                            : '—'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {report.zoneLock.activeZone && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono text-[11px] tabular-nums">
                    {[
                      {
                        label: 'Locked Zone',
                        val: `${fmt(report.zoneLock.activeZone.zoneLow, symbol)}–${fmt(report.zoneLock.activeZone.zoneHigh, symbol)}`,
                        cls: 'text-white',
                      },
                      {
                        label: 'Breakout Up',
                        val: fmt(report.zoneLock.activeZone.breakoutUp, symbol),
                        cls: 'text-emerald-400',
                      },
                      {
                        label: 'Breakout Down',
                        val: fmt(report.zoneLock.activeZone.breakoutDown, symbol),
                        cls: 'text-rose-400',
                      },
                      {
                        label: 'TP1 / TP2',
                        val: `${fmt(report.zoneLock.activeZone.tp1, symbol)} / ${fmt(report.zoneLock.activeZone.tp2, symbol)}`,
                        cls: 'text-cyan-300',
                      },
                      {
                        label: 'R:R (TP2)',
                        val: `1:${report.zoneLock.activeZone.rrToTp2}`,
                        cls: 'text-amber-300',
                      },
                      {
                        label: 'Held / Targets',
                        val: `${report.zoneLock.barsHeld ?? 0}b · ${report.zoneLock.tp1Hit ? 'TP1✓' : 'TP1'} ${report.zoneLock.tp2Hit ? 'TP2✓' : 'TP2'}`,
                        cls: report.zoneLock.tp1Hit ? 'text-emerald-400' : 'text-slate-300',
                      },
                    ].map((cell) => (
                      <div key={cell.label} className="border-b border-white/[0.06] pb-2">
                        <div className="font-sans text-[10px] text-slate-400">{cell.label}</div>
                        <div className={`mt-0.5 font-bold truncate ${cell.cls}`}>{cell.val}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    <span>Pre-Emission Verification Gate</span>
                    <span className="text-amber-300">
                      {report.zoneLock.preEmissionPassed}/{report.zoneLock.preEmissionTotal} Passed ({report.zoneLock.preEmissionScore}%)
                    </span>
                  </div>
                  <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {report.zoneLock.checks.map((chk) => (
                      <div
                        key={chk.label}
                        className="flex items-start gap-2.5 border-b border-white/[0.06] pb-2"
                      >
                        {chk.passed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-white truncate">{chk.label}</span>
                            <span
                              className={`font-mono text-[10px] font-bold shrink-0 ${
                                chk.passed ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {chk.value}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10.5px] text-slate-400 leading-snug">
                            {chk.detail}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {report.zoneLock.history.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      Breakout Revision History
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-[10.5px] tabular-nums">
                        <thead className="text-slate-500 border-b border-white/[0.06]">
                          <tr>
                            <th className="py-1.5 pr-3 font-medium">Rev</th>
                            <th className="py-1.5 pr-3 font-medium">Bias</th>
                            <th className="py-1.5 pr-3 font-medium">Locked Band</th>
                            <th className="py-1.5 pr-3 font-medium">Break</th>
                            <th className="py-1.5 font-medium">Broken At (UTC)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05] text-slate-300">
                          {report.zoneLock.history.slice(0, 5).map((h) => (
                            <tr key={`${h.revision}-${h.brokenAt}`}>
                              <td className="py-1.5 pr-3 text-amber-300">R#{h.revision}</td>
                              <td className="py-1.5 pr-3">{h.bias}</td>
                              <td className="py-1.5 pr-3">
                                {fmt(h.zoneLow, symbol)}–{fmt(h.zoneHigh, symbol)}
                              </td>
                              <td
                                className={`py-1.5 pr-3 font-semibold ${
                                  h.direction === 'UP' ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {h.direction} @ {fmt(h.breakPrice, symbol)}
                              </td>
                              <td className="py-1.5 text-slate-400">
                                {new Date(h.brokenAt).toISOString().slice(5, 16).replace('T', ' ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {studyTab === 'rule' && (
              <>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-amber-400">
                        RULE {activeRule.id}
                      </span>
                      <span className="text-slate-600">/</span>
                      <span className="font-display text-sm font-bold text-white">
                        {activeRule.title}
                      </span>
                    </div>
                    <span className={`font-mono text-xs font-semibold ${statusColor(activeRule.status)}`}>
                      {activeRule.signalLabel} · {activeRule.valueLabel}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {activeRule.description}
                  </p>
                </div>

                {activeRule.key === 'diamond' && report.diamond.filters && report.diamond.filters.length > 0 && (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 border-t border-white/[0.06] pt-3">
                    {report.diamond.filters.map((f) => (
                      <div
                        key={f.label}
                        className={`rounded-md border px-3 py-2 text-[11px] ${
                          f.passed
                            ? 'border-emerald-500/25 bg-emerald-500/[0.05]'
                            : 'border-rose-500/25 bg-rose-500/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-white">
                          {f.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                          )}
                          <span>{f.label}</span>
                        </div>
                        <p className="mt-1 text-[10.5px] text-slate-400 leading-snug">
                          {f.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {studyTab === 'm5' && report.m5Guard && (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-white/[0.06] pb-3.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {report.m5Guard.status === 'NOISE_LOCKOUT' ? (
                        <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
                      ) : (
                        <ShieldCheck
                          className={`h-4 w-4 shrink-0 ${
                            report.m5Guard.status === 'ARMED_CLEAN'
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }`}
                        />
                      )}
                      <span className="font-display text-sm font-bold text-white">
                        M5 Anti-Fakeout Shield
                      </span>
                      <span className="text-slate-600">·</span>
                      <span
                        className={`font-mono text-[11px] font-bold ${
                          report.m5Guard.status === 'NOISE_LOCKOUT'
                            ? 'text-rose-400'
                            : report.m5Guard.status === 'ARMED_CLEAN'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {report.m5Guard.status.replace('_', ' ')} ({report.m5Guard.passedCount}/
                        {report.m5Guard.totalChecks})
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {report.m5Guard.summary}
                    </p>
                  </div>

                  {/* Summary Metrics (hairline strip, no nested boxes) */}
                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-x-5 gap-y-2 shrink-0 font-mono tabular-nums text-[11px] sm:border-l sm:border-white/[0.08] sm:pl-5">
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">OP Crosses</div>
                      <div
                        className={`font-bold ${
                          report.m5Guard.opCrossings20 >= 4 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {report.m5Guard.opCrossings20} / 20
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">Body Eff</div>
                      <div
                        className={`font-bold ${
                          report.m5Guard.bodyEfficiencyPct >= 36
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {report.m5Guard.bodyEfficiencyPct}%
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">M15 Bias</div>
                      <div
                        className={`font-bold ${
                          report.m5Guard.m15Bias === 'BULLISH'
                            ? 'text-emerald-400'
                            : report.m5Guard.m15Bias === 'BEARISH'
                            ? 'text-rose-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {report.m5Guard.m15Bias}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">H1 Bias</div>
                      <div
                        className={`font-bold ${
                          report.m5Guard.h1Bias === 'BULLISH'
                            ? 'text-emerald-400'
                            : report.m5Guard.h1Bias === 'BEARISH'
                            ? 'text-rose-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {report.m5Guard.h1Bias}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 7-Point M5 Anti-Fakeout Checklist Grid */}
                <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {report.m5Guard.checks.map((chk) => (
                    <div
                      key={chk.label}
                      className="flex items-start gap-2.5 border-b border-white/[0.06] pb-2.5"
                    >
                      {chk.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-white truncate">{chk.label}</span>
                          <span
                            className={`font-mono text-[10px] font-bold shrink-0 ${
                              chk.passed ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {chk.value}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10.5px] text-slate-400 leading-snug">
                          {chk.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {studyTab === 'gates' && (
              <div className="space-y-3">
                <div className="grid gap-3 md:grid-cols-3">
                  {report.htfGate && (
                    <div
                      className={`rounded-lg border p-3.5 space-y-1.5 ${
                        report.htfGate.alignment === 'ALIGNED'
                          ? 'border-emerald-500/30 bg-emerald-500/[0.05]'
                          : report.htfGate.alignment === 'COUNTER_TREND'
                          ? 'border-rose-500/30 bg-rose-500/[0.05]'
                          : 'border-white/[0.08] bg-white/[0.02]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                          <TrendingUp className="h-3.5 w-3.5 text-amber-400" />
                          HTF Gate ({report.htfGate.targetTf})
                        </span>
                        <span className="font-mono text-[10.5px] font-bold text-slate-200">
                          {report.htfGate.trend}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-300 tabular-nums">
                        EMA20: {fmt(report.htfGate.ema20, symbol)} ({report.htfGate.distancePct >= 0 ? '+' : ''}
                        {report.htfGate.distancePct.toFixed(2)}%)
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {report.htfGate.detail}
                      </p>
                    </div>
                  )}

                  {report.sessionGate && (
                    <div
                      className={`rounded-lg border p-3.5 space-y-1.5 ${
                        report.sessionGate.liquidity === 'PRIME'
                          ? 'border-emerald-500/30 bg-emerald-500/[0.05]'
                          : report.sessionGate.liquidity === 'LOW' || report.sessionGate.volatilityState === 'DEAD_CHOP'
                          ? 'border-amber-500/30 bg-amber-500/[0.05]'
                          : 'border-white/[0.08] bg-white/[0.02]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                          <Clock className="h-3.5 w-3.5 text-sky-400" />
                          {report.sessionGate.label}
                        </span>
                        <span className="font-mono text-[10.5px] font-bold text-slate-200">
                          {report.sessionGate.liquidity}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-300 tabular-nums">
                        Vol: {report.sessionGate.volatilityState.replace('_', ' ')} ({report.sessionGate.atrRatio}× ATR)
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {report.sessionGate.detail}
                      </p>
                    </div>
                  )}

                  {report.newsGate && (
                    <div
                      className={`rounded-lg border p-3.5 space-y-1.5 ${
                        report.newsGate.status === 'BLACKOUT'
                          ? 'border-rose-500/35 bg-rose-500/[0.08]'
                          : report.newsGate.status === 'CAUTION'
                          ? 'border-amber-500/30 bg-amber-500/[0.05]'
                          : 'border-emerald-500/25 bg-emerald-500/[0.04]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                          <Newspaper className="h-3.5 w-3.5 text-cyan-400" />
                          Macro News Guard
                        </span>
                        <span className="font-mono text-[10.5px] font-bold text-slate-200">
                          {report.newsGate.status}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-300 tabular-nums">
                        Sentiment: {report.newsGate.sentimentScore >= 0 ? '+' : ''}
                        {report.newsGate.sentimentScore}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {report.newsGate.reason}
                      </p>
                    </div>
                  )}
                </div>

                {report.tradeMap && (
                  <div className="rounded-lg border border-white/[0.08] bg-[#080A0F] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                        <ShieldCheck className="h-4 w-4 text-amber-400" />
                        5-Rule Execution Plan ({report.tradeMap.bias})
                      </span>
                      <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                        R:R to TP2 = 1:{report.tradeMap.rrToTp2} · Risk = {report.tradeMap.riskAtrMultiple}× ATR
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-[11px] tabular-nums">
                      {[
                        { label: 'Entry Zone', val: `${fmt(report.tradeMap.entryZoneLow, symbol)}–${fmt(report.tradeMap.entryZoneHigh, symbol)}`, cls: 'text-white' },
                        { label: 'Stop Loss', val: fmt(report.tradeMap.stopLoss, symbol), cls: 'text-rose-400' },
                        { label: 'TP1 (KTR)', val: fmt(report.tradeMap.tp1, symbol), cls: 'text-emerald-300' },
                        { label: 'TP2 (2R)', val: fmt(report.tradeMap.tp2, symbol), cls: 'text-emerald-400' },
                        { label: 'TP3 (3R)', val: fmt(report.tradeMap.tp3, symbol), cls: 'text-cyan-300' },
                      ].map((m) => (
                        <div key={m.label} className="rounded-md border border-white/[0.06] bg-[#0B0E14] px-2.5 py-2">
                          <div className="font-sans text-[10px] text-slate-400">{m.label}</div>
                          <div className={`font-bold ${m.cls}`}>{m.val}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {studyTab === 'audit' && report.diamondAudit && (
              <div className="space-y-3">
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.05] p-3.5 font-mono tabular-nums">
                    <div className="font-sans text-[11px] font-semibold text-emerald-300">
                      Confirmed Diamonds ({report.diamondAudit.confirmedTotal})
                    </div>
                    <div className="mt-1 text-2xl font-bold text-white">
                      {report.diamondAudit.confirmedFollowThroughPct}%
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Avg 5-bar move: {report.diamondAudit.confirmedAvgMoveAtr}× ATR
                    </div>
                  </div>

                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/[0.05] p-3.5 font-mono tabular-nums">
                    <div className="font-sans text-[11px] font-semibold text-rose-300">
                      Blocked Fakes ({report.diamondAudit.blockedTotal})
                    </div>
                    <div className="mt-1 text-2xl font-bold text-white">
                      {report.diamondAudit.blockedFollowThroughPct}%
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Avg 5-bar move: {report.diamondAudit.blockedAvgMoveAtr}× ATR
                    </div>
                  </div>

                  <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/[0.05] p-3.5 font-mono tabular-nums">
                    <div className="font-sans text-[11px] font-semibold text-cyan-300">
                      Filter Edge Improvement
                    </div>
                    <div
                      className={`mt-1 text-2xl font-bold ${
                        report.diamondAudit.edgeDeltaPct >= 0 ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {report.diamondAudit.edgeDeltaPct >= 0 ? '+' : ''}
                      {report.diamondAudit.edgeDeltaPct}%
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Confirmed vs Blocked ({report.diamondAudit.lookbackBars} real bars)
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {report.diamondAudit.note} Toggle <span className="text-rose-300 font-semibold">Blocked Fakes</span> on the chart toolbar above to inspect rejected swings directly against price action.
                </p>
              </div>
            )}

            {studyTab === 'assistant' && (
              <FiveRuleAssistant
                symbol={symbol}
                timeframe={timeframe}
                spotPrice={effectiveSpot}
                verdict={report.verdict}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
