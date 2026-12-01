import { useCallback, useEffect, useState } from "react";
import { api, type ListFilter } from "../api.ts";
import { StatusChip } from "../components/StatusChip.tsx";
import { Upload } from "../components/Upload.tsx";
import type { DocumentStatus, DocumentSummary, DocumentType } from "../types.ts";

const POLL_MS = 2000;
const IN_FLIGHT: DocumentStatus[] = ["queued", "extracting"];
const EXPORTS: DocumentType[] = ["invoice", "receipt", "cv"];

/** The list of documents with filters, the upload area and the export buttons. */
export function DocumentList({ onOpen }: { onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<ListFilter>({});
  const [items, setItems] = useState<DocumentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const refresh = useCallback(() => setReload((count) => count + 1), []);

  useEffect(() => {
    let cancelled = false;
    api
      .list(filter)
      .then((list) => {
        if (!cancelled) {
          setItems(list);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : "The list could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [filter, reload]);

  // Extraction runs in the background, so keep the list fresh while anything is still in flight.
  const anyInFlight = items?.some((item) => IN_FLIGHT.includes(item.status)) ?? false;
  useEffect(() => {
    if (!anyInFlight) return;
    const timer = setTimeout(refresh, POLL_MS);
    return () => clearTimeout(timer);
  }, [anyInFlight, refresh, items]);

  return (
    <div className="page">
      <Upload onUploaded={refresh} />

      <section className="panel" aria-labelledby="documents-heading">
        <div className="panel-header">
          <h2 id="documents-heading">Documents</h2>
          <div className="filters">
            <label htmlFor="filter-status">Status</label>
            <select
              id="filter-status"
              value={filter.status ?? ""}
              onChange={(event) =>
                setFilter({ ...filter, status: event.target.value as DocumentStatus | "" })
              }
            >
              <option value="">All</option>
              <option value="needs_review">Needs review</option>
              <option value="ready">Ready</option>
              <option value="approved">Approved</option>
              <option value="failed">Failed</option>
              <option value="queued">Queued</option>
            </select>
            <label htmlFor="filter-type">Type</label>
            <select
              id="filter-type"
              value={filter.type ?? ""}
              onChange={(event) =>
                setFilter({ ...filter, type: event.target.value as DocumentType | "" })
              }
            >
              <option value="">All</option>
              <option value="invoice">Invoice</option>
              <option value="receipt">Receipt</option>
              <option value="cv">CV</option>
            </select>
          </div>
        </div>

        {error ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : null}
        {items === null && !error ? <p role="status">Loading…</p> : null}
        {items?.length === 0 ? <p>No documents match this filter yet.</p> : null}
        {items && items.length > 0 ? (
          <table className="documents">
            <thead>
              <tr>
                <th scope="col">File</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col">Warnings</th>
                <th scope="col">Uploaded</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <button type="button" className="link" onClick={() => onOpen(item.id)}>
                      {item.fileName}
                    </button>
                  </td>
                  <td>{item.documentType ?? "Detecting…"}</td>
                  <td>
                    <StatusChip status={item.status} />
                  </td>
                  <td>{item.warningCount}</td>
                  <td>
                    <time dateTime={item.createdAt}>
                      {new Date(item.createdAt).toLocaleString()}
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="export-heading">
        <h2 id="export-heading">Export approved records</h2>
        <ul className="export-list">
          {EXPORTS.map((type) => (
            <li key={type}>
              <span className="export-name">{type === "cv" ? "CVs" : `${type}s`}</span>
              <a href={api.exportUrl(type, "csv", false)} download>
                CSV
              </a>
              <a href={api.exportUrl(type, "json", false)} download>
                JSON
              </a>
              {type === "invoice" || type === "receipt" ? (
                <a href={api.exportUrl(type, "csv", true)} download>
                  CSV, one row per line item
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
