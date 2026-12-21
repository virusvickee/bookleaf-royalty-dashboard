# Agent handoff

## Start here

The goal is a working BookLeaf author royalty dashboard in **Bubble.io** with an **n8n** workflow that generates personalized royalty summaries through an AI API. The Node app is a working local prototype. The required Bubble app and live integration are still pending.

This handoff describes the project at commit `241e602`. Check the current branch, recent commits and uncommitted changes before continuing. The first upload used the GitHub connector, so an existing local checkout may have no remote or a different history. Preserve local changes and compare with `origin/main` before syncing.

Read [README.md](README.md) for the demo and [bubble/SETUP.md](bubble/SETUP.md) for the Bubble schema, privacy rules and integration steps.

## What works today

- **Local preview** — [preview/](preview/) serves an email/password demo with author and admin roles. Authors can view their own books, royalty totals, status badges and payout history. Admins can search and filter authors, inspect details, generate individual or bulk drafts and review the notification log.
- **Royalty logic** — [src/royalty.js](src/royalty.js) validates snapshots, calculates amounts in integer paise, prepares the prompt and assembles drafts. Code supplies the financial figures. The model is asked for an introduction and closing.
- **Test data** — [data/demo.js](data/demo.js) contains six fictional authors and ten books. [scripts/export.js](scripts/export.js) generates three Bubble CSVs, example [request](bubble/webhook.json) and [callback](bubble/callback.json) payloads, and the [n8n workflow](n8n/royalty-summary.json).
- **Workflow export** — The inactive six-node JSON includes header authentication, validation, an AI request, failure handling and a callback. Its callback host is deliberately invalid. Credentials are unconfigured. The local preview simulates the AI reply, keeps sessions and logs in memory and sends no email.

Nine local tests passed at the baseline. The author and admin flows were also checked in Chromium on desktop and mobile. The tests run exported Code nodes in a local harness. Bubble privacy, real n8n execution and live AI responses remain unverified.

## Next work, in order

1. **Build the native Bubble app.** Check for an existing app before creating one. Use [the starter prompt](bubble/generator-prompt.txt) if useful. Create the User, Author, Book, Payout and Notification types, relationships and privacy rules first. Then build login, both portals, filters, payout history and the notification log. The CSVs can guide manual entry if the plan lacks CSV import.
2. **Reconcile the real inputs.** The original `bookleaf_sample_data.json` and Assignment 1 knowledge base were missing at handoff. Check for them privately. Continue with fixtures until available. Preserve source records and reconcile totals, payout dates and production statuses. Verify the provisional quarterly 45-day payout wording against the actual policy.
3. **Connect Bubble and n8n.** Import the workflow, configure separate credentials for the inbound webhook, model API and Bubble callback, and set the fixed environment-specific callback URL. Bubble should create a Queued notification and send one snapshot per author. Match callbacks by request and author IDs. Save the draft, timestamp and Success or Failed status. A webhook acknowledgment only means queued.
4. **Verify behavior in the real systems.** Test logged-out access, two distinct authors and an admin. Check direct access to another author's data. Exercise individual and bulk requests, rapid duplicate clicks, invalid headers, AI failure, unreachable callbacks, a timeout watchdog and callback replay. Review actual drafts for pending, overdue, fully paid and unpublished titles. SMTP delivery is optional. Keep drafts visible in Bubble.
5. **Prepare submission.** Confirm plan support for deployment and editor access. Arrange a working app URL, editor access, separate author and admin test accounts, a sanitized final n8n export and workspace view access if using n8n Cloud. Update the README with actual implementation decisions and challenges. Record a 3–5 minute walkthrough of both portals, a trigger, the n8n execution and the result in Bubble.

## Rules to preserve

- A published book with zero pending balance is fully paid. A positive balance is overdue only **after 90 days** since the last payout, falling back to publication if never paid. Exactly 90 days is pending. Compare India calendar dates. Keep production status separate.
- Bulk generation includes every author with a positive pending balance, including overdue authors, regardless of table filters. The preview skips queued requests and recent successes for one minute. Implement equivalent protection in Bubble or n8n.
- This repository is public. Keep assignment PDFs, original datasets, private knowledge-base files, real credentials, tokens and configured workflow exports out of Git. Use fictional data in examples and review staged changes before publishing.

## Run and verify

Use Node.js 22 or newer. No package installation is required. Run from the repository root.

```powershell
npm.cmd test
npm.cmd start
```

Open [the local preview](http://127.0.0.1:4173) and choose **Author** or **Admin**. On other platforms use `npm test` and `npm start`.

After changing shared logic, demo records or the exporter, run `npm.cmd run build` followed by `npm.cmd test`. The build regenerates dated fixtures and the workflow JSON. Review the diff and keep live n8n configuration separate. Update this handoff when milestones change, distinguishing local checks from live verification.
