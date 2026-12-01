// Scores each type by the words a real document of that type uses. Returns null when unsure so the caller can ask the model.
import type { DocumentType } from "@doc-extractor/schemas";

interface Signal {
  type: DocumentType;
  pattern: RegExp;
  weight: number;
}

const SIGNALS: Signal[] = [
  { type: "invoice", pattern: /\binvoice\b/i, weight: 3 },
  { type: "invoice", pattern: /\bbill to\b|\bpayment due\b|\bdue date\b/i, weight: 2 },
  { type: "invoice", pattern: /\bvat\b|\btax id\b|\bvat reg/i, weight: 1 },
  { type: "receipt", pattern: /\breceipt\b/i, weight: 3 },
  { type: "receipt", pattern: /\bpaid by\b|\bthank you for\b|\bchange due\b/i, weight: 2 },
  { type: "receipt", pattern: /^\s*total\b/im, weight: 1 },
  { type: "cv", pattern: /\bcurriculum vitae\b|\bresume\b/i, weight: 3 },
  { type: "cv", pattern: /^\s*(experience|work experience|education)\s*$/im, weight: 2 },
  { type: "cv", pattern: /^\s*(skills|profile|summary)\s*$/im, weight: 2 },
  { type: "cv", pattern: /[\w.+-]+@[\w-]+\.[\w.]+/, weight: 1 },
];

const MINIMUM_SCORE = 3;

export function scoreText(text: string): Record<DocumentType, number> {
  const scores: Record<DocumentType, number> = { invoice: 0, receipt: 0, cv: 0 };
  for (const signal of SIGNALS) {
    if (signal.pattern.test(text)) scores[signal.type] += signal.weight;
  }
  return scores;
}

// A tie between two types counts as unknown rather than a coin flip.
export function classifyText(text: string): DocumentType | null {
  const scores = scoreText(text);
  const ranked = (Object.entries(scores) as [DocumentType, number][]).sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  if (!best || best[1] < MINIMUM_SCORE) return null;
  if (second && second[1] === best[1]) return null;
  return best[0];
}
