const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Checks the calendar, not just the shape: Date.UTC rolls 2026-02-30 into March, so a round
 * trip that compares the parts catches it.
 */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value.trim());
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Days since the epoch, so two dates can be compared with subtraction. Undefined when invalid. */
export function isoDateToDays(value: string): number | undefined {
  if (!isIsoDate(value)) return undefined;
  return Date.parse(`${value.trim()}T00:00:00Z`) / 86_400_000;
}
