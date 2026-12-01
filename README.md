# Document Extractor

[![ci](https://github.com/i-simmi/document-extractor/actions/workflows/ci.yml/badge.svg)](https://github.com/i-simmi/document-extractor/actions/workflows/ci.yml)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

I built this to turn invoices, receipts and CVs into records that a person can check and export. An accounts or HR person uploads a batch of documents, the app reads the fields, checks them with rules that do not trust the model, and shows each record next to the original file. The reviewer corrects anything wrong, approves the record, and exports the approved rows as CSV or JSON.

![Workflow from upload to export, with the places where the flow stops](docs/workflow.svg)

## Quick start

You need Node 24 and pnpm 12 (the version is pinned in `package.json`).

Without a key, the app runs on the offline rules. That path is a stand-in for a model: it only reads text and PDFs that have a text layer, and only finds values printed under a known label.

```bash
pnpm install
pnpm dev          # API on http://localhost:8789, web app on http://localhost:5173
pnpm test         # every test, no key and no network needed
```

With a Claude key, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. Restart `pnpm dev`. The header of the page then says it is extracting with Claude. The default model is `claude-haiku-5-5`; set `ANTHROPIC_MODEL=claude-sonnet-5-5` or `claude-opus-5-5` to use a larger one.

To run the built app on one port, use `pnpm build` and then `pnpm start`. The API serves the built web app from `apps/web/dist`.

With Docker:

```bash
docker compose up --build   # API and web app on http://localhost:8789
```

The sample documents are in `samples/`. `pnpm samples` regenerates the two invoice PDFs and the receipt image from `tools/samples/generate.ts`.

## What it does

Uploads take PDF, PNG, JPEG and `.txt` files, several at a time. The type of each file is read from its bytes, not its name, so a PDF renamed to `.txt` is still a PDF. A file over the size limit, an unknown type or an empty file is rejected on its own, and the rest of the batch continues.

Each document is extracted in the background. The model is asked for a JSON answer that matches the schema for its type. Every field can be empty: the model is told to return `null` rather than guess. Each field also gets an evidence string, the words the value was read from, and the review screen shows it when the field has focus.

Every result goes through the same validation rules, whichever provider produced it:

- line amounts equal quantity times unit price, and line items add up to the subtotal;
- subtotal plus tax equals the total, with one minor unit of rounding allowed for each line;
- dates are real calendar dates, in a plausible range, and a due date is not before the invoice date;
- currency codes are ISO 4217, and emails and phone numbers look like emails and phone numbers;
- required fields for export are present.

A record with any warning, or a missing required field, is `needs review`. Otherwise it is `ready`. A second copy of an invoice, with the same supplier and invoice number but different bytes, gets a duplicate warning. The same bytes are not stored twice at all.

On the review screen the original document is on the left: the PDF or image viewer, or the text. The form is built from the same field definitions as the schema, so a warning sits under the field it belongs to. Tab moves through the fields in order. Ctrl+Enter saves any changes, approves the record and opens the next one that needs review. Approving a record with open warnings needs a tick first, so the decision stays with the reviewer. Every change is written to a history with the value before and after, and the history opens in a drawer.

Export gives approved records only. The CSV escapes quotes and line breaks, and it neutralises cells that a spreadsheet would run as formulas. Invoices and receipts can also export one row per line item.

## Architecture

![The parts of the product and where the key lives](docs/architecture.svg)

The web app talks only to the API. The API writes records to SQLite and original files to a folder named by their hash. Each upload becomes a job on an in-process queue that runs two at a time. The job reads the file, asks the provider for fields and evidence, runs the validation rules, and saves the result.

The schemas package is the single source of truth. The same Zod definitions give the structured output the model must return, the server-side check of that output, the rows and cells of the review form, and the CSV columns. Adding a field means editing one file.

The extraction provider is an interface with two implementations, Claude and offline. The rest of the code cannot tell which one ran, except that the result says so.

The Anthropic key is read once at startup from the environment or `.env`. The browser never receives it, no response includes it, and the logs do not write it.

Here is one document from upload to approval:

![Sequence of one document from upload to approval](docs/sequence.svg)

## Why a person still reviews

The rules can check that a record agrees with itself. They cannot check that it agrees with the document. A supplier name can be spelled correctly and still belong to the wrong invoice, and a subtotal read from a blurred scan can add up to a total that is also wrong. So a record that passes the rules is still only `ready`, and it is exported only after a person approves it.

![Why a person still checks each record](docs/why-review.svg)

## Configuration

| Variable                | Default                 | What it does                                                                                                                                                           |
| ----------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`     | unset                   | Turns on the Claude provider. Empty means the offline rules.                                                                                                           |
| `ANTHROPIC_MODEL`       | `claude-haiku-5-5`      | The model used for extraction and classification.                                                                                                                      |
| `ANTHROPIC_TIMEOUT_MS`  | `60000`                 | Timeout for each call to the API.                                                                                                                                      |
| `PORT`                  | `8789`                  | Port the API listens on.                                                                                                                                               |
| `LOG_LEVEL`             | `info`                  | Pino level: `fatal` to `trace`, or `silent`.                                                                                                                           |
| `DATA_DIR`              | `./data`                | Holds `documents.db` and `uploads/`. The path is relative to where the server starts: `apps/api` with `pnpm dev`, the repository root with `pnpm start` and in Docker. |
| `WEB_DIST_DIR`          | `apps/web/dist`         | Built web app to serve from the API, if the folder exists.                                                                                                             |
| `CORS_ORIGINS`          | `http://localhost:5173` | Comma-separated browser origins allowed to call `/api`.                                                                                                                |
| `MAX_UPLOAD_MB`         | `10`                    | Largest accepted file.                                                                                                                                                 |
| `MAX_FILES_PER_UPLOAD`  | `20`                    | Most files in one upload request. The request body limit is the per-file limit times this number.                                                                      |
| `RATE_LIMIT_PER_MINUTE` | `30`                    | Write requests per client address per minute.                                                                                                                          |
| `DAILY_SPEND_CAP_USD`   | `2`                     | Claude spend per UTC day. Once reached, new paid work gets HTTP 429.                                                                                                   |
| `QUEUE_CONCURRENCY`     | `2`                     | Extraction jobs running at once.                                                                                                                                       |
| `MAX_ATTEMPTS`          | `3`                     | Attempts for one extraction before it is marked failed.                                                                                                                |
| `RETRY_BASE_DELAY_MS`   | `2000`                  | First retry delay; each later retry waits twice as long.                                                                                                               |

The server reads all of these once at startup. A bad value stops it with the variable name in the message.

## Safety and cost

Uploads are checked by their bytes, by size and by count. The body limit is the per-file limit times the file count, and a request over that is refused before it is read. The write endpoints share a per-client rate limit. The limit is kept in memory, per process, and the client is identified by its socket address, not by a header a client can set.

Responses carry a Content-Security-Policy, `nosniff` and a no-referrer policy. Uploaded text is treated as data. The model is told so in its system prompt, and the document sits inside `<document>` tags. A test puts "ignore previous instructions" text in one invoice and checks that the total is the printed one. The offline rules cannot follow instructions at all, so that test only checks the rules. The Claude path is tested with a fake client, which checks the system prompt and the tags.

Spend is recorded per call from the tokens the API reports, and the stats endpoint shows the spend for today and in total. The cap is checked before a paid call, so one call can take the day slightly over the cap. Offline work is never refused.

Cost, calculated from the tokens I measured on the three live samples below: about 3,900 input tokens and 535 output tokens per document. At the Haiku 5.5 list price ($0.10 and $0.50 per million), that is about **$0.66 per 1,000 documents**. The same tokens at the Sonnet 5.5 price ($2 and $10) would be about $13 per 1,000, and at the Opus 5.5 price ($4 and $20) about $26. Those two are calculated from the Haiku token counts, not measured on those models.

## Measured accuracy

These numbers come from small samples. I would not read them as a general accuracy claim.

Offline rules, text samples and text-layer PDFs (11 documents, 94 fields). This is in-sample: I wrote the rules while looking at these samples, so it measures whether the rules do what I intended, not how they do on new layouts. Images are left out because the rules cannot read them.

```
pnpm accuracy
```

Claude Haiku 5.5, live, one request per document (3 documents, 26 fields, one request each):

| Sample                       | Fields correct | Latency | Input tokens | Output tokens | Cost (USD) |
| ---------------------------- | -------------- | ------- | ------------ | ------------- | ---------- |
| invoice-crescent-101 (PDF)   | 10/10          | 5675 ms | 4714         | 664           | 0.00080    |
| invoice-oakfield-102 (PDF)   | 10/10          | 2186 ms | 4663         | 362           | 0.00065    |
| receipt-quayside-image (PNG) | 6/6            | 5392 ms | 2408         | 578           | 0.00053    |

Total for the three: $0.00198. I ran it with `pnpm smoke:live`. The first Claude call I made was rejected by the API, because my schema had too many nullable fields for structured outputs, and I fixed the schema before the run in the table. In total I made five Claude calls while building the app: one rejected, three in the smoke run, and one from the end-to-end check.

## Testing

```bash
pnpm test         # 125 tests across four packages
pnpm typecheck
pnpm lint
pnpm diagrams:check
```

| Package            | Tests | What they cover                                                                                                                                                                                                |
| ------------------ | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/schemas` | 16    | Money and date parsing, ISO codes, null-tolerant parsing, the closed JSON schema, the union-parameter limit, form specs, CSV rows                                                                              |
| `packages/extract` | 43    | Every validation rule and its tolerance, duplicates, the classifier, offline accuracy, the injection fixture, the Claude request and reply path against a fake client                                          |
| `apps/api`         | 54    | Upload limits and detection, the real app on an in-memory database, corrections and audit, approval gating, export and CSV escaping, the queue, retries, the spend cap, the rate limit, security headers, CORS |
| `apps/web`         | 12    | The review form (warnings, evidence on focus, null handling, line items, approval gating, Ctrl+Enter) and the list (filters, upload)                                                                           |

I ran all of these on Windows with Node 24.18. The CI workflow runs the same commands on Ubuntu, but I have not seen that run finish on GitHub yet.

## Project layout

```
packages/schemas   Zod schemas, field specs, required fields, CSV columns
packages/extract   validation rules, duplicates, classifier, offline rules, Claude provider
apps/api           Hono server: config, SQLite repository, queue, routes, scripts
apps/web           React and Vite review app
samples/           fictional invoices, receipts and CVs with expected output
tools/samples      generator for the PDFs and the receipt image
tools/diagrams     diagram renderer shared with my other projects (copied unchanged)
docs/src           diagram sources; docs/*.svg are the rendered pictures
docs/decisions.md  the decisions I made and why
```

## Limits and next steps

There is no sign-in. This is a tool for one person on one machine, and the reviewer is recorded as `reviewer` in the audit. Putting it on a network needs authentication first.

The queue and the rate limit live in one process. A second process would not share the queue, and a restart re-queues work that was left half done, which is safe but not free.

The offline rules were written for the layouts in `samples/`. They will miss values on other layouts, and I did not measure how often. Slash dates are read as day first, which suits the UK and Europe but is wrong for US invoices. The currency list covers about 60 common codes, not all of ISO 4217. Money has two decimal places, so currencies with none or three, such as JPY or KWD, will be flagged or misread.

The evidence string is not checked against the document. The next step is to check that the evidence text really appears in a text document, and to flag a value whose evidence is not there.

Scanned PDFs with no text layer need Claude. The offline rules refuse them, and I have not added OCR.

I checked the Docker image by building it and running it locally: it reports healthy, runs as a non-root user, and accepts an upload in offline mode. I validated `docker-compose.yml` with `docker compose config` but did not run `docker compose up`.

## What I learned

- Structured outputs have a budget. The first live call failed because every evidence string was nullable too, and the schema had 19 union-typed fields against a limit of 16. Making evidence a plain string fixed it, and a test now counts the union fields so it cannot come back quietly.
- My sample PDFs gave me a false sense of security. My own text fixtures put two spaces between columns, and the table pattern passed them. A real PDF text layer puts one space, and the pattern found no line items until I relaxed it.
- Money as floating point drifts. Each amount is an integer count of minor units, and the rounding tolerance is one minor unit for each rounding step, not a fixed percentage.
- A resent invoice has different bytes, so a hash check alone misses it. I check the bytes at upload and the supplier plus invoice number after extraction, and the two checks catch different cases.
- pnpm 12 blocks dependency install scripts until they are approved. esbuild needed approving before anything would install, and I approved only that one.

## Licence

MIT. See [LICENSE](LICENSE).
