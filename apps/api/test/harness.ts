import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ExtractionProvider,
  ExtractionRequest,
  ExtractionResult,
} from "@doc-extractor/extract";
import pino from "pino";
import { createRuntime, type Runtime } from "../src/composition.ts";
import { loadConfig } from "../src/config.ts";
import { createApp } from "../src/http/app.ts";

export const SAMPLES = fileURLToPath(new URL("../../../samples", import.meta.url));

/** The socket address the rate limiter sees in tests. A real request gets it from the Node socket. */
const CLIENT_ENV = { incoming: { socket: { remoteAddress: "203.0.113.7" } } };

export interface Harness {
  app: { request(input: string, init?: RequestInit): Promise<Response> };
  runtime: Runtime;
  dataDir: string;
  /** Sends a multipart upload and waits until every queued extraction has finished. */
  upload(files: { name: string; bytes: Uint8Array | string }[], type?: string): Promise<Response>;
  /** Sends a JSON request to the app. */
  json(method: string, path: string, body?: unknown): Promise<Response>;
  close(): Promise<void>;
}

export interface HarnessOptions {
  env?: Record<string, string>;
  provider?: ExtractionProvider;
  now?: () => Date;
}

/** Builds the real app around an in-memory database and a temporary upload folder. */
export function createHarness(options: HarnessOptions = {}): Harness {
  const dataDir = mkdtempSync(join(tmpdir(), "doc-extractor-test-"));
  const config = loadConfig({
    DATA_DIR: dataDir,
    RETRY_BASE_DELAY_MS: "0",
    LOG_LEVEL: "silent",
    ...options.env,
  });
  const runtime = createRuntime(config, pino({ level: "silent" }), {
    dbPath: ":memory:",
    provider: options.provider,
    now: options.now,
    retryBaseDelayMs: 0,
  });
  const hono = createApp(runtime.services);
  const app = {
    request: async (input: string, init?: RequestInit) => hono.request(input, init, CLIENT_ENV),
  };

  return {
    app,
    runtime,
    dataDir,
    async upload(files, type) {
      const form = new FormData();
      for (const file of files) {
        const bytes =
          typeof file.bytes === "string" ? new TextEncoder().encode(file.bytes) : file.bytes;
        form.append("file", new File([Buffer.from(bytes)], file.name));
      }
      if (type) form.append("type", type);
      const response = await app.request("/api/documents", { method: "POST", body: form });
      await runtime.services.queue.idle();
      return response;
    },
    async json(method, path, body) {
      const response = await app.request(path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      await runtime.services.queue.idle();
      return response;
    },
    async close() {
      await runtime.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** A sample file's bytes, read from the samples folder. */
export function sample(path: string): Uint8Array {
  return readFileSync(join(SAMPLES, path));
}

/** A provider that always returns the same extraction. Use it to test the pipeline without a model. */
export function fixedProvider(
  name: "claude" | "offline",
  result: Omit<ExtractionResult, "provider" | "model">,
): ExtractionProvider {
  return {
    name,
    model: "fixed-test-model",
    async extract(_request: ExtractionRequest) {
      return { ...result, provider: name, model: "fixed-test-model" };
    },
  };
}

export async function readBody<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}
