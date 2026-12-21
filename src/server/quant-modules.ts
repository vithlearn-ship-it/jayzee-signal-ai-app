import { computePerformanceStats } from '../lib/tracking.ts';
import type {
  AIModuleKind,
  AIModuleResult,
  LLMAnalysis,
  MarketSnapshotResponse,
  StoredSignal,
  SymbolPair,
  TradeJournalEntry,
} from '../lib/types.ts';

function fmt(val: number, symbol: SymbolPair): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  })}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function scoreToStance(
  score: number,
  caution = false
): AIModuleResult['stance'] {
  if (caution) return 'CAUTION';
  if (score >= 18) return 'BULLISH';
  if (score <= -18) return 'BEARISH';
  return 'NEUTRAL';
}

export function buildQuantMarketAnalysis(
  snapshot: MarketSnapshotResponse
): LLMAnalysis {
  const { symbol, timeframe, ticker, technical, heatmap, footprint, news, latestSignal } = snapshot;
  const spot = ticker.price;
  const score = clamp(Math.round(latestSignal.combinedScore), -100, 100);
  const bias: LLMAnalysis['bias'] =
    score >= 18 ? 'BULLISH' : score <= -18 ? 'BEARISH' : 'NEUTRAL';
  const confidence = clamp(Math.round(latestSignal.confidence), 0, 100);

  const supports =
    technical.supports.length > 0
      ? technical.supports.slice(0, 2)
      : [Number((spot - technical.atr14).toFixed(2))];
  const resistances =
    technical.resistances.length > 0
      ? technical.resistances.slice(0, 2)
      : [Number((spot + technical.atr14).toFixed(2))];

  const scenario =
    bias === 'BULLISH'
      ? `${symbol} ${timeframe} shows constructive bullish alignment (${technical.trend}, ${technical.emaAlignment} EMAs, score +${score}). Watch for dip continuation above ${fmt(supports[0], symbol)} toward ${fmt(resistances[0], symbol)} and ${fmt(latestSignal.tradePlan.tp2, symbol)}.`
      : bias === 'BEARISH'
      ? `${symbol} ${timeframe} shows bearish pressure (${technical.trend}, ${technical.emaAlignment} EMAs, score ${score}). Watch for rejection below ${fmt(resistances[0], symbol)} targeting ${fmt(supports[0], symbol)} and ${fmt(latestSignal.tradePlan.tp2, symbol)}.`
      : `${symbol} ${timeframe} is mixed/ranging (score ${score > 0 ? `+${score}` : score}, RSI ${technical.rsi14.toFixed(1)}). Wait for a clean break outside ${fmt(supports[0], symbol)}–${fmt(resistances[0], symbol)} before committing risk.`;

  const invalidation =
    bias === 'BULLISH'
      ? `Bullish thesis invalidates on a decisive ${timeframe} close below ${fmt(latestSignal.tradePlan.stopLoss, symbol)} (structure / ATR stop).`
      : bias === 'BEARISH'
      ? `Bearish thesis invalidates on a decisive ${timeframe} close above ${fmt(latestSignal.tradePlan.stopLoss, symbol)} (structure / ATR stop).`
      : `Stay flat while price remains trapped inside ${fmt(supports[0], symbol)} and ${fmt(resistances[0], symbol)} without volume expansion.`;

  const reasoning = [
    `Technical score ${technical.score > 0 ? `+${technical.score}` : technical.score}: RSI(14) ${technical.rsi14.toFixed(1)}, MACD histogram ${technical.macd.histogram.toFixed(2)}, ATR ${fmt(technical.atr14, symbol)} (${technical.atrPct.toFixed(2)}%).`,
    `Supertrend (10,3) is ${technical.supertrend.direction} at ${fmt(technical.supertrend.value, symbol)}${technical.supertrend.flippedRecently ? ' (fresh flip)' : ''}; price sits ${technical.vwap.position.replace('_', ' ')} VWAP ${fmt(technical.vwap.value, symbol)} (${technical.vwap.deviationPct >= 0 ? '+' : ''}${technical.vwap.deviationPct.toFixed(2)}%).`,
    `Order-book liquidity score ${heatmap.score > 0 ? `+${heatmap.score}` : heatmap.score}: bid/ask imbalance ${heatmap.imbalancePct > 0 ? `+${heatmap.imbalancePct.toFixed(1)}%` : `${heatmap.imbalancePct.toFixed(1)}%`}${heatmap.strongestBidWall ? `, bid wall ${fmt(heatmap.strongestBidWall, symbol)}` : ''}${heatmap.strongestAskWall ? `, ask wall ${fmt(heatmap.strongestAskWall, symbol)}` : ''}.`,
    `Order-flow footprint score ${footprint.score > 0 ? `+${footprint.score}` : footprint.score}: session delta ${footprint.sessionDelta > 0 ? `+${footprint.sessionDelta.toFixed(2)}` : footprint.sessionDelta.toFixed(2)} (${footprint.buyImbalanceCount} buy vs ${footprint.sellImbalanceCount} sell imbalances).`,
    `Macro news score ${news.score > 0 ? `+${news.score}` : news.score}: ${news.items.length} scanned headlines (${news.highImpactActive ? 'high-impact catalyst active' : 'no active high-impact block'}).`,
  ];

  const riskWarnings: string[] = [];
  if (ticker.isProxy && ticker.proxyNote) riskWarnings.push(ticker.proxyNote);
  if (news.noTradeWindow) riskWarnings.push(news.noTradeReason || 'High-impact macro news window detected.');
  if (!latestSignal.tradePlan.passesMinRR) {
    riskWarnings.push(`Setup R:R is below the minimum threshold (1:${latestSignal.tradePlan.minRRRequired}).`);
  }
  riskWarnings.push('Deterministic rule-based synthesis computed directly from live data (no external LLM key required).');

  return {
    provider: 'quant_engine',
    model: 'deterministic-v1',
    bias,
    score,
    confidence,
    keyLevels: {
      support: supports,
      resistance: resistances,
      pivot: spot,
    },
    scenario,
    invalidation,
    reasoning,
    riskWarnings,
    priceGrounded: true,
    generatedAt: Date.now(),
  };
}

export function buildQuantModuleReport(params: {
  module: AIModuleKind;
  snapshot: MarketSnapshotResponse;
  signals: StoredSignal[];
  journalEntries: TradeJournalEntry[];
  journalNote?: string;
}): AIModuleResult {
  const { module, snapshot, signals, journalEntries, journalNote } = params;
  const { symbol, timeframe, ticker, technical, heatmap, footprint, news, latestSignal } = snapshot;
  const spot = ticker.price;

  if (module === 'market_analyst') {
    const score = clamp(Math.round((technical.score + latestSignal.combinedScore) / 2), -100, 100);
    const regime =
      technical.trend === 'RANGING'
        ? 'Range-Bound'
        : technical.atrPct >= (symbol === 'XAUUSD' ? 0.85 : 2.5)
        ? 'High-Volatility Trend'
        : 'Trending Structure';
    const stance = scoreToStance(score);
    const sup = technical.supports[0];
    const res = technical.resistances[0];

    return {
      module,
      title: 'AI Market Analyst (Quant Engine)',
      provider: 'quant_engine',
      model: 'deterministic-v1',
      symbol,
      timeframe,
      stance,
      score,
      confidence: clamp(Math.round(technical.confidence), 0, 100),
      headline: `${symbol} ${timeframe}: ${regime} · ${stance} bias (${fmt(spot, symbol)})`,
      summary: `Computed directly from live ${ticker.source} candles. EMA alignment is ${technical.emaAlignment}, RSI(14) stands at ${technical.rsi14.toFixed(1)}, and the combined multi-module engine signals ${latestSignal.direction.replace('_', ' ')} at ${latestSignal.confidence}% confidence.`,
      metrics: [
        { label: 'Spot Price', value: fmt(spot, symbol) },
        { label: 'Supertrend (10,3)', value: `${technical.supertrend.direction} · ${fmt(technical.supertrend.value, symbol)}` },
        { label: 'VWAP Bias', value: `${technical.vwap.position.replace('_', ' ')} · ${fmt(technical.vwap.value, symbol)}` },
        { label: 'Trend / EMA', value: `${technical.trend} / ${technical.emaAlignment}` },
        { label: 'RSI (14)', value: technical.rsi14.toFixed(1) },
        { label: 'ATR (14)', value: `${fmt(technical.atr14, symbol)} (${technical.atrPct.toFixed(2)}%)` },
        { label: 'Support', value: sup ? fmt(sup, symbol) : '—' },
        { label: 'Resistance', value: res ? fmt(res, symbol) : '—' },
      ],
      findings: [
        `Supertrend (10,3) is ${technical.supertrend.direction} at ${fmt(technical.supertrend.value, symbol)} (${technical.supertrend.distancePct >= 0 ? '+' : ''}${technical.supertrend.distancePct.toFixed(2)}% from spot)${technical.supertrend.flippedRecently ? ' with a fresh trend flip' : ''}.`,
        `VWAP (${technical.vwap.anchorType === 'SESSION_UTC' ? 'UTC Session' : 'Rolling'}) sits at ${fmt(technical.vwap.value, symbol)} with ±1σ bands ${fmt(technical.vwap.lowerBand1, symbol)}–${fmt(technical.vwap.upperBand1, symbol)}.`,
        `MACD line ${technical.macd.macd.toFixed(2)} vs signal ${technical.macd.signal.toFixed(2)} (histogram ${technical.macd.histogram.toFixed(2)}).`,
        `EMA stack: 20=${fmt(technical.ema.ema20, symbol)}, 50=${fmt(technical.ema.ema50, symbol)}, 200=${fmt(technical.ema.ema200, symbol)}.`,
        technical.structureEvents.length > 0
          ? `Latest structure event: ${technical.structureEvents[0].label} (${technical.structureEvents[0].direction}) at ${fmt(technical.structureEvents[0].price, symbol)}.`
          : 'No fresh BOS/CHoCH break printed in the latest lookback window.',
        `Engine trade plan entry ${fmt(latestSignal.tradePlan.entryPrice, symbol)}, SL ${fmt(latestSignal.tradePlan.stopLoss, symbol)}, TP1 ${fmt(latestSignal.tradePlan.tp1, symbol)}.`,
      ],
      actionPlan: [
        `Respect invalidation at ${fmt(latestSignal.tradePlan.stopLoss, symbol)} before scaling into any ${timeframe} setup.`,
        sup && res
          ? `Monitor breakout/rejection reaction around ${fmt(sup, symbol)} (support) and ${fmt(res, symbol)} (resistance).`
          : `Confirm momentum with a candle close beyond 1× ATR (${fmt(technical.atr14, symbol)}).`,
        'Use the Risk Calculator to enforce ≤1–2% account risk per trade.',
      ],
      riskWarnings: [
        ...(ticker.isProxy && ticker.proxyNote ? [ticker.proxyNote] : []),
        ...(news.noTradeWindow ? [news.noTradeReason || 'High-impact news caution active.'] : []),
        'Generated by the built-in free rule-based Quantitative Engine (no external paid LLM key required).',
      ],
      generatedAt: Date.now(),
    };
  }

  if (module === 'order_flow') {
    const score = clamp(Math.round(footprint.score), -100, 100);
    const ratio =
      footprint.totalAskVolume > 0
        ? footprint.totalBidVolume / footprint.totalAskVolume
        : 1;
    const cvdSeries = footprint.cumulativeDeltaSeries;
    const cvdTrend =
      cvdSeries.length >= 2
        ? cvdSeries[cvdSeries.length - 1].cvd - cvdSeries[0].cvd
        : 0;
    const stance = scoreToStance(score);

    return {
      module,
      title: 'Order Flow AI (Quant Engine)',
      provider: 'quant_engine',
      model: 'deterministic-v1',
      symbol,
      timeframe,
      stance,
      score,
      confidence: clamp(Math.round(footprint.confidence), 0, 100),
      headline: `Session Delta ${footprint.sessionDelta >= 0 ? '+' : ''}${footprint.sessionDelta.toFixed(2)} · ${footprint.buyImbalanceCount} Buy / ${footprint.sellImbalanceCount} Sell Imbalances`,
      summary: `Live tape & footprint flow for ${symbol} (${footprint.source}) shows ${
        footprint.sessionDelta >= 0 ? 'net aggressive buying' : 'net aggressive selling'
      }. Cumulative Volume Delta (CVD) slope is ${cvdTrend >= 0 ? 'rising' : 'falling'} (${cvdTrend.toFixed(2)}).`,
      metrics: [
        { label: 'Session Delta', value: `${footprint.sessionDelta >= 0 ? '+' : ''}${footprint.sessionDelta.toFixed(2)}` },
        { label: 'CVD Slope', value: `${cvdTrend >= 0 ? '+' : ''}${cvdTrend.toFixed(2)}` },
        { label: 'Bid Volume', value: footprint.totalBidVolume.toFixed(2) },
        { label: 'Ask Volume', value: footprint.totalAskVolume.toFixed(2) },
        { label: 'Bid / Ask Ratio', value: `${ratio.toFixed(2)}x` },
        { label: 'Imbalances', value: `${footprint.buyImbalanceCount}B / ${footprint.sellImbalanceCount}S` },
      ],
      findings: [
        footprint.summary,
        cvdTrend > 0 && technical.trend === 'DOWNTREND'
          ? 'Divergence alert: rising CVD during downtrend suggests possible passive bid absorption.'
          : cvdTrend < 0 && technical.trend === 'UPTREND'
          ? 'Divergence alert: falling CVD during uptrend suggests possible aggressive supply/distribution.'
          : 'CVD direction aligns with the prevailing price structure.',
        footprint.levels.length > 0
          ? `Highest-volume footprint node sits near ${fmt(
              [...footprint.levels].sort((a, b) => b.totalVolume - a.totalVolume)[0].price,
              symbol
            )}.`
          : 'Waiting for deeper tick aggregation across footprint levels.',
      ],
      actionPlan: [
        footprint.sessionDelta >= 0
          ? 'Wait for sell-side pullback exhaustion before aligning long entries with positive CVD.'
          : 'Wait for weak buyer bounces into supply before aligning short entries with negative CVD.',
        'Cross-check the 3D Footprint delta front row on the Dashboard to spot sudden volume spikes.',
      ],
      riskWarnings: [
        ...(footprint.isProxy && footprint.proxyLabel ? [footprint.proxyLabel] : []),
        'Generated by the built-in free rule-based Quantitative Engine (no external paid LLM key required).',
      ],
      generatedAt: Date.now(),
    };
  }

  if (module === 'news_sentiment') {
    const score = clamp(Math.round(news.score), -100, 100);
    const bullCount = news.items.filter((i) => i.sentiment === 'BULLISH').length;
    const bearCount = news.items.filter((i) => i.sentiment === 'BEARISH').length;
    const highCount = news.items.filter((i) => i.impact === 'HIGH').length;
    const stance = scoreToStance(score, news.noTradeWindow);

    return {
      module,
      title: 'News Sentiment AI (Quant Engine)',
      provider: 'quant_engine',
      model: 'deterministic-v1',
      symbol,
      timeframe,
      stance,
      score,
      confidence: clamp(Math.round(news.confidence), 0, 100),
      headline: news.noTradeWindow
        ? 'High-Impact Macro Event Caution Active'
        : `${news.items.length} Live Headlines Scanned · ${bullCount} Bullish / ${bearCount} Bearish`,
      summary: news.summary,
      metrics: [
        { label: 'Feed Status', value: news.sourceStatus },
        { label: 'Headlines', value: String(news.items.length) },
        { label: 'Bullish', value: String(bullCount) },
        { label: 'Bearish', value: String(bearCount) },
        { label: 'High Impact', value: String(highCount) },
        { label: 'No-Trade Guard', value: news.noTradeWindow ? 'ACTIVE' : 'Clear' },
      ],
      findings:
        news.items.length > 0
          ? news.items.slice(0, 4).map((item) => `[${item.impact} · ${item.sentiment}] ${item.title} (${item.source})`)
          : ['No fresh RSS headlines returned in the latest poll window.'],
      actionPlan: [
        news.noTradeWindow
          ? 'Reduce size or pause fresh entries until post-release volatility cools down.'
          : 'No active macro block; continue confirming technical triggers with order-book liquidity.',
        'Recheck News Sentiment prior to major London/New York session opens (CPI, NFP, FOMC).',
      ],
      riskWarnings: [
        ...(news.noTradeReason ? [news.noTradeReason] : []),
        'Generated from live allowlisted RSS feeds using keyword/impact scoring (no external paid LLM key required).',
      ],
      generatedAt: Date.now(),
    };
  }

  if (module === 'liquidity') {
    const score = clamp(Math.round(heatmap.score), -100, 100);
    const stance = scoreToStance(score);
    const topSession = [...heatmap.volatilityBySession].sort(
      (a, b) => b.avgRangePct - a.avgRangePct
    )[0];

    return {
      module,
      title: 'Liquidity AI (Quant Engine)',
      provider: 'quant_engine',
      model: 'deterministic-v1',
      symbol,
      timeframe,
      stance,
      score,
      confidence: clamp(Math.round(heatmap.confidence), 0, 100),
      headline: `Book Imbalance ${heatmap.imbalancePct >= 0 ? '+' : ''}${heatmap.imbalancePct.toFixed(1)}% · Peak Session: ${topSession?.session ?? '—'}`,
      summary: heatmap.summary,
      metrics: [
        { label: 'Book Imbalance', value: `${heatmap.imbalancePct >= 0 ? '+' : ''}${heatmap.imbalancePct.toFixed(1)}%` },
        { label: 'Strongest Bid Wall', value: heatmap.strongestBidWall ? fmt(heatmap.strongestBidWall, symbol) : '—' },
        { label: 'Strongest Ask Wall', value: heatmap.strongestAskWall ? fmt(heatmap.strongestAskWall, symbol) : '—' },
        { label: 'Liquidity Score', value: `${score >= 0 ? '+' : ''}${score}` },
        { label: 'Peak Volatility', value: topSession ? `${topSession.session} (${topSession.avgRangePct.toFixed(2)}%)` : '—' },
        { label: 'Depth Buckets', value: String(heatmap.rows.length) },
      ],
      findings: [
        heatmap.strongestBidWall
          ? `Major resting bid wall near ${fmt(heatmap.strongestBidWall, symbol)} acts as potential support / stop-sweep magnet.`
          : 'No dominant single bid wall detected in current order-book depth.',
        heatmap.strongestAskWall
          ? `Major resting ask wall near ${fmt(heatmap.strongestAskWall, symbol)} acts as potential resistance / liquidity target.`
          : 'No dominant single ask wall detected in current order-book depth.',
        ...heatmap.volatilityBySession.map(
          (s) => `${s.session} session avg bar range: ${s.avgRangePct.toFixed(2)}% across ${s.barCount} candles.`
        ),
      ],
      actionPlan: [
        heatmap.strongestBidWall
          ? `Avoid tight stop-losses directly on top of ${fmt(heatmap.strongestBidWall, symbol)}; allow buffer beyond the sweep zone.`
          : 'Place stops beyond recent swing structure plus ATR volatility buffer.',
        heatmap.strongestAskWall
          ? `Consider partial take-profit near ${fmt(heatmap.strongestAskWall, symbol)} where resting supply concentrates.`
          : 'Scale out systematically at TP1–TP3 structure targets.',
      ],
      riskWarnings: [
        ...(heatmap.isProxy && heatmap.proxyLabel ? [heatmap.proxyLabel] : []),
        'Resting order-book walls can be pulled rapidly during high-volatility news spikes.',
        'Generated by the built-in free rule-based Quantitative Engine (no external paid LLM key required).',
      ],
      generatedAt: Date.now(),
    };
  }

  // trade_journal
  const stats = computePerformanceStats(signals);
  const winsFromNotes = journalEntries.filter((j) => j.outcome === 'WIN').length;
  const lossesFromNotes = journalEntries.filter((j) => j.outcome === 'LOSS').length;
  const totalNotes = journalEntries.length;
  const perfScore =
    stats.closedSignals === 0
      ? 0
      : clamp(Math.round((stats.winRatePct - 50) * 1.4 + stats.netR * 6), -100, 100);
  const stance: AIModuleResult['stance'] =
    stats.closedSignals < 3
      ? 'NEUTRAL'
      : stats.profitFactor >= 1.25
      ? 'BULLISH'
      : stats.profitFactor < 0.9
      ? 'CAUTION'
      : 'NEUTRAL';

  const bestSymbol = [...stats.bySymbol].sort((a, b) => b.netR - a.netR)[0];
  const bestTf = [...stats.byTimeframe].sort((a, b) => b.netR - a.netR)[0];

  return {
    module,
    title: 'AI Trade Journal (Quant Coach)',
    provider: 'quant_engine',
    model: 'deterministic-v1',
    symbol,
    timeframe,
    stance,
    score: perfScore,
    confidence: clamp(Math.min(95, stats.closedSignals * 10 + 35), 35, 95),
    headline:
      stats.closedSignals > 0
        ? `Win Rate ${stats.winRatePct.toFixed(1)}% · Net ${stats.netR >= 0 ? '+' : ''}${stats.netR.toFixed(2)}R across ${stats.closedSignals} Closed Signals`
        : `${stats.totalSignals} Stored Signals · ${totalNotes} Personal Journal Notes Logged`,
    summary:
      stats.closedSignals > 0
        ? `Performance audit computed strictly from your real stored outcomes (PF ${stats.profitFactor.toFixed(2)}, Avg R:R ${stats.avgRR.toFixed(2)}, Max DD ${stats.maxDrawdownR.toFixed(2)}R).${journalNote?.trim() ? ` Current focus note reviewed: "${journalNote.trim().slice(0, 120)}".` : ''}`
        : `You have ${stats.totalSignals} saved signals (${stats.openSignals} open) and ${totalNotes} manual journal entries (${winsFromNotes}W / ${lossesFromNotes}L). Once signals hit TP/SL, live win-rate and drawdown coaching populates automatically.`,
    metrics: [
      { label: 'Closed Signals', value: String(stats.closedSignals) },
      { label: 'Win Rate', value: `${stats.winRatePct.toFixed(1)}%` },
      { label: 'Profit Factor', value: stats.profitFactor.toFixed(2) },
      { label: 'Net Return', value: `${stats.netR >= 0 ? '+' : ''}${stats.netR.toFixed(2)}R` },
      { label: 'Max Drawdown', value: `${stats.maxDrawdownR.toFixed(2)}R` },
      { label: 'Journal Notes', value: `${totalNotes} (${winsFromNotes}W/${lossesFromNotes}L)` },
    ],
    findings: [
      bestSymbol && bestSymbol.total > 0
        ? `Top pair by Net R: ${bestSymbol.symbol} (${bestSymbol.netR >= 0 ? '+' : ''}${bestSymbol.netR.toFixed(2)}R, ${bestSymbol.winRatePct.toFixed(1)}% win rate).`
        : 'Log more closed XAUUSD/BTCUSD signals to rank pair performance.',
      bestTf && bestTf.total > 0
        ? `Top timeframe by Net R: ${bestTf.timeframe} (${bestTf.netR >= 0 ? '+' : ''}${bestTf.netR.toFixed(2)}R across ${bestTf.total} setups).`
        : 'Track multiple timeframes (M15/H1/H4) to identify your highest-expectancy window.',
      journalNote?.trim()
        ? `Reviewed current trader note (${journalNote.trim().length} chars): verify entry obeyed your planned invalidation and 1:1.5+ R:R rule.`
        : journalEntries.length > 0
        ? `Latest saved lesson (${journalEntries[0].symbol} ${journalEntries[0].outcome}): "${journalEntries[0].note.slice(0, 140)}"`
        : 'Write a setup/emotion note on the right to build your personal discipline log.',
    ],
    actionPlan: [
      stats.maxDrawdownR >= 3
        ? 'Drawdown exceeds 3R — temporarily halve position risk per trade until 3 consecutive disciplined wins.'
        : 'Keep per-trade risk strictly fixed (0.5%–1.5%) and avoid chasing missed entries.',
      'Before every entry, record direction, invalidation level, and emotional state in the Trade Journal Log.',
      'Review losing outcomes weekly to tag rule breaks versus normal statistical variance.',
    ],
    riskWarnings: [
      'Audit is strictly computed from real stored signals & journal notes in this workspace — zero simulated stats.',
      'Generated by the built-in free rule-based Quantitative Engine (no external paid LLM key required).',
    ],
    generatedAt: Date.now(),
  };
}
