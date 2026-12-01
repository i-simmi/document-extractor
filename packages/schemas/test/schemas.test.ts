import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  DOCUMENT_TYPES,
  extractionSchema,
  exportColumns,
  exportRows,
  fieldKeys,
  fieldSpecs,
  fromMinorUnits,
  invoiceFields,
  isIsoCurrency,
  isIsoDate,
  isPlausibleEmail,
  isPlausiblePhone,
  isoDateToDays,
  requiredForExport,
  toMinorUnits,
  type CvFields,
  type InvoiceFields,
} from "../src/index.ts";

describe("money", () => {
  it("converts decimal strings to integer minor units", () => {
    expect(toMinorUnits("1234.50")).toBe(123450);
    expect(toMinorUnits("12")).toBe(1200);
    expect(toMinorUnits("0.07")).toBe(7);
    expect(toMinorUnits("-3.1")).toBe(-310);
  });

  it("rejects anything that is not a plain decimal instead of guessing", () => {
    expect(toMinorUnits("1,234.50")).toBeUndefined();
    expect(toMinorUnits("EUR 12")).toBeUndefined();
    expect(toMinorUnits("12.345")).toBeUndefined();
    expect(toMinorUnits("")).toBeUndefined();
  });

  it("formats minor units back to two places", () => {
    expect(fromMinorUnits(1200)).toBe("12.00");
    expect(fromMinorUnits(-5)).toBe("-0.05");
  });
});

describe("dates", () => {
  it("accepts real calendar dates, leap days included", () => {
    expect(isIsoDate("2026-03-31")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
  });

  it("rejects impossible dates and other formats", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2027-02-29")).toBe(false);
    expect(isIsoDate("31/03/2026")).toBe(false);
    expect(isIsoDate("2026-3-1")).toBe(false);
  });

  it("gives comparable day numbers", () => {
    expect((isoDateToDays("2026-03-02") ?? 0) - (isoDateToDays("2026-03-01") ?? 0)).toBe(1);
    expect(isoDateToDays("nope")).toBeUndefined();
  });
});

describe("currency and shape checks", () => {
  it("accepts supported ISO 4217 codes and rejects others", () => {
    expect(isIsoCurrency("EUR")).toBe(true);
    expect(isIsoCurrency("usd")).toBe(true);
    expect(isIsoCurrency("EURO")).toBe(false);
    expect(isIsoCurrency("XXX")).toBe(false);
  });

  it("checks email and phone shape", () => {
    expect(isPlausibleEmail("ana@example.com")).toBe(true);
    expect(isPlausibleEmail("ana@example")).toBe(false);
    expect(isPlausibleEmail("ana example.com")).toBe(false);
    expect(isPlausiblePhone("+44 20 7946 0958")).toBe(true);
    expect(isPlausiblePhone("555-01")).toBe(false);
    expect(isPlausiblePhone("555-0100")).toBe(true);
    expect(isPlausiblePhone("call me")).toBe(false);
  });
});

describe("document schemas", () => {
  it("accepts a fully null invoice, so 'not found' is a valid answer", () => {
    const empty: InvoiceFields = {
      supplier_name: null,
      supplier_tax_id: null,
      invoice_number: null,
      invoice_date: null,
      due_date: null,
      currency: null,
      line_items: [],
      subtotal: null,
      tax: null,
      total: null,
    };
    expect(invoiceFields.safeParse(empty).success).toBe(true);
  });

  it("rejects a missing key and a number where a decimal string is expected", () => {
    expect(invoiceFields.safeParse({ supplier_name: "Acme" }).success).toBe(false);
    const wrongType = { ...fieldsWithNulls("invoice"), total: 12.5 };
    expect(invoiceFields.safeParse(wrongType).success).toBe(false);
  });

  it("gives every schema key exactly one form spec, and required keys exist in the schema", () => {
    for (const type of DOCUMENT_TYPES) {
      const keys = fieldKeys(type);
      const specKeys = fieldSpecs[type].map((spec) => spec.key);
      expect(specKeys.sort()).toEqual([...keys].sort());
      for (const required of requiredForExport[type]) {
        expect(keys).toContain(required);
      }
    }
  });

  it("produces a JSON schema that closes every object, as structured outputs require", () => {
    const json = z.toJSONSchema(extractionSchema("invoice")) as unknown as Record<string, unknown>;
    const text = JSON.stringify(json);
    expect(text).toContain('"additionalProperties":false');
    expect(text).not.toContain('"minLength"');
    expect(text).not.toContain('"minimum"');
  });

  it("stays under the structured-output limit of 16 union-typed parameters", () => {
    for (const type of DOCUMENT_TYPES) {
      const json = JSON.stringify(z.toJSONSchema(extractionSchema(type)));
      const unions = json.match(/"anyOf"/g)?.length ?? 0;
      expect(unions, type).toBeLessThanOrEqual(16);
    }
  });

  it("requires an evidence entry for every field in the extraction schema", () => {
    for (const type of DOCUMENT_TYPES) {
      const shape = extractionSchema(type).shape.evidence.shape;
      expect(Object.keys(shape).sort()).toEqual([...fieldKeys(type)].sort());
    }
  });
});

describe("export shapes", () => {
  const invoice = {
    ...fieldsWithNulls("invoice"),
    supplier_name: "Acme, Ltd",
    invoice_number: "INV-1",
    total: "12.00",
    line_items: [
      { description: 'Desk "pro"', quantity: "2", unit_price: "4.00", amount: "8.00" },
      { description: "Lamp", quantity: "1", unit_price: "4.00", amount: "4.00" },
    ],
  } as unknown as InvoiceFields;

  it("gives one row per invoice by default and one per line item in line mode", () => {
    expect(exportRows("invoice", invoice, false)).toHaveLength(1);
    expect(exportRows("invoice", invoice, false)[0]?.line_count).toBe("2");
    const lines = exportRows("invoice", invoice, true);
    expect(lines).toHaveLength(2);
    expect(lines[1]?.line_description).toBe("Lamp");
    expect(lines[1]?.supplier_name).toBe("Acme, Ltd");
    expect(exportColumns("invoice", true)).toContain("line_amount");
  });

  it("flattens CV lists into single cells", () => {
    const cv = {
      ...fieldsWithNulls("cv"),
      name: "Sam Rivera",
      skills: ["Excel", "SQL"],
      work_history: [{ company: "Harbor Foods", title: "Clerk", start: "2019", end: "present" }],
      education: [],
    } as unknown as CvFields;
    const [row] = exportRows("cv", cv, false);
    expect(row?.skills).toBe("Excel; SQL");
    expect(row?.work_history).toBe("Clerk at Harbor Foods (2019 to present)");
  });
});

/** A record with every top-level field set to null, typed loosely for test fixtures. */
function fieldsWithNulls(type: (typeof DOCUMENT_TYPES)[number]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of fieldKeys(type)) {
    out[key] = ["line_items", "items", "skills", "work_history", "education"].includes(key)
      ? []
      : null;
  }
  return out;
}
