import type { DocumentRecord } from "../db/repository.ts";

/** The document as the API returns it. The original file is served by its own URL, never inline. */
export function toDocumentView(doc: DocumentRecord) {
  return {
    id: doc.id,
    fileName: doc.fileName,
    mediaType: doc.mediaType,
    sizeBytes: doc.sizeBytes,
    status: doc.status,
    requestedType: doc.requestedType,
    documentType: doc.documentType,
    attempts: doc.attempts,
    error: doc.errorCode ? { code: doc.errorCode, message: doc.errorMessage } : null,
    provider: doc.provider,
    model: doc.model,
    fields: doc.fields,
    evidence: doc.evidence,
    warnings: doc.warnings,
    usage: doc.usage,
    fileUrl: `/api/documents/${doc.id}/file`,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    approvedAt: doc.approvedAt,
  };
}

/** The short form used in the list. */
export function toDocumentSummary(doc: DocumentRecord) {
  return {
    id: doc.id,
    fileName: doc.fileName,
    status: doc.status,
    documentType: doc.documentType,
    warningCount: doc.warnings.length,
    createdAt: doc.createdAt,
    approvedAt: doc.approvedAt,
  };
}
