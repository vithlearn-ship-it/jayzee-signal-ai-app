import type {
  Candle,
  OrderBookSnapshot,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
  TradeTick,
} from '../../lib/types.ts';
import { fetchWithRetry, TTLCache } from '../cache.ts';
import { log } from '../logger.ts';
import type { MarketDataProvider } from './types.ts';

const TIMEFRAME_BINANCE: Record<Timeframe, string> = {
  M5: '5m',
  M15: '15m',
  H1: '1h',
  H4: '4h',
  D1: '1d',
};

const TIMEFRAME_COINBASE_SEC: Record<Timeframe, number> = {
  M5: 300,
  M15: 900,
  H1: 3600,
  H4: 14400, // Coinbase uses 6h max; we aggregate 1h bars into 4h cleanly
  D1: 86400,
};

const BINANCE_BASES = [
  process.env.BINANCE_REST_URL?.replace(/\/$/, '') || 'https://api.binance.com',
  'https://data-api.binance.vision',
];

function aggregateCandles(candles: Candle[], groupSize: number): Candle[] {
  const result: Candle[] = [];
  for (let i = 0; i < candles.length; i += groupSize) {
    const chunk = candles.slice(i, i + groupSize);
    if (chunk.length === 0) continue;
    result.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: Math.max(...chunk.map((c) => c.high)),
      low: Math.min(...chunk.map((c) => c.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((s, c) => s + c.volume, 0),
    });
  }
  return result;
}

export class BinanceSpotProvider implements MarketDataProvider {
  readonly name: string;
  readonly symbol: SymbolPair;
  readonly isProxy: boolean;
  readonly proxyNote?: string;
  private readonly binancePair: string;
  private readonly coinbasePair: string;
  private readonly cache = new TTLCache();

  constructor(config: {
    symbol: SymbolPair;
    binancePair: string;
    coinbasePair: string;
    name: string;
    isProxy?: boolean;
    proxyNote?: string;
  }) {
    this.symbol = config.symbol;
    this.binancePair = config.binancePair;
    this.coinbasePair = config.coinbasePair;
    this.name = config.name;
    this.isProxy = Boolean(config.isProxy);
    this.proxyNote = config.proxyNote;
  }

  private async fetchBinanceJson<T>(path: string): Promise<T> {
    let lastErr: unknown = null;
    for (const base of BINANCE_BASES) {
      try {
        const res = await fetchWithRetry(`${base}${path}`, {}, { timeoutMs: 5500, retries: 1 });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} from ${base}`);
        }
        return (await res.json()) as T;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Binance endpoints unavailable');
  }

  async getTicker(): Promise<TickerSnapshot> {
    const cacheKey = `ticker:${this.symbol}`;
    const cached = this.cache.get<TickerSnapshot>(cacheKey);
    if (cached?.fresh) return cached.value;

    // 1. Primary: Binance 24hr ticker
    try {
      const data = await this.fetchBinanceJson<{
        lastPrice: string;
        priceChangePercent: string;
        highPrice: string;
        lowPrice: string;
        volume: string;
      }>(`/api/v3/ticker/24hr?symbol=${encodeURIComponent(this.binancePair)}`);

      const snap: TickerSnapshot = {
        symbol: this.symbol,
        price: Number(data.lastPrice),
        change24hPct: Number(data.priceChangePercent),
        high24h: Number(data.highPrice),
        low24h: Number(data.lowPrice),
        volume24h: Number(data.volume),
        source: this.name,
        isProxy: this.isProxy,
        proxyNote: this.proxyNote,
        delayed: false,
        status: 'LIVE',
        lastUpdated: Date.now(),
      };
      this.cache.set(cacheKey, snap, 2500);
      return snap;
    } catch (err) {
      log('warn', 'binance_ticker_fallback', {
        symbol: this.symbol,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // 2. Secondary real market feed: Coinbase Exchange public stats + ticker
    try {
      const res = await fetchWithRetry(
        `https://api.exchange.coinbase.com/products/${encodeURIComponent(this.coinbasePair)}/stats`,
        { headers: { 'User-Agent': 'JayZeeSignalAI/1.0' } },
        { timeoutMs: 5500, retries: 1 }
      );
      if (!res.ok) throw new Error(`Coinbase stats HTTP ${res.status}`);
      const stats = (await res.json()) as {
        open: string;
        high: string;
        low: string;
        last: string;
        volume: string;
      };
      const last = Number(stats.last);
      const open = Number(stats.open);
      const changePct = open > 0 ? ((last - open) / open) * 100 : 0;
      const snap: TickerSnapshot = {
        symbol: this.symbol,
        price: last,
        change24hPct: Number(changePct.toFixed(2)),
        high24h: Number(stats.high),
        low24h: Number(stats.low),
        volume24h: Number(stats.volume),
        source: this.isProxy
          ? 'Coinbase PAXG-USD (Spot Gold Proxy)'
          : 'Coinbase Exchange (BTC-USD)',
        isProxy: this.isProxy,
        proxyNote: this.proxyNote,
        delayed: false,
        status: 'LIVE',
        lastUpdated: Date.now(),
      };
      this.cache.set(cacheKey, snap, 3000);
      return snap;
    } catch (err) {
      log('error', 'all_ticker_sources_failed', {
        symbol: this.symbol,
        error: err instanceof Error ? err.message : String(err),
      });
      if (cached) {
        return {
          ...cached.value,
          delayed: true,
          status: 'DELAYED',
        };
      }
      throw new Error(`Live ticker unavailable for ${this.symbol}`);
    }
  }

  async getCandles(timeframe: Timeframe, limit = 160): Promise<Candle[]> {
    const cacheKey = `candles:${this.symbol}:${timeframe}`;
    const cached = this.cache.get<Candle[]>(cacheKey);
    if (cached?.fresh) return cached.value;

    const ttl = timeframe === 'M5' ? 15000 : timeframe === 'M15' ? 30000 : 60000;

    try {
      const interval = TIMEFRAME_BINANCE[timeframe];
      const rows = await this.fetchBinanceJson<Array<[number, string, string, string, string, string]>>(
        `/api/v3/klines?symbol=${encodeURIComponent(this.binancePair)}&interval=${interval}&limit=${Math.min(limit, 300)}`
      );
      const candles: Candle[] = rows.map((r) => ({
        time: r[0],
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]),
      }));
      if (candles.length > 0) {
        this.cache.set(cacheKey, candles, ttl);
        return candles;
      }
    } catch (err) {
      log('warn', 'binance_candles_fallback', {
        symbol: this.symbol,
        timeframe,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // Fallback to Coinbase Exchange real OHLCV candles
    try {
      const granularity = timeframe === 'H4' ? 3600 : TIMEFRAME_COINBASE_SEC[timeframe];
      const res = await fetchWithRetry(
        `https://api.exchange.coinbase.com/products/${encodeURIComponent(
          this.coinbasePair
        )}/candles?granularity=${granularity}`,
        { headers: { 'User-Agent': 'JayZeeSignalAI/1.0' } },
        { timeoutMs: 6500, retries: 1 }
      );
      if (!res.ok) throw new Error(`Coinbase candles HTTP ${res.status}`);
      const raw = (await res.json()) as Array<[number, number, number, number, number, number]>;
      let candles: Candle[] = raw
        .map((r) => ({
          time: r[0] * 1000,
          low: r[1],
          high: r[2],
          open: r[3],
          close: r[4],
          volume: r[5],
        }))
        .sort((a, b) => a.time - b.time);

      if (timeframe === 'H4') {
        candles = aggregateCandles(candles, 4);
      }
      if (candles.length > limit) {
        candles = candles.slice(candles.length - limit);
      }
      if (candles.length > 0) {
        this.cache.set(cacheKey, candles, ttl);
        return candles;
      }
    } catch (err) {
      log('error', 'all_candles_sources_failed', {
        symbol: this.symbol,
        timeframe,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (cached) return cached.value;
    throw new Error(`OHLCV candles unavailable for ${this.symbol} ${timeframe}`);
  }

  async getOrderBook(limit = 50): Promise<OrderBookSnapshot | null> {
    const cacheKey = `ob:${this.symbol}`;
    const cached = this.cache.get<OrderBookSnapshot>(cacheKey);
    if (cached?.fresh) return cached.value;

    try {
      const data = await this.fetchBinanceJson<{
        bids: Array<[string, string]>;
        asks: Array<[string, string]>;
      }>(`/api/v3/depth?symbol=${encodeURIComponent(this.binancePair)}&limit=${Math.min(limit, 100)}`);

      const bids = data.bids.map(([p, q]) => ({
        price: Number(p),
        quantity: Number(q),
        side: 'bid' as const,
        notional: Number(p) * Number(q),
      }));
      const asks = data.asks.map(([p, q]) => ({
        price: Number(p),
        quantity: Number(q),
        side: 'ask' as const,
        notional: Number(p) * Number(q),
      }));
      const bestBid = bids[0]?.price ?? 0;
      const bestAsk = asks[0]?.price ?? 0;

      const snap: OrderBookSnapshot = {
        symbol: this.symbol,
        source: this.name,
        isProxy: this.isProxy,
        proxyNote: this.proxyNote,
        timestamp: Date.now(),
        bestBid,
        bestAsk,
        spread: Math.max(0, bestAsk - bestBid),
        bids,
        asks,
      };
      this.cache.set(cacheKey, snap, 4000);
      return snap;
    } catch (err) {
      log('warn', 'binance_depth_fallback', {
        symbol: this.symbol,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      const res = await fetchWithRetry(
        `https://api.exchange.coinbase.com/products/${encodeURIComponent(this.coinbasePair)}/book?level=2`,
        { headers: { 'User-Agent': 'JayZeeSignalAI/1.0' } },
        { timeoutMs: 5500, retries: 1 }
      );
      if (!res.ok) throw new Error(`Coinbase book HTTP ${res.status}`);
      const data = (await res.json()) as {
        bids: Array<[string, string, number]>;
        asks: Array<[string, string, number]>;
      };
      const bids = data.bids.slice(0, limit).map(([p, q]) => ({
        price: Number(p),
        quantity: Number(q),
        side: 'bid' as const,
        notional: Number(p) * Number(q),
      }));
      const asks = data.asks.slice(0, limit).map(([p, q]) => ({
        price: Number(p),
        quantity: Number(q),
        side: 'ask' as const,
        notional: Number(p) * Number(q),
      }));
      const bestBid = bids[0]?.price ?? 0;
      const bestAsk = asks[0]?.price ?? 0;

      const snap: OrderBookSnapshot = {
        symbol: this.symbol,
        source: this.isProxy ? 'Coinbase PAXG-USD Depth (Proxy)' : 'Coinbase BTC-USD Depth',
        isProxy: this.isProxy,
        proxyNote: this.proxyNote,
        timestamp: Date.now(),
        bestBid,
        bestAsk,
        spread: Math.max(0, bestAsk - bestBid),
        bids,
        asks,
      };
      this.cache.set(cacheKey, snap, 5000);
      return snap;
    } catch {
      return cached ? cached.value : null;
    }
  }

  async getRecentTrades(limit = 200): Promise<TradeTick[]> {
    const cacheKey = `trades:${this.symbol}`;
    const cached = this.cache.get<TradeTick[]>(cacheKey);
    if (cached?.fresh) return cached.value;

    try {
      const data = await this.fetchBinanceJson<
        Array<{ a: number; p: string; q: string; T: number; m: boolean }>
      >(`/api/v3/aggTrades?symbol=${encodeURIComponent(this.binancePair)}&limit=${Math.min(limit, 500)}`);

      const trades: TradeTick[] = data.map((t) => ({
        id: String(t.a),
        price: Number(t.p),
        quantity: Number(t.q),
        time: t.T,
        isBuyerMaker: t.m,
      }));
      this.cache.set(cacheKey, trades, 4000);
      return trades;
    } catch (err) {
      log('warn', 'binance_trades_fallback', {
        symbol: this.symbol,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      const res = await fetchWithRetry(
        `https://api.exchange.coinbase.com/products/${encodeURIComponent(this.coinbasePair)}/trades?limit=100`,
        { headers: { 'User-Agent': 'JayZeeSignalAI/1.0' } },
        { timeoutMs: 5500, retries: 1 }
      );
      if (!res.ok) throw new Error(`Coinbase trades HTTP ${res.status}`);
      const raw = (await res.json()) as Array<{
        trade_id: number;
        price: string;
        size: string;
        time: string;
        side: 'buy' | 'sell';
      }>;
      const trades: TradeTick[] = raw.map((t) => ({
        id: String(t.trade_id),
        price: Number(t.price),
        quantity: Number(t.size),
        time: Date.parse(t.time),
        // Coinbase 'sell' means maker buy was hit -> seller initiated (isBuyerMaker = true)
        isBuyerMaker: t.side === 'buy',
      }));
      this.cache.set(cacheKey, trades, 5000);
      return trades;
    } catch {
      return cached ? cached.value : [];
    }
  }
}

export const btcProvider = new BinanceSpotProvider({
  symbol: 'BTCUSD',
  binancePair: 'BTCUSDT',
  coinbasePair: 'BTC-USD',
  name: 'Binance Spot (BTCUSDT)',
  isProxy: false,
});
