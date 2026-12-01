// Spreadsheets run a cell that starts with = + @ or a tab as a formula. The record text is
// untrusted, so those cells get a leading apostrophe. Negative amounts stay as numbers.
const FORMULA_START = /^[=+@\t\r]/;
const NEGATIVE_NUMBER = /^-\d+(\.\d+)?$/;

export function csvCell(value: string): string {
  const neutral =
    FORMULA_START.test(value) || (value.startsWith("-") && !NEGATIVE_NUMBER.test(value))
      ? `'${value}`
      : value;
  return /[",\r\n]/.test(neutral) ? `"${neutral.replaceAll('"', '""')}"` : neutral;
}

export function csvLine(cells: string[]): string {
  return cells.map(csvCell).join(",");
}
