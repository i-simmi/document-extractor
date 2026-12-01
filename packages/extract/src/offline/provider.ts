import { type AnyFields, documentFieldSchemas, type DocumentType } from "@doc-extractor/schemas";
import { classifyText } from "../classify.ts";
import {
  ExtractionError,
  type DocumentFile,
  type ExtractionProvider,
  type ExtractionRequest,
  type ExtractionResult,
} from "../types.ts";
import { parseCv } from "./cv.ts";
import { parseInvoice } from "./invoice.ts";
import type { ParsedDocument } from "./parsed.ts";
import { parseReceipt } from "./receipt.ts";

export const OFFLINE_MODEL = "offline-rules-1";

export interface OfflineOptions {
  /** Reads the text layer of a base64 PDF. Without it, PDFs are refused. */
  readPdfText?: (base64: string) => Promise<string>;
}

const PARSERS: Record<DocumentType, (text: string) => ParsedDocument<AnyFields>> = {
  invoice: parseInvoice,
  receipt: parseReceipt,
  cv: parseCv,
};

/**
 * Rule-based extraction for text and for PDFs that have a text layer. It is a stand-in for the
 * model: it cannot read images, and it only finds what is printed under a known label.
 */
export class OfflineExtractor implements ExtractionProvider {
  readonly name = "offline" as const;
  readonly model = OFFLINE_MODEL;

  constructor(private readonly options: OfflineOptions = {}) {}

  async extract(request: ExtractionRequest): Promise<ExtractionResult> {
    const text = await this.textOf(request.file);
    const type = request.documentType === "auto" ? classifyText(text) : request.documentType;
    if (!type) {
      throw new ExtractionError(
        "unknown_type",
        "The offline rules could not tell what kind of document this is.",
      );
    }

    const parsed = PARSERS[type](text);
    const checked = documentFieldSchemas[type].safeParse(parsed.fields);
    if (!checked.success) {
      throw new ExtractionError(
        "invalid_output",
        "The offline rules produced a record that does not match the schema.",
      );
    }

    return {
      documentType: type,
      fields: checked.data,
      evidence: parsed.evidence,
      provider: "offline",
      model: OFFLINE_MODEL,
      usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    };
  }

  private async textOf(file: DocumentFile): Promise<string> {
    if (file.kind === "text") return file.text;
    if (file.kind === "pdf" && this.options.readPdfText)
      return this.options.readPdfText(file.base64);
    throw new ExtractionError(
      "unsupported_input",
      file.kind === "image"
        ? "The offline rules cannot read images. Set ANTHROPIC_API_KEY to extract this file."
        : "The offline rules need a PDF with a text layer.",
    );
  }
}
