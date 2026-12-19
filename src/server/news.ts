import type { NewsItem, NewsReport, SymbolPair } from '../lib/types.ts';
import { clamp } from '../lib/indicators.ts';
import { sanitizeExternalUrl } from '../lib/validation.ts';
import { fetchWithRetry, TTLCache } from './cache.ts';
import { log } from './logger.ts';

const newsCache = new TTLCache();

const ALLOWLISTED_FEEDS: Array<{ name: string; url: string; defaultSymbols: SymbolPair[] }> = [
  {
    name: 'CoinDesk',
    url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
    defaultSymbols: ['BTCUSD'],
  },
  {
    name: 'Cointelegraph',
    url: 'https://cointelegraph.com/rss',
    defaultSymbols: ['BTCUSD'],
  },
  {
    name: 'FXStreet Gold & Macro',
    url: 'https://www.fxstreet.com/rss/news',
    defaultSymbols: ['XAUUSD'],
  },
];

const BULLISH_TERMS = [
  'rally',
  'surge',
  'breakout',
  'record high',
  'all-time high',
  'bullish',
  'inflow',
  'etf inflow',
  'rate cut',
  'dovish',
  'safe haven',
  'safe-haven',
  'stimulus',
  'accumulate',
  'buying',
  'soars',
  'climbs',
  'gains',
];

const BEARISH_TERMS = [
  'plunge',
  'crash',
  'selloff',
  'sell-off',
  'bearish',
  'outflow',
  'rate hike',
  'hawkish',
  'hotter cpi',
  'strong dollar',
  'dollar surges',
  'liquidation',
  'drops',
  'falls',
  'slumps',
  'tariff fear',
  'rejection',
  'lawsuit',
  'hack',
];

const HIGH_IMPACT_TERMS = [
  'fomc',
  'federal reserve',
  'fed rate',
  'powell',
  'cpi',
  'inflation report',
  'nonfarm',
  'nfp',
  'payroll',
  'interest rate decision',
  'pce',
  'gdp',
  'ecb decision',
];

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssItems(
  xml: string,
  feedName: string,
  defaultSymbols: SymbolPair[]
): NewsItem[] {
  const items: NewsItem[] = [];
  const itemMatches = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];

  for (const block of itemMatches.slice(0, 12)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    if (!title || title.length < 8) continue;

    const rawLink = linkMatch ? decodeXmlEntities(linkMatch[1]) : '#';
    const url = sanitizeExternalUrl(rawLink);
    const parsedDate = dateMatch ? Date.parse(decodeXmlEntities(dateMatch[1])) : NaN;
    const publishedAt = Number.isFinite(parsedDate) ? parsedDate : Date.now();

    const lower = title.toLowerCase();
    const symbols = new Set<SymbolPair>(defaultSymbols);
    if (/\b(btc|bitcoin|crypto|ethereum|etf|coinbase|binance)\b/.test(lower)) {
      symbols.add('BTCUSD');
    }
    if (/\b(gold|xau|bullion|fed|fomc|cpi|inflation|treasury|dollar|dxy|yield|payroll|nfp)\b/.test(lower)) {
      symbols.add('XAUUSD');
    }

    let rawScore = 0;
    const matchedKeywords: string[] = [];

    for (const term of BULLISH_TERMS) {
      if (lower.includes(term)) {
        rawScore += 22;
        matchedKeywords.push(term);
      }
    }
    for (const term of BEARISH_TERMS) {
      if (lower.includes(term)) {
        rawScore -= 22;
        matchedKeywords.push(term);
      }
    }

    let impact: NewsItem['impact'] = 'LOW';
    for (const term of HIGH_IMPACT_TERMS) {
      if (lower.includes(term)) {
        impact = 'HIGH';
        matchedKeywords.push(term);
      }
    }
    if (impact === 'LOW' && (Math.abs(rawScore) >= 22 || lower.includes('gold') || lower.includes('bitcoin'))) {
      impact = 'MEDIUM';
    }

    const sentimentScore = clamp(rawScore, -100, 100);
    const sentiment: NewsItem['sentiment'] =
      sentimentScore > 12 ? 'BULLISH' : sentimentScore < -12 ? 'BEARISH' : 'NEUTRAL';

    items.push({
      id: `${feedName}-${publishedAt}-${title.slice(0, 18).replace(/\W+/g, '')}`,
      title,
      source: feedName,
      url,
      publishedAt,
      symbols: Array.from(symbols),
      sentiment,
      sentimentScore,
      impact,
      keywords: Array.from(new Set(matchedKeywords)).slice(0, 4),
    });
  }

  return items;
}

export async function fetchNewsReport(symbol?: SymbolPair): Promise<NewsReport> {
  const cacheKey = 'rss:all';
  const cached = newsCache.get<NewsItem[]>(cacheKey);

  let allItems: NewsItem[] = [];
  let sourceStatus: NewsReport['sourceStatus'] = 'LIVE';

  if (cached?.fresh) {
    allItems = cached.value;
  } else {
    const results = await Promise.allSettled(
      ALLOWLISTED_FEEDS.map(async (feed) => {
        const res = await fetchWithRetry(
          feed.url,
          { headers: { 'User-Agent': 'JayZeeSignalAI/1.0 (+https://jayzeesignal.ai)' } },
          { timeoutMs: 5500, retries: 1 }
        );
        if (!res.ok) throw new Error(`${feed.name} HTTP ${res.status}`);
        const xml = await res.text();
        return parseRssItems(xml, feed.name, feed.defaultSymbols);
      })
    );

    let successCount = 0;
    for (const r of results) {
      if (r.status === 'fulfilled') {
        successCount++;
        allItems.push(...r.value);
      }
    }

    allItems.sort((a, b) => b.publishedAt - a.publishedAt);
    if (successCount === 0) {
      sourceStatus = 'UNAVAILABLE';
      if (cached) allItems = cached.value;
      log('warn', 'news_feeds_unavailable', {});
    } else if (successCount < ALLOWLISTED_FEEDS.length) {
      sourceStatus = 'PARTIAL';
    }

    if (allItems.length > 0) {
      newsCache.set(cacheKey, allItems.slice(0, 40), 5 * 60 * 1000);
    }
  }

  const filtered = symbol
    ? allItems.filter((item) => item.symbols.includes(symbol))
    : allItems;

  const recentWindow = filtered.filter((item) => Date.now() - item.publishedAt < 1000 * 60 * 60 * 18);
  const scoringSet = recentWindow.length > 0 ? recentWindow : filtered.slice(0, 12);

  const avgScore =
    scoringSet.length > 0
      ? scoringSet.reduce((sum, item) => sum + item.sentimentScore, 0) / scoringSet.length
      : 0;

  // High-impact window only if a HIGH-impact macro story published in last 2 hours
  const activeHighImpact = filtered.filter(
    (item) => item.impact === 'HIGH' && Date.now() - item.publishedAt < 1000 * 60 * 120
  );
  const highImpactActive = filtered.some((item) => item.impact === 'HIGH');
  const noTradeWindow = activeHighImpact.length >= 2;

  return {
    items: filtered.slice(0, 24),
    score: Math.round(clamp(avgScore, -100, 100)),
    confidence: scoringSet.length >= 5 ? 72 : scoringSet.length > 0 ? 50 : 20,
    highImpactActive,
    noTradeWindow,
    noTradeReason: noTradeWindow
      ? `Multiple high-impact macro headlines detected (${activeHighImpact[0]?.title.slice(0, 70)}...). Pause automated entries until spread normalizes.`
      : undefined,
    sourceStatus,
    lastUpdated: Date.now(),
    summary:
      scoringSet.length === 0
        ? 'No live macro or crypto news items retrieved from upstream RSS feeds.'
        : `Scanned ${scoringSet.length} live headlines: ${
            avgScore > 8 ? 'net bullish' : avgScore < -8 ? 'net bearish' : 'neutral'
          } sentiment (${Math.round(avgScore) > 0 ? '+' : ''}${Math.round(avgScore)})${
            highImpactActive ? ' with high-impact macro keywords present.' : '.'
          }`,
  };
}
