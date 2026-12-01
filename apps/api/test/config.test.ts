import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";

describe("loadConfig", () => {
  it("applies the documented defaults when nothing is set", () => {
    const config = loadConfig({});
    expect(config).toMatchObject({
      PORT: 8789,
      ANTHROPIC_MODEL: "claude-haiku-5-5",
      DAILY_SPEND_CAP_USD: 2,
      MAX_UPLOAD_MB: 10,
    });
    expect(config.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("treats an empty key as not set, so the offline provider is used", () => {
    expect(loadConfig({ ANTHROPIC_API_KEY: "" }).ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("splits the CORS allowlist", () => {
    expect(loadConfig({ CORS_ORIGINS: "http://a.test, http://b.test " }).CORS_ORIGINS).toEqual([
      "http://a.test",
      "http://b.test",
    ]);
  });

  it("fails at startup and names every variable that is wrong", () => {
    expect(() => loadConfig({ PORT: "eighty", DAILY_SPEND_CAP_USD: "-1" })).toThrow(
      /PORT[\s\S]*DAILY_SPEND_CAP_USD/,
    );
  });
});
