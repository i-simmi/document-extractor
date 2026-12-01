import { validateRecord, duplicateWarnings, type Warning } from "@doc-extractor/extract";
import {
  type AnyFields,
  DOCUMENT_TYPES,
  type DocumentType,
  documentFieldSchemas,
  fieldKeys,
} from "@doc-extractor/schemas";
import { Hono } from "hono";
import { z } from "zod";
import type { DocumentRecord, DocumentStatus, RequestedType } from "../db/repository.ts";
import { AppError } from "../errors.ts";
import { intakeFiles } from "../uploads/intake.ts";
import { assertSpendAvailable, rateLimit } from "./guards.ts";
import { toDocumentSummary, toDocumentView } from "./views.ts";
import type { AppEnv, Services } from "./types.ts";

const EDITABLE: DocumentStatus[] = ["needs_review", "ready", "approved"];

/** Routes under /api/documents: upload, list, read, correct, approve, retry, the file and the audit trail. */
export function documentRoutes(services: Services): Hono<AppEnv> {
  const { repo, queue, now } = services;
  const app = new Hono<AppEnv>();
  const limited = rateLimit(services);

  app.post("/", limited, async (c) => {
    assertSpendAvailable(services);
    const form = await c.req.formData();
    const uploaded = form.getAll("file").filter((value): value is File => value instanceof File);
    if (uploaded.length === 0)
      throw new AppError(400, "no_files", 'Send one or more files in the "file" field.');
    if (uploaded.length > services.config.MAX_FILES_PER_UPLOAD) {
      throw new AppError(
        413,
        "too_many_files",
        `Send at most ${services.config.MAX_FILES_PER_UPLOAD} files at once.`,
      );
    }
    const requested = parseRequestedType(form.get("type"));
    const results = await intakeFiles(services, uploaded, requested);
    return c.json({ results }, 202);
  });

  app.get("/", (c) => {
    const query = parseBody(listQuery, c.req.query());
    const records = repo.list(query);
    return c.json({
      items: records.map(toDocumentSummary),
      limit: query.limit,
      offset: query.offset,
    });
  });

  app.get("/:id", (c) => {
    return c.json(toDocumentView(findOr404(services, c.req.param("id"))));
  });

  app.get("/:id/file", async (c) => {
    const doc = findOr404(services, c.req.param("id"));
    const bytes = await services.files.read(doc.storageKey);
    c.header("content-type", doc.mediaType);
    c.header("content-disposition", `inline; filename="${doc.id}"`);
    return c.body(new Uint8Array(bytes));
  });

  app.get("/:id/audit", (c) => {
    const doc = findOr404(services, c.req.param("id"));
    return c.json({ items: repo.auditFor(doc.id) });
  });

  app.patch("/:id", async (c) => {
    const doc = findOr404(services, c.req.param("id"));
    if (!doc.documentType || !doc.fields || !EDITABLE.includes(doc.status)) {
      throw new AppError(409, "not_editable", "This document is not ready for review yet.");
    }
    const body = parseBody(correctionBody, await readJson(c.req.raw));
    const updated = applyCorrections(services, doc, body.fields);
    return c.json(toDocumentView(updated));
  });

  app.post("/:id/approve", async (c) => {
    const doc = findOr404(services, c.req.param("id"));
    const body = parseBody(approveBody, await readOptionalJson(c.req.raw));
    if (doc.status === "approved")
      throw new AppError(409, "already_approved", "This document is already approved.");
    if (!doc.documentType || (doc.status !== "needs_review" && doc.status !== "ready")) {
      throw new AppError(409, "not_reviewable", "Only extracted documents can be approved.");
    }
    if (doc.warnings.some((warning) => warning.code === "required_missing")) {
      throw new AppError(
        409,
        "missing_required",
        "A field needed for export is still empty. Fill it in before approving.",
      );
    }
    if (doc.warnings.length > 0 && !body.acknowledgeWarnings) {
      throw new AppError(
        409,
        "warnings_open",
        "Resolve the warnings, or send acknowledgeWarnings: true to approve anyway.",
      );
    }

    const timestamp = now().toISOString();
    repo.approve(doc.id, timestamp);
    repo.addAudit([
      {
        documentId: doc.id,
        at: timestamp,
        actor: "reviewer",
        action: "approved",
        field: null,
        before: { status: doc.status },
        after: {
          status: "approved",
          acknowledgedWarnings: doc.warnings.map((warning) => warning.code),
        },
      },
    ]);
    return c.json(toDocumentView(findOr404(services, doc.id)));
  });

  app.post("/:id/retry", limited, (c) => {
    const doc = findOr404(services, c.req.param("id"));
    if (doc.status !== "failed")
      throw new AppError(409, "not_failed", "Only failed documents can be retried.");
    assertSpendAvailable(services);
    const timestamp = now().toISOString();
    repo.resetForRetry(doc.id, timestamp);
    repo.addAudit([
      {
        documentId: doc.id,
        at: timestamp,
        actor: "reviewer",
        action: "retried",
        field: null,
        before: { status: "failed" },
        after: { status: "queued" },
      },
    ]);
    queue.enqueue(doc.id);
    return c.json(toDocumentView(findOr404(services, doc.id)), 202);
  });

  return app;
}

/** Applies reviewer changes, re-runs every check, and records one audit row per changed field. */
function applyCorrections(
  services: Services,
  doc: DocumentRecord,
  changes: Partial<AnyFields>,
): DocumentRecord {
  const type = doc.documentType;
  if (!type || !doc.fields)
    throw new AppError(409, "not_editable", "This document has no extracted fields to correct.");

  const unknownKeys = Object.keys(changes).filter((key) => !fieldKeys(type).includes(key));
  if (unknownKeys.length > 0)
    throw new AppError(400, "invalid_fields", `Unknown fields: ${unknownKeys.join(", ")}.`);

  const current = doc.fields as unknown as Record<string, unknown>;
  const changed = Object.entries(changes).filter(
    ([key, value]) => JSON.stringify(current[key]) !== JSON.stringify(value),
  );
  if (changed.length === 0) return doc;

  const merged = { ...doc.fields, ...changes };
  const checked = documentFieldSchemas[type].safeParse(merged);
  if (!checked.success) {
    throw new AppError(
      400,
      "invalid_fields",
      checked.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
    );
  }

  const fields = checked.data as AnyFields;
  const warnings = recheck(services, type, fields, doc.id);
  const status: DocumentStatus = warnings.length === 0 ? "ready" : "needs_review";
  const timestamp = services.now().toISOString();
  const wasApproved = doc.status === "approved";

  services.repo.saveCorrections(doc.id, fields, warnings, status, timestamp);
  services.repo.addAudit([
    ...changed.map(([key, value]) => ({
      documentId: doc.id,
      at: timestamp,
      actor: "reviewer",
      action: "corrected",
      field: key,
      before: current[key] ?? null,
      after: value ?? null,
    })),
    ...(wasApproved
      ? [
          {
            documentId: doc.id,
            at: timestamp,
            actor: "system",
            action: "approval_cleared",
            field: null,
            before: { status: "approved" },
            after: { status },
          },
        ]
      : []),
  ]);
  return services.repo.get(doc.id) ?? doc;
}

/** The validation rules and the duplicate check, run on a record as it now stands. */
function recheck(services: Services, type: DocumentType, fields: AnyFields, id: string): Warning[] {
  const others = services.repo
    .extractedOfType(type)
    .filter((other) => other.id !== id)
    .flatMap((other) => (other.fields ? [{ id: other.id, fields: other.fields }] : []));
  return [...validateRecord(type, fields).warnings, ...duplicateWarnings(type, fields, others)];
}

function findOr404(services: Services, id: string): DocumentRecord {
  const doc = services.repo.get(id);
  if (!doc) throw new AppError(404, "not_found", "No document has that id.");
  return doc;
}

function parseRequestedType(value: unknown): RequestedType {
  if (value === null || value === undefined) return "auto";
  const parsed = z.enum(["auto", ...DOCUMENT_TYPES]).safeParse(value);
  if (!parsed.success)
    throw new AppError(400, "invalid_type", 'type must be "auto", "invoice", "receipt" or "cv".');
  return parsed.data;
}

const listQuery = z.object({
  status: z
    .enum(["queued", "extracting", "needs_review", "ready", "approved", "failed"])
    .optional(),
  type: z.enum(DOCUMENT_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const correctionBody = z.object({
  fields: z.record(z.string(), z.unknown()),
});

const approveBody = z.object({
  acknowledgeWarnings: z.boolean().default(false),
});

/** Turns a schema failure into a 400 listing the fields that were wrong. */
function parseBody<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const message = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
    .join("; ");
  throw new AppError(400, "invalid_request", message);
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  return parseJsonText(text);
}

async function readOptionalJson(request: Request): Promise<unknown> {
  const text = await request.text();
  return text.trim() === "" ? {} : parseJsonText(text);
}

function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError(400, "invalid_json", "The request body is not valid JSON.");
  }
}
