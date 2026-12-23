/** Small time-window limiters used for repeated errors and renderer error IPC. */

export interface LimitDecision {
  readonly allowed: boolean;
  /** How many checks were suppressed since the last allowed one. */
  readonly suppressed: number;
}

/**
 * Allows one entry per key per window. Repeated checks within the window are
 * counted; the next allowed check reports how many were suppressed meanwhile.
 */
export class RepeatLimiter {
  private readonly entries = new Map<string, { lastLoggedAt: number; suppressed: number }>();
  private readonly now: () => number;

  constructor(
    private readonly windowMs: number,
    now: () => number = Date.now,
  ) {
    this.now = now;
  }

  check(key: string): LimitDecision {
    const at = this.now();
    const entry = this.entries.get(key);
    if (entry === undefined) {
      this.entries.set(key, { lastLoggedAt: at, suppressed: 0 });
      return { allowed: true, suppressed: 0 };
    }
    if (at - entry.lastLoggedAt >= this.windowMs) {
      const suppressed = entry.suppressed;
      entry.lastLoggedAt = at;
      entry.suppressed = 0;
      return { allowed: true, suppressed };
    }
    entry.suppressed += 1;
    return { allowed: false, suppressed: entry.suppressed };
  }

  reset(): void {
    this.entries.clear();
  }
}

/**
 * Allows up to limit checks per key in a fixed window. Checks over the limit
 * are counted as suppressed and reported on the next allowed check after the
 * window rolls over.
 */
export class WindowLimiter {
  private readonly entries = new Map<string, { windowStart: number; count: number; suppressed: number }>();
  private readonly now: () => number;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    now: () => number = Date.now,
  ) {
    this.now = now;
  }

  check(key: string): LimitDecision {
    const at = this.now();
    const entry = this.entries.get(key);
    if (entry === undefined || at - entry.windowStart >= this.windowMs) {
      const suppressed = entry?.suppressed ?? 0;
      this.entries.set(key, { windowStart: at, count: 1, suppressed: 0 });
      return { allowed: true, suppressed };
    }
    if (entry.count < this.limit) {
      entry.count += 1;
      return { allowed: true, suppressed: 0 };
    }
    entry.suppressed += 1;
    return { allowed: false, suppressed: entry.suppressed };
  }

  reset(): void {
    this.entries.clear();
  }
}
