/**
 * The document schemas: one Zod object per document type. This file is the single source of
 * truth for four things: the structured output the model must return, the server-side check of
 * that output, the rows and cells of the review form, and the CSV columns of an export.
 *
 * Every field is nullable. "Not found in the document" must be a valid answer; the model is told
 * to return null instead of guessing, and the validation rules then decide whether null blocks
 * export.
 */
import { z } from "zod";

/** The document types the product understands. */
export const DOCUMENT_TYPES = ["invoice", "receipt", "cv"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

const text = (description: string) => z.string().nullable().describe(description);
const isoDate = (what: string) =>
  z.string().nullable().describe(`${what} as an ISO date YYYY-MM-DD; null if the document does not show one`);
const money = (what: string) =>
  z
    .string()
    .nullable()
    .describe(`${what} as a plain decimal string with a dot, no thousands separator, e.g. "1234.50"; null if absent`);
const currency = z
  .string()
  .nullable()
  .describe("ISO 4217 three-letter currency code such as USD, EUR or GBP; null if the document does not state one");

/** One line of an invoice or receipt. */
const lineItem = z.object({
  description: text("What was bought, as written on the document"),
  quantity: z.string().nullable().describe('Quantity as a decimal string, e.g. "2"; null if not stated'),
  unit_price: money("Price of one unit"),
  amount: money("Total for this line"),
});

/** One job on a CV. Dates are ISO-like: YYYY, YYYY-MM or YYYY-MM-DD; "present" is allowed for an end. */
const workEntry = z.object({
  company: text("Employer name"),
  title: text("Job title"),
  start: text("Start date as YYYY, YYYY-MM or YYYY-MM-DD; null if not shown"),
  end: text('End date as YYYY, YYYY-MM or YYYY-MM-DD, or "present"; null if not shown'),
});

/** One qualification on a CV. */
const educationEntry = z.object({
  institution: text("School, college or university"),
  qualification: text("Degree, diploma or certificate name"),
  end: text("Year or date finished, as YYYY, YYYY-MM or YYYY-MM-DD; null if not shown"),
});

/** Invoice fields. */
export const invoiceFields = z.object({
  supplier_name: text("Name of the company that issued the invoice"),
  supplier_tax_id: text("Supplier tax or VAT registration number, exactly as written"),
  invoice_number: text("The invoice number or reference, exactly as written"),
  invoice_date: isoDate("Invoice issue date"),
  due_date: isoDate("Payment due date"),
  currency: currency,
  line_items: z.array(lineItem).describe("Every billed line, in document order; empty array if none"),
  subtotal: money("Total before tax"),
  tax: money("Total tax or VAT amount"),
  total: money("Total amount payable"),
});

/** Receipt fields. */
export const receiptFields = z.object({
  merchant: text("Shop or service name printed on the receipt"),
  date: isoDate("Date of purchase"),
  currency: currency,
  items: z.array(lineItem).describe("Every purchased item, in document order; empty array if none"),
  total: money("Total paid"),
  payment_method: text('How it was paid, e.g. "VISA ending 4411" or "cash"; null if not stated'),
});

/** CV fields. */
export const cvFields = z.object({
  name: text("The candidate's full name"),
  email: text("Email address"),
  phone: text("Phone number as written"),
  location: text("Town or city, and country if given"),
  summary: text("The personal statement or profile paragraph, shortened to at most 300 characters"),
  skills: z.array(z.string()).describe("Skills or technologies named in the document; empty array if none"),
  work_history: z.array(workEntry).describe("Jobs, most recent first as written; empty array if none"),
  education: z.array(educationEntry).describe("Qualifications as written; empty array if none"),
});

/** The field schema of each document type, keyed by type. */
export const documentFieldSchemas = {
  invoice: invoiceFields,
  receipt: receiptFields,
  cv: cvFields,
} as const;

export type InvoiceFields = z.infer<typeof invoiceFields>;
export type ReceiptFields = z.infer<typeof receiptFields>;
export type CvFields = z.infer<typeof cvFields>;
export type LineItem = z.infer<typeof lineItem>;
export type WorkEntry = z.infer<typeof workEntry>;
export type EducationEntry = z.infer<typeof educationEntry>;
export type FieldsFor<T extends DocumentType> = z.infer<(typeof documentFieldSchemas)[T]>;
export type AnyFields = InvoiceFields | ReceiptFields | CvFields;

/** The top-level field names of each type. */
export function fieldKeys(type: DocumentType): string[] {
  return Object.keys(documentFieldSchemas[type].shape);
}

/**
 * The model's full answer: the fields plus one evidence string per field (the text the value was
 * read from, or null). Evidence is shown to the reviewer; it is never trusted as proof.
 */
export function extractionSchema(type: DocumentType) {
  const evidenceShape = Object.fromEntries(
    fieldKeys(type).map((key) => [
      key,
      z
        .string()
        .nullable()
        .describe("The short exact words from the document this field came from (at most 120 characters); null if none"),
    ]),
  ) as Record<string, z.ZodNullable<z.ZodString>>;
  return z.object({
    fields: documentFieldSchemas[type],
    evidence: z.object(evidenceShape),
  });
}

/** The parsed shape of an extraction: fields plus per-field evidence. */
export interface ExtractionOutput<T extends DocumentType> {
  fields: FieldsFor<T>;
  evidence: Record<string, string | null>;
}

/** The kind of input control a field needs in the review form. */
export type FieldKind = "text" | "multiline" | "date" | "money" | "currency" | "email" | "phone" | "list" | "rows";

/** A column of a repeating row group (line items, work history). */
export interface ColumnSpec {
  key: string;
  label: string;
  kind: FieldKind;
}

/** How one top-level field is shown in the review form. */
export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  columns?: ColumnSpec[];
}

const lineColumns: ColumnSpec[] = [
  { key: "description", label: "Description", kind: "text" },
  { key: "quantity", label: "Qty", kind: "text" },
  { key: "unit_price", label: "Unit price", kind: "money" },
  { key: "amount", label: "Amount", kind: "money" },
];

/** The review form layout for each type. Every schema key has exactly one spec (tested). */
export const fieldSpecs: Record<DocumentType, FieldSpec[]> = {
  invoice: [
    { key: "supplier_name", label: "Supplier", kind: "text" },
    { key: "supplier_tax_id", label: "Supplier tax ID", kind: "text" },
    { key: "invoice_number", label: "Invoice number", kind: "text" },
    { key: "invoice_date", label: "Invoice date", kind: "date" },
    { key: "due_date", label: "Due date", kind: "date" },
    { key: "currency", label: "Currency", kind: "currency" },
    { key: "line_items", label: "Line items", kind: "rows", columns: lineColumns },
    { key: "subtotal", label: "Subtotal", kind: "money" },
    { key: "tax", label: "Tax", kind: "money" },
    { key: "total", label: "Total", kind: "money" },
  ],
  receipt: [
    { key: "merchant", label: "Merchant", kind: "text" },
    { key: "date", label: "Date", kind: "date" },
    { key: "currency", label: "Currency", kind: "currency" },
    { key: "items", label: "Items", kind: "rows", columns: lineColumns },
    { key: "total", label: "Total", kind: "money" },
    { key: "payment_method", label: "Payment method", kind: "text" },
  ],
  cv: [
    { key: "name", label: "Name", kind: "text" },
    { key: "email", label: "Email", kind: "email" },
    { key: "phone", label: "Phone", kind: "phone" },
    { key: "location", label: "Location", kind: "text" },
    { key: "summary", label: "Summary", kind: "multiline" },
    { key: "skills", label: "Skills", kind: "list" },
    {
      key: "work_history",
      label: "Work history",
      kind: "rows",
      columns: [
        { key: "company", label: "Company", kind: "text" },
        { key: "title", label: "Title", kind: "text" },
        { key: "start", label: "Start", kind: "text" },
        { key: "end", label: "End", kind: "text" },
      ],
    },
    {
      key: "education",
      label: "Education",
      kind: "rows",
      columns: [
        { key: "institution", label: "Institution", kind: "text" },
        { key: "qualification", label: "Qualification", kind: "text" },
        { key: "end", label: "Finished", kind: "text" },
      ],
    },
  ],
};

/**
 * Fields that must be present before a record can be exported. A null here turns the record into
 * "needs_review" and blocks approval.
 */
export const requiredForExport: Record<DocumentType, string[]> = {
  invoice: ["supplier_name", "invoice_number", "invoice_date", "currency", "total"],
  receipt: ["merchant", "date", "currency", "total"],
  cv: ["name", "email"],
};
