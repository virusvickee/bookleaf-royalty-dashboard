import { mkdirSync, writeFileSync } from 'node:fs';
import { loadSampleAuthors } from '../data/demo.js';
import { summarize, indiaDate, nextPayoutWindow, prepare, finish } from '../src/royalty.js';

const out = (file, value) =>
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');

for (const dir of ['bubble', 'n8n']) mkdirSync(dir, { recursive: true });

const asOf = process.argv[2] || indiaDate();
const rawAuthors = loadSampleAuthors();
const authors = rawAuthors.map(a => summarize(a, asOf));

function csv(file, rows) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const quote = v => '"' + String(v ?? '').replaceAll('"', '""') + '"';
  const content = [keys, ...rows.map(row => keys.map(k => row[k]))]
    .map(r => r.map(quote).join(','))
    .join('\r\n') + '\r\n';
  out('bubble/' + file + '.csv', content);
}

csv('authors', rawAuthors.map(({ author_id, name, email, phone, city, joined_date }) => ({
  author_id,
  name,
  email,
  phone,
  city,
  joined_date
})));

const books = rawAuthors.flatMap(a =>
  a.books.map(b => ({
    book_id: b.book_id,
    author_id: a.author_id,
    title: b.title,
    isbn: b.isbn,
    genre: b.genre,
    publication_date: b.publication_date,
    status: b.status,
    mrp: b.mrp,
    author_royalty_per_copy: b.author_royalty_per_copy,
    total_copies_sold: b.total_copies_sold,
    total_royalty_earned: b.total_royalty_earned,
    royalty_paid: b.royalty_paid,
    royalty_pending: b.royalty_pending,
    last_royalty_payout_date: b.last_royalty_payout_date,
    print_partner: b.print_partner,
    available_on: (b.available_on || []).join(', ')
  }))
);
csv('books', books);

csv(
  'payouts',
  books
    .filter(b => b.royalty_paid > 0 && b.last_royalty_payout_date)
    .map(b => ({
      payout_id: 'PAY-' + b.book_id,
      book_id: b.book_id,
      author_id: b.author_id,
      payout_date: b.last_royalty_payout_date,
      amount: b.royalty_paid,
      note: 'Cumulative paid royalties recorded through ' + b.last_royalty_payout_date
    }))
);

// Use AUTH007 (Sneha Kulkarni): exercises multiple published books, print partners, and In Production - Cover Design
const sample = rawAuthors.find(a => a.author_id === 'AUTH007') || rawAuthors[0];
const request = {
  requestId: 'fixture-1',
  author: {
    author_id: sample.author_id,
    name: sample.name,
    city: sample.city,
    joined_date: sample.joined_date,
    books: sample.books
  }
};
out('bubble/webhook.json', request);

out(
  'bubble/callback.json',
  finish(prepare(request, asOf), {
    choices: [
      {
        message: {
          content: JSON.stringify({
            introduction: 'Thank you for partnering with BookLeaf Publishing. Here is an updated summary of your book sales and royalty standing.',
            statusNote: 'We own the delay on your pending payout and our team will share an update within 48 hours. Meanwhile, Midnight in Mysore remains in Cover Design, and we will notify you as soon as proofs are ready for approval.',
            closing: 'Please let us know if you have any updates to your linked bank account or cover feedback so we can keep things moving smoothly.'
          })
        }
      }
    ]
  })
);

const nodes = [];
const connections = {};

function node(name, type, typeVersion, x, y, parameters, extra = {}) {
  nodes.push({
    id: 'fcde2a9a-a150-495c-aa54-' + String(nodes.length + 1).padStart(12, '0'),
    name,
    type: 'n8n-nodes-base.' + type,
    typeVersion,
    position: [x, y],
    parameters,
    ...extra
  });
  return name;
}

function wire(from, ...to) {
  connections[from] = { main: to.map(name => [{ node: name, type: 'main', index: 0 }]) };
}

const start = node(
  'Bubble request',
  'webhook',
  2,
  0,
  0,
  {
    httpMethod: 'POST',
    path: 'bookleaf-royalty',
    authentication: 'headerAuth',
    responseMode: 'onReceived',
    options: { responseCode: 202 }
  },
  {
    webhookId: '3132f360-91fc-41d2-b758-d6b874a03add',
    notesInFlow: true,
    notes: 'Bind Bubble request Header Auth credential (e.g. X-BookLeaf-Key)'
  }
);

const prepareCode = [
  summarize,
  indiaDate,
  nextPayoutWindow,
  prepare
].map(fn => fn.toString()).join('\n\n') + `

const payload = $input.first().json.body ?? $input.first().json;
const out = prepare(payload, indiaDate());
if (out.valid && typeof $getWorkflowStaticData === 'function') {
  const cache = $getWorkflowStaticData('global');
  cache.recent = cache.recent || {};
  const now = Date.now();
  for (const [k, ts] of Object.entries(cache.recent)) {
    if (now - ts > 60000) delete cache.recent[k];
  }
  const prevTs = cache.recent[out.authorId];
  if (prevTs && now - prevTs < 60000) {
    return [{ json: { requestId: out.requestId, authorId: out.authorId, valid: false, duplicate: true } }];
  }
  cache.recent[out.authorId] = now;
}
return [{ json: out }];`;

const validate = node('Validate and prepare', 'code', 2, 240, 0, { jsCode: prepareCode });

const branch = node(
  'Valid snapshot',
  'if',
  2.2,
  480,
  0,
  {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
      conditions: [
        {
          id: '042d4628-fd8f-4b22-bec7-e230d16d8140',
          leftValue: '={{ $json.valid }}',
          rightValue: true,
          operator: { type: 'boolean', operation: 'true', singleValue: true }
        }
      ],
      combinator: 'and'
    },
    options: {}
  }
);

function post(name, x, y, url, jsonBody, notes, extra) {
  return node(
    name,
    'httpRequest',
    4.2,
    x,
    y,
    {
      method: 'POST',
      url,
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody,
      options: { timeout: 20000, redirect: { redirect: { followRedirects: false } } }
    },
    { retryOnFail: true, maxTries: 3, waitBetweenTries: 1500, notesInFlow: true, notes, ...extra }
  );
}

const ai = post(
  'Compose email',
  720,
  -120,
  'https://api.openai.com/v1/chat/completions',
  '={{ $json.modelBody }}',
  'Bind OpenAI Authorization Bearer credential',
  { onError: 'continueRegularOutput' }
);

const result = node('Build notification', 'code', 2, 970, 0, {
  jsCode: finish.toString() + '\nreturn [{json:finish($("Validate and prepare").first().json,$input.first().json)}];'
});

const callback = post(
  'Return result to Bubble',
  1220,
  0,
  'https://replace-me.invalid/version-test/api/1.1/wf/royalty_result',
  '={{ $json }}',
  'Set Bubble app URL and separate Bubble API Bearer credential',
  {}
);

wire(start, validate);
wire(validate, branch);
wire(branch, ai, result);
wire(ai, result);
wire(result, callback);

out('n8n/royalty-summary.json', {
  name: 'BookLeaf | Author royalty summary',
  active: false,
  nodes,
  connections,
  settings: {
    executionOrder: 'v1',
    executionTimeout: 155,
    saveDataSuccessExecution: 'none',
    saveDataErrorExecution: 'none',
    saveManualExecutions: false
  },
  pinData: {}
});

console.log(`Exported ${authors.length} authors and ${books.length} books as of ${asOf}, with ${nodes.length} workflow nodes.`);
