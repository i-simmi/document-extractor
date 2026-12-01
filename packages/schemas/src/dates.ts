/**
 * Date helpers. Dates travel as ISO calendar dates (YYYY-MM-DD). Checking them here, rather than
 * trusting the model, catches "2026-02-30" and similar impossible dates.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written as YYYY-MM-DD (leap years included). */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value.trim());
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Turn a valid ISO date into a comparable number (days since the epoch). Undefined when invalid. */
export function isoDateToDays(value: string): number | undefined {
  if (!isIsoDate(value)) return undefined;
  return Date.parse(`${value.trim()}T00:00:00Z`) / 86_400_000;
}
