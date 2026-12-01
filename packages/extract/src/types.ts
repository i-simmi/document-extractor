// Providers return the same ExtractionResult, so validation runs identically whichever one produced it.
import type { AnyFields, DocumentType } from "@doc-extractor/schemas";

export type DocumentFile =
  | { kind: "text"; text: string }
  | { kind: "pdf"; base64: string }
  | { kind: "image"; mediaType: "image/png" | "image/jpeg"; base64: string };

export interface ExtractionRequest {
  file: DocumentFile;
  documentType: DocumentType | "auto";
}

export interface UsageInfo {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface ExtractionResult {
  documentType: DocumentType;
  fields: AnyFields;
  evidence: Record<string, string | null>;
  provider: "claude" | "offline";
  model: string;
  usage: UsageInfo;
}

export interface ExtractionProvider {
  readonly name: "claude" | "offline";
  readonly model: string;
  extract(request: ExtractionRequest): Promise<ExtractionResult>;
}

export type ExtractionErrorCode =
  | "unsupported_input"
  | "unknown_type"
  | "refused"
  | "truncated"
  | "invalid_output"
  | "provider_error";

// retryable tells the queue whether trying again can help.
export class ExtractionError extends Error {
  readonly code: ExtractionErrorCode;
  readonly retryable: boolean;

  constructor(code: ExtractionErrorCode, message: string, retryable = false) {
    super(message);
    this.name = "ExtractionError";
    this.code = code;
    this.retryable = retryable;
  }
}
