import {
  exportColumns,
  exportRows,
  type DocumentType,
  DOCUMENT_TYPES,
} from "@doc-extractor/schemas";
import { Hono } from "hono";
import { z } from "zod";
import { AppError } from "../errors.ts";
import { csvLine } from "./csv.ts";
import { spentToday } from "./guards.ts";
import type { AppEnv, Services } from "./types.ts";

const exportQuery = z.object({
  type: z.enum(DOCUMENT_TYPES),
  format: z.enum(["csv", "json"]).default("json"),
  lines: z.enum(["true", "false"]).default("false"),
});

/** GET /api/export: approved records only, as CSV or JSON. */
export function exportRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    const query = parseQuery(c.req.query());
    const lineMode = query.lines === "true";
    if (lineMode && query.type === "cv") {
      throw new AppError(
        400,
        "lines_not_supported",
        "One row per line item applies to invoices and receipts only.",
      );
    }
    const approved = services.repo.approvedOfType(query.type);

    if (query.format === "json") {
      return c.json({
        type: query.type,
        count: approved.length,
        records: approved.map((doc) => ({
          id: doc.id,
          approvedAt: doc.approvedAt,
          fields: doc.fields,
        })),
      });
    }

    const columns = exportColumns(query.type, lineMode);
    const rows = approved.flatMap((doc) =>
      doc.fields ? exportRows(query.type, doc.fields, lineMode) : [],
    );
    const body = [
      csvLine(columns),
      ...rows.map((row) => csvLine(columns.map((column) => row[column] ?? ""))),
    ];
    c.header("content-disposition", `attachment; filename="${query.type}-export.csv"`);
    return c.body(`${body.join("\r\n")}\r\n`, 200, { "content-type": "text/csv; charset=utf-8" });
  });

  return app;
}

/** GET /api/stats: counts by status and type, and the spend against the cap. */
export function statsRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    const byStatus = services.repo.countByStatus();
    const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);
    return c.json({
      documents: total,
      byStatus,
      byType: services.repo.countByType(),
      spend: {
        todayUsd: round(spentToday(services)),
        capUsd: services.config.DAILY_SPEND_CAP_USD,
        allTimeUsd: round(services.repo.spentTotal()),
      },
      provider: { name: services.provider.name, model: services.provider.model },
    });
  });

  return app;
}

function parseQuery(input: Record<string, string>): {
  type: DocumentType;
  format: "csv" | "json";
  lines: "true" | "false";
} {
  const parsed = exportQuery.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      400,
      "invalid_request",
      "type must be invoice, receipt or cv; format csv or json; lines true or false.",
    );
  }
  return parsed.data;
}

function round(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}
