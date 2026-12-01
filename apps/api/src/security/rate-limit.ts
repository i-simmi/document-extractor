export interface RateDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * A fixed-window limit per client, kept in memory. That is enough for one process; a second
 * process would need a shared store, which this project does not have.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  hit(key: string): RateDecision {
    const current = this.now();
    const window = this.windows.get(key);
    if (!window || window.resetAt <= current) {
      this.windows.set(key, { count: 1, resetAt: current + this.windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    window.count += 1;
    const retryAfterSeconds = Math.ceil((window.resetAt - current) / 1000);
    return { allowed: window.count <= this.limit, retryAfterSeconds };
  }
}
