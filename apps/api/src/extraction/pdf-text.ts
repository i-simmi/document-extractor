import { PDFParse } from "pdf-parse";

/** The text layer of a PDF. A scanned PDF has none and returns an empty string. */
export async function readPdfText(base64: string): Promise<string> {
  const parser = new PDFParse({ data: Buffer.from(base64, "base64") });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}
