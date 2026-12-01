"""Architecture: the parts of the product, what talks to what, and where the key lives.

Matches apps/api, packages/extract and packages/schemas as built.
"""
from scene import Scene

c = Scene("architecture", 1240, 660, "The parts and where the key lives")

W, H = 245, 128
X = [20, 338, 656, 974]
TOP, MID, LOW = 90, 300, 480

# Row one: the request path, left to right.
c.node(X[0], TOP, W, H, "Review web app", ["React and Vite", "Talks to /api only"], "browser", "input")
c.node(X[1], TOP, W, H, "API server", ["Hono routes, limits, headers", "Writes records and files"], "module", "action")
c.node(X[2], TOP, W, H, "Job queue", ["Runs jobs a few at a time", "Retries with backoff"], "process", "action")

# Row two: the single source of truth, the database, the checks and the provider.
c.node(X[0], MID, W, H, "Schemas", ["One definition for the model", "output, checks, form and CSV"], "file", "data")
c.store(X[1], MID - 4, W, H + 8, "SQLite database", ["documents, audit, spend"])
c.node(X[2], MID, W, H, "Validation rules", ["Run on every result", "Arithmetic, dates, formats"], "shield", "action")
c.node(X[3], MID, W, H, "Extraction provider", ["Claude, or the offline rules", "Same result shape"], "cloud", "action")

# Row three: files on disk and the outside service.
c.store(X[1], LOW - 4, W, H + 8, "Uploads folder", ["Original files, named by hash"])
c.note(620, LOW, 300, 128, [
    "ANTHROPIC_API_KEY is read once at startup",
    "from the server environment or .env.",
    "It is never sent to the browser, never in a",
    "response, and never written to the log.",
], role="note", title="Where the key lives")
c.node(X[3], LOW, W, H, "Anthropic API", ["Messages API, schema-bound", "Called from the server only"], "cloud", "ghost")

c.link([(X[0] + W, TOP + H / 2), (X[1], TOP + H / 2)], "JSON", (X[0] + W + 36, TOP + H / 2 - 12), None)
c.link([(X[1] + W, TOP + H / 2), (X[2], TOP + H / 2)], "enqueue", (X[1] + W + 30, TOP + H / 2 - 12), None)
c.link([(X[2] + W, TOP + H / 2), (X[3] + W / 2, TOP + H / 2), (X[3] + W / 2, MID)], "extract", (X[3] - 26, TOP + H / 2 - 12), None)
c.link([(X[2] + W / 2 + 40, TOP + H), (X[2] + W / 2 + 40, MID)], "validate", (X[2] + W / 2 + 96, 262), None)
c.link([(X[1] + W / 2, TOP + H), (X[1] + W / 2, MID - 4)], "records", (X[1] + W / 2 + 54, 262), None)
c.link([(X[0] + W / 2, MID), (X[0] + W / 2, TOP + H)], "form, CSV", (X[0] + W / 2 + 62, 262), None, dashed=True)
c.link([(X[3] + W / 2, MID + H), (X[3] + W / 2, LOW)], "key in header", (X[3] + W / 2 + 62, 452), None)
c.link([(X[1] + W / 2, MID + H + 4), (X[1] + W / 2, LOW - 4)], "file key", (X[1] + W / 2 + 56, 452), None, dashed=True)

c.finish("Architecture. The review web app talks only to the API over JSON. The API writes records to SQLite and "
         "original files to an uploads folder, and hands each document to the job queue. The job reads the file, asks "
         "the extraction provider (Claude or the offline rules) for fields and evidence, and runs the validation rules "
         "on the result. The schemas package defines the fields for the model, the checks, the review form and the CSV "
         "columns. The Anthropic key is read once at startup on the server and is never sent to the browser.")
