# BookLeaf royalty dashboard

This is a development kit for the Bubble and n8n assignment. The working localhost app is a reference for the Bubble build. Its accounts, records and email copy are synthetic. It makes no external calls. A Bubble app, hosted workflow, model credentials and live delivery are still unconfigured.

## Run locally

Use Node 22 or newer. No package installation is needed.

```powershell
npm.cmd start
```

Open [the local preview](http://127.0.0.1:4173). Choose **Author** or **Admin** for one-click login. The manual login accepts `ananya@example.test`, `kabir@example.test` or `admin@example.test` with password `demo-books`. These shared demo credentials are public. Keep this server on loopback. Sessions and logs clear on restart.

Try Ananya's books and payout history, then sign out. As admin, search for Rohan, open his record, generate a summary and select the notification row. Run the bulk action. It includes pending and overdue balances, skips recent successes for one minute and excludes production-only authors. Filters affect the list only.

```powershell
npm.cmd run build
npm.cmd test
```

The build regenerates the demo CSVs, example requests and workflow. Store any configured n8n export separately. Tests execute both exported Code nodes in a local harness and exercise the preview API. They do not execute an n8n instance, contact a model or test Bubble privacy rules.

## Project files

| File | Purpose |
| --- | --- |
| [Bubble setup](bubble/SETUP.md) | Native data types, privacy rules, page workflows and integration |
| [Bubble generator prompt](bubble/generator-prompt.txt) | Optional starting point for the editor |
| [n8n workflow](n8n/royalty-summary.json) | Inactive workflow with no secrets and a deliberately invalid callback host |
| [Request](bubble/webhook.json) and [callback](bubble/callback.json) | Example payloads for one author |
| [Royalty logic](src/royalty.js) | Validation, status, model prompt and draft composition |
| [Demo records](data/demo.js) | Six fictional authors and ten books with relative dates |
| [Export script](scripts/export.js) | Generates the workflow and Bubble sample files from shared logic |

## Design decisions

Bubble will submit one author snapshot with each request. This avoids read access to the Bubble Data API and keeps the generated figures tied to the moment the admin clicked. An author identifier and a unique notification ID correlate the callback. A separate callback credential should have only the permissions needed to report completion.

The calculation uses integer paise and Indian calendar days. A published title is overdue only if a balance is outstanding and more than 90 days have elapsed since the last payout or, if absent, publication. Exactly 90 days is pending. Overdue takes precedence for an author with mixed statuses. An unpublished book with sales or a balance requires review. No account is treated as overdue solely for having no sales.

The model receives the author's name, book lines, totals and payout note. It writes the introduction and closing as JSON. Code inserts the financial blocks, greeting and signature verbatim and rejects malformed responses. This limits accidental changes to amounts. Human review remains appropriate for tone and unsupported statements. No email address, credentials or payout ledger is included in the model prompt. The workflow saves a draft. Success does not mean an email was delivered.

## Before submission

- Obtain the original `bookleaf_sample_data.json` and Assignment 1 knowledge base. Map their actual fields, retain all original sales and payout records, reconcile totals and verify the quarterly 45-day wording. There is no assumed mapping from that missing file. Demo data is unsuitable for evaluation.
- Build the pages in Bubble, verify its plan features, configure authenticated connections in n8n and test both environments. Record what you learned in the editor and the problems actually encountered.
- Test with two distinct author accounts, an admin and a logged-out session. Review a real AI draft for each payout condition, including no payouts and in-production titles.
- Prepare editor access, app link, secure test logins, sanitized final workflow export and n8n Cloud view access if applicable. Record a 3–5 minute walkthrough of both portals, one trigger, the execution in n8n and the resulting notification. Do not show credentials.
