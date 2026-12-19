import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { calculateRiskReward } from '../lib/risk.ts';
import type { SymbolPair } from '../lib/types.ts';

export interface RiskPreset {
  symbol: SymbolPair;
  entry: number;
  stopLoss: number;
  takeProfit: number;
}

export function RiskCalculator({
  defaultSymbol = 'XAUUSD',
  preset,
  volatilityHigh = false,
  newsRiskHigh = false,
  compact = false,
}: {
  defaultSymbol?: SymbolPair;
  preset?: RiskPreset | null;
  volatilityHigh?: boolean;
  newsRiskHigh?: boolean;
  compact?: boolean;
}) {
  const [symbol, setSymbol] = useState<SymbolPair>(preset?.symbol ?? defaultSymbol);
  const [balance, setBalance] = useState<string>(() => {
    try {
      return localStorage.getItem('jz_balance') || '10000';
    } catch {
      return '10000';
    }
  });
  const [riskPct, setRiskPct] = useState<string>('1.0');
  const [maxRiskPct, setMaxRiskPct] = useState<string>('2.0');
  const [dailyLossPct, setDailyLossPct] = useState<string>('0.0');
  const [minRR, setMinRR] = useState<string>('1.5');
  const [entry, setEntry] = useState<string>(preset ? String(preset.entry) : defaultSymbol === 'XAUUSD' ? '2650' : '95000');
  const [stopLoss, setStopLoss] = useState<string>(preset ? String(preset.stopLoss) : defaultSymbol === 'XAUUSD' ? '2635' : '93500');
  const [takeProfit, setTakeProfit] = useState<string>(preset ? String(preset.takeProfit) : defaultSymbol === 'XAUUSD' ? '2685' : '98500');

  useEffect(() => {
    if (preset) {
      setSymbol(preset.symbol);
      setEntry(String(preset.entry));
      setStopLoss(String(preset.stopLoss));
      setTakeProfit(String(preset.takeProfit));
    }
  }, [preset]);

  useEffect(() => {
    try {
      localStorage.setItem('jz_balance', balance);
    } catch {
      // ignore storage errors
    }
  }, [balance]);

  const result = useMemo(() => {
    const b = Number(balance) || 0;
    const r = Number(riskPct) || 0;
    const e = Number(entry) || 0;
    const sl = Number(stopLoss) || 0;
    const tp = Number(takeProfit) || 0;
    return calculateRiskReward({
      symbol,
      balance: b,
      riskPct: r,
      entry: e,
      stopLoss: sl,
      takeProfit: tp,
      dailyLossPct: Number(dailyLossPct) || 0,
      maxRiskPct: Number(maxRiskPct) || 2,
      minRR: Number(minRR) || 1.5,
      volatilityHigh,
      newsRiskHigh,
    });
  }, [symbol, balance, riskPct, entry, stopLoss, takeProfit, dailyLossPct, maxRiskPct, minRR, volatilityHigh, newsRiskHigh]);

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#11151B] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-white">
            Risk &amp; Position Size Calculator
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Computes {symbol === 'XAUUSD' ? 'standard lots (100 oz)' : 'BTC units'}, dollar risk, reward, and rule compliance
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1">
          {(['XAUUSD', 'BTCUSD'] as const).map((pair) => (
            <button
              key={pair}
              type="button"
              onClick={() => setSymbol(pair)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                symbol === pair
                  ? pair === 'XAUUSD'
                    ? 'bg-amber-400 text-neutral-950'
                    : 'bg-orange-500 text-neutral-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {pair}
            </button>
          ))}
        </div>
      </div>

      <div className={`mt-5 grid gap-5 ${compact ? 'grid-cols-1' : 'lg:grid-cols-[1.2fr_1fr]'}`}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Field label="Account Balance ($)" value={balance} onChange={setBalance} step="100" />
          <Field label="Risk per Trade (%)" value={riskPct} onChange={setRiskPct} step="0.1" />
          <Field label="Max Risk Rule (%)" value={maxRiskPct} onChange={setMaxRiskPct} step="0.25" />
          <Field label="Entry Price" value={entry} onChange={setEntry} step={symbol === 'XAUUSD' ? '0.1' : '10'} />
          <Field label="Stop Loss" value={stopLoss} onChange={setStopLoss} step={symbol === 'XAUUSD' ? '0.1' : '10'} />
          <Field label="Take Profit" value={takeProfit} onChange={setTakeProfit} step={symbol === 'XAUUSD' ? '0.1' : '10'} />
          <Field label="Min R:R Filter" value={minRR} onChange={setMinRR} step="0.1" />
          <Field label="Daily Drawdown (%)" value={dailyLossPct} onChange={setDailyLossPct} step="0.5" />
        </div>

        <div className="rounded-lg bg-[#0D1117] border border-white/[0.06] p-4 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div>
              <div className="font-sans text-[11px] text-slate-400">Position Size</div>
              <div className="mt-1 text-xl font-bold text-white">
                {result.lotSize}
              </div>
              <div className="text-[11px] text-slate-500 font-sans">{result.unitLabel}</div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-400">Reward : Risk</div>
              <div
                className={`mt-1 text-xl font-bold ${
                  result.rrRatio >= (Number(minRR) || 1.5) ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                1:{result.rrRatio.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500 font-sans">Direction: {result.direction}</div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-400">Risk Amount</div>
              <div className="mt-0.5 text-base font-semibold text-rose-400">
                -${result.riskAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-400">Reward Amount</div>
              <div className="mt-0.5 text-base font-semibold text-emerald-400">
                +${result.rewardAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          <div className="border-t border-white/[0.06] pt-3 space-y-1.5 text-xs">
            {result.allowed ? (
              <div className="flex items-center gap-2 text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Passes configured risk rules · Notional ${result.notionalValue.toLocaleString('en-US')}</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-rose-400 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Setup violates one or more risk rules</span>
              </div>
            )}

            {result.warnings.map((w, i) => (
              <div key={i} className="text-amber-300/90 text-[11px] leading-snug">
                • {w}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  step,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  step: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-slate-400">{label}</span>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-white/10 bg-[#0D1117] px-3 py-2 font-mono text-sm tabular-nums text-white outline-none focus:border-amber-400/60"
      />
    </label>
  );
}
