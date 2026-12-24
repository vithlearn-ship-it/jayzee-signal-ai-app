import {
  ArrowDownRight,
  ArrowUpRight,
  Columns2,
  Minus,
  RefreshCw,
  Rows2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  FiveRuleChartBar,
  MarketSnapshotResponse,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
} from '../lib/types.ts';

const TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];

function fmt(val: number, symbol: SymbolPair): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

interface LevelLine {
  id: string;
  label: string;
  price: number;
  color: string;
  badgeBg: string;
  badgeText: string;
  dashed: boolean;
  strokeWidth: number;
  showLeftTag: boolean;
  y?: number;
  rightBadgeY?: number;
}

function OPRealPriceChart({
  symbol,
  timeframe,
  snapshot,
  liveTicker,
  loading,
  compact = false,
}: {
  symbol: SymbolPair;
  timeframe: Timeframe;
  snapshot: MarketSnapshotResponse | null;
  liveTicker?: TickerSnapshot | null;
  loading: boolean;
  compact?: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const report = snapshot?.fiveRuleSystem;
  const spotPrice = liveTicker?.price ?? snapshot?.ticker.price ?? 0;

  const computed = useMemo(() => {
    if (!report || report.bars.length === 0) return null;

    const bars = report.bars;
    const isBelowOp = spotPrice < report.op.price;
    const ktr1 = isBelowOp ? report.op.ktrLevels.down1 : report.op.ktrLevels.up1;
    const ktr2 = isBelowOp ? report.op.ktrLevels.down2 : report.op.ktrLevels.up2;
    const ktr3 = isBelowOp ? report.op.ktrLevels.down3 : report.op.ktrLevels.up3;
    // Pivot 02 derived from prior day high/low midpoint anchor toward range edge (high-confidence pivot)
    const pivot02 = isBelowOp
      ? report.mlp.prevDayHigh
      : report.mlp.prevDayLow;

    const width = compact ? 760 : 1180;
    const priceTop = 26;
    const priceHeight = compact ? 270 : 340;
    const ksiTop = priceTop + priceHeight + 24;
    const ksiHeight = compact ? 84 : 102;
    const bullTop = ksiTop + ksiHeight + 18;
    const bullHeight = compact ? 78 : 96;
    const height = bullTop + bullHeight + 26;
    const leftPad = 68;
    const rightPad = 84;
    const plotW = width - leftPad - rightPad;

    const allPrices: number[] = [];
    for (const b of bars) {
      allPrices.push(b.high, b.low, b.ma30);
    }
    allPrices.push(report.op.price, report.mlp.price, ktr1, ktr2, ktr3, pivot02);
    if (spotPrice > 0) allPrices.push(spotPrice);

    const rawMin = Math.min(...allPrices);
    const rawMax = Math.max(...allPrices);
    const span = Math.max(rawMax - rawMin, rawMax * 0.0025 || 1);
    const minP = rawMin - span * 0.07;
    const maxP = rawMax + span * 0.07;

    const yForPrice = (p: number) =>
      priceTop + ((maxP - p) / Math.max(maxP - minP, 1e-6)) * priceHeight;

    const step = plotW / Math.max(bars.length, 1);
    const xForIdx = (i: number) => leftPad + step * i + step / 2;

    const levelLines: LevelLine[] = [
      {
        id: 'mlp',
        label: 'MLP',
        price: report.mlp.price,
        color: '#facc15',
        badgeBg: '#d4a348',
        badgeText: '#090b0e',
        dashed: true,
        strokeWidth: 1,
        showLeftTag: true,
      },
      {
        id: 'pivot',
        label: 'Pivot 02',
        price: pivot02,
        color: '#f472b6',
        badgeBg: '#ec4899',
        badgeText: '#ffffff',
        dashed: true,
        strokeWidth: 0.9,
        showLeftTag: true,
      },
      {
        id: 'op',
        label: 'OP',
        price: report.op.price,
        color: '#f8fafc',
        badgeBg: '#f8fafc',
        badgeText: '#090b0e',
        dashed: false,
        strokeWidth: 2.2,
        showLeftTag: true,
      },
      {
        id: 'ktr1',
        label: 'KTR-1',
        price: ktr1,
        color: '#4ade80',
        badgeBg: '#4ade80',
        badgeText: '#090b0e',
        dashed: true,
        strokeWidth: 1.2,
        showLeftTag: true,
      },
      {
        id: 'ma30',
        label: '30MA',
        price: report.ccry.ma30,
        color: '#22c55e',
        badgeBg: '#22c55e',
        badgeText: '#090b0e',
        dashed: false,
        strokeWidth: 1.6,
        showLeftTag: true,
      },
      {
        id: 'ktr2',
        label: 'KTR-2',
        price: ktr2,
        color: '#facc15',
        badgeBg: '#facc15',
        badgeText: '#090b0e',
        dashed: true,
        strokeWidth: 1.1,
        showLeftTag: true,
      },
      {
        id: 'price',
        label: 'Price Line',
        price: spotPrice > 0 ? spotPrice : bars[bars.length - 1].close,
        color: '#cbd5e1',
        badgeBg: '#94a3b8',
        badgeText: '#090b0e',
        dashed: true,
        strokeWidth: 1.1,
        showLeftTag: true,
      },
      {
        id: 'ktr3',
        label: 'KTR-3',
        price: ktr3,
        color: '#fb923c',
        badgeBg: '#fb923c',
        badgeText: '#090b0e',
        dashed: true,
        strokeWidth: 1.1,
        showLeftTag: true,
      },
    ];

    // Compute pixel Y and nudge overlapping right-side badges gently apart
    const sorted = levelLines
      .map((l) => ({ ...l, y: yForPrice(l.price), rightBadgeY: yForPrice(l.price) }))
      .sort((a, b) => a.y - b.y);

    const minGap = 15;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].rightBadgeY - sorted[i - 1].rightBadgeY < minGap) {
        sorted[i].rightBadgeY = sorted[i - 1].rightBadgeY + minGap;
      }
    }
    const maxBadgeY = priceTop + priceHeight - 4;
    if (sorted.length > 0 && sorted[sorted.length - 1].rightBadgeY > maxBadgeY) {
      const overflow = sorted[sorted.length - 1].rightBadgeY - maxBadgeY;
      for (const item of sorted) {
        item.rightBadgeY = Math.max(priceTop + 6, item.rightBadgeY - overflow);
      }
    }

    const ma30Path = bars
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
      bars,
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
      xForIdx,
      levels: sorted,
      ma30Path,
      priceTicks,
    };
  }, [report, spotPrice, compact]);

  const hoveredBar: FiveRuleChartBar | null =
    computed && hoveredIdx !== null && computed.bars[hoveredIdx]
      ? computed.bars[hoveredIdx]
      : computed
      ? computed.bars[computed.bars.length - 1]
      : null;

  const isBuyAbove = spotPrice >= (report?.op.price ?? spotPrice);
  const verdictLabel =
    report?.verdict === 'BUY_BIG'
      ? 'BUY BIG'
      : report?.verdict === 'SELL_BIG'
      ? 'SELL BIG'
      : isBuyAbove
      ? 'BUY ABOVE OP'
      : 'SELL BELOW OP';
  const verdictClass =
    report?.verdict === 'BUY_BIG' || isBuyAbove
      ? 'text-emerald-400'
      : 'text-rose-400';

  const sourceLabel = liveTicker?.source ?? snapshot?.ticker.source ?? 'Loading...';

  return (
    <section className="rounded-xl border border-white/[0.1] bg-[#0B0E14] overflow-hidden shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]">
      {/* Terminal Card Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-white/[0.08] bg-[#11151B] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`font-display text-base font-bold ${
              symbol === 'XAUUSD' ? 'text-amber-400' : 'text-orange-400'
            }`}
          >
            {symbol}
          </span>
          <span className="font-mono text-xs text-slate-400">{timeframe}</span>
          <span className="font-mono text-xl font-bold text-white tabular-nums">
            {spotPrice > 0 ? `$${fmt(spotPrice, symbol)}` : '—'}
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
          <span className="hidden md:inline text-xs text-slate-500">
            · {sourceLabel}
          </span>
        </div>

        <div className="flex items-center gap-4">
          {report && (
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {report.alignedCount}/5 Rules · {report.confidence}%
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 font-display text-sm font-bold tracking-wide ${verdictClass}`}
          >
            {report?.verdict === 'BUY_BIG' || isBuyAbove ? (
              <ArrowUpRight className="h-4 w-4" />
            ) : report?.verdict === 'SELL_BIG' || !isBuyAbove ? (
              <ArrowDownRight className="h-4 w-4" />
            ) : (
              <Minus className="h-4 w-4" />
            )}
            {verdictLabel}
          </span>
        </div>
      </div>

      {/* Hover Telemetry Bar */}
      {hoveredBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#090B0E] px-4 py-1.5 font-mono text-[10px] sm:text-[11px] text-slate-400 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="font-semibold text-slate-200">{hoveredBar.label} UTC</span>
            <span>O {fmt(hoveredBar.open, symbol)}</span>
            <span>H {fmt(hoveredBar.high, symbol)}</span>
            <span>L {fmt(hoveredBar.low, symbol)}</span>
            <span className="font-semibold text-white">C {fmt(hoveredBar.close, symbol)}</span>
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
                hoveredBar.ksiBias === 'GREEN' ? 'text-emerald-400' : 'text-rose-400'
              }
            >
              Boys Buying: {hoveredBar.ksiBias} ({hoveredBar.ksiValue >= 0 ? '+' : ''}
              {hoveredBar.ksiValue.toFixed(0)})
            </span>
            <span className="text-sky-400">
              Bullishness: {Math.round(hoveredBar.bullishness * 4)}
            </span>
          </div>
        </div>
      )}

      {/* Main Real-Price OP Terminal SVG Chart */}
      <div className="p-2 sm:p-3 bg-[#07090E]">
        {loading && !computed ? (
          <div className="flex h-[380px] items-center justify-center text-xs text-slate-500 animate-pulse">
            Loading live {symbol} candles and OP levels...
          </div>
        ) : !computed || !report ? (
          <div className="flex h-[320px] items-center justify-center text-xs text-slate-500">
            Waiting for live market stream for {symbol}...
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${computed.width} ${computed.height}`}
            className="w-full h-auto block select-none"
            onMouseLeave={() => setHoveredIdx(null)}
          >
            {/* Subtle horizontal & vertical gridlines */}
            {computed.priceTicks.map((tick, idx) => {
              const y = computed.yForPrice(tick);
              return (
                <g key={idx}>
                  <line
                    x1={computed.leftPad}
                    x2={computed.width - computed.rightPad}
                    y1={y}
                    y2={y}
                    stroke="rgba(148,163,184,0.08)"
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
            {computed.bars
              .filter((_, i) => i % 5 === 0)
              .map((b) => {
                const idx = computed.bars.indexOf(b);
                const x = computed.xForIdx(idx);
                return (
                  <line
                    key={`vg-${b.time}`}
                    x1={x}
                    x2={x}
                    y1={computed.priceTop}
                    y2={computed.height - 20}
                    stroke="rgba(148,163,184,0.06)"
                    strokeWidth={1}
                  />
                );
              })}

            {/* Horizontal OP / MLP / Pivot 02 / KTR-1 / KTR-2 / KTR-3 / 30MA / Price Line */}
            {computed.levels.map((lvl) => (
              <g key={lvl.id}>
                <line
                  x1={computed.leftPad}
                  x2={computed.width - computed.rightPad}
                  y1={lvl.y}
                  y2={lvl.y}
                  stroke={lvl.color}
                  strokeWidth={lvl.strokeWidth}
                  strokeDasharray={lvl.dashed ? '5 4' : undefined}
                  opacity={lvl.id === 'op' ? 0.96 : 0.78}
                />
                {/* Left label pill */}
                {lvl.showLeftTag && (
                  <g>
                    <rect
                      x={4}
                      y={Math.max(computed.priceTop - 8, lvl.rightBadgeY - 7)}
                      width={60}
                      height={14}
                      rx={2}
                      fill={lvl.badgeBg}
                    />
                    <text
                      x={34}
                      y={Math.max(computed.priceTop - 8, lvl.rightBadgeY - 7) + 10}
                      textAnchor="middle"
                      fill={lvl.badgeText}
                      fontSize="8.5"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {lvl.label}
                    </text>
                  </g>
                )}
                {/* Right price badge */}
                <g>
                  <rect
                    x={computed.width - computed.rightPad + 2}
                    y={Math.max(computed.priceTop - 8, lvl.rightBadgeY - 7)}
                    width={78}
                    height={14}
                    rx={2}
                    fill={lvl.badgeBg}
                  />
                  <text
                    x={computed.width - computed.rightPad + 41}
                    y={Math.max(computed.priceTop - 8, lvl.rightBadgeY - 7) + 10}
                    textAnchor="middle"
                    fill={lvl.badgeText}
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {fmt(lvl.price, symbol)}
                  </text>
                </g>
              </g>
            ))}

            {/* Curved green 30MA line */}
            <path
              d={computed.ma30Path}
              fill="none"
              stroke="#22c55e"
              strokeWidth={1.6}
              opacity={0.78}
            />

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
                <g opacity={0.92}>
                  <defs>
                    <marker
                      id={`op-arrow-${symbol}`}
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
                    strokeWidth={1.4}
                    markerEnd={`url(#op-arrow-${symbol})`}
                  />
                  <text
                    x={textX}
                    y={textY}
                    fill="#f8fafc"
                    fontSize={compact ? '11' : '13'}
                    fontWeight="600"
                    fontFamily="DM Sans, sans-serif"
                  >
                    Sell Below OP, Buy Above OP
                  </text>
                </g>
              );
            })()}

            {/* Subtle branded watermark */}
            <text
              x={computed.leftPad + computed.plotW * 0.5}
              y={computed.priceTop + computed.priceHeight * 0.52}
              textAnchor="middle"
              fill="rgba(251,191,36,0.06)"
              fontSize={compact ? '30' : '44'}
              fontWeight="800"
              fontFamily="Plus Jakarta Sans, sans-serif"
              letterSpacing="6"
            >
              JAYZEE SIGNAL AI
            </text>

            {/* Yellow / Red Momentum Candlesticks + Cyan / Peach Diamond Markers */}
            {computed.bars.map((b, i) => {
              const x = computed.xForIdx(i);
              const bodyW = Math.max(4, Math.min(13, computed.step * 0.64));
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
                <g
                  key={b.time}
                  onMouseEnter={() => setHoveredIdx(i)}
                  className="cursor-crosshair"
                >
                  {hoveredIdx === i && (
                    <rect
                      x={x - computed.step / 2}
                      y={computed.priceTop}
                      width={computed.step}
                      height={computed.height - computed.priceTop - 20}
                      fill="rgba(255,255,255,0.045)"
                    />
                  )}
                  <line x1={x} x2={x} y1={yH} y2={yL} stroke={color} strokeWidth={1.3} />
                  <rect
                    x={x - bodyW / 2}
                    y={top}
                    width={bodyW}
                    height={bodyH}
                    rx={0.5}
                    fill={color}
                  />
                  {b.diamondMarker && (
                    <polygon
                      points={
                        b.diamondMarker === 'BULL'
                          ? `${x},${yL + 5} ${x + 4.5},${yL + 9.5} ${x},${yL + 14} ${x - 4.5},${yL + 9.5}`
                          : `${x},${yH - 14} ${x + 4.5},${yH - 9.5} ${x},${yH - 5} ${x - 4.5},${yH - 9.5}`
                      }
                      fill={b.diamondMarker === 'BULL' ? '#67e8f9' : '#fdba74'}
                    />
                  )}
                </g>
              );
            })}

            {/* Pane 2: BOYS BUYING (Institutional Green/Red Flow Histogram) */}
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
              fill="#facc15"
              fontSize="10"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              BOYS BUYING (FLOW)
            </text>
            {[3, 2, 1, 0].map((val) => {
              const y =
                computed.ksiTop +
                computed.ksiHeight -
                (val / 4) * (computed.ksiHeight - 14);
              return (
                <text
                  key={`kscale-${val}`}
                  x={computed.width - computed.rightPad + 6}
                  y={y + 3}
                  fill="#64748b"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {val.toFixed(2)}
                </text>
              );
            })}
            {computed.bars.map((b, i) => {
              const x = computed.xForIdx(i);
              const barW = Math.max(4, Math.min(12, computed.step * 0.78));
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
                  onMouseEnter={() => setHoveredIdx(i)}
                />
              );
            })}

            {/* Pane 3: BULLISHNESS Oscillator */}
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
              fill="#facc15"
              fontSize="10"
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
                  key={`bscale-${val}`}
                  x={computed.width - computed.rightPad + 6}
                  y={y + 3}
                  fill="#64748b"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {val.toFixed(2)}
                </text>
              );
            })}
            {computed.bars.map((b, i) => {
              const x = computed.xForIdx(i);
              const barW = Math.max(4, Math.min(12, computed.step * 0.78));
              const h = (Math.abs(b.bullishness) / 100) * (computed.bullHeight - 18);
              const topY = computed.bullTop + 12;
              return (
                <g key={`bull-${b.time}`} onMouseEnter={() => setHoveredIdx(i)}>
                  <rect
                    x={x - barW / 2}
                    y={topY}
                    width={barW}
                    height={Math.max(4, h)}
                    fill="#3b82f6"
                    opacity={0.9}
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

            {/* Time Axis Labels */}
            {computed.bars
              .filter((_, i) => i % 5 === 0 || i === computed.bars.length - 1)
              .map((b) => {
                const idx = computed.bars.indexOf(b);
                return (
                  <text
                    key={`t-${b.time}`}
                    x={computed.xForIdx(idx)}
                    y={computed.height - 6}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {b.label}
                  </text>
                );
              })}
          </svg>
        )}
      </div>

      {/* Key Levels Numeric Readout Strip */}
      {computed && report && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] border-t border-white/[0.08] bg-[#11151B] font-mono text-[11px] tabular-nums">
          {[
            { label: 'OP Anchor', val: fmt(report.op.price, symbol), cls: 'text-white' },
            { label: 'MLP Mid', val: fmt(report.mlp.price, symbol), cls: 'text-amber-400' },
            { label: 'Pivot 02', val: fmt(computed.pivot02, symbol), cls: 'text-pink-400' },
            { label: '30MA', val: fmt(report.ccry.ma30, symbol), cls: 'text-emerald-400' },
            { label: 'KTR-1', val: fmt(computed.ktr1, symbol), cls: 'text-green-400' },
            { label: 'KTR-2', val: fmt(computed.ktr2, symbol), cls: 'text-yellow-300' },
            { label: 'KTR-3', val: fmt(computed.ktr3, symbol), cls: 'text-orange-400' },
          ].map((item) => (
            <div key={item.label} className="px-3.5 py-2.5 flex items-center justify-between sm:block">
              <div className="font-sans text-[10px] text-slate-400">{item.label}</div>
              <div className={`font-bold ${item.cls}`}>{item.val}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function OPTerminalPage({
  liveTickers,
  sseConnected,
}: {
  liveTickers: Partial<Record<SymbolPair, TickerSnapshot>>;
  sseConnected: boolean;
}) {
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');
  const [viewMode, setViewMode] = useState<'dual_stack' | 'dual_split' | 'XAUUSD' | 'BTCUSD'>(
    'dual_stack'
  );
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [snapshots, setSnapshots] = useState<
    Partial<Record<SymbolPair, MarketSnapshotResponse>>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const fetchingRef = useRef(false);

  const loadBoth = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const [xauRes, btcRes] = await Promise.all([
        fetch(`/api/market?symbol=XAUUSD&timeframe=${timeframe}`),
        fetch(`/api/market?symbol=BTCUSD&timeframe=${timeframe}`),
      ]);
      const next: Partial<Record<SymbolPair, MarketSnapshotResponse>> = {};
      if (xauRes.ok) next.XAUUSD = (await xauRes.json()) as MarketSnapshotResponse;
      if (btcRes.ok) next.BTCUSD = (await btcRes.json()) as MarketSnapshotResponse;
      if (!next.XAUUSD && !next.BTCUSD) {
        throw new Error('Could not load live XAUUSD or BTCUSD market feeds.');
      }
      setSnapshots((prev) => ({ ...prev, ...next }));
      setLastSync(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach market data API.');
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  }, [timeframe]);

  useEffect(() => {
    void loadBoth();
  }, [loadBoth]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadBoth();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadBoth]);

  const showXAU = viewMode !== 'BTCUSD';
  const showBTC = viewMode !== 'XAUUSD';
  const isSplit = viewMode === 'dual_split';

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
            <span
              className={`h-2 w-2 rounded-full ${
                sseConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span>{sseConnected ? 'REAL-TIME STREAM LIVE' : 'SYNCING STREAM'}</span>
            {lastSync && (
              <span className="text-slate-500">
                · Updated {new Date(lastSync).toISOString().slice(11, 19)} UTC
              </span>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            OP Rule Live Terminal · XAUUSD &amp; BTCUSD
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Real-price institutional OP, MLP, Pivot 02, KTR-1/2/3, 30MA, Boys Buying Flow &amp; Bullishness chart for Gold and Bitcoin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Timeframe Selector */}
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] p-1">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`rounded-md px-2.5 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-amber-400 text-neutral-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Layout Mode */}
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => setViewMode('dual_stack')}
              title="Stacked dual view"
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                viewMode === 'dual_stack'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Rows2 className="h-3.5 w-3.5" />
              Stack
            </button>
            <button
              type="button"
              onClick={() => setViewMode('dual_split')}
              title="Side-by-side dual view"
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                viewMode === 'dual_split'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              Split
            </button>
            <button
              type="button"
              onClick={() => setViewMode('XAUUSD')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                viewMode === 'XAUUSD'
                  ? 'bg-amber-400 text-neutral-950'
                  : 'text-amber-300/80 hover:text-amber-300'
              }`}
            >
              XAU
            </button>
            <button
              type="button"
              onClick={() => setViewMode('BTCUSD')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                viewMode === 'BTCUSD'
                  ? 'bg-orange-500 text-neutral-950'
                  : 'text-orange-300/80 hover:text-orange-300'
              }`}
            >
              BTC
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-mono font-semibold transition-colors cursor-pointer ${
              autoRefresh
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-white/[0.1] bg-white/[0.03] text-slate-400'
            }`}
          >
            Auto: {autoRefresh ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => void loadBoth()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Dual Real-Price OP Terminal Charts */}
      <div className={isSplit ? 'grid gap-6 xl:grid-cols-2' : 'space-y-6'}>
        {showXAU && (
          <OPRealPriceChart
            symbol="XAUUSD"
            timeframe={timeframe}
            snapshot={snapshots.XAUUSD ?? null}
            liveTicker={liveTickers.XAUUSD}
            loading={loading}
            compact={isSplit}
          />
        )}
        {showBTC && (
          <OPRealPriceChart
            symbol="BTCUSD"
            timeframe={timeframe}
            snapshot={snapshots.BTCUSD ?? null}
            liveTicker={liveTickers.BTCUSD}
            loading={loading}
            compact={isSplit}
          />
        )}
      </div>
    </div>
  );
}
