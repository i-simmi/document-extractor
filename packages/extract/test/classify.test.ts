import { describe, expect, it } from "vitest";
import { classifyText } from "../src/classify.ts";
import { textSamples } from "./samples.ts";

describe("classifyText", () => {
  it("names the type of every text sample", () => {
    for (const sample of textSamples()) {
      expect(classifyText(sample.text), sample.name).toBe(sample.type);
    }
  });

  it("returns null for text with no document words, rather than guessing", () => {
    expect(classifyText("Meeting notes: move the stand-up to 10:30.")).toBeNull();
  });

  it("returns null for a tie", () => {
    expect(classifyText("Receipt for your invoice")).toBeNull();
  });
});
