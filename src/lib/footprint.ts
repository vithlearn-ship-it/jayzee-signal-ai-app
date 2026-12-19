import type { Candle, FootprintLevel, FootprintReport, SymbolPair, TradeTick } from './types.ts';
import { clamp, roundPrice } from './indicators.ts';

export function buildFootprintReport(
  symbol: SymbolPair,
  trades: TradeTick[],
  candles: Candle[],
  source: string,
  isProxy: boolean,
  proxyLabel?: string
): FootprintReport {
  // Real trade-level footprint when trades exist
  if (trades.length >= 20) {
    const prices = trades.map((t) => t.price);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const range = maxP - minP || (symbol === 'XAUUSD' ? 1 : 10);
    const bucketCount = 12;
    const rawStep = range / bucketCount;
    const step = rawStep > 0 ? rawStep : symbol === 'XAUUSD' ? 0.1 : 5;

    const bucketMap = new Map<number, { bid: number; ask: number }>();
    for (let i = 0; i < bucketCount; i++) {
      bucketMap.set(i, { bid: 0, ask: 0 });
    }

    let totalBidVolume = 0;
    let totalAskVolume = 0;

    // Sort chronologically for CVD series
    const sorted = [...trades].sort((a, b) => a.time - b.time);
    const chunkSize = Math.max(1, Math.floor(sorted.length / 16));
    const cumulativeDeltaSeries: FootprintReport['cumulativeDeltaSeries'] = [];
    let cvd = 0;
    let bucketDelta = 0;

    for (let idx = 0; idx < sorted.length; idx++) {
      const t = sorted[idx];
      const bucketIdx = Math.min(
        bucketCount - 1,
        Math.max(0, Math.floor((t.price - minP) / step))
      );
      const entry = bucketMap.get(bucketIdx)!;
      if (t.isBuyerMaker) {
        // Seller initiated -> hit bid
        entry.bid += t.quantity;
        totalBidVolume += t.quantity;
        bucketDelta -= t.quantity;
        cvd -= t.quantity;
      } else {
        // Buyer initiated -> lifted ask
        entry.ask += t.quantity;
        totalAskVolume += t.quantity;
        bucketDelta += t.quantity;
        cvd += t.quantity;
      }

      if ((idx + 1) % chunkSize === 0 || idx === sorted.length - 1) {
        const dt = new Date(t.time);
        const label = `${dt.getUTCHours().toString().padStart(2, '0')}:${dt
          .getUTCMinutes()
          .toString()
          .padStart(2, '0')}`;
        cumulativeDeltaSeries.push({
          time: t.time,
          label,
          delta: Number(bucketDelta.toFixed(4)),
          cvd: Number(cvd.toFixed(4)),
        });
        bucketDelta = 0;
      }
    }

    let buyImbalanceCount = 0;
    let sellImbalanceCount = 0;

    const levels: FootprintLevel[] = Array.from(bucketMap.entries())
      .map(([idx, vol]) => {
        const price = roundPrice(minP + step * (idx + 0.5), symbol);
        const bid = Number(vol.bid.toFixed(4));
        const ask = Number(vol.ask.toFixed(4));
        const delta = Number((ask - bid).toFixed(4));
        const total = bid + ask;
        let imbalance: FootprintLevel['imbalance'] = 'NONE';
        if (total > 0) {
          if (ask >= bid * 2.1 && ask > 0) {
            imbalance = 'BUY_IMBALANCE';
            buyImbalanceCount++;
          } else if (bid >= ask * 2.1 && bid > 0) {
            imbalance = 'SELL_IMBALANCE';
            sellImbalanceCount++;
          }
        }
        return {
          price,
          bidVolume: bid,
          askVolume: ask,
          delta,
          totalVolume: Number(total.toFixed(4)),
          imbalance,
        };
      })
      .reverse();

    const sessionDelta = Number((totalAskVolume - totalBidVolume).toFixed(4));
    const totalVol = totalAskVolume + totalBidVolume;
    const deltaPct = totalVol > 0 ? (sessionDelta / totalVol) * 100 : 0;
    const imbalanceBias = (buyImbalanceCount - sellImbalanceCount) * 8;
    const score = Math.round(clamp(deltaPct * 1.9 + imbalanceBias, -100, 100));
    const confidence = Math.round(clamp(46 + Math.abs(deltaPct) * 0.9, 40, 92));

    return {
      symbol,
      source,
      isProxy,
      proxyLabel,
      levels,
      totalBidVolume: Number(totalBidVolume.toFixed(4)),
      totalAskVolume: Number(totalAskVolume.toFixed(4)),
      sessionDelta,
      cumulativeDeltaSeries,
      buyImbalanceCount,
      sellImbalanceCount,
      score,
      confidence,
      summary:
        sessionDelta > 0
          ? `Aggressive buyers lifted asks (+${deltaPct.toFixed(1)}% net delta) with ${buyImbalanceCount} buy imbalances.`
          : `Aggressive sellers hit bids (${deltaPct.toFixed(1)}% net delta) with ${sellImbalanceCount} sell imbalances.`,
    };
  }

  // Fallback proxy built from candle body vs wick pressure
  const slice = candles.slice(-24);
  const cumulativeDeltaSeries: FootprintReport['cumulativeDeltaSeries'] = [];
  let cvd = 0;
  let totalBidVolume = 0;
  let totalAskVolume = 0;

  const prices = slice.flatMap((c) => [c.low, c.high]);
  const minP = prices.length ? Math.min(...prices) : 0;
  const maxP = prices.length ? Math.max(...prices) : 1;
  const bucketCount = 10;
  const step = (maxP - minP) / bucketCount || 1;
  const buckets = Array.from({ length: bucketCount }, () => ({ bid: 0, ask: 0 }));

  for (const c of slice) {
    const range = c.high - c.low || 1e-6;
    const buyRatio = clamp((c.close - c.low) / range, 0.05, 0.95);
    const askVol = c.volume * buyRatio;
    const bidVol = c.volume * (1 - buyRatio);
    totalAskVolume += askVol;
    totalBidVolume += bidVol;
    const delta = askVol - bidVol;
    cvd += delta;

    const dt = new Date(c.time);
    cumulativeDeltaSeries.push({
      time: c.time,
      label: `${dt.getUTCHours().toString().padStart(2, '0')}:${dt
        .getUTCMinutes()
        .toString()
        .padStart(2, '0')}`,
      delta: Number(delta.toFixed(2)),
      cvd: Number(cvd.toFixed(2)),
    });

    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((c.close - minP) / step)));
    buckets[idx].ask += askVol;
    buckets[idx].bid += bidVol;
  }

  let buyImbalanceCount = 0;
  let sellImbalanceCount = 0;
  const levels: FootprintLevel[] = buckets
    .map((b, idx) => {
      const imbalance: FootprintLevel['imbalance'] =
        b.ask > b.bid * 1.8 && b.ask > 0
          ? (buyImbalanceCount++, 'BUY_IMBALANCE')
          : b.bid > b.ask * 1.8 && b.bid > 0
          ? (sellImbalanceCount++, 'SELL_IMBALANCE')
          : 'NONE';
      return {
        price: roundPrice(minP + step * (idx + 0.5), symbol),
        bidVolume: Number(b.bid.toFixed(2)),
        askVolume: Number(b.ask.toFixed(2)),
        delta: Number((b.ask - b.bid).toFixed(2)),
        totalVolume: Number((b.bid + b.ask).toFixed(2)),
        imbalance,
      };
    })
    .reverse();

  const totalVol = totalAskVolume + totalBidVolume;
  const deltaPct = totalVol > 0 ? ((totalAskVolume - totalBidVolume) / totalVol) * 100 : 0;

  return {
    symbol,
    source: 'Candle Delta Proxy',
    isProxy: true,
    proxyLabel:
      'Proxy estimated from OHLCV close-location buying/selling pressure (tick-level trade tape unavailable).',
    levels,
    totalBidVolume: Number(totalBidVolume.toFixed(2)),
    totalAskVolume: Number(totalAskVolume.toFixed(2)),
    sessionDelta: Number((totalAskVolume - totalBidVolume).toFixed(2)),
    cumulativeDeltaSeries,
    buyImbalanceCount,
    sellImbalanceCount,
    score: Math.round(clamp(deltaPct * 1.6, -100, 100)),
    confidence: 48,
    summary: `Candle-delta proxy indicates ${deltaPct >= 0 ? 'net buying' : 'net selling'} pressure (${deltaPct.toFixed(1)}%).`,
  };
}
