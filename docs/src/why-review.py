"""Why a human still reviews: what the rules can and cannot check, and the status each path leads to."""
from scene import Scene

c = Scene("why-review", 1240, 610, "Why a person still checks each record")

W, H = 245, 128

c.node(20, 90, W, H, "Model output", ["Fields, plus the words each", "value was read from"], "cloud", "action")
c.node(338, 90, W, H, "Rules check it", ["Arithmetic, dates, formats", "Required fields, duplicates"], "shield", "action")
c.diamond(735, 154, 180, 96, "Any warning?", "decision")
c.node(974, 90, W, H, "Ready", ["Passed every rule", "Still needs a person to approve"], "file", "result")
c.node(656, 300, W, H, "Needs review", ["A person checks each warning", "against the original file"], "person", "note")
c.node(974, 300, W, H, "Person approves", ["The only way to export", "Warnings need a tick first"], "person", "action")
c.node(974, 470, W, H, "Export", ["Approved records only", "CSV or JSON"], "file", "data")

c.link([(20 + W, 90 + H / 2), (338, 90 + H / 2)], "checked", (20 + W + 30, 90 + H / 2 - 12), None)
c.link([(338 + W, 90 + H / 2), (735 - 90, 154)], "result", (338 + W + 28, 90 + H / 2 - 12), None)
c.link([(735, 154 + 48), (735, 300)], "yes", (748, 240), None)
c.link([(735 + 90, 154), (974, 154)], "no", (735 + 90 + 20, 140), None)
c.link([(1096, 90 + H), (1096, 300)], "approve", (1152, 250), None)
c.link([(1096, 300 + H), (1096, 470)], "approved", (1152, 440), None)
c.link([(656 + W, 364), (974, 364)], "fixed", (656 + W + 36, 350), None)

c.note(20, 300, 560, 180, [
    "A supplier name that is spelled correctly but belongs to another invoice.",
    "A date that is valid, but belongs to a different document.",
    "A total that adds up, because the wrong subtotal was read from a blurred scan.",
    "Anything written in a font or layout the model reads badly.",
], title="What the rules cannot see")

c.note(20, 500, 900, 80, [
    "The rules prove the record agrees with itself. They do not prove it agrees with the document.",
    "The reviewer compares the evidence with the original file, and the audit trail records every change.",
], role="note", title="Why a person still checks")

c.finish("The model output and its evidence go through the rules. If any rule raises a warning, or a required "
         "field is empty, the record is needs review and a person checks each warning against the original file. "
         "Otherwise the record is ready, but it is still only exported after a person approves it. The rules cannot "
         "check that a value matches the document, so the reviewer uses the evidence and the original file, and the "
         "audit trail records every change.")
