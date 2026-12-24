export type SymbolPair = 'XAUUSD' | 'BTCUSD';
export type Timeframe = 'M5' | 'M15' | 'H1' | 'H4' | 'D1';
export type SignalDirection = 'BUY' | 'SELL' | 'NO_TRADE';
export type EntryType = 'MARKET' | 'LIMIT';
export type SignalOutcome =
  | 'OPEN'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'TP3_HIT'
  | 'SL_HIT'
  | 'EXPIRED'
  | 'CANCELLED';

export interface Candle {
  time: number; // unix ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OrderBookLevel {
  price: number;
  quantity: number;
  side: 'bid' | 'ask';
  notional: number;
}

export interface OrderBookSnapshot {
  symbol: SymbolPair;
  source: string;
  isProxy: boolean;
  proxyNote?: string;
  timestamp: number;
  bestBid: number;
  bestAsk: number;
  spread: number;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

export interface TradeTick {
  id: string;
  price: number;
  quantity: number;
  time: number;
  isBuyerMaker: boolean; // true = seller initiated (hit bid), false = buyer initiated (lifted ask)
}

export interface TickerSnapshot {
  symbol: SymbolPair;
  price: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  source: string;
  isProxy: boolean;
  proxyNote?: string;
  delayed: boolean;
  status: 'LIVE' | 'DELAYED' | 'DEGRADED';
  lastUpdated: number;
}

export interface StructureEvent {
  type: 'HH' | 'HL' | 'LH' | 'LL' | 'BOS' | 'CHoCH';
  direction: 'BULLISH' | 'BEARISH';
  price: number;
  time: number;
  label: string;
}

export interface SupertrendReport {
  direction: 'BULLISH' | 'BEARISH';
  value: number;
  upperBand: number;
  lowerBand: number;
  period: number;
  multiplier: number;
  flippedRecently: boolean;
  distancePct: number;
}

export interface VWAPReport {
  value: number;
  upperBand1: number;
  lowerBand1: number;
  position: 'ABOVE' | 'BELOW' | 'AT_VWAP';
  deviationPct: number;
  barsInSession: number;
  anchorType: 'SESSION_UTC' | 'ROLLING';
}

export interface TechnicalReport {
  rsi14: number;
  macd: {
    macd: number;
    signal: number;
    histogram: number;
  };
  ema: {
    ema20: number;
    ema50: number;
    ema100: number;
    ema200: number;
  };
  emaAlignment: 'BULLISH' | 'BEARISH' | 'MIXED';
  atr14: number;
  atrPct: number;
  supertrend: SupertrendReport;
  vwap: VWAPReport;
  trend: 'UPTREND' | 'DOWNTREND' | 'RANGING';
  structureEvents: StructureEvent[];
  supports: number[];
  resistances: number[];
  score: number; // -100 to +100
  confidence: number; // 0 to 100
  summary: string[];
}

export interface HeatmapRow {
  priceLow: number;
  priceHigh: number;
  midPrice: number;
  bidLiquidity: number;
  askLiquidity: number;
  totalLiquidity: number;
  intensity: number; // 0 to 1
  zoneType: 'BID_WALL' | 'ASK_WALL' | 'HIGH_ACTIVITY' | 'NEUTRAL';
}

export interface HeatmapReport {
  symbol: SymbolPair;
  source: string;
  isProxy: boolean;
  proxyLabel?: string;
  rows: HeatmapRow[];
  imbalancePct: number; // -100 to +100
  strongestBidWall: number | null;
  strongestAskWall: number | null;
  volatilityBySession: Array<{
    session: 'Asia' | 'London' | 'New York';
    avgRangePct: number;
    barCount: number;
  }>;
  score: number; // -100 to +100
  confidence: number; // 0 to 100
  summary: string;
}

export interface FootprintLevel {
  price: number;
  bidVolume: number;
  askVolume: number;
  delta: number;
  totalVolume: number;
  imbalance: 'BUY_IMBALANCE' | 'SELL_IMBALANCE' | 'NONE';
}

export interface FootprintReport {
  symbol: SymbolPair;
  source: string;
  isProxy: boolean;
  proxyLabel?: string;
  levels: FootprintLevel[];
  totalBidVolume: number;
  totalAskVolume: number;
  sessionDelta: number;
  cumulativeDeltaSeries: Array<{
    time: number;
    label: string;
    delta: number;
    cvd: number;
  }>;
  buyImbalanceCount: number;
  sellImbalanceCount: number;
  score: number; // -100 to +100
  confidence: number; // 0 to 100
  summary: string;
}

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  url: string;
  publishedAt: number;
  symbols: SymbolPair[];
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sentimentScore: number; // -100 to +100
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  keywords: string[];
}

export interface NewsReport {
  items: NewsItem[];
  score: number; // -100 to +100
  confidence: number; // 0 to 100
  highImpactActive: boolean;
  noTradeWindow: boolean;
  noTradeReason?: string;
  sourceStatus: 'LIVE' | 'PARTIAL' | 'UNAVAILABLE';
  lastUpdated: number;
  summary: string;
}

export type LLMProvider = 'anthropic' | 'groq' | 'openrouter' | 'gemini';

export interface LLMAnalysis {
  provider: LLMProvider | 'quant_engine' | 'none';
  model: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  score: number; // -100 to +100
  confidence: number; // 0 to 100
  keyLevels: {
    support: number[];
    resistance: number[];
    pivot: number;
  };
  scenario: string;
  invalidation: string;
  reasoning: string[];
  riskWarnings: string[];
  priceGrounded: boolean;
  generatedAt: number;
}

export interface ModuleWeightConfig {
  technical: number;
  heatmap: number;
  footprint: number;
  news: number;
  llm: number;
}

export interface ModuleScoreBreakdown {
  key: 'technical' | 'heatmap' | 'footprint' | 'news' | 'llm';
  label: string;
  score: number; // -100 to +100
  confidence: number; // 0 to 100
  weight: number;
  weightedContribution: number;
  summary: string;
  isProxy?: boolean;
}

export interface TradePlan {
  entryType: EntryType;
  entryPrice: number;
  entryZoneLow: number;
  entryZoneHigh: number;
  stopLoss: number;
  invalidationPrice: number;
  tp1: number;
  tp2: number;
  tp3: number;
  rrTp1: number;
  rrTp2: number;
  rrTp3: number;
  atrRiskMultiple: number;
  passesMinRR: boolean;
  minRRRequired: number;
}

export interface StoredSignal {
  id: string;
  createdAt: number;
  expiresAt: number;
  closedAt?: number;
  symbol: SymbolPair;
  timeframe: Timeframe;
  direction: SignalDirection;
  confidence: number;
  combinedScore: number;
  dataSource: string;
  isProxy: boolean;
  spotPrice: number;
  tradePlan: TradePlan;
  modules: ModuleScoreBreakdown[];
  reasons: string[];
  warnings: string[];
  outcome: SignalOutcome;
  exitPrice?: number;
  realizedRR?: number;
  llmBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  llmScenario?: string;
}

export interface MarketSnapshotResponse {
  symbol: SymbolPair;
  timeframe: Timeframe;
  ticker: TickerSnapshot;
  candles: Candle[];
  technical: TechnicalReport;
  heatmap: HeatmapReport;
  footprint: FootprintReport;
  news: NewsReport;
  activeSignal: StoredSignal | null;
  latestSignal: StoredSignal;
  fiveRuleSystem?: FiveRuleSystemReport;
  weights: ModuleWeightConfig;
  llmConfigured: {
    anthropic: boolean;
    groq: boolean;
    openrouter: boolean;
    gemini: boolean;
    activeProvider: LLMProvider | 'none';
  };
}

export interface RiskCalcInput {
  symbol: SymbolPair;
  balance: number;
  riskPct: number;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  dailyLossPct?: number;
  maxRiskPct?: number;
  minRR?: number;
  volatilityHigh?: boolean;
  newsRiskHigh?: boolean;
}

export interface RiskCalcOutput {
  direction: 'LONG' | 'SHORT';
  riskAmount: number;
  rewardAmount: number;
  riskDistance: number;
  rewardDistance: number;
  rrRatio: number;
  positionSizeUnits: number; // oz for XAUUSD, BTC for BTCUSD
  lotSize: number; // standard 100 oz lots for XAUUSD, BTC units for BTCUSD
  unitLabel: string;
  notionalValue: number;
  warnings: string[];
  allowed: boolean;
}

export interface PerformanceStats {
  totalSignals: number;
  actionableSignals: number;
  closedSignals: number;
  openSignals: number;
  wins: number;
  losses: number;
  expiredOrCancelled: number;
  winRatePct: number;
  avgRR: number;
  profitFactor: number;
  maxDrawdownR: number;
  netR: number;
  equityCurve: Array<{
    index: number;
    time: number;
    label: string;
    symbol: SymbolPair;
    signalR: number;
    cumulativeR: number;
  }>;
  bySymbol: Array<{
    symbol: SymbolPair;
    total: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netR: number;
  }>;
  byTimeframe: Array<{
    timeframe: Timeframe;
    total: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netR: number;
  }>;
  byMonth: Array<{
    month: string;
    total: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netR: number;
  }>;
}

export type AIModuleKind =
  | 'market_analyst'
  | 'order_flow'
  | 'news_sentiment'
  | 'liquidity'
  | 'trade_journal';

export interface AIModuleResult {
  module: AIModuleKind;
  title: string;
  provider: LLMProvider | 'quant_engine';
  model: string;
  symbol: SymbolPair;
  timeframe: Timeframe;
  stance: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CAUTION';
  score: number; // -100 to +100
  confidence: number; // 0 to 100
  headline: string;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  findings: string[];
  actionPlan: string[];
  riskWarnings: string[];
  generatedAt: number;
}

export interface TradeJournalEntry {
  id: string;
  createdAt: number;
  symbol: SymbolPair;
  timeframe: Timeframe;
  direction: 'BUY' | 'SELL' | 'OBSERVATION';
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN';
  note: string;
  aiFeedback?: string;
}

export type DualTimeframeStatus =
  | 'STRONG_BUY'
  | 'STRONG_SELL'
  | 'PARTIAL_BULL'
  | 'PARTIAL_BEAR'
  | 'CONFLICT'
  | 'NEUTRAL';

export interface TimeframeSignalSummary {
  timeframe: Timeframe;
  direction: SignalDirection;
  score: number;
  confidence: number;
  trend: TechnicalReport['trend'];
  emaAlignment: TechnicalReport['emaAlignment'];
  rsi14: number;
  supertrend?: 'BULLISH' | 'BEARISH';
  vwapPosition?: 'ABOVE' | 'BELOW' | 'AT_VWAP';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
}

export interface DualTimeframeReport {
  symbol: SymbolPair;
  primaryTf: Timeframe;
  confirmTf: Timeframe;
  primary: TimeframeSignalSummary;
  confirm: TimeframeSignalSummary;
  status: DualTimeframeStatus;
  aligned: boolean;
  confluenceScore: number;
  confluenceConfidence: number;
  summary: string;
  checklist: Array<{
    label: string;
    primaryVal: string;
    confirmVal: string;
    matched: boolean;
  }>;
  updatedAt: number;
}

export type FiveRuleVerdict =
  | 'BUY_BIG'
  | 'SELL_BIG'
  | 'BUY_SETUP'
  | 'SELL_SETUP'
  | 'WAIT';

export interface FiveRuleChartBar {
  time: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  ma30: number;
  candleColor: 'YELLOW' | 'RED' | 'NEUTRAL';
  bullMaCount: number;
  ksiValue: number; // positive = green (buying), negative = red (selling)
  ksiMagnitude: number; // positive bar height for bottom-anchored histogram
  ksiBias: 'GREEN' | 'RED';
  bullishness: number; // -100 to 0-ish strength oscillator like bottom pane
  bullishnessColor: 'BLUE' | 'LIME' | 'AMBER';
  diamondMarker: 'BULL' | 'BEAR' | null;
  diamondRejected?: 'BULL' | 'BEAR' | null;
  diamondScore?: number;
  diamondReason?: string;
  rangePulse: boolean;
}

export interface FiveRuleItem {
  id: '01' | '02' | '03' | '04' | '05';
  key: 'op' | 'ccry' | 'mlp' | 'ksi' | 'diamond';
  title: string;
  shortTitle: string;
  tagline: string;
  status: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  signalLabel: string;
  valueLabel: string;
  description: string;
}

export interface FiveRuleSystemReport {
  symbol: SymbolPair;
  verdict: FiveRuleVerdict;
  alignedCount: number; // out of 5
  bullCount: number;
  bearCount: number;
  confidence: number; // 0-100
  headline: string;
  explanation: string;
  op: {
    price: number;
    position: 'ABOVE' | 'BELOW' | 'AT_OP';
    distancePct: number;
    ktrLevels: {
      up1: number;
      up2: number;
      up3: number;
      down1: number;
      down2: number;
      down3: number;
    };
  };
  ccry: {
    color: 'YELLOW' | 'RED' | 'MIXED';
    bullMaCount: number; // out of 10
    ma30: number;
    ma30Bias: 'BULLISH' | 'BEARISH';
    bigMoveAlert: boolean;
  };
  mlp: {
    price: number;
    prevDayHigh: number;
    prevDayLow: number;
    position: 'ABOVE' | 'BELOW' | 'AT_MLP';
    dualConfluence: 'BULLISH' | 'BEARISH' | 'MIXED';
    distancePct: number;
    source: 'PREV_DAY_UTC' | 'ROLLING_WINDOW';
  };
  ksi: {
    bias: 'GREEN' | 'RED' | 'NEUTRAL';
    score: number; // -100 to +100
    bullishness: number; // 0 to 100
    strengthLabel: 'STRONG BUYING' | 'BUYING' | 'MIXED' | 'SELLING' | 'STRONG SELLING';
  };
  diamond: {
    resistanceLine: number;
    supportLine: number;
    activeLine: number;
    position: 'ABOVE' | 'BELOW' | 'INSIDE';
    upsideTarget: number;
    downsideTarget: number;
    invalidation?: number;
    confirmedCount?: number;
    filteredFakeCount?: number;
    qualityScore?: number;
    qualityLabel?: 'VERIFIED' | 'MODERATE' | 'FAKEOUT_RISK';
    trapWarning?: string | null;
    filters?: Array<{
      label: string;
      passed: boolean;
      detail: string;
    }>;
  };
  warnings?: string[];
  htfGate?: {
    sourceTf: string;
    targetTf: string;
    trend: 'UPTREND' | 'DOWNTREND' | 'RANGING';
    bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    ema20: number;
    distancePct: number;
    alignment: 'ALIGNED' | 'COUNTER_TREND' | 'NEUTRAL';
    detail: string;
  };
  sessionGate?: {
    session: 'LONDON_NY_OVERLAP' | 'LONDON' | 'NEW_YORK' | 'ASIA' | 'ROLLOVER';
    label: string;
    liquidity: 'PRIME' | 'HIGH' | 'MODERATE' | 'LOW';
    volatilityState: 'EXPANDING' | 'NORMAL' | 'DEAD_CHOP';
    atrRatio: number;
    detail: string;
  };
  newsGate?: {
    status: 'CLEAR' | 'CAUTION' | 'BLACKOUT';
    highImpactActive: boolean;
    noTradeWindow: boolean;
    sentimentScore: number;
    reason: string;
  };
  diamondAudit?: {
    lookbackBars: number;
    forwardBars: number;
    confirmedTotal: number;
    confirmedFollowThroughPct: number;
    confirmedAvgMoveAtr: number;
    blockedTotal: number;
    blockedFollowThroughPct: number;
    blockedAvgMoveAtr: number;
    edgeDeltaPct: number;
    note: string;
  };
  tradeMap?: {
    bias: 'LONG' | 'SHORT' | 'WAIT';
    entryZoneLow: number;
    entryZoneHigh: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    tp3: number;
    rrToTp2: number;
    riskAtrMultiple: number;
  };
  m5Guard?: {
    active: boolean;
    status: 'ARMED_CLEAN' | 'SELECTIVE' | 'NOISE_LOCKOUT';
    score: number; // 0..100
    passedCount: number;
    totalChecks: number;
    opCrossings20: number;
    bodyEfficiencyPct: number;
    m15Bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    h1Bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    twoCloseConfirmed: boolean;
    spikeDetected: boolean;
    summary: string;
    checks: Array<{
      label: string;
      passed: boolean;
      value: string;
      detail: string;
    }>;
  };
  zoneLock?: ZoneLockState;
  kTrend?: KTrendReport;
  synergy?: FiveRuleSynergyReport;
  rules: FiveRuleItem[];
  bars: FiveRuleChartBar[];
  updatedAt: number;
}

export type SetupArchetype =
  | 'CLEAN_BREAKOUT'
  | 'PULLBACK_CONTINUATION'
  | 'MEAN_REVERSION_EXTREME'
  | 'LIQUIDITY_SWEEP'
  | 'DEAD_CHOP'
  | 'BUILDING_BIAS';

export interface FiveRuleSynergyPair {
  id: string;
  pair: string;
  title: string;
  status: 'SYNERGY' | 'CONFLICT' | 'NEUTRAL';
  impact: number; // -15..+15
  summary: string;
}

export interface FiveRuleBacktestBucket {
  label: string;
  minAligned: number;
  maxAligned: number;
  trades: number;
  wins: number;
  losses: number;
  hitRatePct: number;
  avgR: number;
  profitFactor: number;
}

export interface FiveRuleSynergyReport {
  archetype: SetupArchetype;
  archetypeLabel: string;
  archetypeDetail: string;
  weightedScore: number; // 0..100
  weightedBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  riskMultiplier: 0 | 0.25 | 0.5 | 1;
  riskLabel: 'FULL (1.0×)' | 'HALF (0.5×)' | 'PROBE (0.25×)' | 'STAND ASIDE (0.0×)';
  riskReasons: string[];
  nextTrigger: string;
  synergyScore: number; // -100..+100 net pair synergy
  pairs: FiveRuleSynergyPair[];
  backtest: {
    lookbackBars: number;
    horizonBars: number;
    totalSamples: number;
    bestBucketLabel: string;
    buckets: FiveRuleBacktestBucket[];
    note: string;
  };
}

export interface KTrendLevelStat {
  id: 'KTR+2' | 'KTR+1' | 'OP' | 'KTR-1' | 'KTR-2';
  price: number;
  distancePct: number;
  distanceAtr: number;
  position: 'ABOVE' | 'BELOW' | 'AT';
  touches: number;
  bounces: number;
  breaks: number;
  respectRatePct: number;
  role: 'RESISTANCE' | 'SUPPORT' | 'PIVOT';
}

export interface KTrendReport {
  regime: 'STRONG_UPTREND' | 'UPTREND' | 'RANGE_CHOP' | 'DOWNTREND' | 'STRONG_DOWNTREND';
  score: number; // -100..+100
  strengthPct: number; // 0..100
  activeBand: string;
  activeBandLabel: string;
  ma30Slope: 'RISING' | 'FLAT' | 'FALLING';
  ma30SlopePct: number;
  atrRegime: 'EXPANDING' | 'NORMAL' | 'COMPRESSED';
  atrRatio: number;
  dailyRangeUsedPct: number;
  exhaustionState: 'FRESH' | 'MATURE' | 'EXHAUSTED';
  reactionBias: 'CONTINUATION' | 'MEAN_REVERSION' | 'RANGE_WAIT' | 'SQUEEZE_WATCH';
  nextUpLevel: { id: string; price: number; distancePct: number; distanceAtr: number };
  nextDownLevel: { id: string; price: number; distancePct: number; distanceAtr: number };
  levelMatrix: KTrendLevelStat[];
  warnings: string[];
  actionSummary: string;
}

export interface ZoneLockCheck {
  label: string;
  passed: boolean;
  value: string;
  detail: string;
}

export interface LockedZone {
  id: string;
  revision: number;
  symbol: SymbolPair;
  timeframe: Timeframe;
  bias: 'LONG' | 'SHORT';
  lockedAt: number;
  lockedBarTime: number;
  zoneLow: number;
  zoneHigh: number;
  pivot: number;
  breakoutUp: number;
  breakoutDown: number;
  breakBuffer: number;
  invalidation: number;
  tp1: number;
  tp2: number;
  tp3: number;
  rrToTp2: number;
  confidenceAtLock: number;
  alignedAtLock: number;
  reason: string;
}

export interface ZoneBreakRecord {
  revision: number;
  bias: 'LONG' | 'SHORT';
  zoneLow: number;
  zoneHigh: number;
  lockedAt: number;
  brokenAt: number;
  breakPrice: number;
  direction: 'UP' | 'DOWN';
}

export interface ZoneBand {
  low: number;
  high: number;
  mid: number;
  label: string;
  source: string;
}

export interface ZoneLockState {
  status: 'LOCKED' | 'ANALYZING' | 'BROKEN_RECONFIRMING';
  activeZone: LockedZone | null;
  revisionCount: number;
  lastEvent: 'LOCKED' | 'HELD_IMMUTABLE' | 'BROKEN_UP' | 'BROKEN_DOWN' | 'WAITING_CONFIRM';
  lastEventMessage: string;
  distanceToBreakUpPct: number | null;
  distanceToBreakDownPct: number | null;
  insideZone: boolean;
  preEmissionScore: number; // 0..100
  preEmissionPassed: number;
  preEmissionTotal: number;
  grade?: 'A+' | 'A' | 'B' | 'WAIT';
  convictionPct?: number; // 0..100 holistic zone confidence
  barsHeld?: number;
  tp1Hit?: boolean;
  tp2Hit?: boolean;
  demandZone?: ZoneBand;
  supplyZone?: ZoneBand;
  checks: ZoneLockCheck[];
  history: ZoneBreakRecord[];
}
