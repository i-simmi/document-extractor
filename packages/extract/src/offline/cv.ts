import type { CvFields, EducationEntry, WorkEntry } from "@doc-extractor/schemas";
import { evidenceOf, firstLine, labelled, sectionLines, type Found } from "./helpers.ts";
import { supplierName } from "./invoice.ts";
import type { ParsedDocument } from "./parsed.ts";

const WORK_LINE = /^(.+?)\s*\|\s*(.+?)\s*\|\s*(\S+)\s+to\s+(\S+)\s*$/i;
const EDUCATION_LINE = /^(.+?)\s*\|\s*(.+?)\s*\|\s*(\S+)\s*$/;
const MAX_SUMMARY = 300;

export function parseCv(text: string): ParsedDocument<CvFields> {
  const name = supplierName(text);
  const email = firstLine(text, /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/);
  const phone = labelled(text, /^\s*phone\s*:\s*(.+?)\s*$/i);
  const location = labelled(text, /^\s*location\s*:\s*(.+?)\s*$/i);
  const summary = section(text, /^(profile|summary|personal statement)$/i);
  const skills = section(text, /^skills$/i);
  const work = section(text, /^(work experience|experience)$/i);
  const education = section(text, /^education$/i);

  const skillNames = (skills?.value ?? [])
    .flatMap((line) => line.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  const workHistory = (work?.value ?? []).flatMap((line): WorkEntry[] => {
    const match = WORK_LINE.exec(line);
    if (!match) return [];
    return [
      {
        title: match[1] ?? null,
        company: match[2] ?? null,
        start: match[3] ?? null,
        end: match[4] ?? null,
      },
    ];
  });
  const educationHistory = (education?.value ?? []).flatMap((line): EducationEntry[] => {
    const match = EDUCATION_LINE.exec(line);
    if (!match) return [];
    return [
      { qualification: match[1] ?? null, institution: match[2] ?? null, end: match[3] ?? null },
    ];
  });

  const fields: CvFields = {
    name: name?.value ?? null,
    email: email?.match[1] ?? null,
    phone: phone?.value ?? null,
    location: location?.value ?? null,
    summary: summary ? summary.value.join(" ").slice(0, MAX_SUMMARY) : null,
    skills: skillNames,
    work_history: workHistory,
    education: educationHistory,
  };
  const evidence = {
    name: name?.evidence ?? null,
    email: email ? evidenceOf(email.line) : null,
    phone: phone?.evidence ?? null,
    location: location?.evidence ?? null,
    summary: summary?.evidence ?? null,
    skills: skills?.evidence ?? null,
    work_history: work?.evidence ?? null,
    education: education?.evidence ?? null,
  };
  return { fields, evidence };
}

function section(
  text: string,
  heading: RegExp,
): (Found<string[]> & { evidence: string }) | undefined {
  const body = sectionLines(text, heading);
  const first = body[0];
  return first === undefined ? undefined : { value: body, evidence: evidenceOf(first) };
}
