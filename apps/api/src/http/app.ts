import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { AppError } from "../errors.ts";
import { documentRoutes } from "./documents.ts";
import { exportRoutes, statsRoutes } from "./export.ts";
import { requestContext } from "./guards.ts";
import type { AppEnv, Services } from "./types.ts";

const MIB = 1024 * 1024;

export interface AppOptions {
  /** A built web app to serve from the same origin. Omit it when the Vite dev server serves the UI. */
  webDistDir?: string;
}

/** Builds the HTTP app. It starts no server and reads no environment; server.ts does both. */
export function createApp(services: Services, options: AppOptions = {}): Hono<AppEnv> {
  const { config } = services;
  const app = new Hono<AppEnv>();

  app.use("*", requestContext(services));
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        frameSrc: ["'self'"],
        objectSrc: ["'self'"],
      },
    }),
  );
  app.use(
    "/api/*",
    cors({
      origin: (origin) => (config.CORS_ORIGINS.includes(origin) ? origin : undefined),
      allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
      allowHeaders: ["Content-Type", "X-Request-Id"],
      exposeHeaders: ["X-Request-Id"],
    }),
  );
  // One request may carry several files, so the limit is the per-file limit times the file count.
  app.use(
    "/api/documents",
    bodyLimit({
      maxSize: config.MAX_UPLOAD_MB * MIB * config.MAX_FILES_PER_UPLOAD,
      onError: (c) =>
        c.json({ error: { code: "payload_too_large", message: "This upload is too large." } }, 413),
    }),
  );

  app.get("/api/health", (c) => c.json({ status: "ok", provider: services.provider.name }));
  app.route("/api/documents", documentRoutes(services));
  app.route("/api/export", exportRoutes(services));
  app.route("/api/stats", statsRoutes(services));

  if (options.webDistDir) {
    const root = options.webDistDir;
    app.use("/*", serveStatic({ root }));
    // Client-side routes fall back to the app shell; unknown API paths stay a JSON 404.
    const shell = serveStatic({ path: join(root, "index.html") });
    app.get("*", (c, next) => (c.req.path.startsWith("/api/") ? next() : shell(c, next)));
  }

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found." } }, 404));

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status);
    }
    if (error instanceof HTTPException) {
      return c.json({ error: { code: "http_error", message: error.message } }, error.status);
    }
    c.get("logger").error({ err: error }, "unhandled error");
    return c.json(
      {
        error: {
          code: "internal_error",
          message: "Something went wrong. The details are in the server log.",
        },
      },
      500,
    );
  });

  return app;
}
