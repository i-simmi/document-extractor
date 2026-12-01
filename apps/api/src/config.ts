import { z } from "zod";

// The only place that reads the environment. A bad value stops the server at startup with the
// variable name in the message, instead of failing later on the first request.
const splitList = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8789),
  DATA_DIR: z.string().min(1).default("./data"),
  WEB_DIST_DIR: z.string().min(1).default("apps/web/dist"),
  ANTHROPIC_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  ANTHROPIC_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  ANTHROPIC_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600_000).default(60_000),
  CORS_ORIGINS: z.string().default("http://localhost:5173").transform(splitList),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(10),
  MAX_FILES_PER_UPLOAD: z.coerce.number().int().min(1).max(50).default(20),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
  DAILY_SPEND_CAP_USD: z.coerce.number().nonnegative().default(2),
  QUEUE_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  RETRY_BASE_DELAY_MS: z.coerce.number().int().min(0).default(2000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Config = z.infer<typeof schema>;

/** Parses an environment object into a typed config, or throws one readable error listing every bad variable. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = schema.safeParse(env);
  if (parsed.success) return parsed.data;
  const lines = parsed.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
  throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
}
