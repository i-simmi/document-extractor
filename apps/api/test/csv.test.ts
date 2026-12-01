import { describe, expect, it } from "vitest";
import { csvCell, csvLine } from "../src/http/csv.ts";

describe("csv cells", () => {
  it("quotes cells with commas, quotes or line breaks, and doubles the quotes", () => {
    expect(csvCell("Acme, Ltd")).toBe('"Acme, Ltd"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
  });

  it("leaves plain values and negative amounts alone", () => {
    expect(csvLine(["plain", "12.50", "-3.00"])).toBe("plain,12.50,-3.00");
  });

  it("neutralises cells that a spreadsheet would run as a formula", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1+1")).toBe("'+1+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("-cmd")).toBe("'-cmd");
  });
});
