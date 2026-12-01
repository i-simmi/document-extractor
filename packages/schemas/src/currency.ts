// The codes that appear in everyday invoices, receipts and payroll. Not the full ISO 4217 list
// (about 180 codes); a code outside this list is flagged for a person to confirm.
const CODES: ReadonlySet<string> = new Set([
  "AED", "ARS", "AUD", "BDT", "BGN", "BHD", "BRL", "CAD", "CHF", "CLP", "CNY", "COP", "CZK",
  "DKK", "EGP", "EUR", "GBP", "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY", "KES", "KRW",
  "KWD", "LKR", "MAD", "MXN", "MYR", "NGN", "NOK", "NZD", "OMR", "PEN", "PHP", "PKR", "PLN",
  "QAR", "RON", "RSD", "RUB", "SAR", "SEK", "SGD", "THB", "TRY", "TWD", "UAH", "USD", "VND",
  "ZAR",
]);

/** True for a supported three-letter code, case-insensitively. */
export function isIsoCurrency(value: string): boolean {
  return CODES.has(value.trim().toUpperCase());
}
