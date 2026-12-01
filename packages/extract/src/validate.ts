// Rules run on every result: the model is never trusted to have done the arithmetic or the formats right.
import {
  type AnyFields,
  type DocumentType,
  isIsoCurrency,
  isIsoDate,
  isoDateToDays,
  isPlausibleEmail,
  isPlausiblePhone,
  requiredForExport,
  toMinorUnits,
} from "@doc-extractor/schemas";

export type WarningCode =
  | "required_missing"
  | "money_invalid"
  | "date_invalid"
  | "date_implausible"
  | "due_before_invoice"
  | "currency_invalid"
  | "email_invalid"
  | "phone_invalid"
  | "line_amount_mismatch"
  | "line_items_mismatch"
  | "total_mismatch"
  | "duplicate";

export interface Warning {
  field: string;
  code: WarningCode;
  message: string;
}

export type RecordStatus = "needs_review" | "ready";

export interface ValidationResult {
  warnings: Warning[];
  status: RecordStatus;
}

export interface ValidationOptions {
  now?: Date;
}

// One minor unit of rounding is allowed between a sum and the printed total.
const ROUNDING_TOLERANCE = 1;

// Pure: the same record always gives the same warnings. Duplicates need other records, so see duplicates.ts.
export function validateRecord(
  type: DocumentType,
  fields: AnyFields,
  options: ValidationOptions = {},
): ValidationResult {
  const now = options.now ?? new Date();
  const record = fields as unknown as Record<string, unknown>;
  const warnings: Warning[] = [];

  checkRequired(type, record, warnings);
  checkCurrency(record, warnings);
  checkDates(type, record, now, warnings);
  checkMoneyFormat(type, record, warnings);
  checkTotals(type, record, warnings);
  if (type === "cv") checkContact(record, warnings);

  return { warnings, status: warnings.length === 0 ? "ready" : "needs_review" };
}

function isEmpty(value: unknown): boolean {
  return (
    value === null || value === undefined || (typeof value === "string" && value.trim() === "")
  );
}

function checkRequired(
  type: DocumentType,
  record: Record<string, unknown>,
  warnings: Warning[],
): void {
  for (const key of requiredForExport[type]) {
    if (isEmpty(record[key])) {
      warnings.push({
        field: key,
        code: "required_missing",
        message: `${label(key)} is missing; it is needed for export.`,
      });
    }
  }
}

function checkCurrency(record: Record<string, unknown>, warnings: Warning[]): void {
  const code = record.currency;
  if (typeof code === "string" && code.trim() !== "" && !isIsoCurrency(code)) {
    warnings.push({
      field: "currency",
      code: "currency_invalid",
      message: `"${code}" is not a known ISO 4217 currency code.`,
    });
  }
}

function checkDates(
  type: DocumentType,
  record: Record<string, unknown>,
  now: Date,
  warnings: Warning[],
): void {
  const dateKeys = type === "cv" ? [] : ["invoice_date", "due_date", "date"];
  const maxYear = now.getUTCFullYear() + 1;

  for (const key of dateKeys) {
    const value = record[key];
    if (isEmpty(value)) continue;
    const text = String(value);
    if (!isIsoDate(text)) {
      warnings.push({
        field: key,
        code: "date_invalid",
        message: `"${text}" is not a real date in YYYY-MM-DD form.`,
      });
      continue;
    }
    const year = Number(text.slice(0, 4));
    if (year < 1990 || year > maxYear) {
      warnings.push({
        field: key,
        code: "date_implausible",
        message: `${text} is outside the years 1990 to ${maxYear}.`,
      });
    }
  }

  const invoiceDay = isoDateToDays(String(record.invoice_date ?? ""));
  const dueDay = isoDateToDays(String(record.due_date ?? ""));
  if (invoiceDay !== undefined && dueDay !== undefined && dueDay < invoiceDay) {
    warnings.push({
      field: "due_date",
      code: "due_before_invoice",
      message: "The due date is before the invoice date.",
    });
  }
}

function checkMoneyFormat(
  type: DocumentType,
  record: Record<string, unknown>,
  warnings: Warning[],
): void {
  const scalarMoney = type === "invoice" ? ["subtotal", "tax", "total"] : ["total"];
  for (const key of scalarMoney) {
    const value = record[key];
    if (!isEmpty(value) && toMinorUnits(String(value)) === undefined) {
      warnings.push({
        field: key,
        code: "money_invalid",
        message: `"${value}" is not a decimal amount such as 12.50.`,
      });
    }
  }
  for (const [index, line] of lineItems(type, record).entries()) {
    for (const key of ["unit_price", "amount"] as const) {
      const value = line[key];
      if (!isEmpty(value) && toMinorUnits(String(value)) === undefined) {
        warnings.push({
          field: `line_items[${index}].${key}`,
          code: "money_invalid",
          message: `"${value}" is not a decimal amount.`,
        });
      }
    }
  }
}

// Checks run only when every number involved is present and valid. Tolerance is one minor unit per rounding step.
function checkTotals(
  type: DocumentType,
  record: Record<string, unknown>,
  warnings: Warning[],
): void {
  if (type === "cv") return;
  const lines = lineItems(type, record);

  lines.forEach((line, index) => {
    const quantity = Number(line.quantity);
    const unit = toMinorUnits(String(line.unit_price ?? ""));
    const amount = toMinorUnits(String(line.amount ?? ""));
    if (
      isEmpty(line.quantity) ||
      !Number.isFinite(quantity) ||
      unit === undefined ||
      amount === undefined
    )
      return;
    if (Math.abs(Math.round(quantity * unit) - amount) > ROUNDING_TOLERANCE) {
      warnings.push({
        field: `line_items[${index}].amount`,
        code: "line_amount_mismatch",
        message: `Quantity ${line.quantity} x unit price ${line.unit_price} does not give ${line.amount}.`,
      });
    }
  });

  const lineAmounts = lines.map((line) => toMinorUnits(String(line.amount ?? "")));
  const sum = lineAmounts.every((value) => value !== undefined)
    ? lineAmounts.reduce<number>((total, value) => total + (value ?? 0), 0)
    : undefined;

  if (type === "invoice") {
    const subtotal = toMinorUnits(String(record.subtotal ?? ""));
    const tax = toMinorUnits(String(record.tax ?? ""));
    const total = toMinorUnits(String(record.total ?? ""));
    // Tolerance grows with the number of lines: each line may round by one minor unit.
    const lineTolerance = ROUNDING_TOLERANCE * Math.max(1, lines.length);
    if (
      sum !== undefined &&
      subtotal !== undefined &&
      lines.length > 0 &&
      Math.abs(sum - subtotal) > lineTolerance
    ) {
      warnings.push({
        field: "subtotal",
        code: "line_items_mismatch",
        message: `The line items add up to ${(sum / 100).toFixed(2)}, but the subtotal says ${record.subtotal}.`,
      });
    }
    if (
      subtotal !== undefined &&
      tax !== undefined &&
      total !== undefined &&
      Math.abs(subtotal + tax - total) > ROUNDING_TOLERANCE
    ) {
      warnings.push({
        field: "total",
        code: "total_mismatch",
        message: `Subtotal ${record.subtotal} plus tax ${record.tax} does not give the total ${record.total}.`,
      });
    }
  } else {
    const total = toMinorUnits(String(record.total ?? ""));
    const lineTolerance = ROUNDING_TOLERANCE * Math.max(1, lines.length);
    if (
      sum !== undefined &&
      total !== undefined &&
      lines.length > 0 &&
      Math.abs(sum - total) > lineTolerance
    ) {
      warnings.push({
        field: "total",
        code: "line_items_mismatch",
        message: `The items add up to ${(sum / 100).toFixed(2)}, but the total says ${record.total}.`,
      });
    }
  }
}

function checkContact(record: Record<string, unknown>, warnings: Warning[]): void {
  if (!isEmpty(record.email) && !isPlausibleEmail(String(record.email))) {
    warnings.push({
      field: "email",
      code: "email_invalid",
      message: `"${record.email}" does not look like an email address.`,
    });
  }
  if (!isEmpty(record.phone) && !isPlausiblePhone(String(record.phone))) {
    warnings.push({
      field: "phone",
      code: "phone_invalid",
      message: `"${record.phone}" does not look like a phone number.`,
    });
  }
}

function lineItems(type: DocumentType, record: Record<string, unknown>): Record<string, unknown>[] {
  const key = type === "invoice" ? "line_items" : type === "receipt" ? "items" : undefined;
  const list = key ? record[key] : undefined;
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
}

function label(key: string): string {
  const words = key.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
