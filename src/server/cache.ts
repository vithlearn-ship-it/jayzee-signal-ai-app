interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  updatedAt: number;
}

export class TTLCache {
  private map = new Map<string, CacheEntry<unknown>>();

  get<T>(key: string): { value: T; fresh: boolean; updatedAt: number } | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    return {
      value: entry.value as T,
      fresh: Date.now() < entry.expiresAt,
      updatedAt: entry.updatedAt,
    };
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    const now = Date.now();
    this.map.set(key, {
      value,
      expiresAt: now + ttlMs,
      updatedAt: now,
    });
  }
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: { timeoutMs?: number; retries?: number; retryDelayMs?: number } = {}
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const retries = options.retries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 450;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.status === 429 || response.status >= 500) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
          continue;
        }
      }
      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Request failed for ${url}`);
}
