import type { FiveRuleSystemReport } from './types.ts';

export type SignalVote = 'BUY' | 'SELL' | 'WAIT';

export interface SignalToolVote {
  id: string;
  group: 'CORE_5' | 'STRUCTURE' | 'SHIELD';
  label: string;
  labelKm: string;
  vote: SignalVote;
  value: string;
}

export interface SignalToolTally {
  total: number;
  buyCount: number;
  sellCount: number;
  waitCount: number;
  coreTotal: number;
  coreBuy: number;
  coreSell: number;
  coreWait: number;
  dominant: SignalVote;
  dominantCount: number;
  agreementPct: number;
  strengthLabel: 'STRONG BUY' | 'BUY BIAS' | 'STRONG SELL' | 'SELL BIAS' | 'MIXED';
  strengthLabelKm: string;
  compactTag: string; // e.g. "8B/3S/1W"
  tools: SignalToolVote[];
}

export function computeSignalToolTally(
  report: FiveRuleSystemReport | undefined,
  liveSpot?: number
): SignalToolTally {
  if (!report) {
    return {
      total: 0,
      buyCount: 0,
      sellCount: 0,
      waitCount: 0,
      coreTotal: 5,
      coreBuy: 0,
      coreSell: 0,
      coreWait: 5,
      dominant: 'WAIT',
      dominantCount: 0,
      agreementPct: 0,
      strengthLabel: 'MIXED',
      strengthLabelKm: 'កំពុងផ្ទុក',
      compactTag: '—',
      tools: [],
    };
  }

  const spot =
    typeof liveSpot === 'number' && Number.isFinite(liveSpot) && liveSpot > 0
      ? liveSpot
      : report.bars[report.bars.length - 1]?.close ?? report.op.price;

  // Dynamic OP / MLP deadzone when live spot updates between bar closes
  const opDead = Math.max(report.op.price * 0.00025, 0);
  const opVote: SignalVote =
    spot > report.op.price + opDead
      ? 'BUY'
      : spot < report.op.price - opDead
      ? 'SELL'
      : 'WAIT';

  const mlpDead = Math.max(report.mlp.price * 0.00025, 0);
  const mlpVote: SignalVote =
    spot > report.mlp.price + mlpDead
      ? 'BUY'
      : spot < report.mlp.price - mlpDead
      ? 'SELL'
      : 'WAIT';

  const ccryVote: SignalVote =
    report.ccry.color === 'YELLOW'
      ? 'BUY'
      : report.ccry.color === 'RED'
      ? 'SELL'
      : 'WAIT';

  const ksiVote: SignalVote =
    report.ksi.bias === 'GREEN'
      ? 'BUY'
      : report.ksi.bias === 'RED'
      ? 'SELL'
      : 'WAIT';

  const diamondBlocked =
    report.diamond.qualityLabel === 'FAKEOUT_RISK' ||
    Boolean(report.diamond.trapWarning?.toLowerCase().includes('trap'));
  const diamondVote: SignalVote = diamondBlocked
    ? 'WAIT'
    : report.diamond.position === 'ABOVE'
    ? 'BUY'
    : report.diamond.position === 'BELOW'
    ? 'SELL'
    : 'WAIT';

  const ma30Vote: SignalVote =
    report.ccry.ma30 > 0
      ? spot > report.ccry.ma30
        ? 'BUY'
        : spot < report.ccry.ma30
        ? 'SELL'
        : 'WAIT'
      : 'WAIT';

  const ktScore = report.kTrend?.score ?? 0;
  const kTrendVote: SignalVote =
    report.kTrend
      ? ktScore >= 22
        ? 'BUY'
        : ktScore <= -22
        ? 'SELL'
        : 'WAIT'
      : 'WAIT';

  const htfVote: SignalVote =
    report.htfGate?.bias === 'BULLISH'
      ? 'BUY'
      : report.htfGate?.bias === 'BEARISH'
      ? 'SELL'
      : 'WAIT';

  const zoneVote: SignalVote =
    report.zoneLock?.activeZone?.bias === 'LONG'
      ? 'BUY'
      : report.zoneLock?.activeZone?.bias === 'SHORT'
      ? 'SELL'
      : 'WAIT';

  const synergyVote: SignalVote =
    report.synergy?.weightedBias === 'BULLISH'
      ? 'BUY'
      : report.synergy?.weightedBias === 'BEARISH'
      ? 'SELL'
      : 'WAIT';

  const m5Vote: SignalVote =
    !report.m5Guard || report.m5Guard.status === 'NOISE_LOCKOUT'
      ? 'WAIT'
      : report.m5Guard.m15Bias === 'BULLISH'
      ? 'BUY'
      : report.m5Guard.m15Bias === 'BEARISH'
      ? 'SELL'
      : 'WAIT';

  const newsOk = report.newsGate?.status !== 'BLACKOUT';
  const goodLiq =
    report.sessionGate?.liquidity === 'PRIME' ||
    report.sessionGate?.liquidity === 'HIGH';
  const macroVote: SignalVote =
    !newsOk || !goodLiq
      ? 'WAIT'
      : opVote === 'BUY'
      ? 'BUY'
      : opVote === 'SELL'
      ? 'SELL'
      : 'WAIT';

  const tools: SignalToolVote[] = [
    // Core 5 Rules
    {
      id: 'op',
      group: 'CORE_5',
      label: '01 OP',
      labelKm: '01 OP',
      vote: opVote,
      value: opVote === 'BUY' ? 'ABOVE' : opVote === 'SELL' ? 'BELOW' : 'AT OP',
    },
    {
      id: 'ccry',
      group: 'CORE_5',
      label: '02 CCRY',
      labelKm: '02 10-MA',
      vote: ccryVote,
      value: `${report.ccry.bullMaCount}/10 ${report.ccry.color}`,
    },
    {
      id: 'mlp',
      group: 'CORE_5',
      label: '03 MLP',
      labelKm: '03 MLP',
      vote: mlpVote,
      value: mlpVote === 'BUY' ? 'ABOVE' : mlpVote === 'SELL' ? 'BELOW' : 'AT MLP',
    },
    {
      id: 'ksi',
      group: 'CORE_5',
      label: '04 KSI',
      labelKm: '04 KSI',
      vote: ksiVote,
      value: `${report.ksi.score >= 0 ? '+' : ''}${report.ksi.score}`,
    },
    {
      id: 'diamond',
      group: 'CORE_5',
      label: '05 Diamond',
      labelKm: '05 Diamond',
      vote: diamondVote,
      value: diamondBlocked
        ? 'TRAP/WAIT'
        : `${report.diamond.qualityScore ?? 0}%`,
    },
    // Structure & Regime (4 tools)
    {
      id: 'ma30',
      group: 'STRUCTURE',
      label: '30MA',
      labelKm: '30MA',
      vote: ma30Vote,
      value: ma30Vote === 'BUY' ? 'ABOVE' : ma30Vote === 'SELL' ? 'BELOW' : 'FLAT',
    },
    {
      id: 'ktrend',
      group: 'STRUCTURE',
      label: 'K Trend',
      labelKm: 'K Trend',
      vote: kTrendVote,
      value: report.kTrend ? `${ktScore >= 0 ? '+' : ''}${ktScore}` : '—',
    },
    {
      id: 'htf',
      group: 'STRUCTURE',
      label: report.htfGate ? report.htfGate.targetTf : 'HTF',
      labelKm: report.htfGate ? report.htfGate.targetTf : 'HTF',
      vote: htfVote,
      value: report.htfGate?.trend ?? '—',
    },
    {
      id: 'zonelock',
      group: 'STRUCTURE',
      label: 'Zone Lock',
      labelKm: 'ចាក់សោតំបន់',
      vote: zoneVote,
      value: report.zoneLock?.activeZone
        ? `R#${report.zoneLock.activeZone.revision} ${report.zoneLock.activeZone.bias}`
        : 'WATCH',
    },
    // Execution & Protection (3 tools)
    {
      id: 'playbook',
      group: 'SHIELD',
      label: 'Playbook',
      labelKm: 'យុទ្ធសាស្ត្រ',
      vote: synergyVote,
      value: report.synergy
        ? `${report.synergy.weightedScore}/100`
        : '—',
    },
    {
      id: 'm5shield',
      group: 'SHIELD',
      label: 'M5 Shield',
      labelKm: 'ការពារ M5',
      vote: m5Vote,
      value: report.m5Guard
        ? `${report.m5Guard.passedCount}/${report.m5Guard.totalChecks}`
        : '—',
    },
    {
      id: 'macro',
      group: 'SHIELD',
      label: 'Session/News',
      labelKm: 'វគ្គ/ព័ត៌មាន',
      vote: macroVote,
      value: !newsOk
        ? 'BLACKOUT'
        : report.sessionGate?.liquidity ?? '—',
    },
  ];

  const buyCount = tools.filter((t) => t.vote === 'BUY').length;
  const sellCount = tools.filter((t) => t.vote === 'SELL').length;
  const waitCount = tools.filter((t) => t.vote === 'WAIT').length;

  const core = tools.filter((t) => t.group === 'CORE_5');
  const coreBuy = core.filter((t) => t.vote === 'BUY').length;
  const coreSell = core.filter((t) => t.vote === 'SELL').length;
  const coreWait = core.filter((t) => t.vote === 'WAIT').length;

  const hardBlocked = !newsOk || (report.m5Guard?.active && report.m5Guard.status === 'NOISE_LOCKOUT');
  let dominant: SignalVote = 'WAIT';
  if (!hardBlocked) {
    if (buyCount > sellCount && buyCount >= 5) dominant = 'BUY';
    else if (sellCount > buyCount && sellCount >= 5) dominant = 'SELL';
  }

  const dominantCount =
    dominant === 'BUY' ? buyCount : dominant === 'SELL' ? sellCount : waitCount;
  const agreementPct = Math.round((dominantCount / tools.length) * 100);

  let strengthLabel: SignalToolTally['strengthLabel'] = 'MIXED';
  let strengthLabelKm = 'រង់ចាំ / ចម្រុះ';
  if (hardBlocked) {
    strengthLabel = 'MIXED';
    strengthLabelKm = !newsOk ? 'ផ្អាកព័ត៌មាន' : 'M5 LOCKOUT';
  } else if (dominant === 'BUY' && buyCount >= 9) {
    strengthLabel = 'STRONG BUY';
    strengthLabelKm = 'ទិញខ្លាំង';
  } else if (dominant === 'BUY') {
    strengthLabel = 'BUY BIAS';
    strengthLabelKm = 'ទំនោរទិញ';
  } else if (dominant === 'SELL' && sellCount >= 9) {
    strengthLabel = 'STRONG SELL';
    strengthLabelKm = 'លក់ខ្លាំង';
  } else if (dominant === 'SELL') {
    strengthLabel = 'SELL BIAS';
    strengthLabelKm = 'ទំនោរលក់';
  }

  return {
    total: tools.length,
    buyCount,
    sellCount,
    waitCount,
    coreTotal: 5,
    coreBuy,
    coreSell,
    coreWait,
    dominant,
    dominantCount,
    agreementPct,
    strengthLabel,
    strengthLabelKm,
    compactTag: `${buyCount}B/${sellCount}S/${waitCount}W`,
    tools,
  };
}
