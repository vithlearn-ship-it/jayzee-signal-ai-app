import { motion } from 'framer-motion';
import type { SignalDirection } from '../lib/types.ts';

export function ConfidenceGauge({
  confidence,
  direction,
  score,
}: {
  confidence: number;
  direction: SignalDirection;
  score: number;
}) {
  const radius = 52;
  const stroke = 9;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, confidence));
  const arcFraction = 0.75; // 270 deg radial gauge
  const dashTotal = circumference * arcFraction;
  const dashOffset = dashTotal * (1 - clamped / 100);

  const color =
    direction === 'BUY'
      ? '#10B981'
      : direction === 'SELL'
      ? '#EF4444'
      : '#38BDF8';

  return (
    <div className="relative flex h-[138px] w-[138px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 132 132" className="h-full w-full -rotate-[225deg]">
        <circle
          cx="66"
          cy="66"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={stroke}
          strokeDasharray={`${dashTotal} ${circumference}`}
          strokeLinecap="round"
        />
        <motion.circle
          cx="66"
          cy="66"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${dashTotal} ${circumference}`}
          initial={{ strokeDashoffset: dashTotal }}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pt-1">
        <span className="font-mono text-3xl font-bold tabular-nums text-white leading-none">
          {clamped}%
        </span>
        <span className="mt-1 text-[11px] font-medium text-slate-400">
          Confidence
        </span>
        <span
          className={`mt-1 font-mono text-[11px] font-semibold tabular-nums ${
            score > 0
              ? 'text-emerald-400'
              : score < 0
              ? 'text-rose-400'
              : 'text-sky-400'
          }`}
        >
          Score {score > 0 ? `+${score}` : score}
        </span>
      </div>
    </div>
  );
}
