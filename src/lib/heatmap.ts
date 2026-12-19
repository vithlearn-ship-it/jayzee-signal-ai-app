import type { Candle, HeatmapReport, HeatmapRow, OrderBookSnapshot, SymbolPair } from './types.ts';
import { clamp, roundPrice } from './indicators.ts';

function computeSessionVolatility(candles: Candle[]) {
  const buckets: Record<'Asia' | 'London' | 'New York', number[]> = {
    Asia: [],
    London: [],
    'New York': [],
  };

  for (const c of candles) {
    const hourUtc = new Date(c.time).getUTCHours();
    const rangePct = c.open > 0 ? ((c.high - c.low) / c.open) * 100 : 0;
    if (hourUtc >= 0 && hourUtc < 8) {
      buckets.Asia.push(rangePct);
    } else if (hourUtc >= 8 && hourUtc < 13) {
      buckets.London.push(rangePct);
    } else {
      buckets['New York'].push(rangePct);
    }
  }

  return (['Asia', 'London', 'New York'] as const).map((session) => {
    const list = buckets[session];
    const avg = list.length > 0 ? list.reduce((a, b) => a + b, 0) / list.length : 0;
    return {
      session,
      avgRangePct: Number(avg.toFixed(3)),
      barCount: list.length,
    };
  });
}

export function buildHeatmapReport(
  symbol: SymbolPair,
  orderBook: OrderBookSnapshot | null,
  candles: Candle[]
): HeatmapReport {
  const volatilityBySession = computeSessionVolatility(candles);

  if (orderBook && (orderBook.bids.length > 0 || orderBook.asks.length > 0)) {
    const allLevels = [...orderBook.bids, ...orderBook.asks];
    const minP = Math.min(...allLevels.map((l) => l.price));
    const maxP = Math.max(...allLevels.map((l) => l.price));
    const bucketCount = 14;
    const step = (maxP - minP) / bucketCount || 1;

    const rawRows: HeatmapRow[] = [];
    for (let i = 0; i < bucketCount; i++) {
      const priceLow = minP + step * i;
      const priceHigh = priceLow + step;
      const midPrice = (priceLow + priceHigh) / 2;
      let bidLiquidity = 0;
      let askLiquidity = 0;

      for (const lvl of orderBook.bids) {
        if (
          lvl.price >= priceLow &&
          (i === bucketCount - 1 ? lvl.price <= priceHigh : lvl.price < priceHigh)
        ) {
          bidLiquidity += lvl.notional;
        }
      }
      for (const lvl of orderBook.asks) {
        if (
          lvl.price >= priceLow &&
          (i === bucketCount - 1 ? lvl.price <= priceHigh : lvl.price < priceHigh)
        ) {
          askLiquidity += lvl.notional;
        }
      }

      rawRows.push({
        priceLow: roundPrice(priceLow, symbol),
        priceHigh: roundPrice(priceHigh, symbol),
        midPrice: roundPrice(midPrice, symbol),
        bidLiquidity: Math.round(bidLiquidity),
        askLiquidity: Math.round(askLiquidity),
        totalLiquidity: Math.round(bidLiquidity + askLiquidity),
        intensity: 0,
        zoneType: 'NEUTRAL',
      });
    }

    const maxLiq = Math.max(...rawRows.map((r) => r.totalLiquidity), 1);
    const totalBid = rawRows.reduce((s, r) => s + r.bidLiquidity, 0);
    const totalAsk = rawRows.reduce((s, r) => s + r.askLiquidity, 0);
    const totalAll = totalBid + totalAsk;

    let strongestBid: HeatmapRow | null = null;
    let strongestAsk: HeatmapRow | null = null;

    const rows = rawRows
      .map((r) => {
        const intensity = r.totalLiquidity / maxLiq;
        let zoneType: HeatmapRow['zoneType'] = 'NEUTRAL';
        if (intensity >= 0.55) {
          if (r.bidLiquidity > r.askLiquidity * 1.4) zoneType = 'BID_WALL';
          else if (r.askLiquidity > r.bidLiquidity * 1.4) zoneType = 'ASK_WALL';
          else zoneType = 'HIGH_ACTIVITY';
        }
        const out = { ...r, intensity: Number(intensity.toFixed(3)), zoneType };
        if (!strongestBid || r.bidLiquidity > strongestBid.bidLiquidity) strongestBid = out;
        if (!strongestAsk || r.askLiquidity > strongestAsk.askLiquidity) strongestAsk = out;
        return out;
      })
      .reverse();

    const imbalancePct = totalAll > 0 ? ((totalBid - totalAsk) / totalAll) * 100 : 0;
    const score = Math.round(clamp(imbalancePct * 1.8, -100, 100));
    const confidence = Math.round(clamp(45 + Math.abs(imbalancePct) * 0.9, 40, 90));

    return {
      symbol,
      source: orderBook.source,
      isProxy: orderBook.isProxy,
      proxyLabel: orderBook.isProxy ? orderBook.proxyNote : undefined,
      rows,
      imbalancePct: Number(imbalancePct.toFixed(1)),
      strongestBidWall: strongestBid ? (strongestBid as HeatmapRow).midPrice : null,
      strongestAskWall: strongestAsk ? (strongestAsk as HeatmapRow).midPrice : null,
      volatilityBySession,
      score,
      confidence,
      summary:
        imbalancePct > 8
          ? `Order-book depth leans bid-heavy (+${imbalancePct.toFixed(1)}% imbalance), absorbing sell pressure.`
          : imbalancePct < -8
          ? `Order-book depth leans ask-heavy (${imbalancePct.toFixed(1)}% imbalance), creating overhead liquidity resistance.`
          : `Bid and ask liquidity are relatively balanced (${imbalancePct.toFixed(1)}% net imbalance).`,
    };
  }

  // Fallback: Price-volume profile from OHLCV candles (clearly labeled as proxy)
  const slice = candles.slice(-80);
  if (slice.length === 0) {
    return {
      symbol,
      source: 'OHLCV Volatility Proxy',
      isProxy: true,
      proxyLabel: 'Proxy derived from candle price-volume distribution (no live order book available).',
      rows: [],
      imbalancePct: 0,
      strongestBidWall: null,
      strongestAskWall: null,
      volatilityBySession,
      score: 0,
      confidence: 20,
      summary: 'No order-book or candle liquidity data available.',
    };
  }

  const minP = Math.min(...slice.map((c) => c.low));
  const maxP = Math.max(...slice.map((c) => c.high));
  const bucketCount = 12;
  const step = (maxP - minP) / bucketCount || 1;
  const rows: HeatmapRow[] = [];

  for (let i = 0; i < bucketCount; i++) {
    const priceLow = minP + step * i;
    const priceHigh = priceLow + step;
    let bidLiquidity = 0;
    let askLiquidity = 0;

    for (const c of slice) {
      const typical = (c.high + c.low + c.close) / 3;
      if (typical >= priceLow && (i === bucketCount - 1 ? typical <= priceHigh : typical < priceHigh)) {
        const notional = c.volume * typical;
        if (c.close >= c.open) bidLiquidity += notional;
        else askLiquidity += notional;
      }
    }
    rows.push({
      priceLow: roundPrice(priceLow, symbol),
      priceHigh: roundPrice(priceHigh, symbol),
      midPrice: roundPrice((priceLow + priceHigh) / 2, symbol),
      bidLiquidity: Math.round(bidLiquidity),
      askLiquidity: Math.round(askLiquidity),
      totalLiquidity: Math.round(bidLiquidity + askLiquidity),
      intensity: 0,
      zoneType: 'NEUTRAL',
    });
  }

  const maxLiq = Math.max(...rows.map((r) => r.totalLiquidity), 1);
  const totalBid = rows.reduce((s, r) => s + r.bidLiquidity, 0);
  const totalAsk = rows.reduce((s, r) => s + r.askLiquidity, 0);
  const imbalancePct = totalBid + totalAsk > 0 ? ((totalBid - totalAsk) / (totalBid + totalAsk)) * 100 : 0;

  let strongestBid: HeatmapRow | null = null;
  let strongestAsk: HeatmapRow | null = null;

  const normalized = rows
    .map((r) => {
      const intensity = r.totalLiquidity / maxLiq;
      let zoneType: HeatmapRow['zoneType'] = 'NEUTRAL';
      if (intensity >= 0.55) {
        if (r.bidLiquidity > r.askLiquidity * 1.25) zoneType = 'BID_WALL';
        else if (r.askLiquidity > r.bidLiquidity * 1.25) zoneType = 'ASK_WALL';
        else zoneType = 'HIGH_ACTIVITY';
      }
      const out = { ...r, intensity: Number(intensity.toFixed(3)), zoneType };
      if (!strongestBid || r.bidLiquidity > strongestBid.bidLiquidity) strongestBid = out;
      if (!strongestAsk || r.askLiquidity > strongestAsk.askLiquidity) strongestAsk = out;
      return out;
    })
    .reverse();

  return {
    symbol,
    source: 'OHLCV Price-Volume Proxy',
    isProxy: true,
    proxyLabel: 'Proxy estimated from OHLCV price-volume distribution because FX gold feeds do not expose centralized Level-2 order books.',
    rows: normalized,
    imbalancePct: Number(imbalancePct.toFixed(1)),
    strongestBidWall: strongestBid ? (strongestBid as HeatmapRow).midPrice : null,
    strongestAskWall: strongestAsk ? (strongestAsk as HeatmapRow).midPrice : null,
    volatilityBySession,
    score: Math.round(clamp(imbalancePct * 1.3, -100, 100)),
    confidence: 52,
    summary: `Price-volume proxy shows ${imbalancePct >= 0 ? 'buy-side' : 'sell-side'} concentration (${imbalancePct.toFixed(1)}% directional skew).`,
  };
}
