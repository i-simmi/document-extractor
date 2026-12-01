export interface RetryRequest {
  delayMs: number;
}

export interface ExtractionQueueOptions {
  concurrency: number;
  onFailure: (id: string, error: unknown) => void;
}

/**
 * Runs extraction jobs in this process, a few at a time. The handler decides whether a job
 * should run again and after how long; the queue only owns the waiting and the concurrency.
 */
export class ExtractionQueue {
  private readonly pending: string[] = [];
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly idleWaiters: (() => void)[] = [];
  private running = 0;
  private closed = false;

  constructor(
    private readonly handler: (id: string) => Promise<RetryRequest | undefined>,
    private readonly options: ExtractionQueueOptions,
  ) {}

  enqueue(id: string, delayMs = 0): void {
    if (this.closed) return;
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        this.pending.push(id);
        this.pump();
      }, delayMs);
      this.timers.add(timer);
      return;
    }
    this.pending.push(id);
    this.pump();
  }

  /** Resolves once nothing is queued, waiting for a retry, or running. */
  idle(): Promise<void> {
    if (this.isIdle()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Stops accepting work and cancels pending retries. Jobs already running are allowed to finish. */
  async close(): Promise<void> {
    this.closed = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    await this.idle();
  }

  private pump(): void {
    while (!this.closed && this.running < this.options.concurrency && this.pending.length > 0) {
      const id = this.pending.shift();
      if (id === undefined) return;
      this.running += 1;
      void this.run(id);
    }
  }

  private async run(id: string): Promise<void> {
    try {
      const retry = await this.handler(id);
      if (retry) this.enqueue(id, retry.delayMs);
    } catch (error) {
      this.options.onFailure(id, error);
    } finally {
      this.running -= 1;
      this.pump();
      if (this.isIdle()) this.flushIdle();
    }
  }

  private isIdle(): boolean {
    return this.running === 0 && this.pending.length === 0 && this.timers.size === 0;
  }

  private flushIdle(): void {
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }
}
