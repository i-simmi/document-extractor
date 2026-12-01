import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import {
  ClaudeExtractor,
  OfflineExtractor,
  type ExtractionProvider,
  type MessagesApi,
} from "@doc-extractor/extract";
import type { Logger } from "pino";
import type { Config } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { DocumentRepository } from "./db/repository.ts";
import { readPdfText } from "./extraction/pdf-text.ts";
import { createExtractionJob } from "./extraction/run.ts";
import type { Services } from "./http/types.ts";
import { ExtractionQueue } from "./jobs/queue.ts";
import { RateLimiter } from "./security/rate-limit.ts";
import { FileStore } from "./storage/file-store.ts";

export interface RuntimeOverrides {
  /** ":memory:" in tests. Defaults to DATA_DIR/documents.db. */
  dbPath?: string;
  provider?: ExtractionProvider;
  now?: () => Date;
  retryBaseDelayMs?: number;
}

export interface Runtime {
  services: Services;
  /** Re-queues anything the previous process left half done. Call once at startup. */
  recover(): void;
  /** Stops taking jobs, lets running ones finish, then closes the database. */
  close(): Promise<void>;
}

/** Wires the real dependencies together. Only this file knows the concrete classes. */
export function createRuntime(
  config: Config,
  logger: Logger,
  overrides: RuntimeOverrides = {},
): Runtime {
  const db = openDatabase(overrides.dbPath ?? join(config.DATA_DIR, "documents.db"));
  const repo = new DocumentRepository(db);
  const files = new FileStore(join(config.DATA_DIR, "uploads"));
  const now = overrides.now ?? (() => new Date());
  const provider = overrides.provider ?? defaultProvider(config);

  const queue = new ExtractionQueue(
    createExtractionJob({
      repo,
      files,
      provider,
      logger,
      maxAttempts: config.MAX_ATTEMPTS,
      retryBaseDelayMs: overrides.retryBaseDelayMs ?? config.RETRY_BASE_DELAY_MS,
      spendCapUsd: config.DAILY_SPEND_CAP_USD,
      now,
    }),
    {
      concurrency: config.QUEUE_CONCURRENCY,
      onFailure: (id, error) => {
        logger.error({ err: error, documentId: id }, "extraction job crashed");
        repo.fail(
          id,
          "internal_error",
          "Extraction stopped unexpectedly. Retry it, or check the server log.",
          now().toISOString(),
        );
      },
    },
  );

  const services: Services = {
    config,
    logger,
    repo,
    files,
    queue,
    limiter: new RateLimiter(config.RATE_LIMIT_PER_MINUTE, 60_000),
    provider,
    now,
  };

  return {
    services,
    recover() {
      for (const id of repo.requeueInterrupted(now().toISOString())) queue.enqueue(id);
    },
    async close() {
      await queue.close();
      db.close();
    },
  };
}

function defaultProvider(config: Config): ExtractionProvider {
  if (config.ANTHROPIC_API_KEY) {
    const client = new Anthropic({
      apiKey: config.ANTHROPIC_API_KEY,
      timeout: config.ANTHROPIC_TIMEOUT_MS,
      maxRetries: 2,
    });
    const api: MessagesApi = {
      parse: (body) =>
        client.messages.parse(body as unknown as Anthropic.MessageCreateParamsNonStreaming),
    };
    return new ClaudeExtractor(api, config.ANTHROPIC_MODEL);
  }
  return new OfflineExtractor({ readPdfText });
}
