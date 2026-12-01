import { useState, type DragEvent } from "react";
import { api } from "../api.ts";
import type { DocumentType, UploadResult } from "../types.ts";

interface UploadProps {
  onUploaded: () => void;
}

const MESSAGES: Record<UploadResult["status"], string> = {
  queued: "queued for extraction",
  duplicate: "already uploaded, so it was not added again",
  rejected: "not accepted",
};

/** Drag-and-drop or pick several files. Each file gets its own result line. */
export function Upload({ onUploaded }: UploadProps) {
  const [type, setType] = useState<DocumentType | "auto">("auto");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function send(files: File[]) {
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      setResults(await api.upload(files, type));
      onUploaded();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The upload failed.");
    } finally {
      setBusy(false);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void send(Array.from(event.dataTransfer.files));
  }

  return (
    <section className="panel" aria-labelledby="upload-heading">
      <h2 id="upload-heading">Upload documents</h2>
      <div
        className={dragging ? "dropzone dropzone-active" : "dropzone"}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <p>Drop PDF, PNG, JPEG or .txt files here, or</p>
        <label className="button">
          Choose files
          <input
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain"
            className="visually-hidden"
            disabled={busy}
            onChange={(event) => void send(Array.from(event.target.files ?? []))}
          />
        </label>
      </div>
      <div className="field-inline">
        <label htmlFor="upload-type">Document type</label>
        <select
          id="upload-type"
          value={type}
          onChange={(event) => setType(event.target.value as DocumentType | "auto")}
        >
          <option value="auto">Detect automatically</option>
          <option value="invoice">Invoice</option>
          <option value="receipt">Receipt</option>
          <option value="cv">CV</option>
        </select>
      </div>
      {busy ? <p role="status">Uploading…</p> : null}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {results.length > 0 ? (
        <ul className="upload-results" aria-label="Upload results">
          {results.map((result, index) => (
            <li key={`${result.fileName}-${index}`}>
              <strong>{result.fileName}</strong> {result.message ?? MESSAGES[result.status]}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
