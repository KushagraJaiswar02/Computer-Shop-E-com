// Keeps product browsing fast and affordable to serve. State is per process on purpose: these are the
// busiest public routes, and a database write for each request would cost more than the search it protects.
import { createHmac } from 'node:crypto';
import type { RequestHandler } from 'express';
import { networkKey } from '../auth/rateLimit.js';
import { ApiError } from '../auth/service.js';

export const BROWSE_POLICY = {
  /** Points a network can spend at once, and how many come back each second. A mobile network can put many
   *  shoppers behind one address, so this allows about 180 new searches a minute, sustained. */
  burst: 180, perSecond: 3,
  searchCost: 1, listCost: 0.25,
  /** Each time the allowance runs out within the memory period, the pause doubles. */
  pauseSeconds: 5, maxPauseSeconds: 600, memorySeconds: 900,
  networks: 20000,
} as const;

type Bucket = { points: number; at: number; strikes: number; struckAt: number; blockedUntil: number };

export function browseLimiter(secret: string, clock = Date.now): RequestHandler {
  const buckets = new Map<string, Bucket>();
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const key = networkKey(req.ip ?? ''), now = clock();
    const bucket = buckets.get(key) ?? { points: BROWSE_POLICY.burst, at: now, strikes: 0, struckAt: 0, blockedUntil: 0 };
    // Re-inserting keeps the map ordered by last use, so the oldest entry is the one dropped.
    buckets.delete(key); buckets.set(key, bucket);
    if (buckets.size > BROWSE_POLICY.networks) buckets.delete(buckets.keys().next().value!);
    const refuse = () => {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000))));
      throw new ApiError(429, 'Too many searches from your network. Please wait a moment.');
    };
    if (bucket.blockedUntil > now) refuse();
    bucket.points = Math.min(BROWSE_POLICY.burst, bucket.points + (now - bucket.at) / 1000 * BROWSE_POLICY.perSecond);
    bucket.at = now;
    const cost = req.query.q === undefined ? BROWSE_POLICY.listCost : BROWSE_POLICY.searchCost;
    if (bucket.points >= cost) { bucket.points -= cost; return next(); }
    if (now - bucket.struckAt > BROWSE_POLICY.memorySeconds * 1000) bucket.strikes = 0;
    bucket.strikes++; bucket.struckAt = now;
    bucket.blockedUntil = now + 1000 * Math.min(BROWSE_POLICY.maxPauseSeconds, BROWSE_POLICY.pauseSeconds * 2 ** (bucket.strikes - 1));
    console.warn(JSON.stringify({ event: 'browse_limit', strikes: bucket.strikes,
      network: createHmac('sha256', secret).update('browse\0' + key).digest('hex').slice(0, 12) }));
    refuse();
  };
}

/** Short-lived results for repeated public queries. Identical requests in flight share one database query. */
export class QueryCache {
  private readonly entries = new Map<string, { until: number; value: Promise<unknown> }>();
  constructor(private readonly ttlMs = 10000, private readonly size = 300) {}
  get<T>(key: string, load: () => Promise<T>): Promise<T> {
    const now = Date.now(), hit = this.entries.get(key);
    if (hit && hit.until > now) return hit.value as Promise<T>;
    const value = load();
    this.entries.delete(key);
    this.entries.set(key, { until: now + this.ttlMs, value });
    value.catch(() => { if (this.entries.get(key)?.value === value) this.entries.delete(key); });
    if (this.entries.size > this.size) this.entries.delete(this.entries.keys().next().value!);
    return value;
  }
  clear() { this.entries.clear(); }
}
