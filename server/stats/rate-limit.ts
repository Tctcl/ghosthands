import { createHmac, randomBytes } from "node:crypto";

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

/**
 * Fixed-window limiter keyed by an HMAC of the client address. The salt lives
 * in memory, changes every hour and the raw address is never kept.
 */
export class SaltedRateLimiter {
  private salt: Uint8Array = randomBytes(16);
  private readonly hits = new Map<string, number>();
  private bucketStart: number;
  private readonly rotateMs: number;
  private readonly limit: number;
  private readonly now: () => number;

  constructor(limit: number, now: () => number = Date.now, rotateMs = 3_600_000) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("The rate limit must be a positive whole number.");
    this.limit = limit;
    this.now = now;
    this.rotateMs = rotateMs;
    this.bucketStart = this.bucketOf(this.now());
  }

  consume(clientAddress: string): RateLimitResult {
    this.rotateIfNeeded();
    const key = createHmac("sha256", this.salt).update(clientAddress).digest("hex");
    const count = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, count);
    const periodEnd = this.bucketStart + this.rotateMs;
    return {
      allowed: count <= this.limit,
      remaining: Math.max(0, this.limit - count),
      retryAfterSeconds: Math.max(1, Math.ceil((periodEnd - this.now()) / 1000)),
    };
  }

  /** Number of distinct salted keys in the current hour. */
  get size(): number {
    return this.hits.size;
  }

  private bucketOf(ms: number): number {
    return Math.floor(ms / this.rotateMs) * this.rotateMs;
  }

  private rotateIfNeeded(): void {
    const bucket = this.bucketOf(this.now());
    if (bucket === this.bucketStart) return;
    this.salt = randomBytes(16);
    this.hits.clear();
    this.bucketStart = bucket;
  }
}
