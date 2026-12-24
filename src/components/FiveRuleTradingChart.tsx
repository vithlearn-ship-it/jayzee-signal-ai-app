import { useId, useMemo, useState } from 'react';
import type {
  FiveRuleChartBar,
  FiveRuleSystemReport,
  SymbolPair,
  TickerSnapshot,
} from '../lib/types.ts';

function fmt(val: number, symbol: SymbolPair): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

export type ActiveRuleKey = 'op' | 'ccry' | 'mlp' | 'ksi' | 'diamond';

interface LevelLine {
  id: string;
  label: string;
  price: number;
  color: string;
  badgeBg: string;
  badgeText: string;
  dashed: boolean;
  strokeWidth: number;
  emphasis: boolean;
  y: number;
  badgeY: number;
}

const ZOOM_OPTIONS = [36, 60, 90] as const;

export function FiveRuleTradingChart({
  report,
  symbol,
  liveTicker,
  activeKey,
  compact = false,
}: {
  report: FiveRuleSystemReport;
  symbol: SymbolPair;
  liveTicker?: TickerSnapshot | null;
  activeKey: ActiveRuleKey;
  compact?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [barWindow, setBarWindow] = useState<number>(compact ? 36 : 60);
  const [showKtr, setShowKtr] = useState(true);
  const [showMa30, setShowMa30] = useState(true);
  const [showDiamond, setShowDiamond] = useState(true);
  const [showSubPanes, setShowSubPanes] = useState(true);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [cursorY, setCursorY] = useState<number | null>(null);

  const livePrice =
    liveTicker && liveTicker.price > 0
      ? liveTicker.price
      : report.bars[report.bars.length - 1]?.close ?? report.op.price;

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

  const computed = useMemo(() => {
    if (visibleBars.length === 0) return null;

    const isBelowOp = livePrice < report.op.price;
    const ktr1 = isBelowOp ? report.op.ktrLevels.down1 : report.op.ktrLevels.up1;
    const ktr2 = isBelowOp ? report.op.ktrLevels.down2 : report.op.ktrLevels.up2;
    const ktr3 = isBelowOp ? report.op.ktrLevels.down3 : report.op.ktrLevels.up3;
    const pivot02 = isBelowOp ? report.mlp.prevDayHigh : report.mlp.prevDayLow;

    const width = compact ? 760 : 1080;
    const priceTop = 26;
    const priceHeight = compact ? 268 : 340;
    const ksiTop = priceTop + priceHeight + (showSubPanes ? 24 : 0);
    const ksiHeight = showSubPanes ? (compact ? 82 : 96) : 0;
    const bullTop = ksiTop + ksiHeight + (showSubPanes ? 18 : 0);
    const bullHeight = showSubPanes ? (compact ? 76 : 88) : 0;
    const height = showSubPanes
      ? bullTop + bullHeight + 26
      : priceTop + priceHeight + 28;
    const leftPad = 68;
    const rightPad = 86;
    const plotW = width - leftPad - rightPad;

    const allPrices: number[] = [];
    for (const b of visibleBars) {
      allPrices.push(b.high, b.low);
      if (showMa30) allPrices.push(b.ma30);
    }
    allPrices.push(report.op.price, report.mlp.price, livePrice);
    if (activeKey === 'mlp') allPrices.push(pivot02);
    if (showKtr) {
      allPrices.push(ktr1, ktr2);
      if (activeKey === 'op') allPrices.push(ktr3);
    }
    if (showDiamond) {
      allPrices.push(report.diamond.activeLine);
      if (activeKey === 'diamond') {
        allPrices.push(report.diamond.resistanceLine, report.diamond.supportLine);
      }
    }

    const rawMin = Math.min(...allPrices);
    const rawMax = Math.max(...allPrices);
    const span = Math.max(rawMax - rawMin, rawMax * 0.0022 || 1);
    const minP = rawMin - span * 0.08;
    const maxP = rawMax + span * 0.08;

    const yForPrice = (p: number) =>
      priceTop + ((maxP - p) / Math.max(maxP - minP, 1e-6)) * priceHeight;
    const priceForY = (y: number) =>
      maxP - ((y - priceTop) / Math.max(priceHeight, 1)) * (maxP - minP);

    const step = plotW / Math.max(visibleBars.length, 1);
    const xForIdx = (i: number) => leftPad + step * i + step / 2;

    const rawLines: Array<Omit<LevelLine, 'y' | 'badgeY'>> = [
      {
        id: 'mlp',
        label: 'MLP',
        price: report.mlp.price,
        color: '#facc15',
        badgeBg: '#d4a348',
        badgeText: '#090b0e',
        dashed: true,
        strokeWidth: activeKey === 'mlp' ? 2.1 : 1.05,
        emphasis: activeKey === 'mlp',
      },
      {
        id: 'pivot',
        label: 'Pivot 02',
        price: pivot02,
        color: '#f472b6',
        badgeBg: '#ec4899',
        badgeText: '#ffffff',
        dashed: true,
        strokeWidth: activeKey === 'mlp' ? 1.8 : 0.9,
        emphasis: activeKey === 'mlp',
      },
      {
        id: 'op',
        label: 'OP',
        price: report.op.price,
        color: '#f8fafc',
        badgeBg: '#f8fafc',
        badgeText: '#090b0e',
        dashed: false,
        strokeWidth: activeKey === 'op' ? 2.6 : 1.8,
        emphasis: activeKey === 'op',
      },
      {
        id: 'price',
        label: 'LIVE',
        price: livePrice,
        color: isBelowOp ? '#fb7185' : '#34d399',
        badgeBg: isBelowOp ? '#e11d48' : '#10b981',
        badgeText: '#ffffff',
        dashed: true,
        strokeWidth: 1.25,
        emphasis: true,
      },
    ];

    if (showKtr) {
      rawLines.push(
        {
          id: 'ktr1',
          label: 'KTR-1',
          price: ktr1,
          color: '#4ade80',
          badgeBg: '#4ade80',
          badgeText: '#090b0e',
          dashed: true,
          strokeWidth: activeKey === 'op' ? 1.6 : 1.1,
          emphasis: activeKey === 'op',
        },
        {
          id: 'ktr2',
          label: 'KTR-2',
          price: ktr2,
          color: '#facc15',
          badgeBg: '#facc15',
          badgeText: '#090b0e',
          dashed: true,
          strokeWidth: activeKey === 'op' ? 1.5 : 1.0,
          emphasis: activeKey === 'op',
        },
        {
          id: 'ktr3',
          label: 'KTR-3',
          price: ktr3,
          color: '#fb923c',
          badgeBg: '#fb923c',
          badgeText: '#090b0e',
          dashed: true,
          strokeWidth: activeKey === 'op' ? 1.5 : 1.0,
          emphasis: activeKey === 'op',
        }
      );
    }

    if (showMa30) {
      rawLines.push({
        id: 'ma30',
        label: '30MA',
        price: report.ccry.ma30,
        color: '#22c55e',
        badgeBg: '#22c55e',
        badgeText: '#090b0e',
        dashed: false,
        strokeWidth: activeKey === 'ccry' ? 2.0 : 1.1,
        emphasis: activeKey === 'ccry',
      });
    }

    if (showDiamond) {
      rawLines.push({
        id: 'diamond',
        label: 'DIAMOND',
        price: report.diamond.activeLine,
        color: '#22d3ee',
        badgeBg: '#06b6d4',
        badgeText: '#090b0e',
        dashed: true,
        strokeWidth: activeKey === 'diamond' ? 2.2 : 1.1,
        emphasis: activeKey === 'diamond',
      });
      if (activeKey === 'diamond') {
        rawLines.push(
          {
            id: 'dres',
            label: 'D-RES',
            price: report.diamond.resistanceLine,
            color: '#fb923c',
            badgeBg: '#f97316',
            badgeText: '#090b0e',
            dashed: true,
            strokeWidth: 1.2,
            emphasis: true,
          },
          {
            id: 'dsup',
            label: 'D-SUP',
            price: report.diamond.supportLine,
            color: '#38bdf8',
            badgeBg: '#38bdf8',
            badgeText: '#090b0e',
            dashed: true,
            strokeWidth: 1.2,
            emphasis: true,
          }
        );
      }
    }

    // Filter out lines outside the visible plot padding gracefully
    const levelLines: LevelLine[] = rawLines
      .map((l) => {
        const y = yForPrice(l.price);
        return {
          ...l,
          y: Math.max(priceTop - 4, Math.min(priceTop + priceHeight + 4, y)),
          badgeY: Math.max(priceTop + 6, Math.min(priceTop + priceHeight - 6, y)),
        };
      })
      .sort((a, b) => a.badgeY - b.badgeY);

    // Anti-overlapping nudge pass for side badges
    const minGap = 15;
    for (let i = 1; i < levelLines.length; i++) {
      if (levelLines[i].badgeY - levelLines[i - 1].badgeY < minGap) {
        levelLines[i].badgeY = levelLines[i - 1].badgeY + minGap;
      }
    }
    const maxBadgeY = priceTop + priceHeight - 6;
    if (levelLines.length > 0 && levelLines[levelLines.length - 1].badgeY > maxBadgeY) {
      const overflow = levelLines[levelLines.length - 1].badgeY - maxBadgeY;
      for (const item of levelLines) {
        item.badgeY = Math.max(priceTop + 6, item.badgeY - overflow);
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
      ktr1,
      ktr2,
      ktr3,
      pivot02,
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
      levels: levelLines,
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
    showSubPanes,
  ]);

  const hoveredBar: FiveRuleChartBar | null =
    hoveredIdx !== null && visibleBars[hoveredIdx]
      ? visibleBars[hoveredIdx]
      : visibleBars[visibleBars.length - 1] ?? null;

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

  const labelStep = Math.max(1, Math.round(visibleBars.length / (compact ? 6 : 8)));

  return (
    <div className="rounded-lg border border-white/[0.09] bg-[#07090E] overflow-hidden">
      {/* Unified Chart Toolbar: Zoom + Layer Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0B0E14] px-3 py-2">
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
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          {[
            { label: 'KTR', active: showKtr, toggle: () => setShowKtr((v) => !v), cls: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10' },
            { label: '30MA', active: showMa30, toggle: () => setShowMa30((v) => !v), cls: 'text-green-300 border-green-500/35 bg-green-500/10' },
            { label: 'Diamond', active: showDiamond, toggle: () => setShowDiamond((v) => !v), cls: 'text-cyan-300 border-cyan-500/35 bg-cyan-500/10' },
            { label: 'Flow/Osc', active: showSubPanes, toggle: () => setShowSubPanes((v) => !v), cls: 'text-sky-300 border-sky-500/35 bg-sky-500/10' },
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
        </div>
      </div>

      {/* Interactive OHLC + 10-MA + KSI Telemetry Strip */}
      {hoveredBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#090B0E] px-3.5 py-1.5 font-mono text-[10px] sm:text-[11px] text-slate-400 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="font-semibold text-slate-200">
              {hoveredBar.label} UTC
            </span>
            <span>O {fmt(hoveredBar.open, symbol)}</span>
            <span>H {fmt(hoveredBar.high, symbol)}</span>
            <span>L {fmt(hoveredBar.low, symbol)}</span>
            <span className="font-semibold text-white">
              C {fmt(hoveredBar.close, symbol)}
            </span>
            <span
              className={
                hoveredBar.candleColor === 'YELLOW'
                  ? 'text-yellow-300 font-semibold'
                  : hoveredBar.candleColor === 'RED'
                  ? 'text-rose-400 font-semibold'
                  : 'text-slate-400'
              }
            >
              {hoveredBar.candleColor} ({hoveredBar.bullMaCount}/10 MA)
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={
                hoveredBar.ksiBias === 'GREEN'
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }
            >
              Boys Buying: {hoveredBar.ksiBias} (
              {hoveredBar.ksiValue >= 0 ? '+' : ''}
              {hoveredBar.ksiValue.toFixed(0)})
            </span>
            <span className="text-sky-400">
              Bullishness: {Math.round(hoveredBar.bullishness * 4)}
            </span>
          </div>
        </div>
      )}

      {/* Multi-Pane Real-Price SVG Trading Chart */}
      <div className="p-1.5 sm:p-2.5">
        <svg
          viewBox={`0 0 ${computed.width} ${computed.height}`}
          className="w-full h-auto block select-none cursor-crosshair"
          onMouseMove={handleSvgMouseMove}
          onMouseLeave={() => {
            setHoveredIdx(null);
            setCursorY(null);
          }}
        >
          {/* Horizontal price grid & scale */}
          {computed.priceTicks.map((tick, idx) => {
            const y = computed.yForPrice(tick);
            return (
              <g key={`pg-${idx}`}>
                <line
                  x1={computed.leftPad}
                  x2={computed.width - computed.rightPad}
                  y1={y}
                  y2={y}
                  stroke="rgba(148,163,184,0.07)"
                  strokeWidth={1}
                />
                <text
                  x={computed.width - computed.rightPad + 6}
                  y={y + 3}
                  fill="#64748b"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmt(tick, symbol)}
                </text>
              </g>
            );
          })}

          {/* Vertical time grid */}
          {visibleBars.map((b, i) => {
            if (i % labelStep !== 0) return null;
            const x = computed.xForIdx(i);
            return (
              <line
                key={`vg-${b.time}`}
                x1={x}
                x2={x}
                y1={computed.priceTop}
                y2={computed.height - 20}
                stroke="rgba(148,163,184,0.05)"
                strokeWidth={1}
              />
            );
          })}

          {/* OP / MLP / Pivot 02 / KTR-1..3 / 30MA / Diamond / Live Price lines */}
          {computed.levels.map((lvl) => (
            <g key={lvl.id} opacity={lvl.emphasis ? 1 : 0.72}>
              <line
                x1={computed.leftPad}
                x2={computed.width - computed.rightPad}
                y1={lvl.y}
                y2={lvl.y}
                stroke={lvl.color}
                strokeWidth={lvl.strokeWidth}
                strokeDasharray={lvl.dashed ? '5 4' : undefined}
              />
              {/* Left tag */}
              <g>
                <rect
                  x={4}
                  y={lvl.badgeY - 7}
                  width={60}
                  height={14}
                  rx={2}
                  fill={lvl.badgeBg}
                />
                <text
                  x={34}
                  y={lvl.badgeY + 3}
                  textAnchor="middle"
                  fill={lvl.badgeText}
                  fontSize="8.2"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {lvl.label}
                </text>
              </g>
              {/* Right price badge */}
              <g>
                <rect
                  x={computed.width - computed.rightPad + 2}
                  y={lvl.badgeY - 7}
                  width={80}
                  height={14}
                  rx={2}
                  fill={lvl.badgeBg}
                />
                <text
                  x={computed.width - computed.rightPad + 42}
                  y={lvl.badgeY + 3}
                  textAnchor="middle"
                  fill={lvl.badgeText}
                  fontSize="8.4"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmt(lvl.price, symbol)}
                </text>
              </g>
            </g>
          ))}

          {/* Curved green 30MA line */}
          {showMa30 && (
            <path
              d={computed.ma30Path}
              fill="none"
              stroke="#22c55e"
              strokeWidth={activeKey === 'ccry' ? 2.2 : 1.55}
              opacity={activeKey === 'ccry' ? 0.96 : 0.78}
            />
          )}

          {/* Dynamic Annotation Arrow: "Sell Below OP, Buy Above OP" */}
          {(() => {
            const opLine = computed.levels.find((l) => l.id === 'op');
            if (!opLine) return null;
            const textX = computed.leftPad + computed.plotW * 0.56;
            const textY = Math.min(
              computed.priceTop + 56,
              Math.max(computed.priceTop + 26, opLine.y + 38)
            );
            const arrowEndX = computed.leftPad + computed.plotW * 0.34;
            const arrowEndY = opLine.y + (computed.isBelowOp ? 8 : -8);
            return (
              <g opacity={activeKey === 'op' ? 0.98 : 0.76}>
                <defs>
                  <marker
                    id={`op-arrow-${uid}`}
                    markerWidth="8"
                    markerHeight="8"
                    refX="6"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0,0 L0,6 L6,3 z" fill="#f8fafc" />
                  </marker>
                </defs>
                <line
                  x1={textX - 8}
                  y1={textY - 4}
                  x2={arrowEndX}
                  y2={arrowEndY}
                  stroke="#f8fafc"
                  strokeWidth={1.35}
                  markerEnd={`url(#op-arrow-${uid})`}
                />
                <text
                  x={textX}
                  y={textY}
                  fill="#f8fafc"
                  fontSize={compact ? '10.5' : '12.5'}
                  fontWeight="600"
                  fontFamily="DM Sans, sans-serif"
                >
                  Sell Below OP, Buy Above OP
                </text>
              </g>
            );
          })()}

          {/* Subtle JayZee branding watermark */}
          <text
            x={computed.leftPad + computed.plotW * 0.5}
            y={computed.priceTop + computed.priceHeight * 0.52}
            textAnchor="middle"
            fill="rgba(251,191,36,0.055)"
            fontSize={compact ? '28' : '40'}
            fontWeight="800"
            fontFamily="Plus Jakarta Sans, sans-serif"
            letterSpacing="6"
          >
            JAYZEE SIGNAL AI
          </text>

          {/* Yellow / Red Momentum Candlesticks + Cyan / Peach Diamond Swing Markers */}
          {visibleBars.map((b, i) => {
            const x = computed.xForIdx(i);
            const bodyW = Math.max(2.6, Math.min(12, computed.step * 0.64));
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
                {hoveredIdx === i && (
                  <rect
                    x={x - computed.step / 2}
                    y={computed.priceTop}
                    width={computed.step}
                    height={computed.height - computed.priceTop - 20}
                    fill="rgba(255,255,255,0.04)"
                  />
                )}
                <line x1={x} x2={x} y1={yH} y2={yL} stroke={color} strokeWidth={1.2} />
                <rect
                  x={x - bodyW / 2}
                  y={top}
                  width={bodyW}
                  height={bodyH}
                  rx={0.5}
                  fill={color}
                  opacity={activeKey === 'ccry' || hoveredIdx === i ? 1 : 0.92}
                />
                {showDiamond && b.diamondMarker && (
                  <polygon
                    points={
                      b.diamondMarker === 'BULL'
                        ? `${x},${yL + 4} ${x + 4},${yL + 8} ${x},${yL + 12} ${x - 4},${yL + 8}`
                        : `${x},${yH - 12} ${x + 4},${yH - 8} ${x},${yH - 4} ${x - 4},${yH - 8}`
                    }
                    fill={b.diamondMarker === 'BULL' ? '#67e8f9' : '#fdba74'}
                    opacity={activeKey === 'diamond' ? 1 : 0.88}
                  />
                )}
              </g>
            );
          })}

          {/* Horizontal crosshair line & floating price badge */}
          {cursorY !== null && (
            <g pointerEvents="none">
              <line
                x1={computed.leftPad}
                x2={computed.width - computed.rightPad}
                y1={cursorY}
                y2={cursorY}
                stroke="rgba(248,250,252,0.35)"
                strokeWidth={0.9}
                strokeDasharray="3 3"
              />
              <rect
                x={computed.width - computed.rightPad + 2}
                y={cursorY - 7}
                width={80}
                height={14}
                rx={2}
                fill="#1e293b"
                stroke="#64748b"
                strokeWidth={0.7}
              />
              <text
                x={computed.width - computed.rightPad + 42}
                y={cursorY + 3}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="8.4"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {fmt(computed.priceForY(cursorY), symbol)}
              </text>
            </g>
          )}

          {/* Optional Sub-Panes: Rule 04 Boys Buying Flow + Bullishness */}
          {showSubPanes && (
            <>
              <line
                x1={computed.leftPad}
                x2={computed.width - computed.rightPad}
                y1={computed.ksiTop - 6}
                y2={computed.ksiTop - 6}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth={1}
              />
              <text
                x={computed.leftPad + 4}
                y={computed.ksiTop + 8}
                fill={activeKey === 'ksi' ? '#4ade80' : '#facc15'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                BOYS BUYING (KSI FLOW)
              </text>
              {[3, 2, 1, 0].map((val) => {
                const y =
                  computed.ksiTop +
                  computed.ksiHeight -
                  (val / 4) * (computed.ksiHeight - 14);
                return (
                  <text
                    key={`ks-${val}`}
                    x={computed.width - computed.rightPad + 6}
                    y={y + 3}
                    fill="#64748b"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {val.toFixed(2)}
                  </text>
                );
              })}
              {visibleBars.map((b, i) => {
                const x = computed.xForIdx(i);
                const barW = Math.max(2.2, Math.min(11, computed.step * 0.78));
                const h = (b.ksiMagnitude / 4) * (computed.ksiHeight - 14);
                const y = computed.ksiTop + computed.ksiHeight - h;
                return (
                  <rect
                    key={`ksi-${b.time}`}
                    x={x - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(2, h)}
                    fill={b.ksiBias === 'GREEN' ? '#16a34a' : '#dc2626'}
                    opacity={activeKey === 'ksi' || hoveredIdx === i ? 1 : 0.86}
                  />
                );
              })}

              <line
                x1={computed.leftPad}
                x2={computed.width - computed.rightPad}
                y1={computed.bullTop - 4}
                y2={computed.bullTop - 4}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth={1}
              />
              <text
                x={computed.leftPad + 4}
                y={computed.bullTop + 10}
                fill={activeKey === 'ksi' ? '#60a5fa' : '#facc15'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                BULLISHNESS
              </text>
              {[-100, -200, -300, -400].map((val, idx) => {
                const y =
                  computed.bullTop + 14 + (idx / 3) * (computed.bullHeight - 20);
                return (
                  <text
                    key={`bs-${val}`}
                    x={computed.width - computed.rightPad + 6}
                    y={y + 3}
                    fill="#64748b"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {val.toFixed(0)}
                  </text>
                );
              })}
              {visibleBars.map((b, i) => {
                const x = computed.xForIdx(i);
                const barW = Math.max(2.2, Math.min(11, computed.step * 0.78));
                const h = (Math.abs(b.bullishness) / 100) * (computed.bullHeight - 18);
                const topY = computed.bullTop + 12;
                return (
                  <g key={`bull-${b.time}`}>
                    <rect
                      x={x - barW / 2}
                      y={topY}
                      width={barW}
                      height={Math.max(4, h)}
                      fill="#3b82f6"
                      opacity={activeKey === 'ksi' || hoveredIdx === i ? 0.96 : 0.85}
                    />
                    {b.bullishnessColor !== 'BLUE' && (
                      <rect
                        x={x - barW / 2}
                        y={topY + Math.max(4, h) - 5.5}
                        width={barW}
                        height={5.5}
                        fill={b.bullishnessColor === 'LIME' ? '#a3e635' : '#f97316'}
                      />
                    )}
                  </g>
                );
              })}
            </>
          )}

          {/* Time axis labels */}
          {visibleBars.map((b, i) => {
            if (i % labelStep !== 0 && i !== visibleBars.length - 1) return null;
            return (
              <text
                key={`t-${b.time}`}
                x={computed.xForIdx(i)}
                y={computed.height - 6}
                textAnchor="middle"
                fill="#64748b"
                fontSize="8.8"
                fontFamily="JetBrains Mono, monospace"
              >
                {b.label}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
