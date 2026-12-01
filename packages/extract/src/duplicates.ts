// Two checks: identical bytes (done at upload) and the same supplier and invoice number. A resent copy with a different layout has different bytes, so the second check catches it.
import { type AnyFields, type DocumentType } from "@doc-extractor/schemas";
import type { Warning } from "./validate.ts";

export function normalizeIdentity(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// No identity for other types, or when either part is missing: a missing number is not a duplicate.
export function identityKey(type: DocumentType, fields: AnyFields): string | undefined {
  if (type !== "invoice") return undefined;
  const invoice = fields as { supplier_name: string | null; invoice_number: string | null };
  if (!invoice.supplier_name || !invoice.invoice_number) return undefined;
  const supplier = normalizeIdentity(invoice.supplier_name);
  const number = normalizeIdentity(invoice.invoice_number);
  if (!supplier || !number) return undefined;
  return `${supplier}|${number}`;
}

export function duplicateWarnings(
  type: DocumentType,
  fields: AnyFields,
  others: { id: string; fields: AnyFields }[],
): Warning[] {
  const key = identityKey(type, fields);
  if (key === undefined) return [];
  const match = others.find((other) => identityKey(type, other.fields) === key);
  if (!match) return [];
  return [
    {
      field: "invoice_number",
      code: "duplicate",
      message: `Another record (${match.id}) has the same supplier and invoice number. Check whether this is a resent copy.`,
    },
  ];
}
