// Columns live next to the schemas so the export cannot drift from the form. Quoting is the API's job.
import { type AnyFields, type DocumentType, type LineItem, fieldKeys } from "./documents.ts";

const LINE_COLUMNS = [
  "line_description",
  "line_quantity",
  "line_unit_price",
  "line_amount",
] as const;

const LIST_KEYS = new Set(["line_items", "items", "skills", "work_history", "education"]);

export function exportColumns(type: DocumentType, lineMode: boolean): string[] {
  const scalar = fieldKeys(type).filter((key) => !LIST_KEYS.has(key));
  if (type === "cv") {
    return [...scalar, "skills", "work_history", "education"];
  }
  if (lineMode) {
    return [...scalar, ...LINE_COLUMNS];
  }
  return [...scalar, "line_count"];
}

interface CvLists {
  skills: string[];
  work_history: {
    title: string | null;
    company: string | null;
    start: string | null;
    end: string | null;
  }[];
  education: { qualification: string | null; institution: string | null; end: string | null }[];
}

// Line mode repeats the header fields on every line row, so each row can be filtered on its own.
export function exportRows(
  type: DocumentType,
  fields: AnyFields,
  lineMode: boolean,
): Record<string, string>[] {
  const record = fields as unknown as Record<string, unknown>;
  const scalar: Record<string, string> = {};
  for (const key of fieldKeys(type)) {
    if (!LIST_KEYS.has(key)) scalar[key] = textOf(record[key]);
  }

  if (type === "cv") {
    const cv = fields as unknown as CvLists;
    return [
      {
        ...scalar,
        skills: cv.skills.join("; "),
        // Each job and qualification is one readable phrase, so the CSV stays one row per person.
        work_history: cv.work_history
          .map(
            (job) =>
              `${textOf(job.title)} at ${textOf(job.company)} (${textOf(job.start)} to ${textOf(job.end)})`,
          )
          .join("; "),
        education: cv.education
          .map(
            (edu) =>
              `${textOf(edu.qualification)}, ${textOf(edu.institution)} (${textOf(edu.end)})`,
          )
          .join("; "),
      },
    ];
  }

  const lines = (record[type === "invoice" ? "line_items" : "items"] ?? []) as LineItem[];
  if (!lineMode) {
    return [{ ...scalar, line_count: String(lines.length) }];
  }
  if (lines.length === 0) {
    return [
      { ...scalar, line_description: "", line_quantity: "", line_unit_price: "", line_amount: "" },
    ];
  }
  return lines.map((line) => ({
    ...scalar,
    line_description: textOf(line.description),
    line_quantity: textOf(line.quantity),
    line_unit_price: textOf(line.unit_price),
    line_amount: textOf(line.amount),
  }));
}

/** A nullable field as CSV text: null becomes an empty cell. */
function textOf(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}
