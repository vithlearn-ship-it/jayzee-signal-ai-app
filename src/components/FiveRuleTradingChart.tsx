import { Bell, BellOff } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildChartEntrySignals, type ChartEntryMarker } from '../lib/entry-signals.ts';
import { computeSignalToolTally } from '../lib/signal-counter.ts';
import type {
  FiveRuleChartBar,
  FiveRuleSystemReport,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
} from '../lib/types.ts';

function fmt(val: number, symbol: SymbolPair): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function fmtShort(val: number, symbol: SymbolPair): string {
  return val.toFixed(symbol === 'XAUUSD' ? 2 : 1);
}

const TF_DURATION_MS: Record<Timeframe, number> = {
  M5: 5 * 60_000,
  M15: 15 * 60_000,
  H1: 60 * 60_000,
  H4: 4 * 60 * 60_000,
  D1: 24 * 60 * 60_000,
};

function formatCountdown(remainingMs: number, timeframe: Timeframe): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (timeframe === 'D1' || timeframe === 'H4' || hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDateTimeShort(timeMs: number): string {
  const d = new Date(timeMs);
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day}/${mon} ${hh}:${mm}`;
}

function formatAxisTime(timeMs: number, timeframe: Timeframe): string {
  const d = new Date(timeMs);
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (timeframe === 'D1') return `${day} ${mon}`;
  return `${day} ${mon} ${hh}:${mm}`;
}

export type ActiveRuleKey = 'op' | 'ccry' | 'mlp' | 'ksi' | 'diamond';

interface LadderLine {
  id: string;
  label: string;
  price: number;
  color: string;
  badgeBg: string;
  badgeText: string;
  dashed?: string;
  strokeWidth: number;
  emphasis: boolean;
  style: 'rail' | 'inline-center' | 'inline-right' | 'kcb';
  y: number;
  badgeY: number;
}

const ZOOM_OPTIONS = [36, 60, 90] as const;

export function FiveRuleTradingChart({
  report,
  symbol,
  timeframe = 'M15',
  liveTicker,
  activeKey,
  compact = false,
  lang = 'km',
}: {
  report: FiveRuleSystemReport;
  symbol: SymbolPair;
  timeframe?: Timeframe;
  liveTicker?: TickerSnapshot | null;
  activeKey: ActiveRuleKey;
  compact?: boolean;
  lang?: 'km' | 'en';
}) {
  const [barWindow, setBarWindow] = useState<number>(compact ? 36 : 48);
  const [showKtr, setShowKtr] = useState(true);
  const [showMa30, setShowMa30] = useState(true);
  const [showDiamond, setShowDiamond] = useState(true);
  const [showEntrySignals, setShowEntrySignals] = useState(true);
  const [showPrepStrip, setShowPrepStrip] = useState(true);
  const [alertSoundOn, setAlertSoundOn] = useState(false);
  const [showSubPanes, setShowSubPanes] = useState(true);
  const [showRejected, setShowRejected] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [cursorY, setCursorY] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevStageRef = useRef<string | null>(null);

  // Live UTC candle countdown ticker
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const tfMs = TF_DURATION_MS[timeframe] ?? 15 * 60_000;
  const remainingMs = tfMs - (nowMs % tfMs);
  const countdownText = formatCountdown(remainingMs, timeframe);

  const livePrice =
    liveTicker && liveTicker.price > 0
      ? liveTicker.price
      : report.bars[report.bars.length - 1]?.close ?? report.op.price;

  const tally = useMemo(
    () => computeSignalToolTally(report, livePrice),
    [report, livePrice]
  );

  const entrySignals = useMemo(
    () => buildChartEntrySignals(report, symbol, timeframe, livePrice),
    [report, symbol, timeframe, livePrice]
  );

  const markerByTime = useMemo(() => {
    const map = new Map<number, ChartEntryMarker>();
    for (const m of entrySignals.markers) {
      map.set(m.time, m);
    }
    return map;
  }, [entrySignals.markers]);

  // Subtle Web Audio chime ONLY when alert toggle is enabled AND stage transitions into READY/TRIGGERED
  useEffect(() => {
    const stage = entrySignals.readiness.stage;
    const prev = prevStageRef.current;
    prevStageRef.current = stage;
    if (!alertSoundOn || !prev || prev === stage) return;
    if (
      stage !== 'READY_BUY' &&
      stage !== 'READY_SELL' &&
      stage !== 'TRIGGERED_BUY' &&
      stage !== 'TRIGGERED_SELL'
    ) {
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const isTrigger = stage.startsWith('TRIGGERED');
      osc.frequency.value = stage.endsWith('BUY') ? (isTrigger ? 740 : 587) : (isTrigger ? 440 : 523);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (isTrigger ? 0.32 : 0.2));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (isTrigger ? 0.34 : 0.22));
    } catch {
      // Ignore autoplay errors gracefully
    }
  }, [entrySignals.readiness.stage, alertSoundOn]);

  // Apply real-time SSE spot price onto the forming rightmost candle
  const visibleBars = useMemo(() => {
    const raw = report.bars.slice(-barWindow);
    if (raw.length === 0) return raw;
    if (!liveTicker || liveTicker.price <= 0) return raw;
    const updated = raw.slice();
    const last = updated[updated.length - 1];
    updated[updated.length - 1] = {
      ...last,
      close: liveTicker.price,
      high: Math.max(last.high, liveTicker.price),
      low: Math.min(last.low, liveTicker.price),
    };
    return updated;
  }, [report.bars, barWindow, liveTicker]);

  // Dynamic Pane 2 / Pane 3 titles matching real live institutional flow
  const lastBar = visibleBars[visibleBars.length - 1] ?? null;
  const isSellingNow =
    lastBar?.ksiBias === 'RED' ||
    (report.ksi.bias === 'RED' && lastBar?.ksiBias !== 'GREEN');
  const flowTitle = isSellingNow ? 'BOYS SELLING' : 'BOYS BUYING';
  const strengthTitle = isSellingNow ? 'BEARISHNESS' : 'BULLISHNESS';

  const computed = useMemo(() => {
    if (visibleBars.length === 0) return null;

    const isBelowOp = livePrice < report.op.price;
    const ktrUp2 = report.op.ktrLevels.up2;
    const ktrUp1 = report.op.ktrLevels.up1;
    const ktrDn1 = report.op.ktrLevels.down1;
    const ktrDn2 = report.op.ktrLevels.down2;
    // Pivot 01 = real dynamic structural pivot (Diamond active line)
    const pivot01 = report.diamond.activeLine;
    // KCB = Key Confirmation Breakout level (real swing support when bearish/below OP, resistance when bullish)
    const kcbLevel =
      isSellingNow || isBelowOp
        ? report.diamond.supportLine
        : report.diamond.resistanceLine;

    const width = compact ? 760 : 1080;
    const priceTop = 26;
    const priceHeight = compact ? 305 : 378;
    const ksiTop = priceTop + priceHeight + (showSubPanes ? 24 : 0);
    const ksiHeight = showSubPanes ? (compact ? 88 : 102) : 0;
    const bullTop = ksiTop + ksiHeight + (showSubPanes ? 18 : 0);
    const bullHeight = showSubPanes ? (compact ? 84 : 96) : 0;
    const height = showSubPanes
      ? bullTop + bullHeight + 28
      : priceTop + priceHeight + 30;
    const leftPad = 68;
    const rightPad = 88;
    const plotW = width - leftPad - rightPad;

    const allPrices: number[] = [];
    for (const b of visibleBars) {
      allPrices.push(b.high, b.low);
      if (showMa30) allPrices.push(b.ma30);
    }
    allPrices.push(report.op.price, report.mlp.price, livePrice, pivot01);
    if (showDiamond) allPrices.push(kcbLevel);
    if (report.zoneLock?.activeZone) {
      allPrices.push(
        report.zoneLock.activeZone.breakoutUp,
        report.zoneLock.activeZone.breakoutDown,
        report.zoneLock.activeZone.tp1
      );
    } else if (report.zoneLock?.demandZone && report.zoneLock?.supplyZone) {
      allPrices.push(
        report.zoneLock.demandZone.low,
        report.zoneLock.supplyZone.high
      );
    }
    if (showKtr) {
      allPrices.push(ktrUp2, ktrUp1, ktrDn1, ktrDn2);
    }
    if (showEntrySignals && !report.zoneLock?.activeZone && entrySignals.readiness.entryLow !== null && entrySignals.readiness.entryHigh !== null) {
      allPrices.push(entrySignals.readiness.entryLow, entrySignals.readiness.entryHigh);
    }

    const rawMin = Math.min(...allPrices);
    const rawMax = Math.max(...allPrices);
    const span = Math.max(rawMax - rawMin, rawMax * 0.0022 || 1);
    const minP = rawMin - span * 0.07;
    const maxP = rawMax + span * 0.07;

    const yForPrice = (p: number) =>
      priceTop + ((maxP - p) / Math.max(maxP - minP, 1e-6)) * priceHeight;
    const priceForY = (y: number) =>
      maxP - ((y - priceTop) / Math.max(priceHeight, 1)) * (maxP - minP);

    const step = plotW / Math.max(visibleBars.length, 1);
    const xForIdx = (i: number) => leftPad + step * i + step / 2;

    const rawLines: Array<Omit<LadderLine, 'y' | 'badgeY'>> = [];

    if (showKtr) {
      rawLines.push(
        {
          id: 'ktr+2',
          label: 'KTR+2',
          price: ktrUp2,
          color: '#facc15',
          badgeBg: '#eab308',
          badgeText: '#090b0e',
          dashed: '7 6',
          strokeWidth: activeKey === 'op' ? 1.55 : 1.25,
          emphasis: activeKey === 'op' || true,
          style: 'rail',
        },
        {
          id: 'ktr+1',
          label: 'KTR+1',
          price: ktrUp1,
          color: '#4ade80',
          badgeBg: '#4ade80',
          badgeText: '#090b0e',
          dashed: '7 6',
          strokeWidth: activeKey === 'op' ? 1.55 : 1.25,
          emphasis: true,
          style: 'rail',
        },
        {
          id: 'ktr-1',
          label: 'KTR-1',
          price: ktrDn1,
          color: '#4ade80',
          badgeBg: '#4ade80',
          badgeText: '#090b0e',
          dashed: '7 6',
          strokeWidth: activeKey === 'op' ? 1.55 : 1.25,
          emphasis: true,
          style: 'rail',
        },
        {
          id: 'ktr-2',
          label: 'KTR-2',
          price: ktrDn2,
          color: '#facc15',
          badgeBg: '#eab308',
          badgeText: '#090b0e',
          dashed: '7 6',
          strokeWidth: activeKey === 'op' ? 1.55 : 1.25,
          emphasis: true,
          style: 'rail',
        }
      );
    }

    // Pivot 01 (solid pink/magenta horizontal line)
    rawLines.push({
      id: 'pivot01',
      label: 'Pivot 01',
      price: pivot01,
      color: '#ec4899',
      badgeBg: '#ec4899',
      badgeText: '#ffffff',
      strokeWidth: activeKey === 'mlp' || activeKey === 'diamond' ? 2.1 : 1.55,
      emphasis: true,
      style: 'rail',
    });

    // OP (dotted white line with inline centered OP(price) text)
    rawLines.push({
      id: 'op',
      label: `OP(${fmtShort(report.op.price, symbol)})`,
      price: report.op.price,
      color: '#e2e8f0',
      badgeBg: '#f8fafc',
      badgeText: '#090b0e',
      dashed: '2.5 3.5',
      strokeWidth: activeKey === 'op' ? 1.7 : 1.2,
      emphasis: true,
      style: 'inline-center',
    });

    // MLP (dotted warm line with inline right price (MLP) text)
    rawLines.push({
      id: 'mlp',
      label: `${fmtShort(report.mlp.price, symbol)} (MLP)`,
      price: report.mlp.price,
      color: '#fbbf24',
      badgeBg: '#d4a348',
      badgeText: '#090b0e',
      dashed: '2.5 3.5',
      strokeWidth: activeKey === 'mlp' ? 1.7 : 1.15,
      emphasis: true,
      style: 'inline-right',
    });

    // KCB Confirmation Breakout line (dash-dot cyan-white line)
    if (showDiamond) {
      rawLines.push({
        id: 'kcb',
        label: `KCB : ${fmtShort(kcbLevel, symbol)}`,
        price: kcbLevel,
        color: '#bae6fd',
        badgeBg: '#0ea5e9',
        badgeText: '#090b0e',
        dashed: '10 3 2 3',
        strokeWidth: activeKey === 'diamond' ? 1.8 : 1.2,
        emphasis: true,
        style: 'kcb',
      });
    }

    // Live Price Line (color-coded to live 12-tool signal tally!)
    const priceBadgeColor =
      tally.dominant === 'BUY'
        ? '#10b981'
        : tally.dominant === 'SELL'
        ? '#f43f5e'
        : '#94a3b8';
    rawLines.push({
      id: 'price',
      label: `${tally.buyCount}B·${tally.sellCount}S`,
      price: livePrice,
      color: priceBadgeColor,
      badgeBg: priceBadgeColor,
      badgeText: '#090b0e',
      dashed: '3 3',
      strokeWidth: 1.15,
      emphasis: true,
      style: 'rail',
    });

    const lines: LadderLine[] = rawLines.map((l) => {
      const y = yForPrice(l.price);
      return {
        ...l,
        y: Math.max(priceTop + 2, Math.min(priceTop + priceHeight - 2, y)),
        badgeY: Math.max(priceTop + 8, Math.min(priceTop + priceHeight - 8, y)),
      };
    });

    // Separate rail lines for anti-overlap pass on left/right side badges
    const railLines = lines
      .filter((l) => l.style === 'rail')
      .sort((a, b) => a.badgeY - b.badgeY);
    for (let i = 1; i < railLines.length; i++) {
      const gap = railLines[i - 1].id === 'price' ? 29 : railLines[i].id === 'price' ? 24 : 18;
      if (railLines[i].badgeY - railLines[i - 1].badgeY < gap) {
        railLines[i].badgeY = railLines[i - 1].badgeY + gap;
      }
    }
    const maxBadgeY = priceTop + priceHeight - 14;
    if (railLines.length > 0 && railLines[railLines.length - 1].badgeY > maxBadgeY) {
      const overflow = railLines[railLines.length - 1].badgeY - maxBadgeY;
      for (const item of railLines) {
        item.badgeY = Math.max(priceTop + 10, item.badgeY - overflow);
      }
    }

    const ma30Path = visibleBars
      .map(
        (b, i) =>
          `${i === 0 ? 'M' : 'L'} ${xForIdx(i).toFixed(1)} ${yForPrice(b.ma30).toFixed(1)}`
      )
      .join(' ');

    const priceTicks: number[] = [];
    for (let i = 0; i < 8; i++) {
      priceTicks.push(maxP - ((maxP - minP) * i) / 7);
    }

    return {
      isBelowOp,
      ktrUp2,
      ktrUp1,
      ktrDn1,
      ktrDn2,
      pivot01,
      kcbLevel,
      width,
      height,
      leftPad,
      rightPad,
      plotW,
      priceTop,
      priceHeight,
      ksiTop,
      ksiHeight,
      bullTop,
      bullHeight,
      step,
      yForPrice,
      priceForY,
      xForIdx,
      lines,
      ma30Path,
      priceTicks,
    };
  }, [
    visibleBars,
    report,
    livePrice,
    activeKey,
    compact,
    showKtr,
    showMa30,
    showDiamond,
    showEntrySignals,
    showSubPanes,
    isSellingNow,
    symbol,
    tally,
    entrySignals.readiness.entryLow,
    entrySignals.readiness.entryHigh,
  ]);

  const hoveredBar: FiveRuleChartBar | null =
    hoveredIdx !== null && visibleBars[hoveredIdx]
      ? visibleBars[hoveredIdx]
      : visibleBars[visibleBars.length - 1] ?? null;

  const barChgPct =
    hoveredBar && hoveredBar.open > 0
      ? ((hoveredBar.close - hoveredBar.open) / hoveredBar.open) * 100
      : 0;

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!computed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleY = computed.height / Math.max(rect.height, 1);
    const scaleX = computed.width / Math.max(rect.width, 1);
    const svgY = (e.clientY - rect.top) * scaleY;
    const svgX = (e.clientX - rect.left) * scaleX;

    if (svgY >= computed.priceTop && svgY <= computed.priceTop + computed.priceHeight) {
      setCursorY(svgY);
    } else {
      setCursorY(null);
    }

    const relX = svgX - computed.leftPad;
    if (relX >= 0 && relX <= computed.plotW) {
      const idx = Math.min(
        visibleBars.length - 1,
        Math.max(0, Math.floor(relX / computed.step))
      );
      setHoveredIdx(idx);
    }
  };

  if (!computed || visibleBars.length === 0) {
    return (
      <div className="flex h-[360px] items-center justify-center rounded-lg border border-white/[0.06] bg-[#07090E] text-xs text-slate-500">
        Waiting for sufficient live candles from the API to render the 5-Rule chart.
      </div>
    );
  }

  const labelStep = Math.max(1, Math.round(visibleBars.length / (compact ? 4 : 6)));

  return (
    <div className="rounded-lg border border-white/[0.09] bg-[#0A0D18] overflow-hidden">
      {/* Compact Toolbar: Bars Zoom + Layer Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0D111C] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mr-1">
            Bars
          </span>
          {ZOOM_OPTIONS.map((win) => {
            const disabled = report.bars.length < win && win !== ZOOM_OPTIONS[0];
            const active = barWindow === win;
            return (
              <button
                key={win}
                type="button"
                disabled={disabled}
                onClick={() => setBarWindow(win)}
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-400 text-neutral-950'
                    : disabled
                    ? 'text-slate-700 cursor-not-allowed'
                    : 'bg-white/[0.04] text-slate-400 hover:text-white'
                }`}
              >
                {win}
              </button>
            );
          })}
          <span className="ml-2 font-mono text-[10px] text-amber-300 tabular-nums">
            Next candle {countdownText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          {[
            { label: 'Entry', active: showEntrySignals, toggle: () => setShowEntrySignals((v) => !v), cls: 'text-emerald-200 border-emerald-400/45 bg-emerald-500/15' },
            { label: 'Prep', active: showPrepStrip, toggle: () => setShowPrepStrip((v) => !v), cls: 'text-amber-200 border-amber-400/45 bg-amber-500/15' },
            { label: 'KTR±', active: showKtr, toggle: () => setShowKtr((v) => !v), cls: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10' },
            { label: '30MA', active: showMa30, toggle: () => setShowMa30((v) => !v), cls: 'text-green-300 border-green-500/35 bg-green-500/10' },
            { label: 'KCB/Pivot', active: showDiamond, toggle: () => setShowDiamond((v) => !v), cls: 'text-sky-300 border-sky-500/35 bg-sky-500/10' },
            { label: 'Blocked Fakes', active: showRejected, toggle: () => setShowRejected((v) => !v), cls: 'text-rose-300 border-rose-500/35 bg-rose-500/10' },
            { label: 'Flow/Osc', active: showSubPanes, toggle: () => setShowSubPanes((v) => !v), cls: 'text-amber-300 border-amber-500/35 bg-amber-500/10' },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.toggle}
              className={`rounded border px-2 py-0.5 font-semibold transition-colors cursor-pointer ${
                btn.active
                  ? btn.cls
                  : 'border-white/[0.08] bg-white/[0.02] text-slate-500 hover:text-slate-300'
              }`}
            >
              {btn.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setAlertSoundOn((v) => !v)}
            title={lang === 'km' ? 'បើក/បិទ សំឡេងរំលឹកពេលត្រៀម Entry' : 'Toggle subtle chime on new Prep/Entry signal'}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold transition-colors cursor-pointer ${
              alertSoundOn
                ? 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200'
                : 'border-white/[0.08] bg-white/[0.02] text-slate-500 hover:text-slate-300'
            }`}
          >
            {alertSoundOn ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {/* Exact OHLC Telemetry Line matching screenshot style */}
      {hoveredBar && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-white/[0.06] bg-[#080B14] px-3.5 py-1.5 font-mono text-[10.5px] sm:text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="text-slate-300">
              {formatDateTimeShort(hoveredBar.time)}
            </span>
            <span className="font-semibold text-slate-200">
              JZS candle{' '}
              <span
                className={
                  hoveredBar.candleColor === 'YELLOW'
                    ? 'text-yellow-300'
                    : hoveredBar.candleColor === 'RED'
                    ? 'text-rose-400'
                    : 'text-slate-400'
                }
              >
                {hoveredBar.candleColor}
              </span>
            </span>
            <span className="text-slate-400">
              O <span className="text-rose-300">{fmtShort(hoveredBar.open, symbol)}</span>
            </span>
            <span className="text-slate-400">
              H <span className="text-rose-300">{fmtShort(hoveredBar.high, symbol)}</span>
            </span>
            <span className="text-slate-400">
              L <span className="text-rose-300">{fmtShort(hoveredBar.low, symbol)}</span>
            </span>
            <span className="text-slate-400">
              C <span className="text-white font-semibold">{fmtShort(hoveredBar.close, symbol)}</span>
            </span>
            <span className={barChgPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              Chg {barChgPct >= 0 ? '+' : ''}
              {barChgPct.toFixed(2)}%
            </span>
            <span className="text-slate-600">|</span>
            <span className="font-semibold">
              <span className="text-emerald-400">{tally.buyCount} BUY</span>
              <span className="text-slate-600 mx-1">·</span>
              <span className="text-rose-400">{tally.sellCount} SELL</span>
              <span className="text-slate-600 mx-1">·</span>
              <span className="text-slate-400">{tally.waitCount} WAIT</span>
              <span className="text-slate-500 ml-1">({tally.total})</span>
            </span>
          </div>
          <span className="text-slate-400 text-[10px]">
            {(() => {
              const barMarker = markerByTime.get(hoveredBar.time);
              if (barMarker && showEntrySignals) {
                const mCls =
                  barMarker.type === 'ENTRY_BUY'
                    ? 'text-emerald-300 font-semibold'
                    : barMarker.type === 'ENTRY_SELL'
                    ? 'text-rose-300 font-semibold'
                    : barMarker.type === 'TP_BUY' || barMarker.type === 'TP_SELL'
                    ? 'text-cyan-300 font-semibold'
                    : 'text-amber-300 font-semibold';
                return (
                  <span className={mCls}>
                    {lang === 'km' ? barMarker.reasonKm : barMarker.reason}
                  </span>
                );
              }
              if (hoveredBar.diamondReason) {
                return (
                  <span
                    className={
                      hoveredBar.diamondMarker
                        ? 'text-cyan-300 font-semibold'
                        : 'text-rose-300/90'
                    }
                  >
                    ◆ {hoveredBar.diamondReason}
                  </span>
                );
              }
              return (
                <>
                  {hoveredBar.bullMaCount}/10 MAs · {flowTitle}{' '}
                  {hoveredBar.ksiValue >= 0 ? '+' : ''}
                  {hoveredBar.ksiValue.toFixed(0)}
                </>
              );
            })()}
          </span>
        </div>
      )}

      {/* Live Trade Readiness Strip (Get Ready / Prep Radar right above chart) */}
      {showPrepStrip && (() => {
        const rd = entrySignals.readiness;
        const stageCls =
          rd.stage === 'TRIGGERED_BUY'
            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45'
            : rd.stage === 'TRIGGERED_SELL'
            ? 'bg-rose-500/20 text-rose-300 border-rose-400/45'
            : rd.stage === 'READY_BUY'
            ? 'bg-amber-500/15 text-emerald-300 border-amber-400/40'
            : rd.stage === 'READY_SELL'
            ? 'bg-amber-500/15 text-rose-300 border-amber-400/40'
            : rd.stage === 'NO_TRADE'
            ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
            : 'bg-white/[0.04] text-slate-300 border-white/[0.1]';
        return (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0B0F19] px-3.5 py-1.5 text-[10.5px] font-mono tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-sans font-bold tracking-wide text-[10px] ${stageCls}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${
                  rd.stage === 'TRIGGERED_BUY'
                    ? 'bg-emerald-400 animate-pulse'
                    : rd.stage === 'TRIGGERED_SELL'
                    ? 'bg-rose-400 animate-pulse'
                    : rd.stage === 'READY_BUY' || rd.stage === 'READY_SELL'
                    ? 'bg-amber-400'
                    : rd.stage === 'NO_TRADE'
                    ? 'bg-rose-500'
                    : 'bg-slate-400'
                }`} />
                {lang === 'km' ? rd.stageLabelKm : rd.stageLabel}
              </span>
              <span className="text-slate-300 font-semibold">
                {rd.scorePct}%
              </span>
              <div className="flex items-center gap-1" title="5-Point Entry Checklist">
                {rd.checklist.map((item) => (
                  <span
                    key={item.id}
                    title={`${lang === 'km' ? item.labelKm : item.label}: ${item.value}`}
                    className={`h-2 w-2 rounded-sm ${
                      item.status === 'PASS'
                        ? 'bg-emerald-400'
                        : item.status === 'PREP'
                        ? 'bg-amber-400'
                        : 'bg-slate-700'
                    }`}
                  />
                ))}
              </div>
              <span className="text-slate-500 hidden sm:inline">
                ({rd.passCount}/5)
              </span>
            </div>
            <div className="text-slate-200 font-sans text-[10.5px] truncate max-w-full">
              {lang === 'km' ? rd.nextTriggerKm : rd.nextTrigger}
            </div>
          </div>
        );
      })()}

      {/* Multi-Pane Real-Price SVG Trading Chart */}
      <div className="p-1 sm:p-2 bg-[#0A0D18]">
        <svg
          viewBox={`0 0 ${computed.width} ${computed.height}`}
          className="w-full h-auto block select-none cursor-crosshair"
          onMouseMove={handleSvgMouseMove}
          onMouseLeave={() => {
            setHoveredIdx(null);
            setCursorY(null);
          }}
        >
          {/* Right Price Axis Divider Line */}
          <line
            x1={computed.width - computed.rightPad}
            x2={computed.width - computed.rightPad}
            y1={0}
            y2={computed.height - 22}
            stroke="rgba(148,163,184,0.22)"
            strokeWidth={1}
          />

          {/* Horizontal Price Grid & Clean Axis Labels */}
          {computed.priceTicks.map((tick, idx) => {
            const y = computed.yForPrice(tick);
            return (
              <g key={`pg-${idx}`}>
                <line
                  x1={computed.leftPad}
                  x2={computed.width - computed.rightPad}
                  y1={y}
                  y2={y}
                  stroke="rgba(148,163,184,0.08)"
                  strokeWidth={1}
                />
                <text
                  x={computed.width - computed.rightPad + 8}
                  y={y + 3.5}
                  fill="#cbd5e1"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmtShort(tick, symbol)}
                </text>
              </g>
            );
          })}

          {/* Subtle Vertical Grid */}
          {visibleBars.map((b, i) => {
            if (i % labelStep !== 0) return null;
            const x = computed.xForIdx(i);
            return (
              <line
                key={`vg-${b.time}`}
                x1={x}
                x2={x}
                y1={computed.priceTop}
                y2={computed.height - 22}
                stroke="rgba(148,163,184,0.05)"
                strokeWidth={1}
              />
            );
          })}

          {/* Subtle JayZee branding watermark inside chart */}
          <text
            x={computed.leftPad + computed.plotW * 0.5}
            y={computed.priceTop + 42}
            textAnchor="middle"
            fill="rgba(251,191,36,0.16)"
            fontSize={compact ? '16' : '20'}
            fontWeight="800"
            fontFamily="Plus Jakarta Sans, sans-serif"
            letterSpacing="4"
          >
            JAYZEE SIGNAL AI
          </text>
          <text
            x={computed.leftPad + computed.plotW * 0.5}
            y={computed.priceTop + computed.priceHeight * 0.52}
            textAnchor="middle"
            fill="rgba(251,191,36,0.045)"
            fontSize={compact ? '34' : '48'}
            fontWeight="800"
            fontFamily="Plus Jakarta Sans, sans-serif"
            letterSpacing="8"
          >
            JAYZEE
          </text>

          {/* Clear Confident Zones: Immutable LOCKED Blueprint OR Structural DEMAND / SUPPLY Watch Zones */}
          {report.zoneLock?.activeZone ? (() => {
            const z = report.zoneLock.activeZone;
            const yTop = Math.max(computed.priceTop, computed.yForPrice(z.zoneHigh));
            const yBot = Math.min(computed.priceTop + computed.priceHeight, computed.yForPrice(z.zoneLow));
            const yTp1 = Math.max(computed.priceTop, Math.min(computed.priceTop + computed.priceHeight, computed.yForPrice(z.tp1)));
            const ySl = Math.max(computed.priceTop, Math.min(computed.priceTop + computed.priceHeight, computed.yForPrice(z.invalidation)));
            const isLong = z.bias === 'LONG';
            const fill = isLong ? 'rgba(16,185,129,0.14)' : 'rgba(244,63,94,0.14)';
            const edge = isLong ? 'rgba(52,211,153,0.85)' : 'rgba(251,113,133,0.85)';
            const bandH = Math.max(4, yBot - yTop);
            const profitY = Math.min(isLong ? yTp1 : yBot, isLong ? yTop : yTp1);
            const profitH = Math.max(0, Math.abs((isLong ? yTop : yBot) - yTp1));
            const riskY = Math.min(isLong ? yBot : ySl, isLong ? ySl : yTop);
            const riskH = Math.max(0, Math.abs((isLong ? yBot : yTop) - ySl));
            const grade = report.zoneLock.grade ?? 'A';
            const conv = report.zoneLock.convictionPct ?? z.confidenceAtLock;
            return (
              <g>
                {/* Reward (TP1) shaded zone on right 55% of chart */}
                {profitH > 2 && (
                  <rect
                    x={computed.leftPad + computed.plotW * 0.42}
                    y={profitY}
                    width={computed.plotW * 0.58}
                    height={profitH}
                    fill="rgba(16,185,129,0.065)"
                  />
                )}
                {/* Risk (SL) shaded zone on right 55% of chart */}
                {riskH > 2 && (
                  <rect
                    x={computed.leftPad + computed.plotW * 0.42}
                    y={riskY}
                    width={computed.plotW * 0.58}
                    height={riskH}
                    fill="rgba(244,63,94,0.065)"
                  />
                )}
                {/* Core LOCKED Zone Band */}
                <rect
                  x={computed.leftPad}
                  y={yTop}
                  width={computed.plotW}
                  height={bandH}
                  fill={fill}
                />
                <line x1={computed.leftPad} x2={computed.width - computed.rightPad} y1={yTop} y2={yTop} stroke={edge} strokeWidth={1.6} />
                <line x1={computed.leftPad} x2={computed.width - computed.rightPad} y1={yBot} y2={yBot} stroke={edge} strokeWidth={1.6} />
                {/* TP1 Line & Tag */}
                <line
                  x1={computed.leftPad + computed.plotW * 0.42}
                  x2={computed.width - computed.rightPad}
                  y1={yTp1}
                  y2={yTp1}
                  stroke="#34d399"
                  strokeWidth={1.15}
                  strokeDasharray="4 3"
                />
                <text
                  x={computed.width - computed.rightPad - 6}
                  y={Math.max(computed.priceTop + 10, yTp1 - 4)}
                  textAnchor="end"
                  fill="#6ee7b7"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {`TP1 ${fmtShort(z.tp1, symbol)}${report.zoneLock.tp1Hit ? ' ✓' : ''}`}
                </text>
                {/* SL / Breakout Invalidation Line & Tag */}
                <line
                  x1={computed.leftPad + computed.plotW * 0.42}
                  x2={computed.width - computed.rightPad}
                  y1={ySl}
                  y2={ySl}
                  stroke="#fb7185"
                  strokeWidth={1.15}
                  strokeDasharray="4 3"
                />
                <text
                  x={computed.width - computed.rightPad - 6}
                  y={Math.min(computed.priceTop + computed.priceHeight - 4, ySl + 11)}
                  textAnchor="end"
                  fill="#fda4af"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {`SL / BREAK ${fmtShort(z.invalidation, symbol)}`}
                </text>
                {/* Clear Corner Badge on Locked Band (dynamic width avoids clipping 5-digit BTC ranges) */}
                {(() => {
                  const badgeText = `LOCKED ${z.bias} [${grade} ${conv}%] · ${fmtShort(z.zoneLow, symbol)}–${fmtShort(z.zoneHigh, symbol)}`;
                  const badgeW = Math.max(compact ? 198 : 254, badgeText.length * 5.8 + 16);
                  return (
                    <>
                      <rect
                        x={computed.leftPad + 6}
                        y={Math.max(computed.priceTop + 3, yTop + 3)}
                        width={badgeW}
                        height={16}
                        rx={3}
                        fill="rgba(8,10,15,0.9)"
                        stroke={edge}
                        strokeWidth={0.9}
                      />
                      <text
                        x={computed.leftPad + 12}
                        y={Math.max(computed.priceTop + 14, yTop + 14)}
                        fill={isLong ? '#6ee7b7' : '#fda4af'}
                        fontSize="9.2"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {badgeText}
                      </text>
                    </>
                  );
                })()}
              </g>
            );
          })() : (
            report.zoneLock?.demandZone &&
            report.zoneLock?.supplyZone && (() => {
              const dz = report.zoneLock.demandZone;
              const sz = report.zoneLock.supplyZone;
              const dTop = Math.max(computed.priceTop, computed.yForPrice(dz.high));
              const dBot = Math.min(computed.priceTop + computed.priceHeight, computed.yForPrice(dz.low));
              const sTop = Math.max(computed.priceTop, computed.yForPrice(sz.high));
              const sBot = Math.min(computed.priceTop + computed.priceHeight, computed.yForPrice(sz.low));
              return (
                <g>
                  {/* Structural Supply / Sell Watch Zone */}
                  <rect
                    x={computed.leftPad}
                    y={sTop}
                    width={computed.plotW}
                    height={Math.max(3, sBot - sTop)}
                    fill="rgba(244,63,94,0.085)"
                  />
                  <line x1={computed.leftPad} x2={computed.width - computed.rightPad} y1={sTop} y2={sTop} stroke="rgba(251,113,133,0.48)" strokeWidth={1} strokeDasharray="5 4" />
                  <line x1={computed.leftPad} x2={computed.width - computed.rightPad} y1={sBot} y2={sBot} stroke="rgba(251,113,133,0.48)" strokeWidth={1} strokeDasharray="5 4" />
                  <text
                    x={computed.leftPad + 8}
                    y={Math.max(computed.priceTop + 11, sTop + 11)}
                    fill="#fda4af"
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                    opacity={0.9}
                  >
                    {`SUPPLY · ${sz.source} (${fmtShort(sz.low, symbol)}–${fmtShort(sz.high, symbol)})`}
                  </text>

                  {/* Structural Demand / Buy Watch Zone */}
                  <rect
                    x={computed.leftPad}
                    y={dTop}
                    width={computed.plotW}
                    height={Math.max(3, dBot - dTop)}
                    fill="rgba(16,185,129,0.085)"
                  />
                  <line x1={computed.leftPad} x2={computed.width - computed.rightPad} y1={dTop} y2={dTop} stroke="rgba(52,211,153,0.48)" strokeWidth={1} strokeDasharray="5 4" />
                  <line x1={computed.leftPad} x2={computed.width - computed.rightPad} y1={dBot} y2={dBot} stroke="rgba(52,211,153,0.48)" strokeWidth={1} strokeDasharray="5 4" />
                  <text
                    x={computed.leftPad + 8}
                    y={Math.min(computed.priceTop + computed.priceHeight - 4, dBot - 4)}
                    fill="#6ee7b7"
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                    opacity={0.9}
                  >
                    {`DEMAND · ${dz.source} (${fmtShort(dz.low, symbol)}–${fmtShort(dz.high, symbol)})`}
                  </text>
                </g>
              );
            })()
          )}

          {/* Horizontal KTR± / Pivot 01 / Price Line / OP / MLP / KCB lines */}
          {computed.lines.map((lvl) => {
            if (lvl.style === 'inline-center') {
              const labelW = Math.max(88, lvl.label.length * 6.9 + 14);
              const centerX = computed.leftPad + computed.plotW * 0.54;
              return (
                <g key={lvl.id} opacity={lvl.emphasis ? 0.96 : 0.72}>
                  <line
                    x1={computed.leftPad}
                    x2={computed.width - computed.rightPad}
                    y1={lvl.y}
                    y2={lvl.y}
                    stroke={lvl.color}
                    strokeWidth={lvl.strokeWidth}
                    strokeDasharray={lvl.dashed}
                  />
                  <rect
                    x={centerX - labelW / 2}
                    y={lvl.y - 8}
                    width={labelW}
                    height={16}
                    rx={2}
                    fill="#0A0D18"
                  />
                  <text
                    x={centerX}
                    y={lvl.y + 3.5}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {lvl.label}
                  </text>
                </g>
              );
            }

            if (lvl.style === 'inline-right') {
              const labelW = Math.max(96, lvl.label.length * 6.8 + 14);
              const boxX = computed.width - computed.rightPad - labelW - 10;
              return (
                <g key={lvl.id} opacity={lvl.emphasis ? 0.96 : 0.75}>
                  <line
                    x1={computed.leftPad}
                    x2={computed.width - computed.rightPad}
                    y1={lvl.y}
                    y2={lvl.y}
                    stroke={lvl.color}
                    strokeWidth={lvl.strokeWidth}
                    strokeDasharray={lvl.dashed}
                  />
                  <rect
                    x={boxX}
                    y={lvl.y - 8}
                    width={labelW}
                    height={16}
                    rx={2}
                    fill="#0A0D18"
                  />
                  <text
                    x={boxX + labelW / 2}
                    y={lvl.y + 3.5}
                    textAnchor="middle"
                    fill="#fde68a"
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {lvl.label}
                  </text>
                </g>
              );
            }

            if (lvl.style === 'kcb') {
              const labelW = Math.max(92, lvl.label.length * 6.8 + 12);
              const boxX = computed.width - computed.rightPad - labelW - 8;
              return (
                <g key={lvl.id} opacity={lvl.emphasis ? 0.95 : 0.75}>
                  <line
                    x1={computed.leftPad}
                    x2={computed.width - computed.rightPad}
                    y1={lvl.y}
                    y2={lvl.y}
                    stroke={lvl.color}
                    strokeWidth={lvl.strokeWidth}
                    strokeDasharray={lvl.dashed}
                  />
                  <rect
                    x={boxX}
                    y={lvl.y - 16}
                    width={labelW}
                    height={14}
                    rx={2}
                    fill="#0A0D18"
                    opacity={0.9}
                  />
                  <text
                    x={boxX + labelW - 4}
                    y={lvl.y - 5}
                    textAnchor="end"
                    fill="#e0f2fe"
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {lvl.label}
                  </text>
                </g>
              );
            }

            // Default rail lines (KTR+2, KTR+1, Pivot 01, Price Line, KTR-1, KTR-2)
            return (
              <g key={lvl.id} opacity={lvl.emphasis ? 0.96 : 0.75}>
                <line
                  x1={computed.leftPad}
                  x2={computed.width - computed.rightPad}
                  y1={lvl.y}
                  y2={lvl.y}
                  stroke={lvl.color}
                  strokeWidth={lvl.strokeWidth}
                  strokeDasharray={lvl.dashed}
                />
                {/* Left tag */}
                <rect
                  x={4}
                  y={lvl.badgeY - 8}
                  width={60}
                  height={16}
                  rx={2}
                  fill={lvl.badgeBg}
                />
                <text
                  x={34}
                  y={lvl.badgeY + 3.5}
                  textAnchor="middle"
                  fill={lvl.badgeText}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {lvl.label}
                </text>
                {/* Right price badge (+ live signal count tag attached to live price) */}
                <rect
                  x={computed.width - computed.rightPad + 2}
                  y={lvl.badgeY - 8}
                  width={82}
                  height={lvl.id === 'price' ? 27 : 16}
                  rx={2}
                  fill={lvl.badgeBg}
                />
                <text
                  x={computed.width - computed.rightPad + 43}
                  y={lvl.badgeY + 3.5}
                  textAnchor="middle"
                  fill={lvl.badgeText}
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmtShort(lvl.price, symbol)}
                </text>
                {lvl.id === 'price' && (
                  <text
                    x={computed.width - computed.rightPad + 43}
                    y={lvl.badgeY + 14.5}
                    textAnchor="middle"
                    fill="#090b0e"
                    fontSize="8.2"
                    fontWeight="800"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {`${tally.buyCount}B ${tally.sellCount}S ${tally.waitCount}W`}
                  </text>
                )}
              </g>
            );
          })}

          {/* Curved green 30MA line */}
          {showMa30 && (
            <path
              d={computed.ma30Path}
              fill="none"
              stroke="#22c55e"
              strokeWidth={activeKey === 'ccry' ? 2.1 : 1.35}
              opacity={activeKey === 'ccry' ? 0.95 : 0.65}
            />
          )}

          {/* Yellow / Red Momentum Candlesticks + Cyan / Peach Diamond Swing Markers */}
          {visibleBars.map((b, i) => {
            const x = computed.xForIdx(i);
            const bodyW = Math.max(2.6, Math.min(10.5, computed.step * 0.64));
            const yH = computed.yForPrice(b.high);
            const yL = computed.yForPrice(b.low);
            const yO = computed.yForPrice(b.open);
            const yC = computed.yForPrice(b.close);
            const top = Math.min(yO, yC);
            const bodyH = Math.max(2, Math.abs(yC - yO));
            const color =
              b.candleColor === 'YELLOW'
                ? '#facc15'
                : b.candleColor === 'RED'
                ? '#ef4444'
                : '#94a3b8';

            return (
              <g key={b.time}>
                <line x1={x} x2={x} y1={yH} y2={yL} stroke={color} strokeWidth={1.3} />
                <rect
                  x={x - bodyW / 2}
                  y={top}
                  width={bodyW}
                  height={bodyH}
                  rx={0.5}
                  fill={color}
                  opacity={activeKey === 'ccry' || hoveredIdx === i ? 1 : 0.94}
                />
                {showDiamond && b.diamondMarker && (
                  <polygon
                    points={
                      b.diamondMarker === 'BULL'
                        ? `${x},${yL + 4} ${x + 4.4},${yL + 8.4} ${x},${yL + 12.8} ${x - 4.4},${yL + 8.4}`
                        : `${x},${yH - 12.8} ${x + 4.4},${yH - 8.4} ${x},${yH - 4} ${x - 4.4},${yH - 8.4}`
                    }
                    fill={b.diamondMarker === 'BULL' ? '#67e8f9' : '#fdba74'}
                    stroke="#090b0e"
                    strokeWidth={0.9}
                    opacity={activeKey === 'diamond' ? 1 : 0.94}
                  />
                )}
                {showRejected && b.diamondRejected && (
                  <g opacity={0.62}>
                    <line
                      x1={x - 2.6}
                      x2={x + 2.6}
                      y1={(b.diamondRejected === 'BULL' ? yL + 8 : yH - 8) - 2.6}
                      y2={(b.diamondRejected === 'BULL' ? yL + 8 : yH - 8) + 2.6}
                      stroke="#fb7185"
                      strokeWidth={1.1}
                    />
                    <line
                      x1={x - 2.6}
                      x2={x + 2.6}
                      y1={(b.diamondRejected === 'BULL' ? yL + 8 : yH - 8) + 2.6}
                      y2={(b.diamondRejected === 'BULL' ? yL + 8 : yH - 8) - 2.6}
                      stroke="#fb7185"
                      strokeWidth={1.1}
                    />
                  </g>
                )}
                {showEntrySignals && (() => {
                  const em = markerByTime.get(b.time);
                  if (!em) return null;
                  const diamondOffset = showDiamond && b.diamondMarker ? 11 : 0;
                  if (em.type === 'ENTRY_BUY') {
                    const topY = Math.min(computed.priceTop + computed.priceHeight - 20, yL + 6 + diamondOffset);
                    return (
                      <g>
                        <polygon
                          points={`${x},${topY} ${x + 4.8},${topY + 6.5} ${x - 4.8},${topY + 6.5}`}
                          fill="#10b981"
                          stroke="#052e16"
                          strokeWidth={0.8}
                        />
                        <rect x={x - 13} y={topY + 7.5} width={26} height={11.5} rx={2} fill="#059669" />
                        <text x={x} y={topY + 16} textAnchor="middle" fill="#ecfdf5" fontSize="7.4" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                          BUY
                        </text>
                      </g>
                    );
                  }
                  if (em.type === 'ENTRY_SELL') {
                    const botY = Math.max(computed.priceTop + 20, yH - 6 - diamondOffset);
                    return (
                      <g>
                        <polygon
                          points={`${x},${botY} ${x + 4.8},${botY - 6.5} ${x - 4.8},${botY - 6.5}`}
                          fill="#f43f5e"
                          stroke="#4c0519"
                          strokeWidth={0.8}
                        />
                        <rect x={x - 14.5} y={botY - 19} width={29} height={11.5} rx={2} fill="#e11d48" />
                        <text x={x} y={botY - 10.6} textAnchor="middle" fill="#fff1f2" fontSize="7.4" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                          SELL
                        </text>
                      </g>
                    );
                  }
                  if (em.type === 'READY_BUY') {
                    const py = Math.min(computed.priceTop + computed.priceHeight - 13, yL + 10 + diamondOffset);
                    return (
                      <g opacity={0.9}>
                        <circle cx={x} cy={py} r={3.2} fill="#f59e0b" stroke="#090b0e" strokeWidth={0.8} />
                        <text x={x} y={py + 9.5} textAnchor="middle" fill="#fcd34d" fontSize="6.6" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                          PREP
                        </text>
                      </g>
                    );
                  }
                  if (em.type === 'READY_SELL') {
                    const py = Math.max(computed.priceTop + 13, yH - 10 - diamondOffset);
                    return (
                      <g opacity={0.9}>
                        <circle cx={x} cy={py} r={3.2} fill="#f59e0b" stroke="#090b0e" strokeWidth={0.8} />
                        <text x={x} y={py - 5.5} textAnchor="middle" fill="#fcd34d" fontSize="6.6" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                          PREP
                        </text>
                      </g>
                    );
                  }
                  if (em.type === 'TP_BUY' || em.type === 'TP_SELL') {
                    const py = em.type === 'TP_SELL'
                      ? Math.min(computed.priceTop + computed.priceHeight - 6, yL + 18 + diamondOffset)
                      : Math.max(computed.priceTop + 10, yH - 16 - diamondOffset);
                    return (
                      <g opacity={0.88}>
                        <text x={x} y={py} textAnchor="middle" fill="#67e8f9" fontSize="6.8" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                          TP
                        </text>
                      </g>
                    );
                  }
                  return null;
                })()}
              </g>
            );
          })}

          {/* Un-locked Suggested Entry Zone Guide (only when Entry ON & Zone Lock isn't already showing a locked band) */}
          {showEntrySignals &&
            !report.zoneLock?.activeZone &&
            entrySignals.readiness.entryLow !== null &&
            entrySignals.readiness.entryHigh !== null &&
            (entrySignals.readiness.stage === 'READY_BUY' ||
              entrySignals.readiness.stage === 'READY_SELL' ||
              entrySignals.readiness.stage === 'TRIGGERED_BUY' ||
              entrySignals.readiness.stage === 'TRIGGERED_SELL') && (() => {
              const isBuyEntry = entrySignals.readiness.direction === 'BUY';
              const y1 = computed.yForPrice(entrySignals.readiness.entryHigh);
              const y2 = computed.yForPrice(entrySignals.readiness.entryLow);
              const top = Math.max(computed.priceTop, Math.min(y1, y2));
              const h = Math.max(5, Math.min(computed.priceTop + computed.priceHeight, Math.max(y1, y2)) - top);
              const stroke = isBuyEntry ? '#10b981' : '#f43f5e';
              return (
                <g pointerEvents="none">
                  <rect
                    x={computed.leftPad + computed.plotW * 0.52}
                    y={top}
                    width={computed.plotW * 0.48}
                    height={h}
                    fill={isBuyEntry ? 'rgba(16,185,129,0.10)' : 'rgba(244,63,94,0.10)'}
                    stroke={stroke}
                    strokeWidth={0.9}
                    strokeDasharray="4 3"
                  />
                  <text
                    x={computed.width - computed.rightPad - 6}
                    y={Math.max(computed.priceTop + 10, top - 3)}
                    textAnchor="end"
                    fill={isBuyEntry ? '#6ee7b7' : '#fda4af'}
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {`ENTRY ${isBuyEntry ? 'BUY' : 'SELL'} ${fmtShort(entrySignals.readiness.entryLow, symbol)}–${fmtShort(entrySignals.readiness.entryHigh, symbol)}`}
                  </text>
                </g>
              );
            })()}

          {/* Bottom-left live Next Candle Countdown inside price pane */}
          <text
            x={computed.leftPad + 6}
            y={computed.priceTop + computed.priceHeight - 10}
            fill="#e2e8f0"
            fontSize={compact ? '10.5' : '11.5'}
            fontWeight="500"
            fontFamily="JetBrains Mono, monospace"
          >
            Next candle {countdownText}
          </text>

          {/* Crisp Vertical Dotted Crosshair + Horizontal Dotted Crosshair */}
          {hoveredIdx !== null && (
            <line
              x1={computed.xForIdx(hoveredIdx)}
              x2={computed.xForIdx(hoveredIdx)}
              y1={computed.priceTop}
              y2={computed.height - 22}
              stroke="rgba(226,232,240,0.45)"
              strokeWidth={1}
              strokeDasharray="3 3"
              pointerEvents="none"
            />
          )}
          {cursorY !== null && (
            <g pointerEvents="none">
              <line
                x1={computed.leftPad}
                x2={computed.width - computed.rightPad}
                y1={cursorY}
                y2={cursorY}
                stroke="rgba(226,232,240,0.38)"
                strokeWidth={0.9}
                strokeDasharray="3 3"
              />
              <rect
                x={computed.width - computed.rightPad + 2}
                y={cursorY - 8}
                width={82}
                height={16}
                rx={2}
                fill="#1e293b"
                stroke="#94a3b8"
                strokeWidth={0.7}
              />
              <text
                x={computed.width - computed.rightPad + 43}
                y={cursorY + 3.5}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="9.2"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {fmtShort(computed.priceForY(cursorY), symbol)}
              </text>
            </g>
          )}

          {/* Sub-Pane 2: Dynamic BOYS SELLING / BOYS BUYING Flow Histogram */}
          {showSubPanes && (
            <>
              <line
                x1={0}
                x2={computed.width - computed.rightPad}
                y1={computed.ksiTop - 6}
                y2={computed.ksiTop - 6}
                stroke="rgba(148,163,184,0.22)"
                strokeWidth={1}
              />
              <text
                x={10}
                y={computed.ksiTop + 10}
                fill={isSellingNow ? '#facc15' : '#4ade80'}
                fontSize="10.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {flowTitle}
              </text>
              {[4, 2, 0].map((val) => {
                const y =
                  computed.ksiTop +
                  computed.ksiHeight -
                  (val / 4) * (computed.ksiHeight - 16);
                return (
                  <g key={`ks-${val}`}>
                    <line
                      x1={computed.leftPad}
                      x2={computed.width - computed.rightPad}
                      y1={y}
                      y2={y}
                      stroke="rgba(148,163,184,0.08)"
                      strokeWidth={1}
                    />
                    <text
                      x={computed.width - computed.rightPad + 8}
                      y={y + 3.5}
                      fill="#cbd5e1"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {val.toFixed(2)}
                    </text>
                  </g>
                );
              })}
              {visibleBars.map((b, i) => {
                const x = computed.xForIdx(i);
                const barW = Math.max(2.2, Math.min(11, computed.step * 0.78));
                const h = (b.ksiMagnitude / 4) * (computed.ksiHeight - 16);
                const y = computed.ksiTop + computed.ksiHeight - h;
                return (
                  <rect
                    key={`ksi-${b.time}`}
                    x={x - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(2, h)}
                    fill={b.ksiBias === 'GREEN' ? '#16a34a' : '#dc2626'}
                    opacity={activeKey === 'ksi' || hoveredIdx === i ? 1 : 0.92}
                  />
                );
              })}

              {/* Sub-Pane 3: Dynamic BEARISHNESS / BULLISHNESS Oscillator */}
              <line
                x1={0}
                x2={computed.width - computed.rightPad}
                y1={computed.bullTop - 4}
                y2={computed.bullTop - 4}
                stroke="rgba(148,163,184,0.22)"
                strokeWidth={1}
              />
              <text
                x={10}
                y={computed.bullTop + 12}
                fill={isSellingNow ? '#facc15' : '#60a5fa'}
                fontSize="10.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {strengthTitle}
              </text>
              {[-200, -400].map((val) => {
                const ratio = (Math.abs(val) - 100) / 300;
                const y = computed.bullTop + 18 + ratio * (computed.bullHeight - 26);
                return (
                  <g key={`bs-${val}`}>
                    <line
                      x1={computed.leftPad}
                      x2={computed.width - computed.rightPad}
                      y1={y}
                      y2={y}
                      stroke="rgba(148,163,184,0.08)"
                      strokeWidth={1}
                    />
                    <text
                      x={computed.width - computed.rightPad + 8}
                      y={y + 3.5}
                      fill="#cbd5e1"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {val.toFixed(2)}
                    </text>
                  </g>
                );
              })}
              {visibleBars.map((b, i) => {
                const x = computed.xForIdx(i);
                const barW = Math.max(2.2, Math.min(11, computed.step * 0.78));
                const h = (Math.abs(b.bullishness) / 100) * (computed.bullHeight - 18);
                const topY = computed.bullTop + 10;
                return (
                  <g key={`bull-${b.time}`}>
                    <rect
                      x={x - barW / 2}
                      y={topY}
                      width={barW}
                      height={Math.max(4, h)}
                      fill="#3b82f6"
                      opacity={activeKey === 'ksi' || hoveredIdx === i ? 1 : 0.9}
                    />
                    {b.bullishnessColor !== 'BLUE' && (
                      <rect
                        x={x - barW / 2}
                        y={topY + Math.max(4, h) - 6}
                        width={barW}
                        height={6}
                        fill={b.bullishnessColor === 'LIME' ? '#a3e635' : '#f97316'}
                      />
                    )}
                  </g>
                );
              })}
            </>
          )}

          {/* Bottom Date + Time Axis Labels */}
          {visibleBars.map((b, i) => {
            if (i % labelStep !== 0 && i !== visibleBars.length - 1) return null;
            return (
              <text
                key={`t-${b.time}`}
                x={computed.xForIdx(i)}
                y={computed.height - 6}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatAxisTime(b.time, timeframe)}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
