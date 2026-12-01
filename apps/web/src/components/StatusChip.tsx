import type { DocumentStatus } from "../types.ts";

const LABELS: Record<DocumentStatus, string> = {
  queued: "Queued",
  extracting: "Extracting",
  needs_review: "Needs review",
  ready: "Ready",
  approved: "Approved",
  failed: "Failed",
};

export function StatusChip({ status }: { status: DocumentStatus }) {
  return <span className={`chip chip-${status}`}>{LABELS[status]}</span>;
}
