import type {
  AuditRow,
  DocumentStatus,
  DocumentSummary,
  DocumentType,
  DocumentView,
  UploadResult,
} from "./types.ts";

/** An error the API chose to send: a stable code and a message that is safe to show. */
export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init);
  const body = (await response.json()) as unknown;
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } }).error;
    throw new ApiError(
      error?.code ?? "http_error",
      error?.message ?? `Request failed with status ${response.status}`,
    );
  }
  return body as T;
}

function json(method: string, payload: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) };
}

export interface ListFilter {
  status?: DocumentStatus | "";
  type?: DocumentType | "";
}

export const api = {
  async list(filter: ListFilter): Promise<DocumentSummary[]> {
    const params = new URLSearchParams();
    if (filter.status) params.set("status", filter.status);
    if (filter.type) params.set("type", filter.type);
    const body = await request<{ items: DocumentSummary[] }>(`/documents?${params.toString()}`);
    return body.items;
  },

  get(id: string): Promise<DocumentView> {
    return request<DocumentView>(`/documents/${encodeURIComponent(id)}`);
  },

  async upload(files: File[], type: DocumentType | "auto"): Promise<UploadResult[]> {
    const form = new FormData();
    for (const file of files) form.append("file", file);
    form.append("type", type);
    const body = await request<{ results: UploadResult[] }>("/documents", {
      method: "POST",
      body: form,
    });
    return body.results;
  },

  correct(id: string, fields: Record<string, unknown>): Promise<DocumentView> {
    return request<DocumentView>(`/documents/${encodeURIComponent(id)}`, json("PATCH", { fields }));
  },

  approve(id: string, acknowledgeWarnings: boolean): Promise<DocumentView> {
    return request<DocumentView>(
      `/documents/${encodeURIComponent(id)}/approve`,
      json("POST", { acknowledgeWarnings }),
    );
  },

  retry(id: string): Promise<DocumentView> {
    return request<DocumentView>(`/documents/${encodeURIComponent(id)}/retry`, { method: "POST" });
  },

  async audit(id: string): Promise<AuditRow[]> {
    const body = await request<{ items: AuditRow[] }>(`/documents/${encodeURIComponent(id)}/audit`);
    return body.items;
  },

  exportUrl(type: DocumentType, format: "csv" | "json", lines: boolean): string {
    const params = new URLSearchParams({ type, format });
    if (lines) params.set("lines", "true");
    return `/api/export?${params.toString()}`;
  },
};
