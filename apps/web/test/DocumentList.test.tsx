import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentList } from "../src/pages/DocumentList.tsx";

const summary = {
  id: "doc-1",
  fileName: "kestrel.txt",
  status: "needs_review",
  documentType: "invoice",
  warningCount: 1,
  createdAt: "2026-12-01T10:00:00.000Z",
  approvedAt: null,
};

/** A fetch stand-in that answers the list endpoint and records every request. */
function stubFetch(handler: (url: string, init?: RequestInit) => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      calls.push({ url: input, init });
      return Promise.resolve(handler(input, init));
    }),
  );
  return calls;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DocumentList", () => {
  it("lists documents with their status and warning count", async () => {
    stubFetch(() => json({ items: [summary] }));
    render(<DocumentList onOpen={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "kestrel.txt" })).toBeInTheDocument();
    expect(screen.getByText("Needs review", { selector: "span.chip" })).toHaveClass(
      "chip-needs_review",
    );
    expect(screen.getByRole("cell", { name: "1" })).toBeInTheDocument();
  });

  it("asks the server for the filtered status when the filter changes", async () => {
    const calls = stubFetch(() => json({ items: [] }));
    render(<DocumentList onOpen={vi.fn()} />);
    await screen.findByText("No documents match this filter yet.");
    await userEvent.setup().selectOptions(screen.getByLabelText("Status"), "needs_review");
    await waitFor(() => expect(calls.at(-1)?.url).toBe("/api/documents?status=needs_review"));
  });

  it("uploads the chosen files with the chosen type and reports each result", async () => {
    const calls = stubFetch((url, init) => {
      if (init?.method === "POST") {
        return json({ results: [{ fileName: "kestrel.txt", status: "queued", id: "doc-2" }] }, 202);
      }
      return json({ items: [] });
    });
    render(<DocumentList onOpen={vi.fn()} />);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Document type"), "invoice");
    const file = new File(["Invoice number: KL-88310"], "kestrel.txt", { type: "text/plain" });
    await user.upload(screen.getByLabelText(/Choose files/i, { selector: "input" }), file);

    expect(await screen.findByText(/queued for extraction/)).toBeInTheDocument();
    const post = calls.find((call) => call.init?.method === "POST");
    const form = post?.init?.body as FormData;
    expect(form.get("type")).toBe("invoice");
    expect((form.get("file") as File).name).toBe("kestrel.txt");
  });

  it("shows the server's message when the list cannot be loaded", async () => {
    stubFetch(() =>
      json({ error: { code: "internal_error", message: "Something went wrong." } }, 500),
    );
    render(<DocumentList onOpen={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
  });
});
