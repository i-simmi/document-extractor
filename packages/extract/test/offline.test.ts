import { fieldOf } from "./field.ts";
import { describe, expect, it } from "vitest";
import { OfflineExtractor } from "../src/offline/provider.ts";
import { ExtractionError } from "../src/types.ts";
import { textSamples } from "./samples.ts";

const offline = new OfflineExtractor();

/** A field counts as correct when the normalised value equals the expected one (text is case-insensitive). */
function normalise(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    typeof inner === "string" ? inner.trim().toLowerCase().replace(/\s+/g, " ") : inner,
  );
}

describe("offline extractor against the text samples", () => {
  const samples = textSamples();

  it.each(samples.map((sample) => [sample.name, sample] as const))(
    "extracts %s with its expected fields",
    async (_name, sample) => {
      const result = await offline.extract({
        file: { kind: "text", text: sample.text },
        documentType: sample.type,
      });
      const mismatches = Object.entries(sample.expected).filter(
        ([key, expected]) =>
          normalise((result.fields as Record<string, unknown>)[key]) !== normalise(expected),
      );
      expect(mismatches.map(([key]) => key)).toEqual([]);
    },
  );

  it("reaches the field accuracy floor across all text samples", async () => {
    let correct = 0;
    let total = 0;
    for (const sample of samples) {
      const result = await offline.extract({
        file: { kind: "text", text: sample.text },
        documentType: "auto",
      });
      for (const [key, expected] of Object.entries(sample.expected)) {
        total += 1;
        if (normalise((result.fields as Record<string, unknown>)[key]) === normalise(expected))
          correct += 1;
      }
    }
    // Measured on these samples only, which the rules were written against; see the README.
    expect(correct / total).toBeGreaterThanOrEqual(0.95);
  });

  it("refuses images, because the rules cannot read them", async () => {
    const attempt = offline.extract({
      file: { kind: "image", mediaType: "image/png", base64: "" },
      documentType: "receipt",
    });
    await expect(attempt).rejects.toMatchObject({ code: "unsupported_input" });
  });

  it("reads a PDF only through the text reader it was given", async () => {
    const noReader = offline.extract({
      file: { kind: "pdf", base64: "" },
      documentType: "invoice",
    });
    await expect(noReader).rejects.toBeInstanceOf(ExtractionError);

    const withReader = new OfflineExtractor({
      readPdfText: async () => "Invoice number: PDF-1\nTotal due: 5.00",
    });
    const result = await withReader.extract({
      file: { kind: "pdf", base64: "" },
      documentType: "invoice",
    });
    expect(fieldOf(result.fields, "invoice_number") ?? null).toBe("PDF-1");
  });
});
