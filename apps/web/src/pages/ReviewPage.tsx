import { useEffect, useState } from "react";
import { api, ApiError } from "../api.ts";
import { AuditDrawer } from "../components/AuditDrawer.tsx";
import { DocumentViewer } from "../components/DocumentViewer.tsx";
import { ReviewForm } from "../components/ReviewForm.tsx";
import { StatusChip } from "../components/StatusChip.tsx";
import type { DocumentView } from "../types.ts";

interface ReviewPageProps {
  id: string;
  onNavigate: (path: string) => void;
}

/** The review screen: the original on the left, the generated form on the right, history on demand. */
export function ReviewPage({ id, onNavigate }: ReviewPageProps) {
  const [doc, setDoc] = useState<DocumentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get(id)
      .then((loaded) => {
        if (!cancelled) setDoc(loaded);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageOf(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [id, version]);

  /** Saves the changes, then approves when the record allows it; returns the saved document. */
  async function saveThenApprove(
    changes: Record<string, unknown>,
    approve: boolean,
  ): Promise<DocumentView | null> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let current = doc;
      if (Object.keys(changes).length > 0) current = await api.correct(id, changes);
      if (approve && current) {
        current = await api.approve(id, acknowledged);
        setNotice("Approved.");
      } else if (!approve) {
        setNotice("Changes saved.");
      }
      setDoc(current);
      return current;
    } catch (caught) {
      setError(messageOf(caught));
      setVersion((count) => count + 1);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function approveAndNext(changes: Record<string, unknown>) {
    const saved = await saveThenApprove(changes, true);
    if (!saved || saved.status !== "approved") return;
    const pending = await api.list({ status: "needs_review" }).catch(() => []);
    const next = pending.find((item) => item.id !== id);
    onNavigate(next ? `/documents/${next.id}` : "/");
  }

  if (error && !doc) {
    return (
      <div className="page">
        <p role="alert" className="error">
          {error}
        </p>
        <button type="button" onClick={() => onNavigate("/")}>
          Back to the list
        </button>
      </div>
    );
  }
  if (!doc)
    return (
      <p role="status" className="page">
        Loading…
      </p>
    );

  const canReview =
    doc.documentType !== null &&
    (doc.status === "needs_review" || doc.status === "ready" || doc.status === "approved");

  return (
    <div className="page review">
      <header className="review-header">
        <button type="button" onClick={() => onNavigate("/")}>
          Back to the list
        </button>
        <h1>{doc.fileName}</h1>
        <StatusChip status={doc.status} />
        <button type="button" onClick={() => setHistoryOpen(true)}>
          History
        </button>
      </header>

      {notice ? (
        <p role="status" className="notice">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}

      {doc.status === "failed" ? (
        <section className="panel" aria-label="Extraction failed">
          <p>{doc.error?.message ?? "Extraction failed."}</p>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.retry(id);
                setVersion((count) => count + 1);
              } catch (caught) {
                setError(messageOf(caught));
              } finally {
                setBusy(false);
              }
            }}
          >
            Retry extraction
          </button>
        </section>
      ) : null}

      <div className="review-grid">
        <DocumentViewer fileUrl={doc.fileUrl} mediaType={doc.mediaType} fileName={doc.fileName} />
        <div className="review-side">
          {canReview && doc.documentType && doc.fields ? (
            <>
              {doc.warnings.length > 0 ? (
                <p className="warning-summary" role="status">
                  {doc.warnings.length} {doc.warnings.length === 1 ? "warning" : "warnings"} to
                  check before approving.
                </p>
              ) : null}
              <ReviewForm
                key={`${doc.id}-${doc.updatedAt}`}
                documentType={doc.documentType}
                fields={doc.fields}
                evidence={doc.evidence ?? {}}
                warnings={doc.warnings}
                busy={busy}
                acknowledged={acknowledged}
                onAcknowledge={setAcknowledged}
                onSave={(changes) => void saveThenApprove(changes, false)}
                onApproveNext={(changes) => void approveAndNext(changes)}
              />
            </>
          ) : (
            <p>This document has no fields to review yet. It is {doc.status.replace("_", " ")}.</p>
          )}
        </div>
      </div>

      {historyOpen ? <AuditDrawer documentId={id} onClose={() => setHistoryOpen(false)} /> : null}
    </div>
  );
}

function messageOf(caught: unknown): string {
  if (caught instanceof ApiError) return caught.message;
  return caught instanceof Error ? caught.message : "Something went wrong.";
}
