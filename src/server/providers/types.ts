import type {
  Candle,
  OrderBookSnapshot,
  SymbolPair,
  TickerSnapshot,
  Timeframe,
  TradeTick,
} from '../../lib/types.ts';

export interface MarketDataProvider {
  readonly name: string;
  readonly symbol: SymbolPair;
  readonly isProxy: boolean;
  readonly proxyNote?: string;
  getTicker(): Promise<TickerSnapshot>;
  getCandles(timeframe: Timeframe, limit?: number): Promise<Candle[]>;
  getOrderBook(limit?: number): Promise<OrderBookSnapshot | null>;
  getRecentTrades(limit?: number): Promise<TradeTick[]>;
}
