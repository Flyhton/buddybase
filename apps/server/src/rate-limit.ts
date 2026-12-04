import { cache } from './cache.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Sekunden bis zum nächsten Fenster (nur informativ). */
  resetIn: number;
}

/**
 * Einfaches Fixed-Window-Rate-Limit über Redis.
 * Der Bucket-Name enthält das Zeitfenster, damit kein Expire-Rennen entsteht.
 */
export async function consumeRateLimit(
  scope: string,
  identifier: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const window = Math.max(1, Math.floor(windowSeconds));
  const slot = Math.floor(Date.now() / 1000 / window);
  const key = `rl:${scope}:${identifier}:${slot}`;
  const count = await cache.incr(key);
  if (count === 1) await cache.expire(key, window + 5);
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    resetIn: (slot + 1) * window - Math.floor(Date.now() / 1000),
  };
}
