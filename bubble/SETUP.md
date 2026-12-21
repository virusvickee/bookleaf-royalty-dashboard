# Bubble editor setup

Use the [generator prompt](generator-prompt.txt) for initial pages if desired. Check every field, rule and workflow in the editor. These files do not install a Bubble app.

## 1. Development setup

Start in the development database. Bubble describes [database CSV uploads](https://manual.bubble.io/help-guides/data/the-database/managing-data) and [live publishing](https://bubble.io/version-live/faq) as paid features. On Free, enter a few rows manually from the sample files and use the development preview. Check whether the app exposes backend workflows, an authenticated Workflow API endpoint and collaborator access before relying on them. Confirm that a development URL is acceptable if a live deployment is unavailable.

## 2. Types and links

| Type | Fields |
| --- | --- |
| User | Built-in email and password, role (Role option set), author (Author, optional) |
| Author | externalId, name, city, email (text) |
| Book | externalId, title, isbn, genre, status, platforms (text), author (Author), mrp, copies, earned, paid (number), publishedOn, lastPayout (date) |
| Payout | externalId (text), book (Book), author (Author), date (date), amount (number) |
| Notification | author (Author), status (text), subject, message, error (text), completedAt (date), built-in Created Date and unique ID |

Use Author, Admin and Callback as Role options. Callback is reserved for a service user if using user-authenticated callbacks. Do not give that account admin privileges. Provision roles in the editor. Never expose role or ownership fields in an editable form.

1. Use [authors.csv](authors.csv) first. Then add [books.csv](books.csv) and match its author column against Author.externalId. Keep ISBN as text. Use INR numbers and date-only values interpreted in India.
2. Add [payouts.csv](payouts.csv) with book matched by Book.externalId. Set Payout.author from its linked book when creating each record. This direct relationship supports simple privacy checks. Check every payout's author agrees with the book before enabling accounts.
3. Book.paid and Book.lastPayout are snapshot fields. Reconcile them with the payout sum and latest date for the sample. Never add ledger transactions a second time to the reported paid amount. If the supplied dataset has separate sales or royalty periods, preserve those as related records and adjust the rollup.
4. Create two test users linked to different authors and one unrelated admin with unique passwords. There is no public admin registration.

## 3. Privacy and page workflows

Clear default public permissions and auto-binding. Set the following search and read grants in Data → Privacy. Check both field visibility and Find this in searches. Only grant the minimum User fields needed for current-user conditions.

| Type | Author access | Admin access |
| --- | --- | --- |
| User | Current User only | Required account fields |
| Author | This Author is Current User's author | All |
| Book and Payout | This thing's author is Current User's author | All |
| Notification | None | All |

Require a logged-in Author with a nonempty profile for owner rules. Give logged-out and unmatched users no access. No author-facing workflow should change royalty records. Never grant the service role general page access. Enforce authorization on write workflows independently of page redirects. See [Bubble API workflow security](https://manual.bubble.io/help-guides/security/api-security/workflow-api-security).

- **Index** uses Log the user in. Redirect by role after success. Add logout and redirect unauthorized page loads.
- **Author dashboard** uses Current User's author. Search Book by author in a repeating group. Display title, copies, earned, paid, earned minus paid, last payout and status. Open a detail popup for ISBN, genre, publication, MRP, platforms and production status. Show Payout rows newest first. Sum earned and paid across the same book list and subtract for the pending total.
- **Badges** use the rules in the README. Compare calendar dates at the same India timezone boundary. Keep production status separate. For an admin author row, show overdue if any book is overdue, otherwise pending if total pending is positive, otherwise fully paid if published or in production if all unpublished.
- **Admin** restricts all operations to Current User's role is Admin. Search Author by name and optional city. Apply the payout-status calculation to the results. Reuse the book and payout groups for the selected author. Add a notification repeating group ordered by Created Date descending, with status, timestamp, error and plain-text draft popup.

## 4. Configure n8n

Import [royalty-summary.json](../n8n/royalty-summary.json). Keep it inactive until configured. Never paste secrets into the workflow JSON.

1. **Bubble request** needs Header Auth with a fresh private header such as `X-BookLeaf-Key`. Use the same private value in Bubble. The [n8n Webhook node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/) has separate test and production URLs. Use a public HTTPS URL reachable from Bubble.
2. **Compose email** needs a separate HTTP Header Auth credential with name `Authorization` and value `Bearer <model-key>`. The export targets OpenAI chat completions with gpt-4o-mini. Configure the credential in n8n. Check provider availability before using live records.
3. **Return result to Bubble** needs a third Authorization header credential with a Bubble bearer token. Replace the invalid URL with the specific Bubble development endpoint ending in `/version-test/api/1.1/wf/royalty_result`. Keep the host fixed. Configure the live URL and credentials separately upon deployment.
4. Configure Bubble's authenticated `royalty_result` endpoint before testing. Define fields matching [callback.json](callback.json). Use text for requestId, authorId, status, subject, message and error, and a date for completedAt. Restrict to the authenticated service identity. If privileged workflow access is needed, confine it to this endpoint after checking the caller. Resolve Notification by unique ID and verify its linked Author.externalId matches authorId. Reject unknown or mismatched pairs. Only accept Success with a nonempty message or Failed with an error. Update a Queued row once. A replay of the same completed result should receive a successful acknowledgment without changing data. Reject conflicting results.

## 5. Trigger and failure handling

Install Bubble's [API Connector](https://manual.bubble.io/help-guides/integrations/api/the-api-connector). Add a POST action for the webhook with application/json and the private header. Use [webhook.json](webhook.json) as the body example. Initialize against a test listener with a matching throwaway Notification record. Replace fixture-1 with its unique ID. A successful webhook acknowledgment means queued, so leave the row open until callback.

For dynamic values, supply the Notification unique ID as requestId and Author.externalId as author.id. Build the books array using the selected author's Book search formatted as text with a comma delimiter. JSON-escape all text using Bubble's JSON-safe formatting, insert numeric fields without separators or quotes, format dates as YYYY-MM-DD and use null for absent dates. Never place a user-controlled callback URL in the body.

- **Generate & Send Royalty Summary** disables the button immediately. The admin-only workflow checks for a Queued row or a Success in the last minute for the same author, creates one Queued row and starts a timeout check before calling n8n. Send one request per eligible author. Show the draft in the log. SMTP is optional and deliberately off.
- **Bulk** enumerates every author with a positive pending balance, including overdue authors. Run the same guarded workflow once per author, independent of table filters. Keep the bulk button disabled while scheduling. This guards rapid clicks. Simultaneous independent workers would require a transactional uniqueness control for strict exactly-once dispatch.
- **Failures** show a visible error and release the button on webhook errors. Mark a still-queued request Failed on definite rejection. For ambiguous timeouts, show an unconfirmed state while awaiting the callback. Schedule a watchdog for three minutes after creation to mark any remaining Queued row Failed. The workflow has bounded retries for both HTTP calls. Malformed routing identifiers stop the workflow because no trustworthy row can be updated. A callback outage also needs the watchdog. Never overwrite a terminal status.
- **Verification** test an invalid header, malformed amounts, provider failure, duplicate clicks, callback failure, replay and one successful real draft. Verify an author cannot find another author's records even by changing URLs. Check n8n execution history and Bubble privacy behavior in the actual environments before submission.
