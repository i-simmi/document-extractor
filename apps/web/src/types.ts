export type DocumentStatus =
  "queued" | "extracting" | "needs_review" | "ready" | "approved" | "failed";
export type DocumentType = "invoice" | "receipt" | "cv";

export interface Warning {
  field: string;
  code: string;
  message: string;
}

export interface DocumentView {
  id: string;
  fileName: string;
  mediaType: string;
  status: DocumentStatus;
  documentType: DocumentType | null;
  error: { code: string; message: string | null } | null;
  fields: Record<string, unknown> | null;
  evidence: Record<string, string | null> | null;
  warnings: Warning[];
  fileUrl: string;
  updatedAt: string;
  approvedAt: string | null;
}

export interface DocumentSummary {
  id: string;
  fileName: string;
  status: DocumentStatus;
  documentType: DocumentType | null;
  warningCount: number;
  createdAt: string;
  approvedAt: string | null;
}

export interface UploadResult {
  fileName: string;
  status: "queued" | "duplicate" | "rejected";
  id?: string;
  message?: string;
}

export interface AuditRow {
  id: number;
  at: string;
  actor: string;
  action: string;
  field: string | null;
  before: unknown;
  after: unknown;
}
