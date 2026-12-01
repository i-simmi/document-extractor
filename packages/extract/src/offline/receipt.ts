import type { LineItem, ReceiptFields } from "@doc-extractor/schemas";
import {
  currencyOf,
  evidenceOf,
  labelled,
  linesOf,
  parseDate,
  firstLine,
  type Found,
} from "./helpers.ts";
import { supplierName } from "./invoice.ts";
import type { ParsedDocument } from "./parsed.ts";

const ITEM_ROW = /^(.+?)\s{2,}(\d+)\s*x\s*(\d+\.\d{2})\s+(\d+\.\d{2})\s*$/i;

export function parseReceipt(text: string): ParsedDocument<ReceiptFields> {
  const merchant = supplierName(text);
  const date = receiptDate(text);
  const currency = currencyOf(text);
  const total = firstLine(text, /^\s*total\b[^\d\n]*(\d+\.\d{2})/i);
  const payment = labelled(text, /^\s*paid by\s*:?\s*(.+?)\s*$/i);

  const items: LineItem[] = [];
  let firstItem: string | undefined;
  for (const line of linesOf(text)) {
    const match = ITEM_ROW.exec(line.trim());
    if (!match) continue;
    firstItem ??= line;
    items.push({
      description: match[1]?.trim() ?? null,
      quantity: match[2] ?? null,
      unit_price: match[3] ?? null,
      amount: match[4] ?? null,
    });
  }

  const fields: ReceiptFields = {
    merchant: merchant?.value ?? null,
    date: date?.value ?? null,
    currency: currency?.value ?? null,
    items,
    total: total?.match[1] ?? null,
    payment_method: payment?.value ?? null,
  };
  const evidence = {
    merchant: merchant?.evidence ?? null,
    date: date?.evidence ?? null,
    currency: currency?.evidence ?? null,
    items: firstItem ? evidenceOf(firstItem) : null,
    total: total ? evidenceOf(total.line) : null,
    payment_method: payment?.evidence ?? null,
  };
  return { fields, evidence };
}

function receiptDate(text: string): Found<string | null> | undefined {
  const labelledDate = labelled(text, /^\s*date\s*:\s*(.+?)\s*$/i);
  if (labelledDate)
    return { value: parseDate(labelledDate.value), evidence: labelledDate.evidence };
  for (const line of linesOf(text)) {
    const parsed = parseDate(line);
    if (parsed) return { value: parsed, evidence: evidenceOf(line) };
  }
  return undefined;
}
