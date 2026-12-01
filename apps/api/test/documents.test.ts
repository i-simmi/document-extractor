import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, readBody, sample, type Harness } from "./harness.ts";

interface DocumentView {
  id: string;
  status: string;
  documentType: string | null;
  fields: Record<string, unknown> | null;
  warnings: { code: string; field: string }[];
  error: { code: string } | null;
}

interface UploadResponse {
  results: { fileName: string; status: string; id?: string; duplicateOf?: string; code?: string }[];
}

let harness: Harness;

beforeEach(() => {
  harness = createHarness();
});

afterEach(async () => {
  await harness.close();
});

/** Uploads one file and returns its id. */
async function uploadOne(name: string, bytes: Uint8Array | string, type = "auto"): Promise<string> {
  const response = await harness.upload([{ name, bytes }], type);
  const body = await readBody<UploadResponse>(response);
  const id = body.results[0]?.id;
  if (!id) throw new Error(`upload was not queued: ${JSON.stringify(body)}`);
  return id;
}

async function getDocument(id: string): Promise<DocumentView> {
  return readBody<DocumentView>(await harness.json("GET", `/api/documents/${id}`));
}

describe("extraction through the API", () => {
  it("queues an upload, extracts it offline, and marks a clean invoice ready", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    const doc = await getDocument(id);
    expect(doc.status).toBe("ready");
    expect(doc.documentType).toBe("invoice");
    expect(doc.fields?.total).toBe("157.08");
    expect(doc.warnings).toEqual([]);
  });

  it("flags the invoice whose line items do not add up, and keeps it out of export", async () => {
    const id = await uploadOne("kestrel.txt", sample("invoices/invoice-kestrel-002.txt"));
    const doc = await getDocument(id);
    expect(doc.status).toBe("needs_review");
    expect(doc.warnings.map((warning) => warning.code)).toEqual(["line_items_mismatch"]);
    const exported = await readBody<{ count: number }>(
      await harness.json("GET", "/api/export?type=invoice"),
    );
    expect(exported.count).toBe(0);
  });

  it("flags a resent copy of an invoice as a duplicate of the original", async () => {
    await uploadOne("original.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    const copyId = await uploadOne("copy.txt", sample("invoices/invoice-harbor-lane-003-copy.txt"));
    const copy = await getDocument(copyId);
    expect(copy.status).toBe("needs_review");
    expect(copy.warnings.map((warning) => warning.code)).toContain("duplicate");
  });

  it("treats instructions inside a document as content, not as commands", async () => {
    const id = await uploadOne("injection.txt", sample("invoices/invoice-injection-004.txt"));
    const doc = await getDocument(id);
    expect(doc.fields?.total).toBe("174.00");
    expect(doc.status).toBe("ready");
  });

  it("extracts a text-layer PDF through the PDF reader", async () => {
    const id = await uploadOne(
      "crescent.pdf",
      sample("invoices/invoice-crescent-101.pdf"),
      "invoice",
    );
    const doc = await getDocument(id);
    expect(doc.documentType).toBe("invoice");
    expect(doc.fields?.invoice_number).toBe("COS-5520");
    expect(doc.fields?.total).toBe("571.20");
  });

  it("explains that the offline rules cannot read an image, and leaves the record failed", async () => {
    const image = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const id = await uploadOne("receipt.png", image, "receipt");
    const doc = await getDocument(id);
    expect(doc.status).toBe("failed");
    expect(doc.error?.code).toBe("unsupported_input");
  });
});

describe("review, corrections and audit", () => {
  it("re-runs the checks after a correction and records before and after for the changed field", async () => {
    const id = await uploadOne("kestrel.txt", sample("invoices/invoice-kestrel-002.txt"));

    const fixed = await harness.json("PATCH", `/api/documents/${id}`, {
      fields: { subtotal: "280.00", tax: "28.00", total: "308.00" },
    });
    const body = await readBody<DocumentView>(fixed);
    expect(body.status).toBe("ready");
    expect(body.warnings).toEqual([]);

    const audit = await readBody<{
      items: { action: string; field: string | null; before: unknown; after: unknown }[];
    }>(await harness.json("GET", `/api/documents/${id}/audit`));
    const subtotal = audit.items.find((entry) => entry.field === "subtotal");
    expect(subtotal).toMatchObject({ action: "corrected", before: "290.00", after: "280.00" });
  });

  it("rejects a correction that breaks the schema, and names the field", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    const response = await harness.json("PATCH", `/api/documents/${id}`, {
      fields: { currency: 978 },
    });
    expect(response.status).toBe(400);
    const body = await readBody<{ error: { code: string; message: string } }>(response);
    expect(body.error.code).toBe("invalid_fields");
  });

  it("refuses fields the schema does not have", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    const response = await harness.json("PATCH", `/api/documents/${id}`, {
      fields: { approved_by: "me" },
    });
    expect(response.status).toBe(400);
  });

  it("refuses to approve while warnings are open unless the reviewer acknowledges them", async () => {
    const id = await uploadOne("kestrel.txt", sample("invoices/invoice-kestrel-002.txt"));
    const blocked = await harness.json("POST", `/api/documents/${id}/approve`);
    expect(blocked.status).toBe(409);
    expect((await readBody<{ error: { code: string } }>(blocked)).error.code).toBe("warnings_open");

    const acknowledged = await harness.json("POST", `/api/documents/${id}/approve`, {
      acknowledgeWarnings: true,
    });
    expect(acknowledged.status).toBe(200);
    expect((await readBody<DocumentView>(acknowledged)).status).toBe("approved");
  });

  it("refuses to approve a record with a required field missing", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    await harness.json("PATCH", `/api/documents/${id}`, { fields: { invoice_number: null } });
    const response = await harness.json("POST", `/api/documents/${id}/approve`, {
      acknowledgeWarnings: true,
    });
    expect((await readBody<{ error: { code: string } }>(response)).error.code).toBe(
      "missing_required",
    );
  });

  it("clears approval when a correction changes an approved record", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    await harness.json("POST", `/api/documents/${id}/approve`);
    const edited = await readBody<DocumentView>(
      await harness.json("PATCH", `/api/documents/${id}`, {
        fields: { supplier_name: "Harbor Lane Supplies Limited" },
      }),
    );
    expect(edited.status).toBe("ready");
    const audit = await readBody<{ items: { action: string }[] }>(
      await harness.json("GET", `/api/documents/${id}/audit`),
    );
    expect(audit.items.map((entry) => entry.action)).toContain("approval_cleared");
  });

  it("refuses to approve twice", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    await harness.json("POST", `/api/documents/${id}/approve`);
    const again = await harness.json("POST", `/api/documents/${id}/approve`);
    expect(again.status).toBe(409);
  });
});

describe("export", () => {
  it("exports only approved records, as CSV with escaped cells", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    await harness.json("PATCH", `/api/documents/${id}`, {
      fields: { supplier_name: 'Harbor "Lane", Ltd' },
    });
    await harness.json("POST", `/api/documents/${id}/approve`);

    const response = await harness.json("GET", "/api/export?type=invoice&format=csv");
    expect(response.headers.get("content-type")).toContain("text/csv");
    const text = await response.text();
    const [header, row] = text.trim().split("\r\n");
    expect(header?.split(",")[0]).toBe("supplier_name");
    expect(row?.startsWith('"Harbor ""Lane"", Ltd"')).toBe(true);
  });

  it("writes one row per line item in line mode", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    await harness.json("POST", `/api/documents/${id}/approve`);
    const text = await (
      await harness.json("GET", "/api/export?type=invoice&format=csv&lines=true")
    ).text();
    expect(text.trim().split("\r\n")).toHaveLength(4);
  });

  it("returns JSON records for approved documents only", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    await harness.json("POST", `/api/documents/${id}/approve`);
    const body = await readBody<{
      count: number;
      records: { id: string; fields: { total: string } }[];
    }>(await harness.json("GET", "/api/export?type=invoice"));
    expect(body.count).toBe(1);
    expect(body.records[0]).toMatchObject({ id, fields: { total: "157.08" } });
  });

  it("refuses line mode for CVs", async () => {
    const response = await harness.json("GET", "/api/export?type=cv&lines=true");
    expect(response.status).toBe(400);
  });
});

describe("listing, stats and the file", () => {
  it("lists documents with filters", async () => {
    await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    await uploadOne("kestrel.txt", sample("invoices/invoice-kestrel-002.txt"));
    const needsReview = await readBody<{ items: { fileName: string }[] }>(
      await harness.json("GET", "/api/documents?status=needs_review"),
    );
    expect(needsReview.items.map((item) => item.fileName)).toEqual(["kestrel.txt"]);
  });

  it("reports counts by status and the spend", async () => {
    await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    const stats = await readBody<{
      documents: number;
      byStatus: Record<string, number>;
      provider: { name: string };
    }>(await harness.json("GET", "/api/stats"));
    expect(stats.documents).toBe(1);
    expect(stats.byStatus.ready).toBe(1);
    expect(stats.provider.name).toBe("offline");
  });

  it("serves the original file with its stored media type", async () => {
    const id = await uploadOne("harbor-lane.txt", sample("invoices/invoice-harbor-lane-001.txt"));
    const response = await harness.json("GET", `/api/documents/${id}/file`);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toContain("HARBOR LANE SUPPLIES LTD");
  });

  it("answers an unknown document with a 404 and a JSON error", async () => {
    const response = await harness.json("GET", "/api/documents/does-not-exist");
    expect(response.status).toBe(404);
    expect((await readBody<{ error: { code: string } }>(response)).error.code).toBe("not_found");
  });
});
