// Runs the offline rules over every text sample and text-layer PDF, and prints field accuracy.
// Images are skipped on purpose: the offline rules cannot read them.
import { OfflineExtractor } from "@doc-extractor/extract";
import { readPdfText } from "../src/extraction/pdf-text.ts";
import { loadFile, sampleCases, scoreCase } from "./accuracy-lib.ts";

const offline = new OfflineExtractor({ readPdfText });
const cases = sampleCases().filter((sample) => sample.kind !== "image");

let totalCorrect = 0;
let totalFields = 0;
const perField = new Map<string, { correct: number; total: number }>();

process.stdout.write("| Sample | Type | Fields correct |\n|---|---|---|\n");
for (const sample of cases) {
  const result = await offline.extract({ file: loadFile(sample), documentType: sample.type });
  const score = scoreCase(sample, result.fields as unknown as Record<string, unknown>);
  totalCorrect += score.correct;
  totalFields += score.total;
  for (const { key, correct } of score.results) {
    const entry = perField.get(key) ?? { correct: 0, total: 0 };
    entry.total += 1;
    if (correct) entry.correct += 1;
    perField.set(key, entry);
  }
  process.stdout.write(`| ${sample.name} | ${sample.type} | ${score.correct}/${score.total} |\n`);
}

process.stdout.write("\n| Field | Correct |\n|---|---|\n");
for (const [key, { correct, total }] of perField) {
  process.stdout.write(`| ${key} | ${correct}/${total} |\n`);
}
process.stdout.write(
  `\nOverall: ${totalCorrect}/${totalFields} fields (${cases.length} samples, offline rules)\n`,
);
