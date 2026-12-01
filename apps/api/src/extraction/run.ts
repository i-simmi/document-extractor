import {
  ExtractionError,
  duplicateWarnings,
  validateRecord,
  type DocumentFile,
  type ExtractionProvider,
  type Warning,
} from "@doc-extractor/extract";
import type { Logger } from "pino";
import type { DocumentRepository, DocumentRecord, DocumentStatus } from "../db/repository.ts";
import type { FileStore } from "../storage/file-store.ts";
import type { RetryRequest } from "../jobs/queue.ts";

export interface ExtractionContext {
  repo: DocumentRepository;
  files: FileStore;
  provider: ExtractionProvider;
  logger: Logger;
  maxAttempts: number;
  retryBaseDelayMs: number;
  spendCapUsd: number;
  now: () => Date;
}

/** The one job the queue runs: extract a document, check it, and store the result or the failure. */
export function createExtractionJob(
  ctx: ExtractionContext,
): (id: string) => Promise<RetryRequest | undefined> {
  return async (id) => {
    const doc = ctx.repo.get(id);
    if (!doc) return undefined;
    const log = ctx.logger.child({ documentId: id });

    ctx.repo.startAttempt(id, ctx.now().toISOString());
    const attempt = doc.attempts + 1;

    if (ctx.provider.name === "claude" && spendToday(ctx) >= ctx.spendCapUsd) {
      failJob(
        ctx,
        id,
        "spend_cap_reached",
        "The daily spend cap has been reached. Retry tomorrow or raise DAILY_SPEND_CAP_USD.",
      );
      return undefined;
    }

    try {
      const file = await toDocumentFile(ctx, doc);
      const result = await ctx.provider.extract({
        file,
        documentType: doc.requestedType,
      });
      if (result.provider === "claude") {
        ctx.repo.recordSpend(id, result.model, result.usage.costUsd, ctx.now().toISOString());
      }

      const others = ctx.repo
        .extractedOfType(result.documentType)
        .filter((other) => other.id !== id);
      const warnings: Warning[] = [
        ...validateRecord(result.documentType, result.fields).warnings,
        ...duplicateWarnings(
          result.documentType,
          result.fields,
          others.flatMap((other) => (other.fields ? [{ id: other.id, fields: other.fields }] : [])),
        ),
      ];
      const status: DocumentStatus = warnings.length === 0 ? "ready" : "needs_review";

      ctx.repo.complete(
        id,
        {
          documentType: result.documentType,
          fields: result.fields,
          evidence: result.evidence,
          warnings,
          status,
          provider: result.provider,
          model: result.model,
          usage: result.usage,
        },
        ctx.now().toISOString(),
      );
      ctx.repo.addAudit([
        {
          documentId: id,
          at: ctx.now().toISOString(),
          actor: "system",
          action: "extracted",
          field: null,
          before: null,
          after: { status, warnings: warnings.length, provider: result.provider },
        },
      ]);
      log.info({ status, provider: result.provider, attempt }, "extraction finished");
      return undefined;
    } catch (error) {
      if (!(error instanceof ExtractionError)) throw error;
      const retry = error.retryable && attempt < ctx.maxAttempts;
      if (retry) {
        ctx.repo.requeue(id, error.code, error.message, ctx.now().toISOString());
        const delayMs = ctx.retryBaseDelayMs * 2 ** (attempt - 1);
        log.warn({ code: error.code, attempt, delayMs }, "extraction failed, retrying");
        return { delayMs };
      }
      failJob(ctx, id, error.code, error.message);
      return undefined;
    }
  };
}

/** Load the stored bytes in the form the provider takes. A text file is read as text, not bytes. */
async function toDocumentFile(ctx: ExtractionContext, doc: DocumentRecord): Promise<DocumentFile> {
  const bytes = await ctx.files.read(doc.storageKey);
  switch (doc.kind) {
    case "text":
      return { kind: "text", text: bytes.toString("utf8") };
    case "pdf":
      return { kind: "pdf", base64: bytes.toString("base64") };
    case "png":
      return { kind: "image", mediaType: "image/png", base64: bytes.toString("base64") };
    case "jpeg":
      return { kind: "image", mediaType: "image/jpeg", base64: bytes.toString("base64") };
  }
}

function failJob(ctx: ExtractionContext, id: string, code: string, message: string): void {
  ctx.repo.fail(id, code, message, ctx.now().toISOString());
  ctx.repo.addAudit([
    {
      documentId: id,
      at: ctx.now().toISOString(),
      actor: "system",
      action: "failed",
      field: null,
      before: null,
      after: { code, message },
    },
  ]);
  ctx.logger.warn({ documentId: id, code }, "extraction failed");
}

function spendToday(ctx: ExtractionContext): number {
  return ctx.repo.spentOnDayUtc(ctx.now());
}
