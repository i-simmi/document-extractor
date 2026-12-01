import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import pino from "pino";
import { createRuntime } from "./composition.ts";
import { loadConfig, type Config } from "./config.ts";
import { createApp } from "./http/app.ts";

// Longer than an in-flight extraction with its retries, shorter than a container's kill timeout.
const SHUTDOWN_GRACE_MS = 10_000;

if (existsSync(".env")) process.loadEnvFile(".env");

let config: Config;
try {
  config = loadConfig(process.env);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

const logger = pino({ level: config.LOG_LEVEL });
const runtime = createRuntime(config, logger);
runtime.recover();

const app = createApp(runtime.services, {
  webDistDir: existsSync(config.WEB_DIST_DIR) ? config.WEB_DIST_DIR : undefined,
});

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  logger.info({ port: info.port, provider: runtime.services.provider.name }, "listening");
});
server.on("error", (error: NodeJS.ErrnoException) => {
  const reason =
    error.code === "EADDRINUSE" ? `port ${config.PORT} is already in use` : error.message;
  process.stderr.write(`The server could not start: ${reason}.\n`);
  process.exit(1);
});

let stopping = false;
function shutdown(signal: NodeJS.Signals): void {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref();
  server.close(() => {
    void runtime.close().then(() => process.exit(0));
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
