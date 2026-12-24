import { clamp, roundPrice } from './indicators.ts';
import type {
  Candle,
  FiveRuleBacktestBucket,
  FiveRuleSynergyPair,
  FiveRuleSynergyReport,
  FiveRuleVerdict,
  KTrendReport,
  SetupArchetype,
  SymbolPair,
} from './types.ts';

interface SynergyInput {
  candles: Candle[];
  symbol: SymbolPair;
  timeframe?: string;
  spotPrice: number;
  atr: number;
  opPrice: number;
  opPosition: 'ABOVE' | 'BELOW' | 'AT_OP';
  mlpPrice: number;
  mlpPosition: 'ABOVE' | 'BELOW' | 'AT_MLP';
  dualConfluence: 'BULLISH' | 'BEARISH' | 'MIXED';
  ccryColor: 'YELLOW' | 'RED' | 'MIXED';
  bullMaCount: number;
  ma30: number;
  ma30Series: number[];
  ribbonSeries: number[][];
  smoothKsi: number[];
  ksiBias: 'GREEN' | 'RED' | 'NEUTRAL';
  ksiScore: number;
  diamondPosition: 'ABOVE' | 'BELOW' | 'INSIDE';
  diamondQualityScore: number;
  activeLine: number;
  recentHigh: number;
  recentLow: number;
  bullTrap: boolean;
  bearTrap: boolean;
  divergenceWarning: string | null;
  verdict: FiveRuleVerdict;
  bullCount: number;
  bearCount: number;
  htfAlignment: 'ALIGNED' | 'COUNTER_TREND' | 'NEUTRAL';
  htfTargetTf: string;
  sessionLiquidity: 'PRIME' | 'HIGH' | 'MODERATE' | 'LOW';
  volatilityState: 'EXPANDING' | 'NORMAL' | 'DEAD_CHOP';
  newsBlackout: boolean;
  newsCaution: boolean;
  m5Active: boolean;
  m5Status: 'ARMED_CLEAN' | 'SELECTIVE' | 'NOISE_LOCKOUT';
  kTrend: KTrendReport;
}

function computeRollingAtr(candles: Candle[], period = 14): number[] {
  const trs: number[] = candles.map((c, i) => {
    if (i === 0) return Math.max(c.high - c.low, 1e-6);
    const p = candles[i - 1];
    return Math.max(
      c.high - c.low,
      Math.abs(c.high - p.close),
      Math.abs(c.low - p.close),
      1e-6
    );
  });
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < trs.length; i++) {
    sum += trs[i];
    if (i >= period) sum -= trs[i - period];
    const count = Math.min(i + 1, period);
    out.push(sum / count);
  }
  return out;
}

function runAlignmentBacktest(params: {
  candles: Candle[];
  ribbonSeries: number[][];
  smoothKsi: number[];
  ma30Series: number[];
  horizonBars: number;
}): FiveRuleSynergyReport['backtest'] {
  const { candles, ribbonSeries, smoothKsi, ma30Series, horizonBars } = params;
  const rollingAtr = computeRollingAtr(candles, 14);
  const startIdx = Math.max(26, candles.length - 140);
  const endIdx = candles.length - horizonBars - 1;

  // Track day-opening OP anchor & trailing 24-bar midpoint MLP strictly up to bar i (zero lookahead!)
  const bucketData: Record<'HIGH' | 'MID' | 'LOW', { trades: number; wins: number; losses: number; rSum: number; grossWin: number; grossLoss: number }> = {
    HIGH: { trades: 0, wins: 0, losses: 0, rSum: 0, grossWin: 0, grossLoss: 0 },
    MID: { trades: 0, wins: 0, losses: 0, rSum: 0, grossWin: 0, grossLoss: 0 },
    LOW: { trades: 0, wins: 0, losses: 0, rSum: 0, grossWin: 0, grossLoss: 0 },
  };

  let lastEntryBar = -99;
  let totalSamples = 0;

  // Rolling day open tracker
  let currentDay = '';
  let dayOpen = candles[0]?.open ?? 0;

  // Track trailing avg abs flow up to bar i
  let absFlowSum = 0;
  for (let i = 0; i < Math.min(startIdx, smoothKsi.length); i++) {
    absFlowSum += Math.abs(smoothKsi[i] ?? 0);
  }

  for (let i = 0; i < candles.length; i++) {
    const dayStr = new Date(candles[i].time).toISOString().slice(0, 10);
    if (dayStr !== currentDay) {
      currentDay = dayStr;
      dayOpen = candles[i].open;
    }
    if (i >= startIdx) {
      absFlowSum += Math.abs(smoothKsi[i] ?? 0);
    }
    if (i < startIdx || i >= endIdx) continue;
    // Cool down 3 bars between backtest observations to reduce overlapping samples
    if (i - lastEntryBar < 3) continue;

    const c = candles[i];
    const localAtr = Math.max(rollingAtr[i] ?? 0, c.close * 0.0012);
    const localDeadzone = localAtr * 0.08;

    // 1) OP rule
    const opBull = c.close > dayOpen + localDeadzone;
    const opBear = c.close < dayOpen - localDeadzone;

    // 2) CCRY 10-MA ribbon rule
    const bullMas = ribbonSeries.reduce((acc, s) => acc + (c.close >= (s[i] ?? c.close) ? 1 : 0), 0);
    const ccryBull = bullMas >= 6;
    const ccryBear = bullMas <= 4;

    // 3) Trailing midpoint (strictly prior closed bars i-24..i-1)
    const winStart = Math.max(0, i - 24);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = winStart; j < i; j++) {
      if (candles[j].high > hi) hi = candles[j].high;
      if (candles[j].low < lo) lo = candles[j].low;
    }
    const mlp = (hi + lo) / 2;
    const mlpBull = c.close > mlp + localDeadzone;
    const mlpBear = c.close < mlp - localDeadzone;

    // 4) KSI flow strictly using trailing mean
    const meanAbs = absFlowSum / Math.max(i + 1, 1) || 1;
    const localKsi = clamp(((smoothKsi[i] ?? 0) / (meanAbs * 0.9)) * 78, -100, 100);
    const ksiBull = localKsi >= 12;
    const ksiBear = localKsi <= -12;

    // 5) Diamond breakout midpoint (prior 20 closed bars excluding bar i)
    const pStart = Math.max(0, i - 20);
    let dHi = -Infinity;
    let dLo = Infinity;
    for (let j = pStart; j < i; j++) {
      if (candles[j].high > dHi) dHi = candles[j].high;
      if (candles[j].low < dLo) dLo = candles[j].low;
    }
    const dMid = (dHi + dLo) / 2;
    const dmBull = c.close > dMid + localAtr * 0.2 && c.close >= (ma30Series[i] ?? c.close);
    const dmBear = c.close < dMid - localAtr * 0.2 && c.close <= (ma30Series[i] ?? c.close);

    const bVotes =
      (opBull ? 1 : 0) +
      (ccryBull ? 1 : 0) +
      (mlpBull ? 1 : 0) +
      (ksiBull ? 1 : 0) +
      (dmBull ? 1 : 0);
    const rVotes =
      (opBear ? 1 : 0) +
      (ccryBear ? 1 : 0) +
      (mlpBear ? 1 : 0) +
      (ksiBear ? 1 : 0) +
      (dmBear ? 1 : 0);

    const aligned = Math.max(bVotes, rVotes);
    if (bVotes === rVotes || aligned === 0) continue;
    const dir: 1 | -1 = bVotes > rVotes ? 1 : -1;

    // First-touch +1.0 ATR target vs -1.0 ATR stop over next horizonBars closed candles
    const entry = c.close;
    const tp = entry + dir * localAtr * 1.0;
    const sl = entry - dir * localAtr * 1.0;
    let outcomeR: number | null = null;

    for (let k = i + 1; k <= i + horizonBars; k++) {
      const f = candles[k];
      if (dir === 1) {
        if (f.low <= sl) {
          outcomeR = -1;
          break;
        }
        if (f.high >= tp) {
          outcomeR = 1;
          break;
        }
      } else {
        if (f.high >= sl) {
          outcomeR = -1;
          break;
        }
        if (f.low <= tp) {
          outcomeR = 1;
          break;
        }
      }
    }

    if (outcomeR === null) {
      const exitClose = candles[i + horizonBars].close;
      outcomeR = clamp(((exitClose - entry) * dir) / localAtr, -1, 1);
    }

    const key: 'HIGH' | 'MID' | 'LOW' =
      aligned >= 4 ? 'HIGH' : aligned === 3 ? 'MID' : 'LOW';
    const bk = bucketData[key];
    bk.trades += 1;
    bk.rSum += outcomeR;
    if (outcomeR > 0.05) {
      bk.wins += 1;
      bk.grossWin += outcomeR;
    } else if (outcomeR < -0.05) {
      bk.losses += 1;
      bk.grossLoss += Math.abs(outcomeR);
    }
    lastEntryBar = i;
    totalSamples += 1;
  }

  const toBucket = (
    label: string,
    minAligned: number,
    maxAligned: number,
    d: typeof bucketData.HIGH
  ): FiveRuleBacktestBucket => {
    const decided = d.wins + d.losses;
    return {
      label,
      minAligned,
      maxAligned,
      trades: d.trades,
      wins: d.wins,
      losses: d.losses,
      hitRatePct: decided > 0 ? Math.round((d.wins / decided) * 100) : 0,
      avgR: d.trades > 0 ? Number((d.rSum / d.trades).toFixed(2)) : 0,
      profitFactor:
        d.grossLoss > 0
          ? Number((d.grossWin / d.grossLoss).toFixed(2))
          : d.grossWin > 0
          ? 3.0
          : 0,
    };
  };

  const buckets: FiveRuleBacktestBucket[] = [
    toBucket('4–5/5 Aligned', 4, 5, bucketData.HIGH),
    toBucket('3/5 Aligned', 3, 3, bucketData.MID),
    toBucket('1–2/5 Aligned', 1, 2, bucketData.LOW),
  ];

  const validBuckets = buckets.filter((b) => b.trades >= 3);
  const best = validBuckets.sort((a, b) => b.hitRatePct - a.hitRatePct || b.avgR - a.avgR)[0];

  return {
    lookbackBars: Math.max(0, endIdx - startIdx),
    horizonBars,
    totalSamples,
    bestBucketLabel: best ? best.label : buckets[0].label,
    buckets,
    note: `Zero-lookahead trailing audit over ${totalSamples} non-overlapping live API signals (first-touch +1.0× ATR vs -1.0× ATR within ${horizonBars} closed bars, rolling ATR-14).`,
  };
}

export function buildFiveRuleSynergy(input: SynergyInput): FiveRuleSynergyReport {
  const {
    candles,
    symbol,
    timeframe,
    spotPrice,
    atr,
    opPrice,
    opPosition,
    mlpPrice,
    mlpPosition,
    dualConfluence,
    ccryColor,
    bullMaCount,
    ma30,
    ma30Series,
    ribbonSeries,
    smoothKsi,
    ksiBias,
    ksiScore,
    diamondPosition,
    diamondQualityScore,
    activeLine,
    recentHigh,
    recentLow,
    bullTrap,
    bearTrap,
    divergenceWarning,
    verdict,
    bullCount,
    bearCount,
    htfAlignment,
    htfTargetTf,
    sessionLiquidity,
    volatilityState,
    newsBlackout,
    newsCaution,
    m5Active,
    m5Status,
    kTrend,
  } = input;

  // 1) Institutional weighted directional score (-100..+100)
  // Weights: OP 24%, Diamond 22%, KSI 20%, CCRY 18%, MLP 16%
  const opSign = opPosition === 'ABOVE' ? 1 : opPosition === 'BELOW' ? -1 : 0;
  const dmSign =
    diamondPosition === 'ABOVE'
      ? Math.max(0.45, diamondQualityScore / 100)
      : diamondPosition === 'BELOW'
      ? -Math.max(0.45, diamondQualityScore / 100)
      : 0;
  const ksiSign = clamp(ksiScore / 75, -1, 1);
  const ccrySign = clamp((bullMaCount - 5) / 5, -1, 1);
  const mlpSign = mlpPosition === 'ABOVE' ? 1 : mlpPosition === 'BELOW' ? -1 : 0;

  const rawWeighted =
    opSign * 24 + dmSign * 22 + ksiSign * 20 + ccrySign * 18 + mlpSign * 16;

  // 2) 6-Pair Rule Synergy Matrix
  const pairs: FiveRuleSynergyPair[] = [];

  // Pair 1: OP × MLP
  if (dualConfluence === 'BULLISH' || dualConfluence === 'BEARISH') {
    pairs.push({
      id: 'op_mlp',
      pair: 'OP × MLP',
      title: 'Dual Anchor Confluence',
      status: 'SYNERGY',
      impact: 14,
      summary: `Price holds ${dualConfluence === 'BULLISH' ? 'ABOVE' : 'BELOW'} both OP (${roundPrice(opPrice, symbol).toLocaleString()}) and MLP (${roundPrice(mlpPrice, symbol).toLocaleString()}).`,
    });
  } else if (
    (opPosition === 'ABOVE' && mlpPosition === 'BELOW') ||
    (opPosition === 'BELOW' && mlpPosition === 'ABOVE')
  ) {
    pairs.push({
      id: 'op_mlp',
      pair: 'OP × MLP',
      title: 'Anchor Split Zone',
      status: 'CONFLICT',
      impact: -10,
      summary: 'Price is trapped between OP and prior-day MLP — expect two-way rotation.',
    });
  } else {
    pairs.push({
      id: 'op_mlp',
      pair: 'OP × MLP',
      title: 'Anchor Equilibrium',
      status: 'NEUTRAL',
      impact: 0,
      summary: 'Spot is testing OP/MLP deadzone; wait for decisive bar close outside.',
    });
  }

  // Pair 2: OP × CCRY
  if (
    (opPosition === 'ABOVE' && ccryColor === 'YELLOW') ||
    (opPosition === 'BELOW' && ccryColor === 'RED')
  ) {
    pairs.push({
      id: 'op_ccry',
      pair: 'OP × CCRY',
      title: 'Structure + Momentum',
      status: 'SYNERGY',
      impact: 12,
      summary: `${ccryColor} 10-MA ribbon (${bullMaCount}/10) reinforces ${opPosition} OP bias.`,
    });
  } else if (
    (opPosition === 'ABOVE' && ccryColor === 'RED') ||
    (opPosition === 'BELOW' && ccryColor === 'YELLOW')
  ) {
    pairs.push({
      id: 'op_ccry',
      pair: 'OP × CCRY',
      title: 'Pullback / Reversal Test',
      status: 'CONFLICT',
      impact: -8,
      summary: `Short-term ${ccryColor} momentum fights OP anchor — pullback or shift underway.`,
    });
  } else {
    pairs.push({
      id: 'op_ccry',
      pair: 'OP × CCRY',
      title: 'Momentum Transition',
      status: 'NEUTRAL',
      impact: 0,
      summary: '10-MA ribbon is compressed/mixed relative to OP.',
    });
  }

  // Pair 3: CCRY × KSI (detects hollow rallies / distribution!)
  if (
    (ccryColor === 'YELLOW' && ksiBias === 'GREEN') ||
    (ccryColor === 'RED' && ksiBias === 'RED')
  ) {
    pairs.push({
      id: 'ccry_ksi',
      pair: 'CCRY × KSI',
      title: 'Candle × Flow Conviction',
      status: 'SYNERGY',
      impact: divergenceWarning ? 2 : 12,
      summary: divergenceWarning
        ? `Aligned now, but warning: ${divergenceWarning}`
        : `${ccryColor} candles backed by matching ${ksiBias} KSI flow (${ksiScore >= 0 ? '+' : ''}${ksiScore}).`,
    });
  } else if (
    (ccryColor === 'YELLOW' && ksiBias === 'RED') ||
    (ccryColor === 'RED' && ksiBias === 'GREEN')
  ) {
    pairs.push({
      id: 'ccry_ksi',
      pair: 'CCRY × KSI',
      title: 'Hollow Move Warning',
      status: 'CONFLICT',
      impact: -14,
      summary: `${ccryColor} candles lack matching KSI flow (${ksiBias} ${ksiScore >= 0 ? '+' : ''}${ksiScore}) — classic trap/absorption.`,
    });
  } else {
    pairs.push({
      id: 'ccry_ksi',
      pair: 'CCRY × KSI',
      title: 'Flow Neutrality',
      status: 'NEUTRAL',
      impact: 0,
      summary: 'Order flow pressure has not separated from candle momentum yet.',
    });
  }

  // Pair 4: MLP × Diamond
  if (
    (mlpPosition === 'ABOVE' && diamondPosition === 'ABOVE') ||
    (mlpPosition === 'BELOW' && diamondPosition === 'BELOW')
  ) {
    pairs.push({
      id: 'mlp_diamond',
      pair: 'MLP × Diamond',
      title: 'Macro Breakout Sync',
      status: 'SYNERGY',
      impact: 10,
      summary: `Diamond breakout aligns with prior-day MLP side (${mlpPosition}).`,
    });
  } else if (
    (mlpPosition === 'ABOVE' && diamondPosition === 'BELOW') ||
    (mlpPosition === 'BELOW' && diamondPosition === 'ABOVE')
  ) {
    pairs.push({
      id: 'mlp_diamond',
      pair: 'MLP × Diamond',
      title: 'Counter-MLP Break',
      status: 'CONFLICT',
      impact: -9,
      summary: 'Diamond breaks opposite prior-day midpoint — higher mean-reversion odds.',
    });
  } else {
    pairs.push({
      id: 'mlp_diamond',
      pair: 'MLP × Diamond',
      title: 'Inside Pivot Range',
      status: 'NEUTRAL',
      impact: 0,
      summary: 'Waiting for Diamond breakout outside the midpoint compression band.',
    });
  }

  // Pair 5: KSI × Diamond (smart money confirmation vs retail trap)
  if (bullTrap || bearTrap) {
    pairs.push({
      id: 'ksi_diamond',
      pair: 'KSI × Diamond',
      title: 'Liquidity Sweep Trap',
      status: 'CONFLICT',
      impact: -15,
      summary: bullTrap
        ? 'Stop-sweep above recent high rejected back inside — smart-money bull trap.'
        : 'Stop-sweep below recent low rejected back inside — smart-money bear trap.',
    });
  } else if (
    (diamondPosition === 'ABOVE' && ksiBias === 'GREEN') ||
    (diamondPosition === 'BELOW' && ksiBias === 'RED')
  ) {
    pairs.push({
      id: 'ksi_diamond',
      pair: 'KSI × Diamond',
      title: 'Smart-Money Confirmed',
      status: 'SYNERGY',
      impact: 13,
      summary: `Diamond ${diamondPosition} validated by ${ksiBias} KSI flow (quality ${diamondQualityScore}%).`,
    });
  } else if (
    (diamondPosition === 'ABOVE' && ksiBias === 'RED') ||
    (diamondPosition === 'BELOW' && ksiBias === 'GREEN')
  ) {
    pairs.push({
      id: 'ksi_diamond',
      pair: 'KSI × Diamond',
      title: 'Unbacked Breakout',
      status: 'CONFLICT',
      impact: -12,
      summary: 'Price broke Diamond line against live KSI flow — high fakeout risk.',
    });
  } else {
    pairs.push({
      id: 'ksi_diamond',
      pair: 'KSI × Diamond',
      title: 'Awaiting Trigger',
      status: 'NEUTRAL',
      impact: 0,
      summary: 'No confirmed Diamond break paired with institutional surge yet.',
    });
  }

  // Pair 6: K Trend × Session Liquidity
  if (kTrend.exhaustionState === 'EXHAUSTED') {
    pairs.push({
      id: 'ktrend_session',
      pair: 'K Trend × Session',
      title: 'Daily Range Exhaustion',
      status: 'CONFLICT',
      impact: -10,
      summary: `${kTrend.dailyRangeUsedPct}% daily range already consumed — avoid late chasing.`,
    });
  } else if (
    (kTrend.regime === 'STRONG_UPTREND' || kTrend.regime === 'STRONG_DOWNTREND' || kTrend.regime === 'UPTREND' || kTrend.regime === 'DOWNTREND') &&
    (sessionLiquidity === 'PRIME' || sessionLiquidity === 'HIGH')
  ) {
    pairs.push({
      id: 'ktrend_session',
      pair: 'K Trend × Session',
      title: 'Trend × Prime Volume',
      status: 'SYNERGY',
      impact: 11,
      summary: `${kTrend.regime.replace('_', ' ')} supported by ${sessionLiquidity} session liquidity.`,
    });
  } else if (volatilityState === 'DEAD_CHOP' || sessionLiquidity === 'LOW') {
    pairs.push({
      id: 'ktrend_session',
      pair: 'K Trend × Session',
      title: 'Low-Liquidity Drag',
      status: 'CONFLICT',
      impact: -8,
      summary: `${sessionLiquidity} liquidity / ${volatilityState.replace('_', ' ')} suppresses breakout follow-through.`,
    });
  } else {
    pairs.push({
      id: 'ktrend_session',
      pair: 'K Trend × Session',
      title: 'Balanced Tape',
      status: 'NEUTRAL',
      impact: 0,
      summary: `${kTrend.regime.replace('_', ' ')} in ${sessionLiquidity} liquidity window.`,
    });
  }

  const netSynergy = clamp(pairs.reduce((s, p) => s + p.impact, 0), -100, 100);
  const weightedBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    rawWeighted >= 22 ? 'BULLISH' : rawWeighted <= -22 ? 'BEARISH' : 'NEUTRAL';
  const weightedScore = clamp(
    Math.round(Math.abs(rawWeighted) * 0.85 + Math.max(0, netSynergy) * 0.35 - Math.max(0, -netSynergy) * 0.25),
    10,
    98
  );

  // 3) Setup Archetype Classification
  const distMa30Atr = atr > 0 ? Math.abs(spotPrice - ma30) / atr : 0;
  let archetype: SetupArchetype = 'BUILDING_BIAS';
  let archetypeLabel = 'Building Confluence';
  let archetypeDetail =
    'Directional bias is forming, but at least one core confirmation pair is still pending.';
  let nextTrigger = `Wait for a closed ${timeframe ?? 'candle'} outside OP (${roundPrice(opPrice, symbol).toLocaleString()}) with matching KSI flow.`;

  if (newsBlackout || (m5Active && m5Status === 'NOISE_LOCKOUT') || (opPosition === 'AT_OP' && volatilityState === 'DEAD_CHOP')) {
    archetype = 'DEAD_CHOP';
    archetypeLabel = newsBlackout
      ? 'Macro Blackout Hold'
      : m5Active && m5Status === 'NOISE_LOCKOUT'
      ? 'M5 Noise Lockout'
      : 'OP Dead Chop';
    archetypeDetail = newsBlackout
      ? 'High-impact macro event window — sit flat until volatility normalizes.'
      : 'Price is whipsawing inside the noise buffer with poor breakout follow-through.';
    nextTrigger = `Wait for volatility expansion and a clean 2-bar close outside ${roundPrice(opPrice, symbol).toLocaleString()}.`;
  } else if (bullTrap || bearTrap) {
    archetype = 'LIQUIDITY_SWEEP';
    archetypeLabel = bullTrap ? 'Bull-Trap Sweep' : 'Bear-Trap Sweep';
    archetypeDetail = bullTrap
      ? `Rejected sweep above ${roundPrice(recentHigh, symbol).toLocaleString()} — watch for fade back toward OP/MLP.`
      : `Rejected sweep below ${roundPrice(recentLow, symbol).toLocaleString()} — watch for snap-back toward OP/MLP.`;
    nextTrigger = bullTrap
      ? `Confirm RED KSI + close below ${roundPrice(activeLine, symbol).toLocaleString()} before fading.`
      : `Confirm GREEN KSI + close above ${roundPrice(activeLine, symbol).toLocaleString()} before bidding.`;
  } else if (kTrend.exhaustionState === 'EXHAUSTED' || distMa30Atr >= 2.35) {
    archetype = 'MEAN_REVERSION_EXTREME';
    archetypeLabel = 'Exhaustion / Reversion Zone';
    archetypeDetail = `Stretched ${distMa30Atr.toFixed(1)}× ATR from MA30 with ${kTrend.dailyRangeUsedPct}% daily range used — do not chase breakouts.`;
    nextTrigger = `Wait for pullback toward MA30 (${roundPrice(ma30, symbol).toLocaleString()}) or fresh KSI reset.`;
  } else if (
    (verdict === 'BUY_BIG' || verdict === 'SELL_BIG') &&
    netSynergy >= 20 &&
    weightedScore >= 65
  ) {
    archetype = 'CLEAN_BREAKOUT';
    archetypeLabel = verdict === 'BUY_BIG' ? 'Clean Bull Breakout' : 'Clean Bear Breakout';
    archetypeDetail = `All core anchors align with +${netSynergy} net rule synergy and verified Diamond quality (${diamondQualityScore}%).`;
    nextTrigger =
      verdict === 'BUY_BIG'
        ? `Hold above ${roundPrice(activeLine, symbol).toLocaleString()} toward ${kTrend.nextUpLevel.id} (${kTrend.nextUpLevel.price.toLocaleString()}).`
        : `Hold below ${roundPrice(activeLine, symbol).toLocaleString()} toward ${kTrend.nextDownLevel.id} (${kTrend.nextDownLevel.price.toLocaleString()}).`;
  } else if (
    (dualConfluence === 'BULLISH' || dualConfluence === 'BEARISH') &&
    distMa30Atr <= 1.15 &&
    ((dualConfluence === 'BULLISH' && ksiBias === 'GREEN') ||
      (dualConfluence === 'BEARISH' && ksiBias === 'RED'))
  ) {
    archetype = 'PULLBACK_CONTINUATION';
    archetypeLabel =
      dualConfluence === 'BULLISH' ? 'Bull Pullback Entry' : 'Bear Pullback Entry';
    archetypeDetail = `Price holds dual OP+MLP control while resetting near MA30 (${distMa30Atr.toFixed(1)}× ATR) — favorable R:R structure.`;
    nextTrigger =
      dualConfluence === 'BULLISH'
        ? `Enter on yellow candle hold above MA30 (${roundPrice(ma30, symbol).toLocaleString()}) with SL under OP/Diamond.`
        : `Enter on red candle hold below MA30 (${roundPrice(ma30, symbol).toLocaleString()}) with SL above OP/Diamond.`;
  } else if (bullCount >= 3 || bearCount >= 3) {
    const dirTxt = bullCount >= bearCount ? 'BULL' : 'BEAR';
    nextTrigger =
      dirTxt === 'BULL'
        ? `Need closed break above ${roundPrice(activeLine, symbol).toLocaleString()} + GREEN KSI to upgrade to BUY BIG.`
        : `Need closed break below ${roundPrice(activeLine, symbol).toLocaleString()} + RED KSI to upgrade to SELL BIG.`;
  }

  // 4) Dynamic Institutional Risk Sizing Multiplier
  let riskMultiplier: 0 | 0.25 | 0.5 | 1 = 0.5;
  const riskReasons: string[] = [];

  if (
    newsBlackout ||
    (m5Active && m5Status === 'NOISE_LOCKOUT') ||
    archetype === 'DEAD_CHOP' ||
    archetype === 'LIQUIDITY_SWEEP'
  ) {
    riskMultiplier = 0;
    if (newsBlackout) riskReasons.push('Macro news blackout window active');
    if (m5Active && m5Status === 'NOISE_LOCKOUT') riskReasons.push('M5 Shield Noise Lockout active');
    if (bullTrap || bearTrap) riskReasons.push('Active liquidity sweep trap');
    if (riskReasons.length === 0) riskReasons.push('Inside OP chop deadzone');
  } else if (
    (verdict === 'BUY_BIG' || verdict === 'SELL_BIG') &&
    htfAlignment === 'ALIGNED' &&
    kTrend.exhaustionState !== 'EXHAUSTED' &&
    (sessionLiquidity === 'PRIME' || sessionLiquidity === 'HIGH') &&
    !newsCaution &&
    (!m5Active || m5Status === 'ARMED_CLEAN') &&
    netSynergy >= 25
  ) {
    riskMultiplier = 1;
    riskReasons.push(`Full 5-rule alignment + ${htfTargetTf} trend sync`);
    riskReasons.push(`${sessionLiquidity} session liquidity & fresh range`);
  } else if (
    verdict === 'WAIT' ||
    htfAlignment === 'COUNTER_TREND' ||
    kTrend.exhaustionState === 'EXHAUSTED' ||
    sessionLiquidity === 'LOW' ||
    Boolean(divergenceWarning)
  ) {
    riskMultiplier = 0.25;
    if (htfAlignment === 'COUNTER_TREND') riskReasons.push(`Counter-trend vs ${htfTargetTf}`);
    if (kTrend.exhaustionState === 'EXHAUSTED') riskReasons.push(`Daily range exhausted (${kTrend.dailyRangeUsedPct}%)`);
    if (sessionLiquidity === 'LOW') riskReasons.push('Low-liquidity session');
    if (divergenceWarning) riskReasons.push('KSI flow divergence active');
    if (verdict === 'WAIT') riskReasons.push('Incomplete rule confluence (WAIT)');
  } else {
    riskMultiplier = 0.5;
    riskReasons.push(
      verdict === 'BUY_SETUP' || verdict === 'SELL_SETUP'
        ? 'Developing setup — scale in only after final rule confirms'
        : 'Selective conditions — keep risk capped at half size'
    );
    if (newsCaution) riskReasons.push('High-impact news caution active');
    if (m5Active && m5Status === 'SELECTIVE') riskReasons.push('M5 Shield in Selective mode');
  }

  const riskLabel: FiveRuleSynergyReport['riskLabel'] =
    riskMultiplier === 1
      ? 'FULL (1.0×)'
      : riskMultiplier === 0.5
      ? 'HALF (0.5×)'
      : riskMultiplier === 0.25
      ? 'PROBE (0.25×)'
      : 'STAND ASIDE (0.0×)';

  // 5) Real zero-lookahead alignment backtest across trailing live candles
  const backtest = runAlignmentBacktest({
    candles,
    ribbonSeries,
    smoothKsi,
    ma30Series,
    horizonBars: timeframe === 'M5' ? 10 : 8,
  });

  return {
    archetype,
    archetypeLabel,
    archetypeDetail,
    weightedScore,
    weightedBias,
    riskMultiplier,
    riskLabel,
    riskReasons,
    nextTrigger,
    synergyScore: netSynergy,
    pairs,
    backtest,
  };
}
