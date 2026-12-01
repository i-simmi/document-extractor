import type { ContentfulStatusCode } from "hono/utils/http-status";

/** An error the client is meant to see: a status, a stable code and a safe message. */
export class AppError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;

  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}
