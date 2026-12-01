import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DocumentFile } from "@doc-extractor/extract";
import type { DocumentType } from "@doc-extractor/schemas";

export const SAMPLES_DIR = fileURLToPath(new URL("../../../samples", import.meta.url));

export interface SampleCase {
  name: string;
  type: DocumentType;
  kind: "text" | "pdf" | "image";
  file: string;
  expected: Record<string, unknown>;
}

const FOLDERS: { dir: string; type: DocumentType }[] = [
  { dir: "invoices", type: "invoice" },
  { dir: "receipts", type: "receipt" },
  { dir: "cvs", type: "cv" },
];

/** Every sample that has an expected-output file beside it. */
export function sampleCases(): SampleCase[] {
  return FOLDERS.flatMap(({ dir, type }) =>
    readdirSync(join(SAMPLES_DIR, dir))
      .filter((file) => file.endsWith(".expected.json"))
      .sort()
      .map((expectedFile) => {
        const base = expectedFile.replace(/\.expected\.json$/, "");
        const file = findSampleFile(dir, base);
        const expected = JSON.parse(readFileSync(join(SAMPLES_DIR, dir, expectedFile), "utf8")) as {
          fields: Record<string, unknown>;
        };
        return {
          name: base,
          type,
          kind: kindOf(file),
          file: join(dir, file),
          expected: expected.fields,
        };
      }),
  );
}

/** Loads a sample as the extractors take it. */
export function loadFile(sample: SampleCase): DocumentFile {
  const path = join(SAMPLES_DIR, sample.file);
  const bytes = readFileSync(path);
  if (sample.kind === "text") return { kind: "text", text: bytes.toString("utf8") };
  if (sample.kind === "pdf") return { kind: "pdf", base64: bytes.toString("base64") };
  return { kind: "image", mediaType: "image/png", base64: bytes.toString("base64") };
}

/** The original value of a field is correct when the normalised actual matches it. Text ignores case and spacing. */
export function fieldMatches(expected: unknown, actual: unknown): boolean {
  return normalise(expected) === normalise(actual);
}

function normalise(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, inner: unknown) =>
    typeof inner === "string" ? inner.trim().toLowerCase().replace(/\s+/g, " ") : inner,
  );
}

function findSampleFile(dir: string, base: string): string {
  for (const extension of [".txt", ".pdf", ".png"]) {
    if (existsSync(join(SAMPLES_DIR, dir, `${base}${extension}`))) return `${base}${extension}`;
  }
  throw new Error(`no sample file for ${dir}/${base}`);
}

function kindOf(file: string): SampleCase["kind"] {
  if (file.endsWith(".txt")) return "text";
  if (file.endsWith(".pdf")) return "pdf";
  return "image";
}

/** Counts the fields of one sample that match the expected value. */
export function scoreCase(sample: SampleCase, actual: Record<string, unknown>) {
  const results = Object.entries(sample.expected).map(([key, expected]) => ({
    key,
    correct: fieldMatches(expected, actual[key]),
  }));
  return {
    results,
    correct: results.filter((result) => result.correct).length,
    total: results.length,
  };
}
