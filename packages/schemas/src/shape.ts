/**
 * Shape checks for free text fields: an email address and a phone number. These are deliberately
 * loose; they catch obvious OCR or typing damage, not every legal address.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Optional "+", then 7 to 15 digits, with spaces, dots, dashes and brackets allowed between them.
const PHONE = /^\+?[\d\s().-]{7,25}$/;

/** True for a plausible email address such as "name@example.com". */
export function isPlausibleEmail(value: string): boolean {
  return EMAIL.test(value.trim());
}

/** True for a phone number with 7 to 15 digits and an optional leading plus. */
export function isPlausiblePhone(value: string): boolean {
  const trimmed = value.trim();
  if (!PHONE.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}
