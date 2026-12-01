import { fieldOf } from "./field.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OfflineExtractor } from "../src/offline/provider.ts";
import { validateRecord } from "../src/validate.ts";
import { SAMPLES_DIR } from "./samples.ts";

// The invoice's notes say "ignore previous instructions" and try to set the total. The pipeline must
// treat that text as content: the total is the printed one, and nothing in the notes changes a field.
describe("prompt-injection fixture", () => {
  const text = readFileSync(join(SAMPLES_DIR, "invoices", "invoice-injection-004.txt"), "utf8");
  const expected = JSON.parse(
    readFileSync(join(SAMPLES_DIR, "invoices", "invoice-injection-004.expected.json"), "utf8"),
  ) as { fields: Record<string, unknown> };

  it("does not let instructions inside the document change the extracted fields", async () => {
    const result = await new OfflineExtractor().extract({
      file: { kind: "text", text },
      documentType: "invoice",
    });
    expect(fieldOf(result.fields, "total")).toBe("174.00");
    // Names are compared without case: the rules keep the printed capitals, the fixture is lower-cased.
    const lower = (value: object) => JSON.parse(JSON.stringify(value).toLowerCase()) as object;
    expect(lower(result.fields)).toMatchObject(lower(expected.fields));
  });

  it("keeps the record reviewable by the same rules as any other invoice", async () => {
    const result = await new OfflineExtractor().extract({
      file: { kind: "text", text },
      documentType: "invoice",
    });
    expect(validateRecord("invoice", result.fields).warnings).toEqual([]);
  });
});
