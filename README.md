# BookLeaf Author Royalty Dashboard & Automated Notification System

Development kit, local reference implementation, Bubble.io schema/setup package, and n8n workflow export for the BookLeaf Publishing Full-Stack Developer Technical Assignment, built directly around [bookleaf_sample_data.json](bookleaf_sample_data.json) (10 authors, 18 books) and the BookLeaf Knowledge Base & Communication Tone Guidelines (Appendix A of [BookLeaf_FullStack_Technical_Assignment_Updated.pdf](BookLeaf_FullStack_Technical_Assignment_Updated.pdf)).

## Quick start (local reference app & tests)

Requires Node.js 22+ (zero external npm dependencies).

```powershell
npm.cmd start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). You can either sign in with one click (`Priya (Author)`, `Kavita (<₹1k)`, `Farhan (Paid)`, or `Admin`) or enter any email from [bookleaf_sample_data.json](bookleaf_sample_data.json) (or `admin@bookleaf.test`) with the local preview password `demo-books`. The local preview makes no external network calls and resets sessions/logs on restart.

Regenerate Bubble CSVs, example payloads, and the n8n workflow export, then run the full test suite:

```powershell
npm.cmd run build
npm.cmd test
```

## Project structure

| File | Purpose |
| --- | --- |
| [bookleaf_sample_data.json](bookleaf_sample_data.json) | Authoritative 10-author, 18-book dataset (`AUTH001`–`AUTH010`, `BK001`–`BK018`) |
| [src/royalty.js](src/royalty.js) | Snapshot validation, ₹1,000 threshold & 90-day overdue rules, Appendix A Knowledge Base prompt, and safe email assembly |
| [data/demo.js](data/demo.js) | Loads and clones [bookleaf_sample_data.json](bookleaf_sample_data.json) |
| [scripts/export.js](scripts/export.js) | Generates `bubble/*.csv`, `bubble/webhook.json`, `bubble/callback.json`, and `n8n/royalty-summary.json` |
| [n8n/royalty-summary.json](n8n/royalty-summary.json) | Portable 6-node n8n workflow (validated by `npm test`, uses HTTP Request + static-data cooldown) |
| [n8n/royalty-summary-cloud.json](n8n/royalty-summary-cloud.json) | Live n8n Cloud workflow export (`Rzi3n6rQkJeTJYjR`, Header Auth webhook, Data Table deduplication & audit trail, Gateway-backed OpenAI LLM Chain, error branches, Bubble callback) |
| [n8n/error-handler.json](n8n/error-handler.json) | Live published Error Trigger workflow (`fQ7bBNiVVkwxot9P`) logging unhandled failures to `bookleaf_workflow_errors` |
| [bubble/SETUP.md](bubble/SETUP.md) | Complete Bubble database schema, privacy rules, page workflows, n8n wiring, and failure/idempotency design |
| [bubble/generator-prompt.txt](bubble/generator-prompt.txt) | Starter prompt for building the Bubble UI |
| [bubble/authors.csv](bubble/authors.csv), [bubble/books.csv](bubble/books.csv), [bubble/payouts.csv](bubble/payouts.csv) | Ready-to-import relational tables mapped from [bookleaf_sample_data.json](bookleaf_sample_data.json) |
| [bubble/webhook.json](bubble/webhook.json), [bubble/callback.json](bubble/callback.json) | Example Bubble ↔ n8n webhook and callback payloads (`AUTH007` Sneha Kulkarni) |
| [preview/](preview/server.js) | Local HTTP server and responsive UI mirroring the Author & Admin portals |
| [test/dashboard.test.js](test/dashboard.test.js) | Unit & integration tests covering real dataset reconciliation, ₹1,000 threshold vs. 90-day overdue rules, AI prompt/output guards, exported n8n Code nodes, auth isolation, deduplication, and timeouts |

## Architecture & key design choices

### 1. Bubble database schema
- **Relational separation:** `User`, `Author`, `Book`, `Payout`, and `Notification` are distinct data types linked via references (`Book.author → Author`, `Payout.book → Book`, `Payout.author → Author`, `Notification.author → Author`).
- **Why link `Author` directly on `Book` and `Payout`:** Bubble privacy rules cannot efficiently traverse multi-hop relations inside search constraints. Storing `author` on `Book` and `Payout` lets a single rule (`This thing's author is Current User's author`) enforce strict author isolation on every query.
- **Handling `bookleaf_sample_data.json` fields:** Preserves all sample fields (`author_id`, `phone`, `joined_date`, `book_id`, `isbn`, `genre`, `publication_date`, `status`, `mrp`, `author_royalty_per_copy`, `total_copies_sold`, `total_royalty_earned`, `royalty_paid`, `royalty_pending`, `last_royalty_payout_date`, `print_partner`, `available_on`) and seeds cumulative `Payout` history rows for the 12 books with `royalty_paid > 0`.

### 2. Bubble ↔ n8n integration (`Full payload` vs. `Bubble Data API`)
- **Choice:** Bubble sends the author's complete validated snapshot in the authenticated `POST` webhook payload ([webhook.json](bubble/webhook.json)), rather than having n8n query the Bubble Data API back.
- **Justification:**
  1. **Point-in-time consistency:** The figures in the email match the exact snapshot the admin inspected when clicking `"Generate & Send Royalty Summary"`.
  2. **Least privilege & privacy:** n8n does not need broad read tokens across Bubble's entire Author/Book tables, and PII like `email`/`phone` is excluded from the AI prompt payload.
  3. **Lower latency & fewer failure modes:** Eliminates an extra Bubble Data API round-trip and avoids Bubble Free-plan API rate/privacy hurdles before OpenAI processing.

### 3. Royalty status, ₹1,000 threshold & AI prompt strategy
- **90-day overdue vs. ₹1,000 minimum threshold:** Using integer paise and India calendar dates (`Asia/Kolkata`), a published book with a pending balance is marked **Red (Overdue)** when the author's accumulated pending balance meets the ₹1,000 minimum threshold and more than 90 days have passed since `last_royalty_payout_date` (or `publication_date` if never paid). If an author's accumulated pending balance is below ₹1,000 (such as `AUTH009` Kavita Deshmukh at ₹850), it stays **Yellow (Pending)** because Appendix A rolls balances under ₹1,000 over to the next quarter. Books in `In Production - Cover Design` or `In Production - Typesetting` retain their exact stage badge separately.
- **Hybrid deterministic + LLM email generation:** `Validate and prepare` computes exact INR figures, quarterly 45-day payout windows (`nextPayoutWindow`), and policy explanations in code, then passes the structured context alongside the **BookLeaf Knowledge Base & Communication Tone Guidelines (Appendix A)** to `gpt-4o-mini` (`response_format: json_object`). The model writes empathetic prose (`introduction`, `statusNote`, `closing`), while `Build notification` validates the JSON, blocks HTML/links/currency tampering, and inserts the verified figures and sign-off verbatim. All generated drafts flow back to Bubble's `Notification Log` via `Return result to Bubble` (required); an optional SMTP `Send Email` node can be chained conditionally on `status === 'Success'` in n8n without exposing email PII to the LLM.

### 4. Security, error handling & idempotency
- **Webhook security:** `Receive Bubble Webhook` uses Header Auth (`X-BookLeaf-Key` in Bubble API Connector + n8n `Header Auth account` credential).
- **Bubble Free-plan synchronous response (`Respond to Webhook`):** Because Bubble's Free plan does not accept inbound calls to the Backend Workflow API (`royalty_result`), `Rzi3n6rQkJeTJYjR` uses `responseMode: "responseNode"` and returns `{ requestId, authorId, completedAt, status, subject, message, error }` directly via **`Respond to Bubble`** (`HTTP 200 JSON`). Bubble's `"Generate & Send Royalty Summary"` workflow writes the response fields straight into the `Notification` record and marks `status = "Failed"` on `An unhandled error occurs`.
- **Error handling:** `Validate and Prepare Snapshot` normalizes Bubble empty strings (`""`) for nullable dates/fields and routes invalid snapshots via `Is Valid and Unique?` straight to `Build Notification Callback` (`status: "Failed"`). `Generate AI Email Copy` uses `retryOnFail` (3 tries) with `onError: continueErrorOutput`, so OpenAI failures still return a structured `Failed` payload to Bubble and log to `bookleaf_royalty_logs` (`WhktImQAn9cyYfNH`), while unhandled workflow crashes route to `Log BookLeaf Workflow Errors` (`fQ7bBNiVVkwxot9P` → `bookleaf_workflow_errors` `cmNviyt9ztSc6nAh`).
- **Idempotency:** n8n checks `Check Recent Author Run` (`bookleaf_royalty_logs`) and skips duplicate triggers for the same `authorId` within a 60-second cooldown window (returning `Duplicate trigger skipped within 60s cooldown`).

### 5. Bubble Free-plan challenges & workarounds
- **Inbound Workflow API (`royalty_result`) gated on Free plan:** Replaced async callback with synchronous **`Respond to Webhook`** (`Respond to Bubble`) so Bubble's outbound API Connector receives the generated summary in a single round-trip.
- **CSV Upload gated on Free plan:** Populated the exact 10 authors (`AUTH001`–`AUTH010`) and 18 books (`BK001`–`BK018`) directly into Bubble's Development database (while keeping `bubble/*.csv` in the repo for portability).
- **Collaborator Invite gated on Free plan:** Set **Settings → General → Application rights** to **`Everyone can view`** so reviewers can inspect the Bubble Editor alongside the live Preview URL.
- **Bubble empty-string (`""`) & nested `books` serialization:** Updated the Bubble API Connector body to format each author's `Books` list with `:format as text` and hardened `Validate and Prepare Snapshot` to treat `""` on nullable dates/strings (`last_royalty_payout_date`, `publication_date` for `In Production` books, `print_partner`) as `null`. Verified all 10 authors (`AUTH001`–`AUTH010`) live against `POST /webhook/bookleaf-royalty`.

## Submission checklist

1. **Bubble Application:**
   - Live App URL: https://bookleaf-58636.bubbleapps.io/version-test
   - View-Only Editor URL (`Everyone can view` enabled; direct collaborator invite is plan-gated on Bubble Free): https://bubble.io/page?id=bookleaf-58636
   - Test Accounts: `priya.sharma@email.com` (Author, linked to `AUTH001` Priya Sharma) and `admin@bookleaf.test` (Admin) — credentials shared in the submission email.
2. **n8n Cloud Setup:**
   - Published live workflows: `Generate and Send BookLeaf Royalty Summary` (`POST /webhook/bookleaf-royalty`) and `Log BookLeaf Workflow Errors`, backed by Data Tables `bookleaf_royalty_logs` and `bookleaf_workflow_errors`.
   - Exported JSON files: [n8n/royalty-summary-cloud.json](n8n/royalty-summary-cloud.json) and [n8n/error-handler.json](n8n/error-handler.json) (plus portable [n8n/royalty-summary.json](n8n/royalty-summary.json)).
3. **Documentation:** [README.md](README.md) covering database schema, Bubble ↔ n8n integration, Appendix A prompt strategy, error handling, and Bubble Free-plan workarounds.
4. **Screen Recording (3–5 min):** 4m 21s walkthrough covering Author portal, Admin portal, live summary trigger, Notification Log draft output, and n8n Cloud `Executions` + Error Handler — https://drive.google.com/file/d/1LvgcZoZ89havTlq1ELh3P9t-Ux-uMrEl/view?usp=sharing
