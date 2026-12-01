// Loose on purpose: these catch OCR and typing damage, not every address or number that is legal.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s().-]{7,25}$/;

export function isPlausibleEmail(value: string): boolean {
  return EMAIL.test(value.trim());
}

export function isPlausiblePhone(value: string): boolean {
  const trimmed = value.trim();
  if (!PHONE.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}
