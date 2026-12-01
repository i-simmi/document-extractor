import { describe, expect, it } from "vitest";
import { ExtractionQueue, type RetryRequest } from "../src/jobs/queue.ts";

describe("extraction queue", () => {
  it("runs every queued job and reports idle when the last one finishes", async () => {
    const seen: string[] = [];
    const queue = new ExtractionQueue(
      async (id) => {
        seen.push(id);
        return undefined;
      },
      { concurrency: 2, onFailure: () => undefined },
    );
    queue.enqueue("a");
    queue.enqueue("b");
    queue.enqueue("c");
    await queue.idle();
    expect(seen.sort()).toEqual(["a", "b", "c"]);
  });

  it("never runs more jobs at once than its concurrency allows", async () => {
    let running = 0;
    let peak = 0;
    const queue = new ExtractionQueue(
      async () => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return undefined;
      },
      { concurrency: 2, onFailure: () => undefined },
    );
    for (const id of ["a", "b", "c", "d", "e"]) queue.enqueue(id);
    await queue.idle();
    expect(peak).toBe(2);
  });

  it("runs a job again after the delay the handler asks for, and only then", async () => {
    const attempts: number[] = [];
    const queue = new ExtractionQueue(
      async () => {
        attempts.push(Date.now());
        if (attempts.length === 1) return { delayMs: 30 } satisfies RetryRequest;
        return undefined;
      },
      { concurrency: 1, onFailure: () => undefined },
    );
    queue.enqueue("a");
    await queue.idle();
    expect(attempts).toHaveLength(2);
    expect((attempts[1] ?? 0) - (attempts[0] ?? 0)).toBeGreaterThanOrEqual(25);
  });

  it("hands a crashing job to the failure callback and keeps running the rest", async () => {
    const failures: string[] = [];
    const finished: string[] = [];
    const queue = new ExtractionQueue(
      async (id) => {
        if (id === "bad") throw new Error("boom");
        finished.push(id);
        return undefined;
      },
      { concurrency: 1, onFailure: (id) => failures.push(id) },
    );
    queue.enqueue("bad");
    queue.enqueue("good");
    await queue.idle();
    expect(failures).toEqual(["bad"]);
    expect(finished).toEqual(["good"]);
  });

  it("cancels pending retries on close and ignores later work", async () => {
    const ran: string[] = [];
    const queue = new ExtractionQueue(
      async (id) => {
        ran.push(id);
        return { delayMs: 60_000 };
      },
      { concurrency: 1, onFailure: () => undefined },
    );
    queue.enqueue("a");
    await new Promise((resolve) => setTimeout(resolve, 10));
    await queue.close();
    queue.enqueue("b");
    await queue.idle();
    expect(ran).toEqual(["a"]);
  });
});
