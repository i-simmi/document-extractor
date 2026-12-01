// What a rule-based parse returns: the fields, and the source line for each one.
export interface ParsedDocument<F> {
  fields: F;
  evidence: Record<string, string | null>;
}
