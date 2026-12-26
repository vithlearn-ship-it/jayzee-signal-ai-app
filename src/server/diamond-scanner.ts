import {
  extractDiamondSetup,
  type DiamondScannerItem,
  type DiamondScannerResponse,
} from '../lib/diamond-scanner.ts';
import type { SymbolPair, Timeframe } from '../lib/types.ts';
import { buildMarketSnapshot } from './worker.ts';

const SCAN_SYMBOLS: SymbolPair[] = ['XAUUSD', 'BTCUSD'];
const SCAN_TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];
const CACHE_TTL_MS = 20_000;

let cachedScan: { data: DiamondScannerResponse; expiresAt: number } | null = null;
let inFlightScan: Promise<DiamondScannerResponse> | null = null;

export async function runDiamondScanner(options?: {
  force?: boolean;
}): Promise<DiamondScannerResponse> {
  const now = Date.now();
  if (!options?.force && cachedScan && cachedScan.expiresAt > now) {
    return { ...cachedScan.data, cached: true };
  }

  if (inFlightScan) {
    return inFlightScan;
  }

  inFlightScan = (async () => {
    const tasks: Array<{ symbol: SymbolPair; timeframe: Timeframe }> = [];
    for (const symbol of SCAN_SYMBOLS) {
      for (const timeframe of SCAN_TIMEFRAMES) {
        tasks.push({ symbol, timeframe });
      }
    }

    const results = await Promise.allSettled(
      tasks.map(async ({ symbol, timeframe }) => {
        const snapshot = await buildMarketSnapshot(symbol, timeframe);
        if (!snapshot.fiveRuleSystem) {
          throw new Error(`5-Rule report missing for ${symbol} ${timeframe}`);
        }
        return extractDiamondSetup({
          report: snapshot.fiveRuleSystem,
          symbol,
          timeframe,
          spotPrice: snapshot.ticker.price,
          change24hPct: snapshot.ticker.change24hPct,
          scannedAt: now,
        });
      })
    );

    const items: DiamondScannerItem[] = [];
    const failedPairs: string[] = [];

    results.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        items.push(res.value);
      } else {
        failedPairs.push(`${tasks[idx].symbol} ${tasks[idx].timeframe}`);
      }
    });

    items.sort(
      (a, b) =>
        (a.barsAgo ?? 999) - (b.barsAgo ?? 999) ||
        b.diamondScore - a.diamondScore
    );

    const payload: DiamondScannerResponse = {
      items,
      summary: {
        totalScanned: items.length,
        bullDiamonds: items.filter((i) => i.latestDiamond === 'BULL').length,
        bearYellowDiamonds: items.filter((i) => i.latestDiamond === 'BEAR').length,
        alignedSetups: items.filter((i) => i.alignedWithTrend).length,
        freshSetups: items.filter((i) => i.barsAgo !== null && i.barsAgo <= 8).length,
        blockedCount: items.filter((i) => i.setupRole === 'BLOCKED').length,
      },
      scannedAt: now,
      cached: false,
      failedPairs,
    };

    cachedScan = {
      data: payload,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };

    return payload;
  })();

  try {
    return await inFlightScan;
  } finally {
    inFlightScan = null;
  }
}
