// Each rule reads one labelled line or shape and keeps that line as the evidence. A rule that does not match leaves the field null for a person to fill.
import { isIsoCurrency } from "@doc-extractor/schemas";

export interface Found<T> {
  value: T;
  evidence: string;
}

const MAX_EVIDENCE = 120;

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

export function linesOf(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.replace(/\s+$/, ""));
}

export function evidenceOf(line: string): string {
  const trimmed = line.trim();
  return trimmed.length > MAX_EVIDENCE ? `${trimmed.slice(0, MAX_EVIDENCE - 1)}…` : trimmed;
}

// Patterns are anchored to line starts by the callers, so a label inside a sentence does not count (see the injection fixture).
export function firstLine(
  text: string,
  pattern: RegExp,
): { match: RegExpMatchArray; line: string } | undefined {
  for (const line of linesOf(text)) {
    const match = pattern.exec(line);
    if (match) return { match, line };
  }
  return undefined;
}

export function labelled(text: string, pattern: RegExp): Found<string> | undefined {
  const hit = firstLine(text, pattern);
  const value = hit?.match[1]?.trim();
  return hit && value ? { value, evidence: evidenceOf(hit.line) } : undefined;
}

// Day comes first for slash dates: the samples and the target users are UK and EU style.
export function parseDate(value: string): string | null {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const slash = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(value);
  if (slash) return `${slash[3]}-${pad(slash[2])}-${pad(slash[1])}`;
  const named = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(value);
  const month = named ? MONTHS[named[2]?.toLowerCase() ?? ""] : undefined;
  if (named && month) return `${named[3]}-${String(month).padStart(2, "0")}-${pad(named[1])}`;
  return null;
}

function pad(value: string | undefined): string {
  return (value ?? "").padStart(2, "0");
}

export function currencyOf(text: string): Found<string> | undefined {
  const labelledCode = labelled(text, /^\s*currency\s*:\s*([A-Za-z]{3})\b/i);
  if (labelledCode && isIsoCurrency(labelledCode.value)) {
    return { value: labelledCode.value.toUpperCase(), evidence: labelledCode.evidence };
  }
  const symbols: [RegExp, string][] = [
    [/£/, "GBP"],
    [/€/, "EUR"],
  ];
  for (const [pattern, code] of symbols) {
    const hit = firstLine(text, pattern);
    if (hit) return { value: code, evidence: evidenceOf(hit.line) };
  }
  for (const line of linesOf(text)) {
    for (const code of line.match(/\b[A-Z]{3}\b/g) ?? []) {
      if (isIsoCurrency(code)) return { value: code, evidence: evidenceOf(line) };
    }
  }
  return undefined;
}

export function sectionLines(text: string, heading: RegExp): string[] {
  const all = linesOf(text);
  const start = all.findIndex((line) => heading.test(line.trim()));
  if (start === -1) return [];
  const body: string[] = [];
  for (const line of all.slice(start + 1)) {
    if (line.trim() === "") {
      if (body.length > 0) break;
      continue;
    }
    body.push(line.trim());
  }
  return body;
}
