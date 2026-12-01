// Amounts arrive as decimal strings and are compared as integer minor units: binary floats
// would make 0.1 + 0.2 style sums drift by a cent and fail a correct invoice.
const DECIMAL = /^-?\d+(\.\d{1,2})?$/;

/** Parse "1234.50" to 123450. Returns undefined for anything that is not a plain decimal. */
export function toMinorUnits(value: string): number | undefined {
  const trimmed = value.trim();
  if (!DECIMAL.test(trimmed)) return undefined;
  const negative = trimmed.startsWith("-");
  const [whole = "0", fraction = ""] = trimmed.replace("-", "").split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return negative ? -minor : minor;
}

/** Format minor units back to two decimal places: 1200 to "12.00". */
export function fromMinorUnits(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
