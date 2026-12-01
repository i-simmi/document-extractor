import { describe, expect, it } from "vitest";
import { detectFile } from "../src/uploads/detect.ts";
import { createHarness, readBody, sample } from "./harness.ts";

interface Result {
  id?: string;
  status: string;
  code?: string;
  duplicateOf?: string;
}

describe("file detection", () => {
  it("recognises PDF, PNG and JPEG by their leading bytes, whatever the name", () => {
    expect(detectFile(Buffer.from("%PDF-1.4 rest"), "anything.bin")?.kind).toBe("pdf");
    expect(
      detectFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "scan.dat")?.kind,
    ).toBe("png");
    expect(detectFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "photo.jpg")?.kind).toBe("jpeg");
  });

  it("accepts text only with a .txt name and UTF-8 bytes with no NUL", () => {
    expect(detectFile(Buffer.from("Invoice number: 1"), "notes.txt")?.kind).toBe("text");
    expect(detectFile(Buffer.from("Invoice number: 1"), "notes.md")).toBeUndefined();
    expect(detectFile(Buffer.from([0x41, 0x00, 0x42]), "bad.txt")).toBeUndefined();
    expect(detectFile(Buffer.from([0xc3, 0x28]), "bad-utf8.txt")).toBeUndefined();
  });

  it("does not take an executable or an HTML page for text", () => {
    expect(detectFile(Buffer.from("MZ\x90\x00"), "tool.txt")).toBeUndefined();
    expect(detectFile(Buffer.from("<html>"), "page.html")).toBeUndefined();
  });
});

describe("upload limits and outcomes", () => {
  it("queues a valid file and rejects an unsupported one without stopping the batch", async () => {
    const harness = createHarness();
    try {
      const response = await harness.upload([
        { name: "harbor-lane.txt", bytes: sample("invoices/invoice-harbor-lane-001.txt") },
        { name: "page.html", bytes: "<html></html>" },
      ]);
      expect(response.status).toBe(202);
      const body = await readBody<{ results: Result[] }>(response);
      expect(body.results.map((result) => result.status)).toEqual(["queued", "rejected"]);
      expect(body.results[1]?.code).toBe("unsupported_type");
    } finally {
      await harness.close();
    }
  });

  it("rejects a file over the size limit", async () => {
    const harness = createHarness({ env: { MAX_UPLOAD_MB: "1" } });
    try {
      const big = new Uint8Array(1024 * 1024 + 1).fill(0x41);
      const body = await readBody<{ results: Result[] }>(
        await harness.upload([{ name: "big.txt", bytes: big }]),
      );
      expect(body.results[0]).toMatchObject({ status: "rejected", code: "too_large" });
    } finally {
      await harness.close();
    }
  });

  it("rejects an empty file", async () => {
    const harness = createHarness();
    try {
      const body = await readBody<{ results: Result[] }>(
        await harness.upload([{ name: "empty.txt", bytes: "" }]),
      );
      expect(body.results[0]).toMatchObject({ status: "rejected", code: "empty" });
    } finally {
      await harness.close();
    }
  });

  it("refuses a batch with more files than allowed", async () => {
    const harness = createHarness({ env: { MAX_FILES_PER_UPLOAD: "2" } });
    try {
      const files = [1, 2, 3].map((n) => ({ name: `note-${n}.txt`, bytes: "Invoice number: X" }));
      const response = await harness.upload(files);
      expect(response.status).toBe(413);
    } finally {
      await harness.close();
    }
  });

  it("refuses a body over the request limit before reading it", async () => {
    const harness = createHarness({ env: { MAX_UPLOAD_MB: "1", MAX_FILES_PER_UPLOAD: "1" } });
    try {
      const response = await harness.app.request("/api/documents", {
        method: "POST",
        headers: {
          "content-type": "multipart/form-data; boundary=x",
          "content-length": String(5 * 1024 * 1024),
        },
        body: "--x--",
      });
      expect(response.status).toBe(413);
    } finally {
      await harness.close();
    }
  });

  it("does not store the same bytes twice, and points the second upload at the first", async () => {
    const harness = createHarness();
    try {
      const bytes = sample("invoices/invoice-harbor-lane-001.txt");
      const first = await readBody<{ results: Result[] }>(
        await harness.upload([{ name: "a.txt", bytes }]),
      );
      const second = await readBody<{ results: Result[] }>(
        await harness.upload([{ name: "b.txt", bytes }]),
      );
      expect(second.results[0]).toMatchObject({
        status: "duplicate",
        duplicateOf: first.results[0]?.id,
      });
      const stats = await readBody<{ documents: number }>(await harness.json("GET", "/api/stats"));
      expect(stats.documents).toBe(1);
    } finally {
      await harness.close();
    }
  });

  it("rejects an unknown document type in the form", async () => {
    const harness = createHarness();
    try {
      const response = await harness.upload(
        [{ name: "a.txt", bytes: "Invoice number: 1" }],
        "contract",
      );
      expect(response.status).toBe(400);
    } finally {
      await harness.close();
    }
  });
});
