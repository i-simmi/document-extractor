import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DocumentType } from "@doc-extractor/schemas";

export const SAMPLES_DIR = fileURLToPath(new URL("../../../samples", import.meta.url));

export interface TextSample {
  name: string;
  type: DocumentType;
  text: string;
  expected: Record<string, unknown>;
}

/** Every text sample with its hand-written expected output, in a stable order. */
export function textSamples(): TextSample[] {
  const folders: { dir: string; type: DocumentType }[] = [
    { dir: "invoices", type: "invoice" },
    { dir: "receipts", type: "receipt" },
    { dir: "cvs", type: "cv" },
  ];
  return folders.flatMap(({ dir, type }) =>
    readdirSync(join(SAMPLES_DIR, dir))
      .filter((file) => file.endsWith(".txt"))
      .sort()
      .map((file) => {
        const base = file.replace(/\.txt$/, "");
        const expected = JSON.parse(
          readFileSync(join(SAMPLES_DIR, dir, `${base}.expected.json`), "utf8"),
        ) as {
          type: DocumentType;
          fields: Record<string, unknown>;
        };
        return {
          name: base,
          type,
          text: readFileSync(join(SAMPLES_DIR, dir, file), "utf8"),
          expected: expected.fields,
        };
      }),
  );
}
