"""Workflow: from an uploaded file to an exported record, with the places where the flow stops.

Order follows apps/api: intake checks the file and its bytes, the job extracts, the rules validate,
a person reviews and approves, and the export takes approved records only.
"""
from scene import Scene

c = Scene("workflow", 1240, 640, "From an uploaded file to an exported record")

W, H = 245, 128
X = [20, 338, 656, 974]
TOP, LOW = 80, 290

# Top row, left to right.
c.node(X[0], TOP, W, H, "Upload", ["One or more files", "PDF, PNG, JPEG or .txt"], "person")
c.node(X[1], TOP, W, H, "Check the file", ["Type read from the bytes", "Size and count limits"], "shield", "action")
c.node(X[2], TOP, W, H, "Duplicate check", ["Same bytes: not stored again", "Same supplier and number: flagged"], "file", "action")
c.node(X[3], TOP, W, H, "Extract", ["Claude reads the document", "or the offline rules read text"], "cloud", "action")

# Bottom row, right to left, so the path reads as one loop.
c.node(X[3], LOW, W, H, "Validate", ["Arithmetic, dates, formats", "Required fields, duplicates"], "shield", "action")
c.node(X[2], LOW, W, H, "Review", ["A person corrects the fields", "Each change is audited"], "person", "action")
c.node(X[1], LOW, W, H, "Approve", ["Warnings need a tick first", "Only a person can approve"], "shield", "action")
c.node(X[0], LOW, W, H, "Export", ["Approved records only", "CSV or JSON"], "file", "data")

mid_top, mid_low = TOP + H / 2, LOW + H / 2
for i, label in enumerate(["file", "checked", "new"]):
    c.link([(X[i] + W, mid_top), (X[i + 1], mid_top)], label, (X[i] + W + 36, mid_top - 12), None)
    c.step(X[i] + W + 36, mid_top + 24, i + 1)
c.link([(X[3] + W / 2, TOP + H), (X[3] + W / 2, LOW)], "result", (X[3] + W / 2 + 44, 252), None)
c.step(X[3] + W / 2 - 24, 248, 4)
for n, (i, label) in enumerate([(3, "checks"), (2, "decision"), (1, "approved")], start=5):
    c.link([(X[i], mid_low), (X[i - 1] + W, mid_low)], label, (X[i] - 36, mid_low - 12), None)
    c.step(X[i] - 36, mid_low + 24, n)

c.note(20, 458, 1200, 150, [
    "Unsupported or oversized file: rejected at upload. The other files in the same batch carry on.",
    "Duplicate bytes: not stored again; the upload points at the existing record.",
    "Validation warnings, or a missing required field: the record becomes needs review, and approval waits for a person.",
    "Spend cap reached (Claude only): new paid work is refused with a clear message. Offline work is never refused.",
    "Failure after retries, or an image sent to the offline rules: the record is marked failed and can be retried.",
], title="Where the flow stops, by design")

c.finish("Steps: a person uploads files; the API checks each file by its bytes and rejects unsupported or oversized "
         "ones; identical bytes are not stored twice; the job extracts the fields with Claude or the offline rules; "
         "the validation rules run on every result; a person reviews and corrects the fields; a person approves; the "
         "export writes approved records only. Stops: unsupported or oversized file, duplicate bytes, validation "
         "warnings, spend cap, and failure after retries.")
