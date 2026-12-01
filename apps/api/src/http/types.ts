import type { ExtractionProvider } from "@doc-extractor/extract";
import type { Logger } from "pino";
import type { Config } from "../config.ts";
import type { DocumentRepository } from "../db/repository.ts";
import type { ExtractionQueue } from "../jobs/queue.ts";
import type { RateLimiter } from "../security/rate-limit.ts";
import type { FileStore } from "../storage/file-store.ts";

/** Everything a route needs. Built once in the composition root and passed in, so tests can supply fakes. */
export interface Services {
  config: Config;
  logger: Logger;
  repo: DocumentRepository;
  files: FileStore;
  queue: ExtractionQueue;
  limiter: RateLimiter;
  provider: ExtractionProvider;
  now: () => Date;
}

/** Per-request values set by the middleware. */
export type AppEnv = {
  Variables: {
    requestId: string;
    logger: Logger;
  };
};
