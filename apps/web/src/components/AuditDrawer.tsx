import { useEffect, useState } from "react";
import { api } from "../api.ts";
import type { AuditRow } from "../types.ts";

interface AuditDrawerProps {
  documentId: string;
  onClose: () => void;
}

const ACTIONS: Record<string, string> = {
  uploaded: "Uploaded",
  extracted: "Extracted",
  failed: "Extraction failed",
  corrected: "Corrected",
  approved: "Approved",
  approval_cleared: "Approval cleared",
  retried: "Retry requested",
};

/** Every change to a record, with the value before and after. */
export function AuditDrawer({ documentId, onClose }: AuditDrawerProps) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .audit(documentId)
      .then((items) => {
        if (!cancelled) setRows(items);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : "The history could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  return (
    <aside
      className="drawer"
      role="dialog"
      aria-labelledby="audit-heading"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="drawer-header">
        <h2 id="audit-heading">History</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {rows === null && !error ? <p>Loading…</p> : null}
      {rows?.length === 0 ? <p>No changes yet.</p> : null}
      <ol className="audit-list">
        {rows?.map((row) => (
          <li key={row.id}>
            <time dateTime={row.at}>{new Date(row.at).toLocaleString()}</time>{" "}
            <strong>{describe(row)}</strong>
            {row.action === "corrected" ? (
              <dl className="audit-change">
                <dt>Before</dt>
                <dd>{display(row.before)}</dd>
                <dt>After</dt>
                <dd>{display(row.after)}</dd>
              </dl>
            ) : null}
          </li>
        ))}
      </ol>
    </aside>
  );
}

function describe(row: AuditRow): string {
  const label = ACTIONS[row.action] ?? row.action;
  return row.field ? `${label}: ${row.field.replace(/_/g, " ")}` : label;
}

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "(empty)";
  return typeof value === "string" ? value : JSON.stringify(value);
}
