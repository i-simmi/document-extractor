/**
 * ISO 4217 currency codes. This is the list of codes that appear in everyday invoices, receipts
 * and payrolls, not the full standard (which has around 180 entries). A code outside this list
 * produces a "currency_invalid" warning, and the reviewer can still approve it deliberately.
 */
const CODES = [
  "AED", "ARS", "AUD", "BDT", "BGN", "BHD", "BRL", "CAD", "CHF", "CLP", "CNY", "COP", "CZK",
  "DKK", "EGP", "EUR", "GBP", "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY", "KES", "KRW",
  "KWD", "LKR", "MAD", "MXN", "MYR", "NGN", "NOK", "NZD", "OMR", "PEN", "PHP", "PKR", "PLN",
  "QAR", "RON", "RSD", "RUB", "SAR", "SEK", "SGD", "THB", "TRY", "TWD", "UAH", "USD", "VND",
  "ZAR",
] as const;

const CODE_SET: ReadonlySet<string> = new Set(CODES);

/** True when the value is a three-letter code from the supported ISO 4217 list. */
export function isIsoCurrency(value: string): boolean {
  return CODE_SET.has(value.trim().toUpperCase());
}
