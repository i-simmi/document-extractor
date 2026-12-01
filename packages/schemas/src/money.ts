/**
 * Money handling. The model returns amounts as decimal strings ("1234.50"); every calculation
 * happens on integer minor units (cents) so that 0.1 + 0.2 style rounding never reaches a check.
 */

/** A decimal amount with at most two places after the dot, optionally negative. */
const DECIMAL = /^-?\d+(\.\d{1,2})?$/;

/**
 * Parse a decimal string into integer minor units (2 decimal places).
 * Returns undefined when the text is not a plain decimal, so the caller can raise a warning
 * instead of guessing. "12" -> 1200, "-3.1" -> -310.
 */
export function toMinorUnits(value: string): number | undefined {
  const trimmed = value.trim();
  if (!DECIMAL.test(trimmed)) return undefined;
  const negative = trimmed.startsWith("-");
  const [whole = "0", fraction = ""] = trimmed.replace("-", "").split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return negative ? -minor : minor;
}

/** Format integer minor units as a plain decimal string with two places: 1200 -> "12.00". */
export function fromMinorUnits(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** True when a value is a plain decimal string (the shape the schemas ask the model for). */
export function isDecimalString(value: string): boolean {
  return DECIMAL.test(value.trim());
}
