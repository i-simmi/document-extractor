import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { type AnyFields, type DocumentType, extractionSchema } from "@doc-extractor/schemas";
import type { z } from "zod";
import { classifyText } from "../classify.ts";
import { costUsd } from "../pricing.ts";
import {
  ExtractionError,
  type DocumentFile,
  type ExtractionProvider,
  type ExtractionRequest,
  type ExtractionResult,
  type UsageInfo,
} from "../types.ts";
import {
  CLASSIFY_INSTRUCTION,
  SYSTEM_PROMPT,
  classificationSchema,
  documentText,
  extractionInstruction,
} from "./prompt.ts";

/** Long enough for a dense multi-page invoice; documents here are short, so no streaming. */
const MAX_TOKENS = 8000;

/** The subset of a parsed reply this provider reads. The SDK's own type is wider. */
export interface ParsedReply {
  stop_reason: string | null;
  stop_details?: { category?: string | null } | null;
  parsed_output: unknown;
  usage: { input_tokens: number; output_tokens: number };
}

/**
 * The one SDK method the provider uses. Tests pass a fake with this shape; the server passes the
 * real `client.messages`, so the provider never needs the network to be tested.
 */
export interface MessagesApi {
  parse(body: Record<string, unknown>): Promise<ParsedReply>;
}

/** Sends a document to Claude and returns schema-checked fields and evidence. */
export class ClaudeExtractor implements ExtractionProvider {
  readonly name = "claude" as const;

  constructor(
    private readonly api: MessagesApi,
    readonly model: string,
  ) {}

  async extract(request: ExtractionRequest): Promise<ExtractionResult> {
    const usage: UsageInfo = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    const type =
      request.documentType === "auto"
        ? await this.classify(request.file, usage)
        : request.documentType;

    const schema = extractionSchema(type);
    const reply = await this.call(request.file, extractionInstruction(type), schema, usage);
    const parsed = this.readReply(reply, schema);

    return {
      documentType: type,
      fields: parsed.fields as AnyFields,
      evidence: blankEvidenceToNull(parsed.evidence),
      provider: "claude",
      model: this.model,
      usage,
    };
  }

  /** A text can often be classified by its words, which costs nothing; the model is asked only when the words are not enough. */
  private async classify(file: DocumentFile, usage: UsageInfo): Promise<DocumentType> {
    if (file.kind === "text") {
      const local = classifyText(file.text);
      if (local) return local;
    }
    const reply = await this.call(file, CLASSIFY_INSTRUCTION, classificationSchema, usage);
    const answer = this.readReply(reply, classificationSchema).document_type;
    if (answer === "unknown") {
      throw new ExtractionError(
        "unknown_type",
        "Claude could not tell what kind of document this is. Choose the type by hand.",
      );
    }
    return answer;
  }

  private async call<S extends z.ZodType>(
    file: DocumentFile,
    instruction: string,
    schema: S,
    usage: UsageInfo,
  ): Promise<ParsedReply> {
    const body = {
      model: this.model,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      messages: [
        { role: "user", content: [documentBlock(file), { type: "text", text: instruction }] },
      ],
      output_config: { format: zodOutputFormat(schema) },
    };

    let reply: ParsedReply;
    try {
      reply = await this.api.parse(body);
    } catch (error) {
      throw new ExtractionError(
        "provider_error",
        `The Claude request failed: ${messageOf(error)}`,
        true,
      );
    }

    usage.inputTokens += reply.usage.input_tokens;
    usage.outputTokens += reply.usage.output_tokens;
    usage.costUsd += costUsd(this.model, reply.usage.input_tokens, reply.usage.output_tokens);
    return reply;
  }

  /** Checks the stop reason first, so a refusal or a cut-off answer is never read as data. */
  private readReply<S extends z.ZodType>(reply: ParsedReply, schema: S): z.infer<S> {
    if (reply.stop_reason === "refusal") {
      const category = reply.stop_details?.category;
      throw new ExtractionError(
        "refused",
        `Claude declined to process this document${category ? ` (${category})` : ""}.`,
      );
    }
    if (reply.stop_reason === "max_tokens") {
      throw new ExtractionError(
        "truncated",
        "The answer was cut off before it finished. Split the document and try again.",
      );
    }
    const checked = schema.safeParse(reply.parsed_output);
    if (!checked.success) {
      throw new ExtractionError(
        "invalid_output",
        "Claude returned data that does not match the schema.",
        true,
      );
    }
    return checked.data;
  }
}

/** The document as a content block: PDFs and images go as file blocks, text inside tags. */
function documentBlock(file: DocumentFile): Record<string, unknown> {
  switch (file.kind) {
    case "pdf":
      return {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: file.base64 },
      };
    case "image":
      return {
        type: "image",
        source: { type: "base64", media_type: file.mediaType, data: file.base64 },
      };
    case "text":
      return { type: "text", text: documentText(file.text) };
  }
}

/** The model writes "" when a field has no evidence; the rest of the system uses null for that. */
function blankEvidenceToNull(evidence: Record<string, string>): Record<string, string | null> {
  return Object.fromEntries(
    Object.entries(evidence).map(([key, text]) => [key, text.trim() === "" ? null : text]),
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}
