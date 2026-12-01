import { describe, expect, it } from "vitest";
import type { AnyFields, CvFields, InvoiceFields, ReceiptFields } from "@doc-extractor/schemas";
import { validateRecord, type WarningCode } from "../src/validate.ts";
import { duplicateWarnings, identityKey, normalizeIdentity } from "../src/duplicates.ts";

const NOW = new Date("2026-12-01T00:00:00Z");

/** A clean invoice whose arithmetic is right: 45.00 + 76.00 + 9.90 = 130.90, plus 20% = 157.08. */
function cleanInvoice(overrides: Partial<InvoiceFields> = {}): InvoiceFields {
  return {
    supplier_name: "Harbor Lane Supplies Ltd",
    supplier_tax_id: "GB 123 4567 89",
    invoice_number: "HLS-2026-0412",
    invoice_date: "2026-03-12",
    due_date: "2026-04-11",
    currency: "EUR",
    line_items: [
      { description: "Printer paper A4", quantity: "10", unit_price: "4.50", amount: "45.00" },
      { description: "Toner cartridge", quantity: "2", unit_price: "38.00", amount: "76.00" },
      { description: "Delivery", quantity: "1", unit_price: "9.90", amount: "9.90" },
    ],
    subtotal: "130.90",
    tax: "26.18",
    total: "157.08",
    ...overrides,
  };
}

/** The codes raised for a record, in order, so assertions read clearly. */
function codesOf(fields: AnyFields, type: "invoice" | "receipt" | "cv"): WarningCode[] {
  return validateRecord(type, fields, { now: NOW }).warnings.map((warning) => warning.code);
}

describe("validateRecord: invoices", () => {
  it("marks a correct, complete invoice ready", () => {
    const result = validateRecord("invoice", cleanInvoice(), { now: NOW });
    expect(result.warnings).toEqual([]);
    expect(result.status).toBe("ready");
  });

  it("flags line items that do not add up to the subtotal", () => {
    const invoice = cleanInvoice({
      line_items: [
        { description: "Pallet hire", quantity: "3", unit_price: "25.00", amount: "75.00" },
        { description: "Forklift day rate", quantity: "1", unit_price: "180.00", amount: "180.00" },
        { description: "Fuel surcharge", quantity: "2", unit_price: "12.50", amount: "25.00" },
      ],
      subtotal: "290.00",
      tax: "29.00",
      total: "319.00",
    });
    const result = validateRecord("invoice", invoice, { now: NOW });
    expect(result.warnings.map((w) => w.code)).toEqual(["line_items_mismatch"]);
    expect(result.warnings[0]?.field).toBe("subtotal");
    expect(result.status).toBe("needs_review");
  });

  it("flags a line whose quantity times unit price is not its amount", () => {
    const invoice = cleanInvoice({
      line_items: [{ description: "Paper", quantity: "2", unit_price: "4.00", amount: "9.00" }],
      subtotal: "9.00",
      tax: "1.80",
      total: "10.80",
    });
    expect(codesOf(invoice, "invoice")).toEqual(["line_amount_mismatch"]);
  });

  it("allows one minor unit of rounding on the total, and no more", () => {
    const within = cleanInvoice({
      subtotal: "100.00",
      tax: "20.00",
      total: "120.01",
      line_items: [],
    });
    expect(codesOf(within, "invoice")).toEqual([]);
    const outside = cleanInvoice({
      subtotal: "100.00",
      tax: "20.00",
      total: "120.02",
      line_items: [],
    });
    expect(codesOf(outside, "invoice")).toEqual(["total_mismatch"]);
  });

  it("flags a due date before the invoice date", () => {
    expect(codesOf(cleanInvoice({ due_date: "2026-03-01" }), "invoice")).toEqual([
      "due_before_invoice",
    ]);
  });

  it("flags impossible dates, implausible years and unknown currency codes", () => {
    expect(codesOf(cleanInvoice({ invoice_date: "2026-02-30" }), "invoice")).toContain(
      "date_invalid",
    );
    expect(codesOf(cleanInvoice({ invoice_date: "1980-01-01" }), "invoice")).toContain(
      "date_implausible",
    );
    expect(
      codesOf(cleanInvoice({ invoice_date: "2028-01-01", due_date: "2028-02-01" }), "invoice"),
    ).toContain("date_implausible");
    expect(codesOf(cleanInvoice({ currency: "EURO" }), "invoice")).toEqual(["currency_invalid"]);
  });

  it("flags money that is not a plain decimal", () => {
    const invoice = cleanInvoice({ total: "1,234.5" });
    expect(codesOf(invoice, "invoice")).toContain("money_invalid");
  });

  it("reports a missing required field and blocks the record", () => {
    const result = validateRecord("invoice", cleanInvoice({ total: null }), { now: NOW });
    expect(result.warnings.map((w) => [w.code, w.field])).toContainEqual([
      "required_missing",
      "total",
    ]);
    expect(result.status).toBe("needs_review");
  });
});

describe("validateRecord: receipts and CVs", () => {
  it("checks receipt items against the total", () => {
    const receipt: ReceiptFields = {
      merchant: "Ferry Street Coffee Co",
      date: "2026-02-14",
      currency: "GBP",
      items: [
        { description: "Flat white", quantity: "2", unit_price: "3.20", amount: "6.40" },
        { description: "Croissant", quantity: "1", unit_price: "2.75", amount: "2.75" },
      ],
      total: "9.15",
      payment_method: "VISA ending 4411",
    };
    expect(codesOf(receipt, "receipt")).toEqual([]);
    expect(codesOf({ ...receipt, total: "9.25" }, "receipt")).toEqual(["line_items_mismatch"]);
  });

  it("checks email and phone shape on a CV", () => {
    const cv: CvFields = {
      name: "Priya Nair",
      email: "priya.nair@example",
      phone: "call me",
      location: null,
      summary: null,
      skills: [],
      work_history: [],
      education: [],
    };
    expect(codesOf(cv, "cv")).toEqual(["email_invalid", "phone_invalid"]);
    const good = { ...cv, email: "priya.nair@example.com", phone: "+44 7700 900123" };
    expect(validateRecord("cv", good, { now: NOW }).status).toBe("ready");
  });
});

describe("duplicate detection", () => {
  it("normalises supplier and invoice number so punctuation and case do not hide a duplicate", () => {
    expect(normalizeIdentity("HLS-2026/0412")).toBe("hls20260412");
    const a = cleanInvoice({ invoice_number: "HLS-2026-0412" });
    const b = cleanInvoice({
      invoice_number: "hls 2026 0412",
      supplier_name: "HARBOR LANE SUPPLIES LTD",
    });
    expect(identityKey("invoice", a)).toBe(identityKey("invoice", b));
  });

  it("warns when another record has the same supplier and invoice number", () => {
    const original = cleanInvoice();
    const resent = cleanInvoice();
    const warnings = duplicateWarnings("invoice", resent, [{ id: "doc-1", fields: original }]);
    expect(warnings.map((w) => w.code)).toEqual(["duplicate"]);
    expect(warnings[0]?.message).toContain("doc-1");
  });

  it("does not call two different invoices duplicates, or a record without a number a duplicate", () => {
    const other = cleanInvoice({ invoice_number: "HLS-2026-0413" });
    expect(duplicateWarnings("invoice", cleanInvoice(), [{ id: "x", fields: other }])).toEqual([]);
    const noNumber = cleanInvoice({ invoice_number: null });
    expect(identityKey("invoice", noNumber)).toBeUndefined();
    expect(duplicateWarnings("invoice", noNumber, [{ id: "x", fields: noNumber }])).toEqual([]);
  });

  it("only applies to invoices", () => {
    expect(
      identityKey("receipt", {
        merchant: "A",
        date: null,
        currency: null,
        items: [],
        total: null,
        payment_method: null,
      }),
    ).toBeUndefined();
  });
});
