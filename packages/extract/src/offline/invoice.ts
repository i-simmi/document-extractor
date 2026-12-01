import type { InvoiceFields, LineItem } from "@doc-extractor/schemas";
import {
  currencyOf,
  evidenceOf,
  firstLine,
  labelled,
  linesOf,
  parseDate,
  type Found,
} from "./helpers.ts";
import type { ParsedDocument } from "./parsed.ts";

// Columns are two spaces apart in the text samples and one space apart in extracted PDF text.
const TABLE_ROW = /^(.+?)\s+(\d+)\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s*$/;

export function parseInvoice(text: string): ParsedDocument<InvoiceFields> {
  const supplier = supplierName(text);
  const taxId = labelled(
    text,
    /^\s*(?:vat reg(?:istration)?(?: no\.?)?|vat no|tax id)\s*:\s*(.+?)\s*$/i,
  );
  const number = labelled(
    text,
    /^\s*invoice\s*(?:number|no\.?|#)?\s*:?\s*([A-Z0-9][A-Z0-9/-]*\d[A-Z0-9/-]*)\s*$/i,
  );
  const invoiceDate = dateOf(text, [
    /^\s*invoice\s+date\s*:\s*(.+?)\s*$/i,
    /^\s*date\s*:\s*(.+?)\s*$/i,
  ]);
  const dueDate = dateOf(text, [/^\s*(?:due date|payment due|due)\s*:\s*(.+?)\s*$/i]);
  const currency = currencyOf(text);
  const subtotal = money(text, /^\s*subtotal\s*:?\s*(\d+\.\d{2})\s*$/i);
  const tax = money(text, /^\s*(?:vat|tax)\b[^\n]*?(\d+\.\d{2})\s*$/i);
  const total = money(text, /^\s*total\b[^\d\n]*(\d+\.\d{2})/i);

  const lines: LineItem[] = [];
  let firstRow: string | undefined;
  for (const line of linesOf(text)) {
    const match = TABLE_ROW.exec(line.trim());
    if (!match) continue;
    firstRow ??= line;
    lines.push({
      description: match[1]?.trim() ?? null,
      quantity: match[2] ?? null,
      unit_price: match[3] ?? null,
      amount: match[4] ?? null,
    });
  }

  const fields: InvoiceFields = {
    supplier_name: supplier?.value ?? null,
    supplier_tax_id: taxId?.value ?? null,
    invoice_number: number?.value ?? null,
    invoice_date: invoiceDate?.value ?? null,
    due_date: dueDate?.value ?? null,
    currency: currency?.value ?? null,
    line_items: lines,
    subtotal: subtotal?.value ?? null,
    tax: tax?.value ?? null,
    total: total?.value ?? null,
  };
  const evidence = {
    supplier_name: supplier?.evidence ?? null,
    supplier_tax_id: taxId?.evidence ?? null,
    invoice_number: number?.evidence ?? null,
    invoice_date: invoiceDate?.evidence ?? null,
    due_date: dueDate?.evidence ?? null,
    currency: currency?.evidence ?? null,
    line_items: firstRow ? evidenceOf(firstRow) : null,
    subtotal: subtotal?.evidence ?? null,
    tax: tax?.evidence ?? null,
    total: total?.evidence ?? null,
  };
  return { fields, evidence };
}

export function supplierName(text: string): Found<string> | undefined {
  for (const line of linesOf(text)) {
    const value = line.trim();
    if (value === "" || value.includes(":")) continue;
    if (/^(tax\s+)?invoice$/i.test(value) || /^resent copy/i.test(value) || /^vat\b/i.test(value))
      continue;
    return { value, evidence: evidenceOf(line) };
  }
  return undefined;
}

function dateOf(text: string, patterns: RegExp[]): Found<string | null> | undefined {
  for (const pattern of patterns) {
    const hit = labelled(text, pattern);
    if (hit) return { value: parseDate(hit.value), evidence: hit.evidence };
  }
  return undefined;
}

function money(text: string, pattern: RegExp): Found<string> | undefined {
  const hit = firstLine(text, pattern);
  const value = hit?.match[1];
  return hit && value ? { value, evidence: evidenceOf(hit.line) } : undefined;
}
