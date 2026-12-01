// USD per million tokens, from the price list in the brief. A model that is not listed is priced
// at the Opus rate, so the daily spend cap errs on the side of stopping too early.
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
};

const FALLBACK = { input: 4, output: 20 };

/** The estimated cost of one call in USD. */
export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICES[model] ?? FALLBACK;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
