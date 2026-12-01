import { createHash, randomUUID } from "node:crypto";
import type { RequestedType } from "../db/repository.ts";
import type { Services } from "../http/types.ts";
import { detectFile } from "./detect.ts";

export type IntakeResult =
  | { fileName: string; status: "queued"; id: string }
  | { fileName: string; status: "duplicate"; id: string; duplicateOf: string }
  | { fileName: string; status: "rejected"; code: string; message: string };

/**
 * Stores each uploaded file and queues its extraction. A file is rejected on its own, so one bad
 * file in a batch does not stop the others. Identical bytes are not stored or extracted twice.
 */
export async function intakeFiles(
  services: Services,
  files: File[],
  requested: RequestedType,
): Promise<IntakeResult[]> {
  const results: IntakeResult[] = [];
  for (const file of files) {
    results.push(await intakeOne(services, file, requested));
  }
  return results;
}

async function intakeOne(
  services: Services,
  file: File,
  requested: RequestedType,
): Promise<IntakeResult> {
  const { config, repo, files, queue, now } = services;
  const limit = config.MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size === 0) return rejected(file, "empty", "The file is empty.");
  if (file.size > limit)
    return rejected(file, "too_large", `Files must be ${config.MAX_UPLOAD_MB} MB or smaller.`);

  const bytes = Buffer.from(await file.arrayBuffer());
  const detected = detectFile(bytes, file.name);
  if (!detected) {
    return rejected(
      file,
      "unsupported_type",
      "Only PDF, PNG, JPEG and plain .txt files are accepted.",
    );
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const existing = repo.findBySha256(sha256);
  if (existing) {
    return { fileName: file.name, status: "duplicate", id: existing.id, duplicateOf: existing.id };
  }

  const storageKey = await files.save(`${sha256}.${detected.extension}`, bytes);
  const id = randomUUID();
  const timestamp = now().toISOString();
  repo.insert({
    id,
    fileName: file.name,
    mediaType: detected.mediaType,
    kind: detected.kind,
    sizeBytes: bytes.length,
    sha256,
    storageKey,
    requestedType: requested,
    now: timestamp,
  });
  repo.addAudit([
    {
      documentId: id,
      at: timestamp,
      actor: "reviewer",
      action: "uploaded",
      field: null,
      before: null,
      after: { fileName: file.name },
    },
  ]);
  queue.enqueue(id);
  return { fileName: file.name, status: "queued", id };
}

function rejected(file: File, code: string, message: string): IntakeResult {
  return { fileName: file.name, status: "rejected", code, message };
}
