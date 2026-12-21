import type {
  Candle,
  OrderBookSnapshot,
  TickerSnapshot,
  Timeframe,
  TradeTick,
} from '../../lib/types.ts';
import { fetchWithRetry, TTLCache } from '../cache.ts';
import { log } from '../logger.ts';
import { BinanceSpotProvider } from './binance.ts';
import type { MarketDataProvider } from './types.ts';

const TWELVE_DATA_TF: Record<Timeframe, string> = {
  M5: '5min',
  M15: '15min',
  H1: '1h',
  H4: '4h',
  D1: '1day',
};

const OANDA_TF: Record<Timeframe, string> = {
  M5: 'M5',
  M15: 'M15',
  H1: 'H1',
  H4: 'H4',
  D1: 'D',
};

const POLYGON_TF: Record<Timeframe, { mult: number; span: string }> = {
  M5: { mult: 5, span: 'minute' },
  M15: { mult: 15, span: 'minute' },
  H1: { mult: 1, span: 'hour' },
  H4: { mult: 4, span: 'hour' },
  D1: { mult: 1, span: 'day' },
};

const ITICK_TF: Record<Timeframe, number> = {
  M5: 2,
  M15: 3,
  H1: 5,
  H4: 7,
  D1: 8,
};

// Real 1:1 physical gold spot token fallback (PAXG tracks 1 troy oz LBMA gold bar)
const paxgProxy = new BinanceSpotProvider({
  symbol: 'XAUUSD',
  binancePair: 'PAXGUSDT',
  coinbasePair: 'PAXG-USD',
  name: 'Binance PAXG/USDT (Spot Gold Proxy)',
  isProxy: true,
  proxyNote:
    'Live 1:1 LBMA gold-backed spot proxy (PAXG). Set ITICK_API_KEY, TWELVE_DATA_API_KEY, POLYGON_API_KEY, or OANDA_API_KEY for direct FX broker XAUUSD feed.',
});

class ITickGoldProvider implements MarketDataProvider {
  readonly name = 'iTick (XAU/USD)';
  readonly symbol = 'XAUUSD' as const;
  readonly isProxy = false;
  private readonly cache = new TTLCache();
  private readonly tickerTtlMs = Number(process.env.ITICK_TICKER_TTL_MS ?? 45_000) || 45_000;
  private readonly candleTtlMs = Number(process.env.ITICK_CANDLE_TTL_MS ?? 180_000) || 180_000;
  private tickerInFlight: Promise<TickerSnapshot> | null = null;
  private readonly candlesInFlight = new Map<Timeframe, Promise<Candle[]>>();
  private cooldownUntil = 0;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string
  ) {}

  private get headers(): Record<string, string> {
    return {
      accept: 'application/json',
      token: this.apiKey,
    };
  }

  private isRateLimitMsg(msg: string): boolean {
    return /rate limit|too many|limit|quota|frequent|429/i.test(msg);
  }

  async getTicker(): Promise<TickerSnapshot> {
    const cached = this.cache.get<TickerSnapshot>('ticker');
    if (cached?.fresh) return cached.value;

    if (Date.now() < this.cooldownUntil && cached) {
      return {
        ...cached.value,
        delayed: Date.now() - cached.updatedAt > 5 * 60_000,
        status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
      };
    }

    if (this.tickerInFlight) return this.tickerInFlight;

    this.tickerInFlight = (async () => {
      try {
        const url = `${this.baseUrl}/forex/quote?region=GB&code=XAUUSD`;
        const res = await fetchWithRetry(url, { headers: this.headers }, { timeoutMs: 6500, retries: 0 });
        if (res.status === 429) {
          this.cooldownUntil = Date.now() + 60_000;
          if (cached) {
            return {
              ...cached.value,
              delayed: Date.now() - cached.updatedAt > 5 * 60_000,
              status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
            };
          }
          throw new Error('iTick quote HTTP 429 (rate limit)');
        }
        if (!res.ok) throw new Error(`iTick quote HTTP ${res.status}`);

        const body = (await res.json()) as {
          code?: number;
          msg?: string | null;
          data?: {
            ld?: number | string;
            o?: number | string;
            h?: number | string;
            l?: number | string;
            v?: number | string;
            chp?: number | string;
            t?: number;
          } | Array<{
            s?: string;
            ld?: number | string;
            o?: number | string;
            h?: number | string;
            l?: number | string;
            v?: number | string;
            chp?: number | string;
            t?: number;
          }>;
        };

        if (body.code !== undefined && body.code !== 0) {
          const msg = body.msg || `iTick error code ${body.code}`;
          if (this.isRateLimitMsg(msg)) {
            this.cooldownUntil = Date.now() + 60_000;
            if (cached) {
              return {
                ...cached.value,
                delayed: Date.now() - cached.updatedAt > 5 * 60_000,
                status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
              };
            }
          }
          throw new Error(msg);
        }

        const q = Array.isArray(body.data) ? body.data[0] : body.data;
        const price = Number(q?.ld ?? 0);
        if (!q || !Number.isFinite(price) || price <= 0) {
          throw new Error('iTick returned empty XAUUSD quote');
        }

        const snap: TickerSnapshot = {
          symbol: 'XAUUSD',
          price,
          change24hPct: Number(q.chp ?? 0),
          high24h: Number(q.h ?? price),
          low24h: Number(q.l ?? price),
          volume24h: Number(q.v ?? 0),
          source: this.name,
          isProxy: false,
          delayed: false,
          status: 'LIVE',
          lastUpdated: Date.now(),
        };
        this.cooldownUntil = 0;
        this.cache.set('ticker', snap, this.tickerTtlMs);
        return snap;
      } catch (err) {
        if (cached && Date.now() - cached.updatedAt < 15 * 60_000) {
          return {
            ...cached.value,
            delayed: Date.now() - cached.updatedAt > 5 * 60_000,
            status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
          };
        }
        throw err;
      } finally {
        this.tickerInFlight = null;
      }
    })();

    return this.tickerInFlight;
  }

  async getCandles(timeframe: Timeframe, limit = 160): Promise<Candle[]> {
    const key = `candles:${timeframe}`;
    const cached = this.cache.get<Candle[]>(key);
    if (cached?.fresh) return cached.value;

    if (Date.now() < this.cooldownUntil && cached) {
      return cached.value;
    }

    const existing = this.candlesInFlight.get(timeframe);
    if (existing) return existing;

    const req = (async () => {
      try {
        const kType = ITICK_TF[timeframe];
        const count = Math.min(limit, 250);
        const url = `${this.baseUrl}/forex/kline?region=GB&code=XAUUSD&kType=${kType}&limit=${count}`;
        const res = await fetchWithRetry(url, { headers: this.headers }, { timeoutMs: 7500, retries: 0 });
        if (res.status === 429) {
          this.cooldownUntil = Date.now() + 60_000;
          if (cached) return cached.value;
          throw new Error('iTick kline HTTP 429 (rate limit)');
        }
        if (!res.ok) throw new Error(`iTick kline HTTP ${res.status}`);

        const body = (await res.json()) as {
          code?: number;
          msg?: string | null;
          data?: Array<{
            t: number;
            o: number | string;
            h: number | string;
            l: number | string;
            c: number | string;
            v?: number | string;
          }>;
        };

        if (body.code !== undefined && body.code !== 0) {
          const msg = body.msg || `iTick kline error code ${body.code}`;
          if (this.isRateLimitMsg(msg)) {
            this.cooldownUntil = Date.now() + 60_000;
          }
          if (cached) return cached.value;
          throw new Error(msg);
        }

        const bars = Array.isArray(body.data) ? body.data : [];
        if (bars.length === 0) {
          if (cached) return cached.value;
          throw new Error('iTick returned empty XAUUSD candles');
        }

        const candles: Candle[] = bars
          .map((v) => ({
            time: Number(v.t) < 1e12 ? Number(v.t) * 1000 : Number(v.t),
            open: Number(v.o),
            high: Number(v.h),
            low: Number(v.l),
            close: Number(v.c),
            volume: Number(v.v ?? 1) || 1,
          }))
          .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close) && c.close > 0)
          .sort((a, b) => a.time - b.time);

        this.cache.set(key, candles, this.candleTtlMs);
        return candles;
      } finally {
        this.candlesInFlight.delete(timeframe);
      }
    })();

    this.candlesInFlight.set(timeframe, req);
    return req;
  }

  async getOrderBook(): Promise<OrderBookSnapshot | null> {
    // Decentralized FX spot gold has no central order book; fallback to PAXG proxy book
    return paxgProxy.getOrderBook(40);
  }

  async getRecentTrades(): Promise<TradeTick[]> {
    return paxgProxy.getRecentTrades(160);
  }
}

class TwelveDataGoldProvider implements MarketDataProvider {
  readonly name = 'Twelve Data (XAU/USD)';
  readonly symbol = 'XAUUSD' as const;
  readonly isProxy = false;
  private readonly cache = new TTLCache();
  private readonly tickerTtlMs = Number(process.env.TWELVE_DATA_TICKER_TTL_MS ?? 120_000) || 120_000;
  private readonly candleTtlMs = Number(process.env.TWELVE_DATA_CANDLE_TTL_MS ?? 300_000) || 300_000;
  private tickerInFlight: Promise<TickerSnapshot> | null = null;
  private readonly candlesInFlight = new Map<Timeframe, Promise<Candle[]>>();
  private cooldownUntil = 0;

  constructor(private readonly apiKey: string) {}

  private isRateLimitMsg(msg: string): boolean {
    return /api credits|rate limit|run out of|per minute|daily limit|429/i.test(msg);
  }

  async getTicker(): Promise<TickerSnapshot> {
    const cached = this.cache.get<TickerSnapshot>('ticker');
    if (cached?.fresh) return cached.value;

    // While in rate-limit cooldown, keep serving the last real Twelve Data quote instead of flapping to PAXG
    if (Date.now() < this.cooldownUntil && cached) {
      return {
        ...cached.value,
        delayed: Date.now() - cached.updatedAt > 5 * 60_000,
        status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
      };
    }

    if (this.tickerInFlight) return this.tickerInFlight;

    this.tickerInFlight = (async () => {
      try {
        const url = `https://api.twelvedata.com/quote?symbol=XAU/USD&apikey=${encodeURIComponent(this.apiKey)}`;
        // retries: 0 avoids burning double quota credits on 429/rate-limit errors
        const res = await fetchWithRetry(url, {}, { timeoutMs: 6500, retries: 0 });
        if (res.status === 429) {
          this.cooldownUntil = Date.now() + 90_000;
          if (cached) {
            return {
              ...cached.value,
              delayed: Date.now() - cached.updatedAt > 5 * 60_000,
              status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
            };
          }
          throw new Error('Twelve Data quote HTTP 429 (rate limit)');
        }
        if (!res.ok) throw new Error(`Twelve Data quote HTTP ${res.status}`);

        const data = (await res.json()) as {
          close?: string;
          percent_change?: string;
          high?: string;
          low?: string;
          volume?: string;
          status?: string;
          message?: string;
          code?: number;
        };
        if (data.status === 'error' || !data.close) {
          const msg = data.message || 'Twelve Data returned error or empty quote';
          if (data.code === 429 || this.isRateLimitMsg(msg)) {
            this.cooldownUntil = Date.now() + 90_000;
            if (cached) {
              log('warn', 'twelvedata_cooldown_hold', { message: msg });
              return {
                ...cached.value,
                delayed: Date.now() - cached.updatedAt > 5 * 60_000,
                status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
              };
            }
          }
          throw new Error(msg);
        }

        const snap: TickerSnapshot = {
          symbol: 'XAUUSD',
          price: Number(data.close),
          change24hPct: Number(data.percent_change ?? 0),
          high24h: Number(data.high ?? data.close),
          low24h: Number(data.low ?? data.close),
          volume24h: Number(data.volume ?? 0),
          source: this.name,
          isProxy: false,
          delayed: false,
          status: 'LIVE',
          lastUpdated: Date.now(),
        };
        this.cooldownUntil = 0;
        this.cache.set('ticker', snap, this.tickerTtlMs);
        return snap;
      } catch (err) {
        // Hold last Twelve Data price up to 20 minutes on brief hiccups before falling back to PAXG
        if (cached && Date.now() - cached.updatedAt < 20 * 60_000) {
          return {
            ...cached.value,
            delayed: Date.now() - cached.updatedAt > 5 * 60_000,
            status: Date.now() - cached.updatedAt > 5 * 60_000 ? 'DELAYED' : 'LIVE',
          };
        }
        throw err;
      } finally {
        this.tickerInFlight = null;
      }
    })();

    return this.tickerInFlight;
  }

  async getCandles(timeframe: Timeframe, limit = 160): Promise<Candle[]> {
    const key = `candles:${timeframe}`;
    const cached = this.cache.get<Candle[]>(key);
    if (cached?.fresh) return cached.value;

    if (Date.now() < this.cooldownUntil && cached) {
      return cached.value;
    }

    const existing = this.candlesInFlight.get(timeframe);
    if (existing) return existing;

    const req = (async () => {
      try {
        const url = `https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=${TWELVE_DATA_TF[timeframe]}&outputsize=${Math.min(limit, 250)}&apikey=${encodeURIComponent(this.apiKey)}`;
        const res = await fetchWithRetry(url, {}, { timeoutMs: 7500, retries: 0 });
        if (res.status === 429) {
          this.cooldownUntil = Date.now() + 90_000;
          if (cached) return cached.value;
          throw new Error('Twelve Data series HTTP 429 (rate limit)');
        }
        if (!res.ok) throw new Error(`Twelve Data series HTTP ${res.status}`);

        const data = (await res.json()) as {
          status?: string;
          message?: string;
          code?: number;
          values?: Array<{
            datetime: string;
            open: string;
            high: string;
            low: string;
            close: string;
            volume?: string;
          }>;
        };
        if (data.status === 'error' || !Array.isArray(data.values) || data.values.length === 0) {
          const msg = data.message || 'Twelve Data empty candle series';
          if (data.code === 429 || this.isRateLimitMsg(msg)) {
            this.cooldownUntil = Date.now() + 90_000;
          }
          if (cached) return cached.value;
          throw new Error(msg);
        }

        const candles: Candle[] = data.values
          .map((v) => ({
            time: Date.parse(v.datetime.replace(' ', 'T') + 'Z'),
            open: Number(v.open),
            high: Number(v.high),
            low: Number(v.low),
            close: Number(v.close),
            volume: Number(v.volume ?? 1),
          }))
          .sort((a, b) => a.time - b.time);

        this.cache.set(key, candles, this.candleTtlMs);
        return candles;
      } finally {
        this.candlesInFlight.delete(timeframe);
      }
    })();

    this.candlesInFlight.set(timeframe, req);
    return req;
  }

  async getOrderBook(): Promise<OrderBookSnapshot | null> {
    // Decentralized FX spot gold has no central order book; fallback to PAXG proxy book
    return paxgProxy.getOrderBook(40);
  }

  async getRecentTrades(): Promise<TradeTick[]> {
    return paxgProxy.getRecentTrades(160);
  }
}

class OandaGoldProvider implements MarketDataProvider {
  readonly name = 'OANDA (XAU_USD)';
  readonly symbol = 'XAUUSD' as const;
  readonly isProxy = false;
  private readonly baseUrl: string;
  private readonly cache = new TTLCache();

  constructor(private readonly apiKey: string, private readonly accountId: string) {
    this.baseUrl =
      process.env.OANDA_ENV === 'live'
        ? 'https://api-fxtrade.oanda.com'
        : 'https://api-fxpractice.oanda.com';
  }

  private get headers() {
    return { Authorization: `Bearer ${this.apiKey}` };
  }

  async getTicker(): Promise<TickerSnapshot> {
    const cached = this.cache.get<TickerSnapshot>('ticker');
    if (cached?.fresh) return cached.value;

    const url = `${this.baseUrl}/v3/accounts/${encodeURIComponent(this.accountId)}/pricing?instruments=XAU_USD`;
    const res = await fetchWithRetry(url, { headers: this.headers }, { timeoutMs: 6000, retries: 1 });
    if (!res.ok) throw new Error(`OANDA pricing HTTP ${res.status}`);
    const data = (await res.json()) as {
      prices?: Array<{ bids: Array<{ price: string }>; asks: Array<{ price: string }> }>;
    };
    const p = data.prices?.[0];
    if (!p) throw new Error('OANDA empty price');
    const bid = Number(p.bids[0]?.price ?? 0);
    const ask = Number(p.asks[0]?.price ?? 0);
    const mid = (bid + ask) / 2;

    const snap: TickerSnapshot = {
      symbol: 'XAUUSD',
      price: mid,
      change24hPct: 0,
      high24h: mid,
      low24h: mid,
      volume24h: 0,
      source: this.name,
      isProxy: false,
      delayed: false,
      status: 'LIVE',
      lastUpdated: Date.now(),
    };
    this.cache.set('ticker', snap, 4000);
    return snap;
  }

  async getCandles(timeframe: Timeframe, limit = 160): Promise<Candle[]> {
    const url = `${this.baseUrl}/v3/instruments/XAU_USD/candles?granularity=${OANDA_TF[timeframe]}&count=${Math.min(limit, 250)}&price=M`;
    const res = await fetchWithRetry(url, { headers: this.headers }, { timeoutMs: 7000, retries: 1 });
    if (!res.ok) throw new Error(`OANDA candles HTTP ${res.status}`);
    const data = (await res.json()) as {
      candles?: Array<{
        time: string;
        volume: number;
        mid: { o: string; h: string; l: string; c: string };
      }>;
    };
    return (data.candles ?? []).map((c) => ({
      time: Date.parse(c.time),
      open: Number(c.mid.o),
      high: Number(c.mid.h),
      low: Number(c.mid.l),
      close: Number(c.mid.c),
      volume: c.volume,
    }));
  }

  async getOrderBook(): Promise<OrderBookSnapshot | null> {
    return paxgProxy.getOrderBook(40);
  }

  async getRecentTrades(): Promise<TradeTick[]> {
    return paxgProxy.getRecentTrades(160);
  }
}

class PolygonGoldProvider implements MarketDataProvider {
  readonly name = 'Polygon.io (C:XAUUSD)';
  readonly symbol = 'XAUUSD' as const;
  readonly isProxy = false;
  private readonly cache = new TTLCache();

  constructor(private readonly apiKey: string) {}

  async getTicker(): Promise<TickerSnapshot> {
    const cached = this.cache.get<TickerSnapshot>('ticker');
    if (cached?.fresh) return cached.value;

    const url = `https://api.polygon.io/v2/aggs/ticker/C:XAUUSD/prev?adjusted=true&apiKey=${encodeURIComponent(this.apiKey)}`;
    const res = await fetchWithRetry(url, {}, { timeoutMs: 6000, retries: 1 });
    if (!res.ok) throw new Error(`Polygon HTTP ${res.status}`);
    const data = (await res.json()) as {
      results?: Array<{ o: number; h: number; l: number; c: number; v: number }>;
    };
    const r = data.results?.[0];
    if (!r) throw new Error('Polygon empty results');
    const changePct = r.o > 0 ? ((r.c - r.o) / r.o) * 100 : 0;

    const snap: TickerSnapshot = {
      symbol: 'XAUUSD',
      price: r.c,
      change24hPct: Number(changePct.toFixed(2)),
      high24h: r.h,
      low24h: r.l,
      volume24h: r.v,
      source: this.name,
      isProxy: false,
      delayed: false,
      status: 'LIVE',
      lastUpdated: Date.now(),
    };
    this.cache.set('ticker', snap, 15000);
    return snap;
  }

  async getCandles(timeframe: Timeframe, limit = 160): Promise<Candle[]> {
    const cfg = POLYGON_TF[timeframe];
    const to = new Date();
    const from = new Date(to.getTime() - 1000 * 60 * 60 * 24 * (timeframe === 'D1' ? 240 : 14));
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const url = `https://api.polygon.io/v2/aggs/ticker/C:XAUUSD/range/${cfg.mult}/${cfg.span}/${fmt(from)}/${fmt(to)}?adjusted=true&sort=asc&limit=${limit}&apiKey=${encodeURIComponent(this.apiKey)}`;
    const res = await fetchWithRetry(url, {}, { timeoutMs: 7000, retries: 1 });
    if (!res.ok) throw new Error(`Polygon range HTTP ${res.status}`);
    const data = (await res.json()) as {
      results?: Array<{ t: number; o: number; h: number; l: number; c: number; v: number }>;
    };
    return (data.results ?? []).map((r) => ({
      time: r.t,
      open: r.o,
      high: r.h,
      low: r.l,
      close: r.c,
      volume: r.v,
    }));
  }

  async getOrderBook(): Promise<OrderBookSnapshot | null> {
    return paxgProxy.getOrderBook(40);
  }

  async getRecentTrades(): Promise<TradeTick[]> {
    return paxgProxy.getRecentTrades(160);
  }
}

class ResilientGoldProvider implements MarketDataProvider {
  readonly symbol = 'XAUUSD' as const;
  private primary: MarketDataProvider;
  private lastFallbackError: string | null = null;
  private lastFallbackAt: number | null = null;

  constructor() {
    const oandaKey = process.env.OANDA_API_KEY?.trim();
    const oandaAccount = process.env.OANDA_ACCOUNT_ID?.trim();
    const itickFreeKey = process.env['api-free.itick.org']?.trim();
    const itickProdKey = process.env['api.itick.org']?.trim();
    const itickKey = (
      process.env.ITICK_API_KEY ??
      process.env.ITICK_TOKEN ??
      itickFreeKey ??
      itickProdKey
    )?.trim();
    const itickBaseUrl = (
      process.env.ITICK_BASE_URL?.trim() ||
      (itickProdKey && !itickFreeKey && !process.env.ITICK_API_KEY
        ? 'https://api.itick.org'
        : 'https://api-free.itick.org')
    ).replace(/\/+$/, '');
    const twelveKey = (
      process.env.TWELVE_DATA_API_KEY ?? process.env.TWELVEDATA_API_KEY
    )?.trim();
    const polygonKey = process.env.POLYGON_API_KEY?.trim();

    if (oandaKey && oandaAccount) {
      this.primary = new OandaGoldProvider(oandaKey, oandaAccount);
    } else if (itickKey) {
      this.primary = new ITickGoldProvider(itickKey, itickBaseUrl);
    } else if (twelveKey) {
      this.primary = new TwelveDataGoldProvider(twelveKey);
    } else if (polygonKey) {
      this.primary = new PolygonGoldProvider(polygonKey);
    } else {
      this.primary = paxgProxy;
    }
  }

  get name() {
    return this.primary.name;
  }

  get isProxy() {
    return this.primary.isProxy;
  }

  get proxyNote() {
    return this.primary.proxyNote;
  }

  getStatus() {
    return {
      configuredPrimary: this.primary.name,
      isProxy: this.primary.isProxy,
      envConfigured: {
        oanda: Boolean(process.env.OANDA_API_KEY?.trim() && process.env.OANDA_ACCOUNT_ID?.trim()),
        iTick: Boolean(
          (
            process.env.ITICK_API_KEY ??
            process.env.ITICK_TOKEN ??
            process.env['api-free.itick.org'] ??
            process.env['api.itick.org']
          )?.trim()
        ),
        twelveData: Boolean(
          (process.env.TWELVE_DATA_API_KEY ?? process.env.TWELVEDATA_API_KEY)?.trim()
        ),
        polygon: Boolean(process.env.POLYGON_API_KEY?.trim()),
      },
      lastFallbackError: this.lastFallbackError,
      lastFallbackAt: this.lastFallbackAt,
    };
  }

  private sanitizeError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err);
    return raw.replace(/apikey=[^&\s]+/gi, 'apikey=***').slice(0, 180);
  }

  async getTicker(): Promise<TickerSnapshot> {
    try {
      const snap = await this.primary.getTicker();
      this.lastFallbackError = null;
      return snap;
    } catch (err) {
      if (this.primary === paxgProxy) throw err;
      const reason = this.sanitizeError(err);
      this.lastFallbackError = reason;
      this.lastFallbackAt = Date.now();
      log('warn', 'gold_primary_fallback', {
        primary: this.primary.name,
        error: reason,
      });
      const fallback = await paxgProxy.getTicker();
      return {
        ...fallback,
        proxyNote: `${this.primary.name} fallback (${reason}). Showing 1:1 gold proxy (PAXG) temporarily.`,
      };
    }
  }

  async getCandles(timeframe: Timeframe, limit = 160): Promise<Candle[]> {
    try {
      return await this.primary.getCandles(timeframe, limit);
    } catch (err) {
      if (this.primary === paxgProxy) throw err;
      const reason = this.sanitizeError(err);
      this.lastFallbackError = reason;
      this.lastFallbackAt = Date.now();
      log('warn', 'gold_candles_fallback', {
        primary: this.primary.name,
        error: reason,
      });
      return paxgProxy.getCandles(timeframe, limit);
    }
  }

  async getOrderBook(limit = 50): Promise<OrderBookSnapshot | null> {
    return this.primary.getOrderBook(limit);
  }

  async getRecentTrades(limit = 200): Promise<TradeTick[]> {
    return this.primary.getRecentTrades(limit);
  }
}

export const goldProvider = new ResilientGoldProvider();
export function getGoldProviderStatus() {
  return goldProvider.getStatus();
}
