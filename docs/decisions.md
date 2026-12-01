# Decisions

Short records of the choices that shaped the code, with the alternatives I looked at.

## 2026-12-01: keep evidence a plain string in the extraction schema

Structured outputs accept 16 union-typed parameters per schema. My first schema made every evidence string nullable as well as every field, which gave 19, and the first live call was rejected. Evidence is now an empty string when there is none, and the provider maps that back to null. I considered dropping evidence altogether, but the reviewer needs it, so I kept it and paid the cost in a slightly odd type. A test counts the union fields for each document type.

## 2026-12-01: TypeScript 6 instead of 7

The brief's stack notes listed TypeScript 7.0.2. typescript-eslint 8.74 refuses to run on TypeScript 7 at all, so lint could not run. I pinned TypeScript 6.0.3, the newest 6.x, and will move to 7 when typescript-eslint supports it.

## 2026-12-01: one extraction interface, with offline rules as a real second implementation

The API depends on `ExtractionProvider`. The Claude provider and the offline rules both implement it, and both results go through the same validation. The offline rules are not a model and are labelled as such in the UI. I considered only a fake for tests, but a keyless demo needs something that really extracts text, and the offline rules are that. They refuse images instead of guessing.

## 2026-12-01: node:sqlite and an in-process queue

The brief allowed SQLite through `node:sqlite`, which needs no native build and no server, so the whole product starts with one command. The queue is a small class in the API process. A durable external queue such as Redis or BullMQ would survive a restart without re-queuing, but it adds a service to run for a tool that handles one reviewer's batches. Recovery re-queues interrupted work on startup.

## 2026-12-01: duplicates are checked twice, at different points

Identical bytes are caught at upload, before any model call, so an accidental re-upload costs nothing. The same supplier and invoice number are caught after extraction, because a resent copy has different bytes. I considered a fuzzy match on the whole text, but a supplier and number match is exact, easy to explain to a reviewer, and cheap.

## 2026-12-01: approval with open warnings needs a tick

The keyboard shortcut approves and moves on. If a shortcut could approve through warnings, a reviewer would learn to press it without reading. So approval with open warnings needs a visible confirmation, both in the form and in the API (`acknowledgeWarnings`). The API refuses approval while a required field is empty, whatever the reviewer says.

## 2026-12-01: day-first dates in the offline rules

Slash dates such as 05/02/2026 are read as day then month, which matches the samples and the UK and European invoices I expect. A US invoice would be misread. I did not try to guess from the rest of the document, because a wrong guess is worse than a visible date the reviewer can fix.
