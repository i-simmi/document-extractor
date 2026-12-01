import { randomUUID } from "node:crypto";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, MiddlewareHandler } from "hono";
import { AppError } from "../errors.ts";
import type { AppEnv, Services } from "./types.ts";

/** Starts the request id, a child logger for the request, and one access log line when it ends. */
export function requestContext(services: Services): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const requestId = incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
    const logger = services.logger.child({ requestId });
    c.set("requestId", requestId);
    c.set("logger", logger);
    c.header("x-request-id", requestId);

    const started = performance.now();
    await next();
    logger.info(
      {
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Math.round(performance.now() - started),
      },
      "request",
    );
  };
}

/** Limits the write endpoints per client address. The address comes from the socket, not a header a client can set. */
export function rateLimit(services: Services): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const decision = services.limiter.hit(clientAddress(c));
    if (!decision.allowed) {
      c.header("retry-after", String(decision.retryAfterSeconds));
      throw new AppError(429, "rate_limited", "Too many requests. Wait a moment and try again.");
    }
    await next();
  };
}

/** Dollars spent since 00:00 UTC today. */
export function spentToday(services: Services): number {
  return services.repo.spentOnDayUtc(services.now());
}

/** Refuses new paid work once today's spend has reached the cap. Offline work is free and is never refused. */
export function assertSpendAvailable(services: Services): void {
  if (services.provider.name !== "claude") return;
  if (spentToday(services) >= services.config.DAILY_SPEND_CAP_USD) {
    throw new AppError(
      429,
      "spend_cap_reached",
      `The daily spend cap of $${services.config.DAILY_SPEND_CAP_USD.toFixed(2)} has been reached. Try again tomorrow (UTC).`,
    );
  }
}

function clientAddress(c: Context): string {
  return getConnInfo(c).remote.address ?? "unknown";
}
