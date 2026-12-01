import type { AnyFields } from "@doc-extractor/schemas";

/** Reads one top-level field from any document type, for assertions that do not care about the type. */
export function fieldOf(fields: AnyFields, key: string): unknown {
  return (fields as unknown as Record<string, unknown>)[key];
}
