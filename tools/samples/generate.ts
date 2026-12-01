/**
 * Generates the binary samples: two invoice PDFs with a real text layer, and one receipt image.
 * Every company and person is fictional. The expected values for each file are written by hand
 * beside it (*.expected.json), not produced by this script, so the accuracy check stays honest.
 *
 * Run from the repository root: pnpm samples
 */
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** One printed line on a PDF page: the text and whether it is bold. */
interface Line {
  text: string;
  bold?: boolean;
}

/** Draw lines from the top of an A4 page downwards and return the PDF bytes. */
async function makePdf(lines: Line[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 790;
  for (const line of lines) {
    page.drawText(line.text, { x: 48, y, size: 11, font: line.bold ? bold : regular, color: rgb(0.1, 0.1, 0.1) });
    y -= 18;
  }
  return pdf.save();
}

const crescent: Line[] = [
  { text: "CRESCENT OFFICE SYSTEMS LTD", bold: true },
  { text: "14 Canal Walk, Manchester M1 2AB" },
  { text: "VAT registration: GB 555 0142 90" },
  { text: "" },
  { text: "INVOICE", bold: true },
  { text: "Invoice number: COS-5520" },
  { text: "Invoice date: 2026-04-02" },
  { text: "Due date: 2026-05-02" },
  { text: "Currency: GBP" },
  { text: "Bill to: Tanglewood Dental Practice" },
  { text: "" },
  { text: "Description                  Qty      Unit price      Amount", bold: true },
  { text: "Desk chair (ergonomic)         2         189.00       378.00" },
  { text: "Monitor arm                    4          24.50        98.00" },
  { text: "" },
  { text: "Subtotal: 476.00" },
  { text: "VAT 20%: 95.20" },
  { text: "Total due: 571.20", bold: true },
];

const oakfield: Line[] = [
  { text: "OAKFIELD PRINT SERVICES INC", bold: true },
  { text: "220 Broad Ave, Portland OR 97205" },
  { text: "Tax ID: 93-1184726" },
  { text: "" },
  { text: "INVOICE", bold: true },
  { text: "Invoice number: OPS-2026-17" },
  { text: "Invoice date: 2026-04-10" },
  { text: "Due date: 2026-05-10" },
  { text: "Currency: USD" },
  { text: "" },
  { text: "Description                  Qty      Unit price      Amount", bold: true },
  { text: "Posters A2                   250           1.20       300.00" },
  { text: "" },
  { text: "Subtotal: 300.00" },
  { text: "Tax: 0.00" },
  { text: "Total due: 300.00", bold: true },
];

/** A receipt drawn as an image, so that the offline extractor cannot read it and the Claude path is exercised. */
const quaysideSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="420">
  <rect width="560" height="420" fill="#ffffff"/>
  <g font-family="Arial, Helvetica, sans-serif" fill="#111111">
    <text x="280" y="50" font-size="26" font-weight="bold" text-anchor="middle">QUAYSIDE BAKERY</text>
    <text x="280" y="80" font-size="15" text-anchor="middle">Harbour Road, Plymouth PL4 0HX</text>
    <text x="40" y="130" font-size="16">Date: 2026-03-02   08:15</text>
    <text x="40" y="180" font-size="16">Sourdough loaf      1 x 3.50        3.50</text>
    <text x="40" y="210" font-size="16">Pain au chocolat    2 x 1.90        3.80</text>
    <line x1="40" y1="235" x2="520" y2="235" stroke="#111111"/>
    <text x="40" y="275" font-size="19" font-weight="bold">TOTAL  GBP 7.30</text>
    <text x="40" y="320" font-size="16">Paid by: Contactless</text>
    <text x="280" y="390" font-size="13" text-anchor="middle">Thank you for your visit</text>
  </g>
</svg>`;

const invoicesDir = join(ROOT, "samples", "invoices");
const receiptsDir = join(ROOT, "samples", "receipts");

await writeFile(join(invoicesDir, "invoice-crescent-101.pdf"), await makePdf(crescent));
await writeFile(join(invoicesDir, "invoice-oakfield-102.pdf"), await makePdf(oakfield));
await sharp(Buffer.from(quaysideSvg)).png().toFile(join(receiptsDir, "receipt-quayside-image.png"));
console.log("wrote 2 invoice PDFs and 1 receipt image under samples/");
