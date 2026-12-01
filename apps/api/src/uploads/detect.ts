import type { DocumentRecord } from "../db/repository.ts";

export interface DetectedFile {
  kind: DocumentRecord["kind"];
  mediaType: string;
  extension: string;
}

const PDF_MAGIC = Buffer.from("%PDF-", "ascii");
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

/**
 * Decides the file type from its bytes, not its name: a PDF renamed to .txt is still a PDF.
 * Text is the only type that has no signature, so it is accepted only with a .txt name and
 * bytes that decode as UTF-8 with no NUL bytes.
 */
export function detectFile(bytes: Buffer, fileName: string): DetectedFile | undefined {
  if (bytes.subarray(0, 5).equals(PDF_MAGIC))
    return { kind: "pdf", mediaType: "application/pdf", extension: "pdf" };
  if (bytes.subarray(0, 8).equals(PNG_MAGIC))
    return { kind: "png", mediaType: "image/png", extension: "png" };
  if (bytes.subarray(0, 3).equals(JPEG_MAGIC))
    return { kind: "jpeg", mediaType: "image/jpeg", extension: "jpg" };
  if (fileName.toLowerCase().endsWith(".txt") && isPlainText(bytes)) {
    return { kind: "text", mediaType: "text/plain; charset=utf-8", extension: "txt" };
  }
  return undefined;
}

function isPlainText(bytes: Buffer): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}
