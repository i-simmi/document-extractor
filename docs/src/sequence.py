"""Sequence: one document from upload to approval, in the order apps/api runs it."""
from scene import Sequence

s = Sequence("sequence", 1240, 900, "One document, from upload to approval", [
    ("Reviewer", "the browser", "input"),
    ("API", "Hono routes", "action"),
    ("Job queue", "runs in this process", "action"),
    ("Extractor", "Claude or offline rules", "action"),
    ("Database", "SQLite and uploads folder", "data"),
], margin=30, lifeline_end=800)

s.message(0, 1, 170, "POST /api/documents with the file", 1, mono=True)
s.self_call(1, 200, "check type, size and hash", 2)
s.message(1, 4, 255, "insert the record, store the file", 3)
s.message(1, 0, 290, "202: id and status queued", 4, reply=True)
s.message(1, 2, 325, "enqueue(id)", 5, mono=True)
s.message(2, 4, 360, "read the file, mark extracting", 6)
s.message(2, 3, 400, "extract(file, type)", 7, mono=True)
s.message(3, 2, 435, "fields, evidence, token usage", 8, reply=True)
s.self_call(2, 465, "validate, check duplicates", 9)
s.message(2, 4, 520, "save fields, warnings, needs_review", 10)
s.message(0, 1, 570, "PATCH the corrected fields", 11, mono=True)
s.message(1, 4, 605, "re-check, save, audit each change", 12)
s.message(1, 0, 640, "record with the new status", 13, reply=True)
s.message(0, 1, 675, "POST approve", 14, mono=True)
s.message(1, 4, 710, "status approved, audit entry", 15)

s.note(20, 745, 1200, 98, [
    "Nothing leaves the server except the request to the provider. The browser never sees the key.",
    "A failed call is retried with a delay; the record is only marked failed once the attempts run out.",
])

s.finish("UML sequence for one document. The reviewer posts a file to the API. The API checks it and stores the "
         "record as queued, then answers 202. The job reads the file, extracts the fields with the provider, runs the "
         "validation rules and the duplicate check, and saves the result as needs review or ready. The reviewer "
         "corrects a field, the API re-checks and audits the change, and then the reviewer approves the record.")
