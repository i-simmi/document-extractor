// Live check of the Claude path on three samples: one PDF invoice, one PDF invoice, one receipt image.
// It makes exactly one request per sample and prints field accuracy, latency and cost for each.
// Requires ANTHROPIC_API_KEY. Run with: pnpm smoke:live
import { existsSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { ClaudeExtractor, type MessagesApi } from "@doc-extractor/extract";
import { loadConfig } from "../src/config.ts";
import { loadFile, sampleCases, scoreCase } from "./accuracy-lib.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const config = loadConfig(process.env);
if (!config.ANTHROPIC_API_KEY) {
  process.stderr.write("ANTHROPIC_API_KEY is not set. Add it to .env to run the live check.\n");
  process.exit(1);
}

const WANTED = ["crescent-101", "oakfield-102", "quayside-image"];
const cases = sampleCases().filter((sample) => WANTED.some((name) => sample.name.endsWith(name)));
if (cases.length !== WANTED.length) throw new Error("the live sample set is missing a file");

const client = new Anthropic({
  apiKey: config.ANTHROPIC_API_KEY,
  timeout: config.ANTHROPIC_TIMEOUT_MS,
  maxRetries: 0,
});
const api: MessagesApi = {
  parse: (body) =>
    client.messages.parse(body as unknown as Anthropic.MessageCreateParamsNonStreaming),
};
const extractor = new ClaudeExtractor(api, config.ANTHROPIC_MODEL);

process.stdout.write(`Model: ${config.ANTHROPIC_MODEL}. Requests: ${cases.length}.\n\n`);
process.stdout.write(
  "| Sample | Correct | Latency | Input tokens | Output tokens | Cost (USD) |\n|---|---|---|---|---|---|\n",
);

let totalCost = 0;
for (const sample of cases) {
  const started = performance.now();
  const result = await extractor.extract({ file: loadFile(sample), documentType: sample.type });
  const latency = Math.round(performance.now() - started);
  const score = scoreCase(sample, result.fields as unknown as Record<string, unknown>);
  totalCost += result.usage.costUsd;
  process.stdout.write(
    `| ${sample.name} | ${score.correct}/${score.total} | ${latency} ms | ${result.usage.inputTokens} | ${result.usage.outputTokens} | ${result.usage.costUsd.toFixed(5)} |\n`,
  );
}
process.stdout.write(`\nTotal cost for ${cases.length} requests: $${totalCost.toFixed(5)}\n`);
