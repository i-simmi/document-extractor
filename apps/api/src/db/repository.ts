import type { DatabaseSync } from "node:sqlite";
import type { AnyFields, DocumentType } from "@doc-extractor/schemas";
import type { UsageInfo, Warning } from "@doc-extractor/extract";

export type DocumentStatus =
  "queued" | "extracting" | "needs_review" | "ready" | "approved" | "failed";
export type RequestedType = DocumentType | "auto";

/** A document row with its JSON columns parsed. */
export interface DocumentRecord {
  id: string;
  fileName: string;
  mediaType: string;
  kind: "pdf" | "png" | "jpeg" | "text";
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  requestedType: RequestedType;
  documentType: DocumentType | null;
  status: DocumentStatus;
  attempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  provider: string | null;
  model: string | null;
  fields: AnyFields | null;
  evidence: Record<string, string | null> | null;
  warnings: Warning[];
  usage: UsageInfo;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
}

export interface NewDocument {
  id: string;
  fileName: string;
  mediaType: string;
  kind: DocumentRecord["kind"];
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  requestedType: RequestedType;
  now: string;
}

export interface AuditEntry {
  documentId: string;
  at: string;
  actor: string;
  action: string;
  field: string | null;
  before: unknown;
  after: unknown;
}

export interface AuditRow extends Omit<AuditEntry, "before" | "after"> {
  id: number;
  before: unknown;
  after: unknown;
}

export interface Completion {
  documentType: DocumentType;
  fields: AnyFields;
  evidence: Record<string, string | null>;
  warnings: Warning[];
  status: DocumentStatus;
  provider: string;
  model: string;
  usage: UsageInfo;
}

interface Row {
  [column: string]: string | number | null;
}

/** All SQL for documents, the audit trail and spend. Routes and the pipeline never write SQL. */
export class DocumentRepository {
  constructor(private readonly db: DatabaseSync) {}

  insert(doc: NewDocument): void {
    this.db
      .prepare(
        `INSERT INTO documents (id, file_name, media_type, kind, size_bytes, sha256, storage_key,
          requested_type, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
      )
      .run(
        doc.id,
        doc.fileName,
        doc.mediaType,
        doc.kind,
        doc.sizeBytes,
        doc.sha256,
        doc.storageKey,
        doc.requestedType,
        doc.now,
        doc.now,
      );
  }

  get(id: string): DocumentRecord | undefined {
    const row = this.db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as Row | undefined;
    return row ? toRecord(row) : undefined;
  }

  findBySha256(sha256: string): DocumentRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM documents WHERE sha256 = ? ORDER BY created_at LIMIT 1")
      .get(sha256) as Row | undefined;
    return row ? toRecord(row) : undefined;
  }

  list(filter: {
    status?: DocumentStatus;
    documentType?: DocumentType;
    limit: number;
    offset: number;
  }): DocumentRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (filter.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.documentType) {
      clauses.push("document_type = ?");
      params.push(filter.documentType);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`SELECT * FROM documents ${where} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
      .all(...params, filter.limit, filter.offset) as Row[];
    return rows.map(toRecord);
  }

  /** Records of one type that already have fields, for the duplicate check. */
  extractedOfType(type: DocumentType): DocumentRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM documents WHERE document_type = ? AND fields_json IS NOT NULL")
      .all(type) as Row[];
    return rows.map(toRecord);
  }

  approvedOfType(type: DocumentType): DocumentRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM documents WHERE status = 'approved' AND document_type = ? ORDER BY approved_at, id",
      )
      .all(type) as Row[];
    return rows.map(toRecord);
  }

  countByStatus(): Record<string, number> {
    const rows = this.db
      .prepare("SELECT status, COUNT(*) AS n FROM documents GROUP BY status")
      .all() as Row[];
    return Object.fromEntries(rows.map((row) => [String(row.status), Number(row.n)]));
  }

  countByType(): Record<string, number> {
    const rows = this.db
      .prepare(
        "SELECT COALESCE(document_type, 'unknown') AS t, COUNT(*) AS n FROM documents GROUP BY t",
      )
      .all() as Row[];
    return Object.fromEntries(rows.map((row) => [String(row.t), Number(row.n)]));
  }

  /** Marks a document as being extracted and counts the attempt. */
  startAttempt(id: string, now: string): void {
    this.db
      .prepare(
        "UPDATE documents SET status = 'extracting', attempts = attempts + 1, error_code = NULL, error_message = NULL, updated_at = ? WHERE id = ?",
      )
      .run(now, id);
  }

  /** Returns a failed attempt to the queue, keeping the error so the reviewer can see why. */
  requeue(id: string, code: string, message: string, now: string): void {
    this.db
      .prepare(
        "UPDATE documents SET status = 'queued', error_code = ?, error_message = ?, updated_at = ? WHERE id = ?",
      )
      .run(code, message, now, id);
  }

  fail(id: string, code: string, message: string, now: string): void {
    this.db
      .prepare(
        "UPDATE documents SET status = 'failed', error_code = ?, error_message = ?, updated_at = ? WHERE id = ?",
      )
      .run(code, message, now, id);
  }

  complete(id: string, done: Completion, now: string): void {
    this.db
      .prepare(
        `UPDATE documents SET status = ?, document_type = ?, provider = ?, model = ?, fields_json = ?,
          evidence_json = ?, warnings_json = ?, input_tokens = ?, output_tokens = ?, cost_usd = ?,
          error_code = NULL, error_message = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        done.status,
        done.documentType,
        done.provider,
        done.model,
        JSON.stringify(done.fields),
        JSON.stringify(done.evidence),
        JSON.stringify(done.warnings),
        done.usage.inputTokens,
        done.usage.outputTokens,
        done.usage.costUsd,
        now,
        id,
      );
  }

  /** Saves reviewer corrections and the re-run checks. Clears approval because the record changed. */
  saveCorrections(
    id: string,
    fields: AnyFields,
    warnings: Warning[],
    status: DocumentStatus,
    now: string,
  ): void {
    this.db
      .prepare(
        "UPDATE documents SET fields_json = ?, warnings_json = ?, status = ?, approved_at = NULL, updated_at = ? WHERE id = ?",
      )
      .run(JSON.stringify(fields), JSON.stringify(warnings), status, now, id);
  }

  approve(id: string, now: string): void {
    this.db
      .prepare(
        "UPDATE documents SET status = 'approved', approved_at = ?, updated_at = ? WHERE id = ?",
      )
      .run(now, now, id);
  }

  /** Puts a failed document back on the queue with a clean attempt count. */
  resetForRetry(id: string, now: string): void {
    this.db
      .prepare(
        "UPDATE documents SET status = 'queued', attempts = 0, error_code = NULL, error_message = NULL, updated_at = ? WHERE id = ?",
      )
      .run(now, id);
  }

  /** After a restart nothing is running, so anything left mid-flight goes back to the queue. */
  requeueInterrupted(now: string): string[] {
    const rows = this.db
      .prepare(
        "SELECT id FROM documents WHERE status IN ('queued', 'extracting') ORDER BY created_at",
      )
      .all() as Row[];
    this.db
      .prepare("UPDATE documents SET status = 'queued', updated_at = ? WHERE status = 'extracting'")
      .run(now);
    return rows.map((row) => String(row.id));
  }

  addAudit(entries: AuditEntry[]): void {
    const statement = this.db.prepare(
      "INSERT INTO audit (document_id, at, actor, action, field, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    this.db.exec("BEGIN");
    try {
      for (const entry of entries) {
        statement.run(
          entry.documentId,
          entry.at,
          entry.actor,
          entry.action,
          entry.field,
          entry.before === undefined ? null : JSON.stringify(entry.before),
          entry.after === undefined ? null : JSON.stringify(entry.after),
        );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  auditFor(id: string): AuditRow[] {
    const rows = this.db
      .prepare("SELECT * FROM audit WHERE document_id = ? ORDER BY id")
      .all(id) as Row[];
    return rows.map((row) => ({
      id: Number(row.id),
      documentId: String(row.document_id),
      at: String(row.at),
      actor: String(row.actor),
      action: String(row.action),
      field: row.field === null ? null : String(row.field),
      before: parseJson(row.before_json),
      after: parseJson(row.after_json),
    }));
  }

  recordSpend(documentId: string, model: string, costUsd: number, now: string): void {
    this.db
      .prepare("INSERT INTO spend (at, document_id, model, cost_usd) VALUES (?, ?, ?, ?)")
      .run(now, documentId, model, costUsd);
  }

  /** Spend from midnight UTC of the given day onwards. */
  spentOnDayUtc(day: Date): number {
    const start = new Date(day);
    start.setUTCHours(0, 0, 0, 0);
    const row = this.db
      .prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM spend WHERE at >= ?")
      .get(start.toISOString()) as Row;
    return Number(row.total);
  }

  spentTotal(): number {
    const row = this.db
      .prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM spend")
      .get() as Row;
    return Number(row.total);
  }
}

function parseJson(value: string | number | null | undefined): unknown {
  return typeof value === "string" ? (JSON.parse(value) as unknown) : null;
}

function toRecord(row: Row): DocumentRecord {
  return {
    id: String(row.id),
    fileName: String(row.file_name),
    mediaType: String(row.media_type),
    kind: row.kind as DocumentRecord["kind"],
    sizeBytes: Number(row.size_bytes),
    sha256: String(row.sha256),
    storageKey: String(row.storage_key),
    requestedType: row.requested_type as RequestedType,
    documentType: (row.document_type ?? null) as DocumentType | null,
    status: row.status as DocumentStatus,
    attempts: Number(row.attempts),
    errorCode: (row.error_code ?? null) as string | null,
    errorMessage: (row.error_message ?? null) as string | null,
    provider: (row.provider ?? null) as string | null,
    model: (row.model ?? null) as string | null,
    fields: parseJson(row.fields_json) as AnyFields | null,
    evidence: parseJson(row.evidence_json) as Record<string, string | null> | null,
    warnings: (parseJson(row.warnings_json) as Warning[] | null) ?? [],
    usage: {
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
      costUsd: Number(row.cost_usd),
    },
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    approvedAt: (row.approved_at ?? null) as string | null,
  };
}
