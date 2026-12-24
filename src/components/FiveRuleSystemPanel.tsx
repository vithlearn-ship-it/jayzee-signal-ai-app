import {
  ArrowDownRight,
  ArrowUpRight,
  Diamond,
  Layers,
  Minus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  FiveRuleChartBar,
  FiveRuleSystemReport,
  FiveRuleVerdict,
  SymbolPair,
  Timeframe,
} from '../lib/types.ts';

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
        Icon: ArrowUpRight,
      };
    case 'SELL_BIG':
      return {
        label: 'SELL BIG',
        accent: 'text-rose-400',
        border: 'border-rose-500/35',
        topBar: 'from-rose-500 via-amber-400 to-rose-500/40',
        Icon: ArrowDownRight,
      };
    case 'BUY_SETUP':
      return {
        label: 'BUY SETUP',
        accent: 'text-yellow-300',
        border: 'border-yellow-400/25',
        topBar: 'from-yellow-400/80 via-emerald-400/60 to-transparent',
        Icon: ArrowUpRight,
      };
    case 'SELL_SETUP':
      return {
        label: 'SELL SETUP',
        accent: 'text-rose-300',
        border: 'border-rose-400/25',
        topBar: 'from-rose-400/80 via-orange-400/60 to-transparent',
        Icon: ArrowDownRight,
      };
    default:
      return {
        label: 'WAIT',
        accent: 'text-sky-400',
        border: 'border-white/[0.1]',
        topBar: 'from-sky-400/50 via-slate-500/40 to-transparent',
        Icon: Minus,
      };
  }
}

function statusColor(status: 'BULLISH' | 'BEARISH' | 'NEUTRAL'): string {
  if (status === 'BULLISH') return 'text-emerald-400';
  if (status === 'BEARISH') return 'text-rose-400';
  return 'text-slate-400';
}

function FiveRuleMultiPaneChart({
  report,
  symbol,
  activeKey,
}: {
  report: FiveRuleSystemReport;
  symbol: SymbolPair;
  activeKey: 'op' | 'ccry' | 'mlp' | 'ksi' | 'diamond';
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const bars = report.bars;

  const dims = useMemo(() => {
    const width = 920;
    const priceTop = 24;
    const priceHeight = 250;
    const ksiTop = priceTop + priceHeight + 28;
    const ksiHeight = 76;
    const bullTop = ksiTop + ksiHeight + 24;
    const bullHeight = 64;
    const height = bullTop + bullHeight + 26;
    const leftPad = 14;
    const rightPad = 76;
    const plotW = width - leftPad - rightPad;

    const prices: number[] = [];
    for (const b of bars) {
      prices.push(b.high, b.low, b.ma30);
    }
    prices.push(report.op.price, report.mlp.price, report.diamond.activeLine);
    if (activeKey === 'op') {
      prices.push(report.op.ktrLevels.up1, report.op.ktrLevels.down1);
    }
    if (activeKey === 'diamond') {
      prices.push(report.diamond.resistanceLine, report.diamond.supportLine);
    }

    const rawMin = Math.min(...prices);
    const rawMax = Math.max(...prices);
    const span = Math.max(rawMax - rawMin, rawMax * 0.002 || 1);
    const minP = rawMin - span * 0.08;
    const maxP = rawMax + span * 0.08;

    const yForPrice = (p: number) =>
      priceTop + ((maxP - p) / Math.max(maxP - minP, 1e-6)) * priceHeight;

    const step = bars.length > 0 ? plotW / bars.length : plotW;
    const xForIdx = (i: number) => leftPad + step * i + step / 2;

    return {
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
      minP,
      maxP,
      step,
      yForPrice,
      xForIdx,
    };
  }, [bars, report, activeKey]);

  const ma30Path = useMemo(() => {
    if (bars.length === 0) return '';
    return bars
      .map(
        (b, i) =>
          `${i === 0 ? 'M' : 'L'} ${dims.xForIdx(i).toFixed(1)} ${dims.yForPrice(b.ma30).toFixed(1)}`
      )
      .join(' ');
  }, [bars, dims]);

  const hoveredBar: FiveRuleChartBar | null =
    hoveredIdx !== null && bars[hoveredIdx] ? bars[hoveredIdx] : bars[bars.length - 1] ?? null;

  const yOP = dims.yForPrice(report.op.price);
  const yMLP = dims.yForPrice(report.mlp.price);
  const yDiamond = dims.yForPrice(report.diamond.activeLine);
  const yKtrUp1 = dims.yForPrice(report.op.ktrLevels.up1);
  const yKtrDn1 = dims.yForPrice(report.op.ktrLevels.down1);

  const priceTicks = useMemo(() => {
    const count = 5;
    const arr: number[] = [];
    for (let i = 0; i < count; i++) {
      arr.push(dims.maxP - ((dims.maxP - dims.minP) * i) / (count - 1));
    }
    return arr;
  }, [dims.maxP, dims.minP]);

  if (bars.length === 0) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-lg border border-white/[0.06] bg-[#090B0E] text-xs text-slate-500">
        Waiting for sufficient live candles to render the 5-Rule chart.
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#080A0F] p-2 sm:p-3 space-y-2">
      {/* Compact Interactive Hover Readout Strip */}
      {hoveredBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 font-mono text-[10px] sm:text-[11px] text-slate-400 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-slate-300 font-semibold">{hoveredBar.label} UTC</span>
            <span>O {fmt(hoveredBar.open, symbol)}</span>
            <span>H {fmt(hoveredBar.high, symbol)}</span>
            <span>L {fmt(hoveredBar.low, symbol)}</span>
            <span className="text-white font-semibold">C {fmt(hoveredBar.close, symbol)}</span>
            <span
              className={
                hoveredBar.candleColor === 'YELLOW'
                  ? 'text-yellow-300'
                  : hoveredBar.candleColor === 'RED'
                  ? 'text-rose-400'
                  : 'text-slate-400'
              }
            >
              {hoveredBar.candleColor} ({hoveredBar.bullMaCount}/10)
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={
                hoveredBar.ksiBias === 'GREEN' ? 'text-emerald-400' : 'text-rose-400'
              }
            >
              KSI {hoveredBar.ksiValue >= 0 ? '+' : ''}
              {hoveredBar.ksiValue.toFixed(0)}
            </span>
            <span className="text-sky-400">
              Strength {Math.abs(hoveredBar.bullishness)}%
            </span>
          </div>
        </div>
      )}

      {/* Multi-Pane SVG Chart */}
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${dims.width} ${dims.height}`}
          className="w-full h-auto select-none block"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Subtle grid */}
          {priceTicks.map((tick, idx) => {
            const y = dims.yForPrice(tick);
            return (
              <g key={idx}>
                <line
                  x1={dims.leftPad}
                  x2={dims.width - dims.rightPad}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.05)"
                  strokeWidth={1}
                />
                <text
                  x={dims.width - dims.rightPad + 6}
                  y={y + 3}
                  fill="#64748b"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmt(tick, symbol)}
                </text>
              </g>
            );
          })}

          {/* KTR-1 guides when viewing Rule 01 */}
          {activeKey === 'op' && (
            <>
              <line
                x1={dims.leftPad}
                x2={dims.width - dims.rightPad}
                y1={yKtrUp1}
                y2={yKtrUp1}
                stroke="#4ade80"
                strokeWidth={1}
                strokeDasharray="4 4"
                opacity={0.55}
              />
              <text
                x={dims.leftPad + 4}
                y={Math.max(dims.priceTop + 10, yKtrUp1 - 4)}
                fill="#4ade80"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                KTR-1+ {fmt(report.op.ktrLevels.up1, symbol)}
              </text>
              <line
                x1={dims.leftPad}
                x2={dims.width - dims.rightPad}
                y1={yKtrDn1}
                y2={yKtrDn1}
                stroke="#facc15"
                strokeWidth={1}
                strokeDasharray="4 4"
                opacity={0.55}
              />
              <text
                x={dims.leftPad + 4}
                y={Math.min(dims.priceTop + dims.priceHeight - 4, yKtrDn1 + 11)}
                fill="#facc15"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                KTR-1− {fmt(report.op.ktrLevels.down1, symbol)}
              </text>
            </>
          )}

          {/* Opening Price (OP) white anchor line */}
          <line
            x1={dims.leftPad}
            x2={dims.width - dims.rightPad}
            y1={yOP}
            y2={yOP}
            stroke="#f8fafc"
            strokeWidth={activeKey === 'op' ? 2 : 1.2}
            opacity={activeKey === 'op' ? 0.95 : 0.65}
          />
          <rect
            x={dims.width - dims.rightPad + 2}
            y={yOP - 8}
            width={68}
            height={16}
            rx={3}
            fill="#f8fafc"
          />
          <text
            x={dims.width - dims.rightPad + 6}
            y={yOP + 3}
            fill="#090b0e"
            fontSize="9"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            OP {fmt(report.op.price, symbol)}
          </text>

          {/* Mid-Level Price (MLP) amber line */}
          <line
            x1={dims.leftPad}
            x2={dims.width - dims.rightPad}
            y1={yMLP}
            y2={yMLP}
            stroke="#f59e0b"
            strokeWidth={activeKey === 'mlp' ? 2 : 1.1}
            strokeDasharray="6 3"
            opacity={activeKey === 'mlp' ? 0.95 : 0.6}
          />
          <text
            x={dims.leftPad + 6}
            y={Math.max(dims.priceTop + 12, yMLP - 4)}
            fill="#fbbf24"
            fontSize="9"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            MLP {fmt(report.mlp.price, symbol)}
          </text>

          {/* Diamond Breakout Line */}
          <line
            x1={dims.leftPad}
            x2={dims.width - dims.rightPad}
            y1={yDiamond}
            y2={yDiamond}
            stroke="#22d3ee"
            strokeWidth={activeKey === 'diamond' ? 2.2 : 1.1}
            strokeDasharray="3 3"
            opacity={activeKey === 'diamond' ? 0.95 : 0.55}
          />
          {activeKey === 'diamond' && (
            <text
              x={dims.leftPad + 120}
              y={Math.max(dims.priceTop + 12, yDiamond - 4)}
              fill="#22d3ee"
              fontSize="9"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              DIAMOND {fmt(report.diamond.activeLine, symbol)}
            </text>
          )}

          {/* MA30 trend curve */}
          <path
            d={ma30Path}
            fill="none"
            stroke="#22c55e"
            strokeWidth={activeKey === 'ccry' ? 2.2 : 1.4}
            opacity={activeKey === 'ccry' ? 0.95 : 0.7}
          />

          {/* Yellow / Red Momentum Candlesticks + Diamond Swing Markers */}
          {bars.map((b, i) => {
            const x = dims.xForIdx(i);
            const candleW = Math.max(4, Math.min(13, dims.step * 0.62));
            const yHigh = dims.yForPrice(b.high);
            const yLow = dims.yForPrice(b.low);
            const yOpen = dims.yForPrice(b.open);
            const yClose = dims.yForPrice(b.close);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(2, Math.abs(yClose - yOpen));
            const color =
              b.candleColor === 'YELLOW'
                ? '#facc15'
                : b.candleColor === 'RED'
                ? '#ef4444'
                : '#94a3b8';
            const isHovered = hoveredIdx === i;

            return (
              <g
                key={b.time}
                onMouseEnter={() => setHoveredIdx(i)}
                className="cursor-crosshair"
              >
                {/* Hover column highlight */}
                {isHovered && (
                  <rect
                    x={x - dims.step / 2}
                    y={dims.priceTop}
                    width={dims.step}
                    height={dims.height - dims.priceTop - 22}
                    fill="rgba(255,255,255,0.04)"
                  />
                )}
                {/* Wick */}
                <line
                  x1={x}
                  x2={x}
                  y1={yHigh}
                  y2={yLow}
                  stroke={color}
                  strokeWidth={1.3}
                />
                {/* Body */}
                <rect
                  x={x - candleW / 2}
                  y={bodyTop}
                  width={candleW}
                  height={bodyH}
                  rx={1}
                  fill={color}
                  opacity={isHovered ? 1 : 0.92}
                />
                {/* Diamond swing marker */}
                {b.diamondMarker && (
                  <polygon
                    points={
                      b.diamondMarker === 'BULL'
                        ? `${x},${yLow + 5} ${x + 4},${yLow + 9} ${x},${yLow + 13} ${x - 4},${yLow + 9}`
                        : `${x},${yHigh - 13} ${x + 4},${yHigh - 9} ${x},${yHigh - 5} ${x - 4},${yHigh - 9}`
                    }
                    fill={b.diamondMarker === 'BULL' ? '#22d3ee' : '#fb923c'}
                  />
                )}
              </g>
            );
          })}

          {/* Separator & Pane 2: Institutional Flow (KSI Green/Red Histogram) */}
          <line
            x1={dims.leftPad}
            x2={dims.width - dims.rightPad}
            y1={dims.ksiTop - 10}
            y2={dims.ksiTop - 10}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1}
          />
          <text
            x={dims.leftPad + 2}
            y={dims.ksiTop + 2}
            fill={activeKey === 'ksi' ? '#34d399' : '#94a3b8'}
            fontSize="10"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            INSTITUTIONAL FLOW (KSI) · GREEN = BUY · RED = SELL
          </text>
          {bars.map((b, i) => {
            const x = dims.xForIdx(i);
            const barW = Math.max(3, Math.min(11, dims.step * 0.56));
            const h = (b.ksiMagnitude / 4) * (dims.ksiHeight - 16);
            const y = dims.ksiTop + dims.ksiHeight - h;
            return (
              <rect
                key={`ksi-${b.time}`}
                x={x - barW / 2}
                y={y}
                width={barW}
                height={Math.max(2, h)}
                fill={b.ksiBias === 'GREEN' ? '#16a34a' : '#dc2626'}
                opacity={activeKey === 'ksi' || hoveredIdx === i ? 1 : 0.85}
                onMouseEnter={() => setHoveredIdx(i)}
              />
            );
          })}

          {/* Separator & Pane 3: Bullishness / Trend Strength Oscillator */}
          <line
            x1={dims.leftPad}
            x2={dims.width - dims.rightPad}
            y1={dims.bullTop - 8}
            y2={dims.bullTop - 8}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1}
          />
          <text
            x={dims.leftPad + 2}
            y={dims.bullTop + 4}
            fill="#60a5fa"
            fontSize="10"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            BULLISHNESS &amp; TREND STRENGTH
          </text>
          {bars.map((b, i) => {
            const x = dims.xForIdx(i);
            const barW = Math.max(3, Math.min(12, dims.step * 0.68));
            const strength = Math.abs(b.bullishness) / 100;
            const h = strength * (dims.bullHeight - 16);
            const topY = dims.bullTop + 12;
            const tipColor =
              b.bullishnessColor === 'LIME'
                ? '#a3e635'
                : b.bullishnessColor === 'AMBER'
                ? '#f97316'
                : '#3b82f6';
            return (
              <g key={`bull-${b.time}`} onMouseEnter={() => setHoveredIdx(i)}>
                <rect
                  x={x - barW / 2}
                  y={topY}
                  width={barW}
                  height={Math.max(4, h)}
                  fill="#2563eb"
                  opacity={hoveredIdx === i ? 1 : 0.82}
                />
                {b.bullishnessColor !== 'BLUE' && (
                  <rect
                    x={x - barW / 2}
                    y={topY + Math.max(4, h) - 5}
                    width={barW}
                    height={5}
                    fill={tipColor}
                  />
                )}
              </g>
            );
          })}

          {/* Time axis labels */}
          {bars
            .filter((_, i) => i % 6 === 0 || i === bars.length - 1)
            .map((b) => {
              const idx = bars.indexOf(b);
              return (
                <text
                  key={`t-${b.time}`}
                  x={dims.xForIdx(idx)}
                  y={dims.height - 6}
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
      </div>
    </div>
  );
}

export function FiveRuleSystemPanel({
  report,
  symbol,
  timeframe,
  spotPrice,
}: {
  report?: FiveRuleSystemReport;
  symbol: SymbolPair;
  timeframe: Timeframe;
  spotPrice: number;
}) {
  const [selectedId, setSelectedId] = useState<'01' | '02' | '03' | '04' | '05'>('01');

  if (!report || report.rules.length === 0) return null;

  const activeRule =
    report.rules.find((r) => r.id === selectedId) ?? report.rules[0];
  const meta = verdictStyle(report.verdict);
  const VerdictIcon = meta.Icon;

  return (
    <section
      className={`relative overflow-hidden rounded-xl border ${meta.border} bg-[#11151B]`}
    >
      <div className={`h-0.5 w-full bg-gradient-to-r ${meta.topBar}`} />

      <div className="p-5 sm:p-6 space-y-5">
        {/* Top Banner */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-white/[0.07] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Layers className="h-4 w-4 shrink-0" />
              <span>5-Rule Institutional Signal System</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              {symbol} · {timeframe} — OP, 10-MA Candles, MLP, KSI Flow &amp; Diamond Lines
            </h2>
            <p className="text-xs text-slate-400">{report.explanation}</p>
          </div>

          <div className="flex items-center gap-5 shrink-0">
            <div className="text-right">
              <div className="text-[11px] text-slate-400">System Verdict</div>
              <div
                className={`inline-flex items-center gap-1 font-display text-2xl font-bold tracking-tight ${meta.accent}`}
              >
                <VerdictIcon className="h-5 w-5" />
                {meta.label}
              </div>
            </div>
            <div className="border-l border-white/[0.1] pl-5 text-right font-mono tabular-nums">
              <div className="text-[11px] font-sans text-slate-400">Rules Aligned</div>
              <div className="text-lg font-bold text-white">
                {report.alignedCount}/5 · {report.confidence}%
              </div>
            </div>
          </div>
        </div>

        {/* Main 2-Column Layout mirroring the 01-05 rule switcher + chart stage */}
        <div className="grid gap-5 lg:grid-cols-[295px_1fr] items-start">
          {/* Left Rail: Clickable 01..05 Rules */}
          <div className="rounded-lg border border-white/[0.08] bg-[#0B0E14] divide-y divide-white/[0.06] overflow-hidden">
            {report.rules.map((rule) => {
              const active = rule.id === activeRule.id;
              return (
                <button
                  key={rule.id}
                  type="button"
                  onClick={() => setSelectedId(rule.id)}
                  className={`relative w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    active ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'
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
                        <span className="text-sm font-semibold text-white truncate">
                          {rule.title}
                        </span>
                      </div>
                      <p className="mt-1 pl-6 text-[11px] text-slate-400 leading-snug">
                        {rule.tagline}
                      </p>
                    </div>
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
          </div>

          {/* Right Stage: Interactive 3-Pane Chart + Selected Rule Explanation */}
          <div className="space-y-4">
            <FiveRuleMultiPaneChart
              report={report}
              symbol={symbol}
              activeKey={activeRule.key}
            />

            {/* Quick Key Levels Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="rounded-lg border border-white/[0.07] bg-[#0B0E14] px-3 py-2.5 font-mono tabular-nums">
                <div className="font-sans text-[10px] text-slate-400">Spot Price</div>
                <div className="mt-0.5 text-xs font-bold text-white">
                  {fmt(spotPrice, symbol)}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-[#0B0E14] px-3 py-2.5 font-mono tabular-nums">
                <div className="font-sans text-[10px] text-slate-400">OP Anchor</div>
                <div className="mt-0.5 text-xs font-bold text-slate-100">
                  {fmt(report.op.price, symbol)}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-[#0B0E14] px-3 py-2.5 font-mono tabular-nums">
                <div className="font-sans text-[10px] text-slate-400">MLP Midpoint</div>
                <div className="mt-0.5 text-xs font-bold text-amber-400">
                  {fmt(report.mlp.price, symbol)}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-[#0B0E14] px-3 py-2.5 font-mono tabular-nums">
                <div className="font-sans text-[10px] text-slate-400">MA30 Trend</div>
                <div className="mt-0.5 text-xs font-bold text-emerald-400">
                  {fmt(report.ccry.ma30, symbol)}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-lg border border-white/[0.07] bg-[#0B0E14] px-3 py-2.5 font-mono tabular-nums">
                <div className="flex items-center gap-1 font-sans text-[10px] text-slate-400">
                  <Diamond className="h-3 w-3 text-cyan-400" />
                  Diamond Line
                </div>
                <div className="mt-0.5 text-xs font-bold text-cyan-400">
                  {fmt(report.diamond.activeLine, symbol)}
                </div>
              </div>
            </div>

            {/* Active Rule Detail Card */}
            <div className="rounded-lg border border-white/[0.07] bg-[#0B0E14] p-4 space-y-1.5">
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
                <span
                  className={`font-mono text-xs font-semibold ${statusColor(
                    activeRule.status
                  )}`}
                >
                  {activeRule.signalLabel}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {activeRule.description}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
