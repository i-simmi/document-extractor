import { describe, expect, it } from "vitest";
import {
  ExtractionError,
  type ExtractionProvider,
  type ExtractionRequest,
} from "@doc-extractor/extract";
import { RateLimiter } from "../src/security/rate-limit.ts";
import { createHarness, fixedProvider, readBody, sample } from "./harness.ts";

describe("rate limiter", () => {
  it("allows the limit within a window and refuses the next hit, then resets", () => {
    let clock = 0;
    const limiter = new RateLimiter(2, 60_000, () => clock);
    expect(limiter.hit("a").allowed).toBe(true);
    expect(limiter.hit("a").allowed).toBe(true);
    const refused = limiter.hit("a");
    expect(refused).toMatchObject({ allowed: false, retryAfterSeconds: 60 });
    expect(limiter.hit("b").allowed).toBe(true);
    clock = 60_000;
    expect(limiter.hit("a").allowed).toBe(true);
  });
});

describe("rate limit on the write endpoints", () => {
  it("answers 429 with a retry-after header once a client has used its allowance", async () => {
    const harness = createHarness({ env: { RATE_LIMIT_PER_MINUTE: "2" } });
    try {
      await harness.upload([{ name: "a.txt", bytes: "Invoice number: 1" }]);
      await harness.upload([{ name: "b.txt", bytes: "Invoice number: 2" }]);
      const refused = await harness.upload([{ name: "c.txt", bytes: "Invoice number: 3" }]);
      expect(refused.status).toBe(429);
      expect(refused.headers.get("retry-after")).not.toBeNull();
      expect((await readBody<{ error: { code: string } }>(refused)).error.code).toBe(
        "rate_limited",
      );
    } finally {
      await harness.close();
    }
  });
});

describe("daily spend cap", () => {
  /** A stand-in Claude provider that spends a fixed amount per document. */
  function spendingProvider(costUsd: number): ExtractionProvider {
    const inner = fixedProvider("claude", {
      documentType: "invoice",
      fields: {
        supplier_name: "Harbor Lane Supplies Ltd",
        supplier_tax_id: null,
        invoice_number: "HLS-1",
        invoice_date: "2026-03-12",
        due_date: null,
        currency: "EUR",
        line_items: [],
        subtotal: null,
        tax: null,
        total: "10.00",
      },
      evidence: {},
      usage: { inputTokens: 1000, outputTokens: 100, costUsd },
    });
    return {
      name: "claude",
      model: inner.model,
      extract: (request: ExtractionRequest) => inner.extract(request),
    };
  }

  it("refuses new uploads once today's spend has reached the cap", async () => {
    const harness = createHarness({
      provider: spendingProvider(0.6),
      env: { DAILY_SPEND_CAP_USD: "0.5" },
    });
    try {
      await harness.upload([{ name: "one.txt", bytes: "Invoice number: HLS-1\nTotal: 10.00" }]);
      const refused = await harness.upload([
        { name: "two.txt", bytes: "Invoice number: HLS-2\nTotal: 10.00" },
      ]);
      expect(refused.status).toBe(429);
      const body = await readBody<{ error: { code: string; message: string } }>(refused);
      expect(body.error.code).toBe("spend_cap_reached");
      expect(body.error.message).toContain("$0.50");
    } finally {
      await harness.close();
    }
  });

  it("never refuses offline work, which costs nothing", async () => {
    const harness = createHarness({ env: { DAILY_SPEND_CAP_USD: "0" } });
    try {
      const response = await harness.upload([
        { name: "harbor-lane.txt", bytes: sample("invoices/invoice-harbor-lane-001.txt") },
      ]);
      expect(response.status).toBe(202);
    } finally {
      await harness.close();
    }
  });

  it("records the spend of each Claude call in the stats", async () => {
    const harness = createHarness({
      provider: spendingProvider(0.25),
      env: { DAILY_SPEND_CAP_USD: "5" },
    });
    try {
      await harness.upload([{ name: "one.txt", bytes: "Invoice number: HLS-1\nTotal: 10.00" }]);
      const stats = await readBody<{ spend: { todayUsd: number; capUsd: number } }>(
        await harness.json("GET", "/api/stats"),
      );
      expect(stats.spend).toMatchObject({ todayUsd: 0.25, capUsd: 5 });
    } finally {
      await harness.close();
    }
  });
});

describe("retries", () => {
  it("retries a transient failure and records the attempts", async () => {
    let calls = 0;
    const flaky: ExtractionProvider = {
      name: "claude",
      model: "flaky",
      async extract() {
        calls += 1;
        if (calls < 3) throw new ExtractionError("provider_error", "timeout", true);
        return {
          documentType: "receipt",
          fields: {
            merchant: "Ferry Street Coffee Co",
            date: "2026-02-14",
            currency: "GBP",
            items: [],
            total: "9.15",
            payment_method: null,
          },
          evidence: {},
          provider: "claude",
          model: "flaky",
          usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
        };
      },
    };
    const harness = createHarness({ provider: flaky, env: { MAX_ATTEMPTS: "3" } });
    try {
      const body = await readBody<{ results: { id: string }[] }>(
        await harness.upload([{ name: "r.txt", bytes: "Receipt" }], "receipt"),
      );
      const doc = await readBody<{ status: string; attempts: number }>(
        await harness.json("GET", `/api/documents/${body.results[0]?.id}`),
      );
      expect(calls).toBe(3);
      expect(doc.attempts).toBe(3);
      expect(doc.status).toBe("ready");
    } finally {
      await harness.close();
    }
  });

  it("stops after the last attempt and marks the document failed, then retries by hand", async () => {
    let healthy = false;
    const provider: ExtractionProvider = {
      name: "claude",
      model: "switchable",
      async extract() {
        if (!healthy) throw new ExtractionError("provider_error", "service unavailable", true);
        return {
          documentType: "receipt",
          fields: {
            merchant: "Lantern Cabs Ltd",
            date: "2026-02-16",
            currency: "EUR",
            items: [],
            total: "14.20",
            payment_method: null,
          },
          evidence: {},
          provider: "claude",
          model: "switchable",
          usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
        };
      },
    };
    const harness = createHarness({ provider, env: { MAX_ATTEMPTS: "2" } });
    try {
      const body = await readBody<{ results: { id: string }[] }>(
        await harness.upload([{ name: "r.txt", bytes: "Receipt" }], "receipt"),
      );
      const id = body.results[0]?.id ?? "";
      const failed = await readBody<{ status: string; error: { code: string } | null }>(
        await harness.json("GET", `/api/documents/${id}`),
      );
      expect(failed.status).toBe("failed");
      expect(failed.error?.code).toBe("provider_error");

      healthy = true;
      const retried = await harness.json("POST", `/api/documents/${id}/retry`);
      expect(retried.status).toBe(202);
      const after = await readBody<{ status: string }>(
        await harness.json("GET", `/api/documents/${id}`),
      );
      expect(after.status).toBe("ready");
    } finally {
      await harness.close();
    }
  });
});

describe("request handling", () => {
  it("sends security headers and echoes a safe request id", async () => {
    const harness = createHarness();
    try {
      const response = await harness.app.request("/api/health", {
        headers: { "x-request-id": "req-123" },
      });
      expect(response.headers.get("x-request-id")).toBe("req-123");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("content-security-policy")).toContain("default-src 'self'");
    } finally {
      await harness.close();
    }
  });

  it("replaces an unsafe request id with a generated one", async () => {
    const harness = createHarness();
    try {
      const response = await harness.app.request("/api/health", {
        headers: { "x-request-id": "bad id with spaces" },
      });
      expect(response.headers.get("x-request-id")).not.toBe("bad id with spaces");
    } finally {
      await harness.close();
    }
  });

  it("returns a generic 500 without leaking the stack when a route crashes", async () => {
    const crashing: ExtractionProvider = {
      name: "offline",
      model: "crash",
      extract() {
        throw new Error("database password is hunter2");
      },
    };
    const harness = createHarness({ provider: crashing });
    try {
      const response = await harness.upload([{ name: "a.txt", bytes: "Invoice number: 1" }]);
      expect(response.status).toBe(202);
      const id = (await readBody<{ results: { id: string }[] }>(response)).results[0]?.id ?? "";
      const doc = await readBody<{
        status: string;
        error: { code: string; message: string } | null;
      }>(await harness.json("GET", `/api/documents/${id}`));
      expect(doc.status).toBe("failed");
      expect(JSON.stringify(doc)).not.toContain("hunter2");
    } finally {
      await harness.close();
    }
  });

  it("answers a CORS preflight only for an allowed origin", async () => {
    const harness = createHarness({ env: { CORS_ORIGINS: "https://review.example.test" } });
    try {
      const allowed = await harness.app.request("/api/health", {
        headers: { origin: "https://review.example.test" },
      });
      expect(allowed.headers.get("access-control-allow-origin")).toBe(
        "https://review.example.test",
      );
      const other = await harness.app.request("/api/health", {
        headers: { origin: "https://evil.example" },
      });
      expect(other.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      await harness.close();
    }
  });
});
