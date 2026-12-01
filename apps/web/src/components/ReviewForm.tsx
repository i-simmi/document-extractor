import { useState, type KeyboardEvent } from "react";
import {
  type ColumnSpec,
  type DocumentType,
  type FieldSpec,
  fieldSpecs,
  requiredForExport,
} from "@doc-extractor/schemas";
import type { Warning } from "../types.ts";

type Row = Record<string, string>;

/** What the inputs show: text for plain fields, comma text for lists, text rows for repeating groups. */
type Draft = Record<string, string | Row[]>;

export interface ReviewFormProps {
  documentType: DocumentType;
  fields: Record<string, unknown>;
  evidence: Record<string, string | null>;
  warnings: Warning[];
  busy: boolean;
  acknowledged: boolean;
  onAcknowledge: (value: boolean) => void;
  onSave: (changes: Record<string, unknown>) => void;
  onApproveNext: (changes: Record<string, unknown>) => void;
}

/** A form generated from the field specs in the schemas package. Tab moves through it in order. */
export function ReviewForm({
  documentType,
  fields,
  evidence,
  warnings,
  busy,
  acknowledged,
  onAcknowledge,
  onSave,
  onApproveNext,
}: ReviewFormProps) {
  const specs = fieldSpecs[documentType];
  const required = new Set(requiredForExport[documentType]);
  const [draft, setDraft] = useState<Draft>(() => toDraft(specs, fields));
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  const changes = () => diff(specs, fields, draft);
  const hasChanges = Object.keys(changes()).length > 0;

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onApproveNext(changes());
    }
  }

  return (
    <form
      className="review-form"
      aria-label="Extracted fields"
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(changes());
      }}
    >
      {specs.map((spec) => {
        const id = `field-${spec.key}`;
        const fieldWarnings = warnings.filter((warning) => warning.field === spec.key);
        const showEvidence = focusedKey === spec.key && Boolean(evidence[spec.key]);
        const describedBy = [
          ...fieldWarnings.map((_, index) => `${id}-warning-${index}`),
          ...(showEvidence ? [`${id}-evidence`] : []),
        ].join(" ");
        const label = (
          <>
            {spec.label}
            {required.has(spec.key) ? <span className="required"> (needed for export)</span> : null}
          </>
        );
        const onFocus = () => setFocusedKey(spec.key);
        const onBlur = () => setFocusedKey(null);

        return (
          <div className="field" key={spec.key}>
            {spec.kind === "rows" ? (
              <div role="group" aria-labelledby={`${id}-label`}>
                <span id={`${id}-label`} className="field-label">
                  {label}
                </span>
                <RowsEditor
                  spec={spec}
                  rows={(draft[spec.key] as Row[] | undefined) ?? []}
                  warnings={warnings}
                  onChange={(rows) => setDraft({ ...draft, [spec.key]: rows })}
                  onFocus={onFocus}
                  onBlur={onBlur}
                />
              </div>
            ) : (
              <>
                <label htmlFor={id} className="field-label">
                  {label}
                </label>
                <ScalarInput
                  id={id}
                  spec={spec}
                  value={(draft[spec.key] as string | undefined) ?? ""}
                  describedBy={describedBy || undefined}
                  invalid={fieldWarnings.length > 0}
                  onChange={(value) => setDraft({ ...draft, [spec.key]: value })}
                  onFocus={onFocus}
                  onBlur={onBlur}
                />
              </>
            )}
            {fieldWarnings.map((warning, index) => (
              <p key={index} id={`${id}-warning-${index}`} className="warning">
                {warning.message}
              </p>
            ))}
            {showEvidence ? (
              <p id={`${id}-evidence`} className="evidence">
                Read from: <q>{evidence[spec.key]}</q>
              </p>
            ) : null}
          </div>
        );
      })}
      <div className="form-actions">
        <button type="submit" disabled={!hasChanges || busy}>
          Save changes
        </button>
        {warnings.length > 0 ? (
          <label className="acknowledge">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => onAcknowledge(event.target.checked)}
            />
            I have checked the {warnings.length} {warnings.length === 1 ? "warning" : "warnings"}
          </label>
        ) : null}
        <button
          type="button"
          disabled={busy || (warnings.length > 0 && !acknowledged)}
          onClick={() => onApproveNext(changes())}
          aria-keyshortcuts="Control+Enter Meta+Enter"
        >
          Approve and next
        </button>
        <span className="hint">Ctrl+Enter approves this document and opens the next one.</span>
      </div>
    </form>
  );
}

interface ScalarInputProps {
  id: string;
  spec: FieldSpec;
  value: string;
  describedBy: string | undefined;
  invalid: boolean;
  onChange: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}

function ScalarInput({
  id,
  spec,
  value,
  describedBy,
  invalid,
  onChange,
  onFocus,
  onBlur,
}: ScalarInputProps) {
  const shared = {
    id,
    value,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    onFocus,
    onBlur,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
  };
  if (spec.kind === "multiline") return <textarea rows={4} {...shared} />;
  if (spec.kind === "list")
    return <input type="text" placeholder="Separate with commas" {...shared} />;
  return (
    <input
      type={inputType(spec.kind)}
      inputMode={spec.kind === "money" ? "decimal" : undefined}
      {...shared}
    />
  );
}

interface RowsEditorProps {
  spec: FieldSpec;
  rows: Row[];
  warnings: Warning[];
  onChange: (rows: Row[]) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** A repeating group such as line items: one row per item, one input per column. */
function RowsEditor({ spec, rows, warnings, onChange, onFocus, onBlur }: RowsEditorProps) {
  const columns = spec.columns ?? [];

  return (
    <div className="rows">
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                {column.label}
              </th>
            ))}
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {columns.map((column) => {
                const id = `field-${spec.key}-${rowIndex}-${column.key}`;
                const cellWarnings = warnings.filter(
                  (warning) => warning.field === `${spec.key}[${rowIndex}].${column.key}`,
                );
                return (
                  <td key={column.key}>
                    <input
                      id={id}
                      type="text"
                      inputMode={column.kind === "money" ? "decimal" : undefined}
                      aria-label={`${spec.label} ${rowIndex + 1}, ${column.label}`}
                      value={row[column.key] ?? ""}
                      onFocus={onFocus}
                      onBlur={onBlur}
                      aria-invalid={cellWarnings.length > 0 || undefined}
                      aria-describedby={cellWarnings.length > 0 ? `${id}-warning` : undefined}
                      onChange={(event) =>
                        onChange(replaceCell(rows, rowIndex, column, event.target.value))
                      }
                    />
                    {cellWarnings.map((warning, index) => (
                      <span key={index} id={`${id}-warning`} className="warning">
                        {warning.message}
                      </span>
                    ))}
                  </td>
                );
              })}
              <td>
                <button
                  type="button"
                  onClick={() => onChange(rows.filter((_, index) => index !== rowIndex))}
                >
                  Remove row
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={() => onChange([...rows, emptyRow(columns)])}>
        Add {spec.label.toLowerCase()} row
      </button>
    </div>
  );
}

function replaceCell(rows: Row[], rowIndex: number, column: ColumnSpec, value: string): Row[] {
  return rows.map((row, index) => (index === rowIndex ? { ...row, [column.key]: value } : row));
}

function emptyRow(columns: ColumnSpec[]): Row {
  return Object.fromEntries(columns.map((column) => [column.key, ""]));
}

function inputType(kind: FieldSpec["kind"]): string {
  switch (kind) {
    case "date":
      return "date";
    case "email":
      return "email";
    case "phone":
      return "tel";
    default:
      return "text";
  }
}

/** Stored values to the draft the inputs show. */
function toDraft(specs: FieldSpec[], fields: Record<string, unknown>): Draft {
  const draft: Draft = {};
  for (const spec of specs) {
    const value = fields[spec.key];
    if (spec.kind === "rows") {
      draft[spec.key] = ((value as Record<string, unknown>[] | null) ?? []).map((row) =>
        Object.fromEntries(
          (spec.columns ?? []).map((column) => [column.key, asText(row[column.key])]),
        ),
      );
    } else if (spec.kind === "list") {
      draft[spec.key] = ((value as string[] | null) ?? []).join(", ");
    } else {
      draft[spec.key] = asText(value);
    }
  }
  return draft;
}

/** The draft back to stored values: blank becomes null, a comma list becomes an array. */
function toStored(spec: FieldSpec, value: string | Row[] | undefined): unknown {
  if (spec.kind === "rows") {
    return ((value as Row[] | undefined) ?? []).map((row) =>
      Object.fromEntries(
        (spec.columns ?? []).map((column) => [column.key, blankToNull(row[column.key])]),
      ),
    );
  }
  if (spec.kind === "list") {
    return String(value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
  }
  return blankToNull(value as string | undefined);
}

/** Only the fields whose stored value changed, so the server receives exactly the corrections. */
function diff(
  specs: FieldSpec[],
  fields: Record<string, unknown>,
  draft: Draft,
): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const spec of specs) {
    const next = toStored(spec, draft[spec.key]);
    if (JSON.stringify(next) !== JSON.stringify(original(spec, fields[spec.key])))
      changes[spec.key] = next;
  }
  return changes;
}

/** The original value in the shape toStored returns, so an untouched field is not sent back. */
function original(spec: FieldSpec, value: unknown): unknown {
  if (spec.kind === "list") return (value as string[] | null) ?? [];
  if (spec.kind === "rows") {
    return ((value as Record<string, unknown>[] | null) ?? []).map((row) =>
      Object.fromEntries(
        (spec.columns ?? []).map((column) => [column.key, asNullable(row[column.key])]),
      ),
    );
  }
  return asNullable(value);
}

function asText(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

function asNullable(value: unknown): string | null {
  return value === null || value === undefined || value === "" ? null : String(value);
}

function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}
