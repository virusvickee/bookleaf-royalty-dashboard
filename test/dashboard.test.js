import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { loadSampleAuthors } from '../data/demo.js';
import { indiaDate, nextPayoutWindow, summarize, prepare, finish } from '../src/royalty.js';
import { preview } from '../preview/server.js';

const asOf = '2026-12-22';
const authors = loadSampleAuthors();
const byId = id => structuredClone(authors.find(a => a.author_id === id));
const request = author => ({ author, requestId: 'fixture-1' });
const reply = (introduction = 'Thank you for partnering with BookLeaf Publishing on your books.') => ({
  choices: [{
    message: {
      content: JSON.stringify({
        introduction,
        statusNote: 'We appreciate your readership and are tracking every quarterly cycle closely.',
        closing: 'Please reply if you need any updates on your titles or bank account details.'
      })
    }
  }]
});

test('IST date, quarterly window, strict 90-day boundary, and ₹1,000 minimum threshold', () => {
  assert.equal(indiaDate(new Date('2026-12-20T18:30:00Z')), '2026-12-21');
  assert.deepEqual(nextPayoutWindow(asOf), {
    quarter: 'Q4 2026',
    quarterEnd: '2026-12-31',
    payoutDueBy: '2027-02-14'
  });

  const a = byId('AUTH003'); // Ananya Reddy: pending ₹2,546 >= ₹1,000
  const b = a.books[0];
  b.publication_date = '2026-09-23';
  assert.equal(summarize(a, asOf).payment, 'Pending'); // exactly 90 days
  b.publication_date = '2026-09-22';
  assert.equal(summarize(a, asOf).payment, 'Overdue'); // 91 days

  b.last_royalty_payout_date = '2026-09-23';
  b.royalty_paid = 500;
  b.royalty_pending = 2046;
  assert.equal(summarize(a, asOf).payment, 'Pending');
  b.last_royalty_payout_date = '2026-09-22';
  assert.equal(summarize(a, asOf).payment, 'Overdue');
  b.royalty_paid = b.total_royalty_earned;
  b.royalty_pending = 0;
  assert.equal(summarize(a, asOf).payment, 'Fully paid');

  // Kavita Deshmukh (AUTH009) has ₹850 pending (< ₹1,000 threshold -> rolls over, not overdue)
  const kavita = summarize(byId('AUTH009'), asOf);
  assert.equal(kavita.belowThreshold, true);
  assert.equal(kavita.payment, 'Pending');
  assert.equal(kavita.books[0].payment, 'In production');
  assert.equal(kavita.books[1].payment, 'Pending');
});

test('all 10 authors and 18 books from bookleaf_sample_data.json reconcile cleanly', () => {
  assert.equal(authors.length, 10);
  assert.equal(authors.reduce((n, a) => n + a.books.length, 0), 18);

  const priya = summarize(byId('AUTH001'), asOf);
  assert.deepEqual(
    [priya.total_royalty_earned, priya.royalty_paid, priya.royalty_pending, priya.total_copies_sold],
    [19908, 16338, 3570, 531]
  );

  const sneha = summarize(byId('AUTH007'), asOf);
  assert.deepEqual(
    [sneha.total_royalty_earned, sneha.royalty_paid, sneha.royalty_pending, sneha.total_copies_sold],
    [60865, 53000, 7865, 2290]
  );
  assert.equal(sneha.books[2].status, 'In Production - Cover Design');
  assert.equal(sneha.books[2].payment, 'In production');

  // Check mixed Pending vs Overdue status as of late Dec 2025 (soon after 2025-12-01 payouts)
  assert.deepEqual(
    authors.map(x => summarize(x, '2025-12-20').payment),
    ['Pending', 'Overdue', 'Overdue', 'Overdue', 'Pending', 'Overdue', 'Pending', 'Fully paid', 'Pending', 'Overdue']
  );

  const decimal = byId('AUTH003');
  Object.assign(decimal.books[0], { total_royalty_earned: 0.3, royalty_paid: 0.1, royalty_pending: 0.2 });
  assert.equal(summarize(decimal, asOf).royalty_pending, 0.2);
});

test('reject malformed and conflicting records before model call', () => {
  const patches = [
    { total_copies_sold: -1 },
    { total_royalty_earned: 0.123 },
    { royalty_paid: 999999 },
    { royalty_pending: 123 }, // mismatches earned - paid
    { publication_date: '2026-02-31' },
    { last_royalty_payout_date: '2090-01-01' }
  ];
  for (const patch of patches) {
    const author = byId('AUTH003');
    Object.assign(author.books[0], patch);
    const input = prepare(request(author), asOf);
    assert.equal(input.valid, false);
    assert.equal(finish(input, null).status, 'Failed');
  }

  const badProd = byId('AUTH007');
  badProd.books[2].total_copies_sold = 5;
  assert.equal(prepare(request(badProd), asOf).valid, false);
  assert.throws(() => prepare({}, asOf), /identifiers/);
});

test('AI drafts include Knowledge Base policies, omit PII, and handle all edge cases', () => {
  const prepSneha = prepare(request(byId('AUTH007')), asOf);
  const sysPrompt = prepSneha.modelBody.messages[0].content;
  assert.match(sysPrompt, /80\/20/);
  assert.match(sysPrompt, /45 days/);
  assert.match(sysPrompt, /48 hours/);
  assert.match(sysPrompt, /Cover Design/);
  assert.ok(!JSON.stringify(prepSneha.modelBody).includes('sneha.kulkarni@email.com'));
  assert.ok(!JSON.stringify(prepSneha.modelBody).includes('+91-32109-87654'));

  const draft = id => finish(prepare(request(byId(id)), asOf), reply()).message;

  const snehaMsg = draft('AUTH007');
  assert.match(snehaMsg, /Dear Sneha Kulkarni,[\s\S]+₹7,865\.00[\s\S]+45 days[\s\S]+48 hours/);
  assert.match(snehaMsg, /Midnight in Mysore \(BK013\) — In Production - Cover Design/);
  assert.match(snehaMsg, /Print partner: Repro India/);

  const farhanMsg = draft('AUTH008');
  assert.match(farhanMsg, /completely paid up via bank transfer/);
  assert.doesNotMatch(farhanMsg, /45 days/);

  const kavitaMsg = draft('AUTH009');
  assert.match(kavitaMsg, /₹850\.00[\s\S]+₹1,000 minimum payout threshold[\s\S]+roll over/);
  assert.match(kavitaMsg, /Raising Roots \(BK015\) — In Production - Typesetting/);
});

test('reject unavailable and malformed AI content without leaking upstream errors', () => {
  const input = prepare(request(byId('AUTH001')), asOf);
  for (const r of [
    null,
    { error: 'private details' },
    reply('Expect ₹60 tomorrow.'),
    reply('<script>alert()</script>')
  ]) {
    const result = finish(input, r);
    assert.equal(result.status, 'Failed');
    assert.equal(result.message, '');
    assert.doesNotMatch(JSON.stringify(result), /private details/);
  }
});

test('exported n8n workflow processes real webhook payload, errors, and idempotency', () => {
  const read = f => JSON.parse(readFileSync(f, 'utf8'));
  const flow = read('n8n/royalty-summary.json');
  const node = name => flow.nodes.find(n => n.name === name);

  assert.equal(node('Bubble request').parameters.authentication, 'headerAuth');
  assert.equal(node('Compose email').onError, 'continueRegularOutput');
  assert.equal(node('Return result to Bubble').parameters.genericAuthType, 'httpHeaderAuth');
  assert.equal(flow.connections['Valid snapshot'].main[1][0].node, 'Build notification');

  for (const n of flow.nodes) {
    if (n.type.endsWith('.code')) {
      const fn = n.name === 'Build notification' ? finish : prepare;
      assert.ok(n.parameters.jsCode.includes(fn.toString()), 'Regenerate workflow with npm run build');
    }
  }

  const staticStore = {};
  function run(name, json, prior) {
    const fn = new Function('$input', '$', '$getWorkflowStaticData', node(name).parameters.jsCode);
    return fn({ first: () => ({ json }) }, () => ({ first: () => ({ json: prior }) }), () => staticStore)[0].json;
  }

  const body = read('bubble/webhook.json');
  const input = run('Validate and prepare', { body });
  assert.equal(input.valid, true);
  assert.equal(run('Build notification', reply(), input).status, 'Success');
  assert.equal(run('Build notification', { error: 'timeout' }, input).status, 'Failed');

  // Immediate duplicate call for same authorId hits n8n static-data cooldown
  const dup = run('Validate and prepare', { body: { ...body, requestId: 'fixture-2' } });
  assert.equal(dup.valid, false);
  assert.equal(dup.duplicate, true);
  const dupResult = run('Build notification', dup, dup);
  assert.equal(dupResult.status, 'Failed');
  assert.match(dupResult.error, /Duplicate/);

  const badBody = structuredClone(body);
  badBody.author.author_id = 'AUTH999';
  badBody.author.books[0].royalty_paid = -1;
  const invalid = run('Validate and prepare', { body: badBody });
  assert.equal(invalid.valid, false);
  assert.equal(run('Build notification', invalid, invalid).status, 'Failed');
});

async function client(t, opts) {
  const server = preview(opts).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  let cookie = '';
  return async (path, body) => {
    const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body)
    });
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, ...await r.json() };
  };
}

const login = email => ({ email, password: 'demo-books' });

test('anonymous, multiple author accounts, and admin sessions enforce data isolation', async t => {
  const api = await client(t, { asOf });
  assert.equal((await api('state')).user, null);
  assert.equal((await api('login', { email: 'admin@bookleaf.test', password: 'bad' })).status, 401);

  for (const [email, id] of [['priya.sharma@email.com', 'AUTH001'], ['kavita.deshmukh@email.com', 'AUTH009']]) {
    await api('login', login(email));
    const state = await api('state');
    assert.deepEqual(state.authors.map(a => a.author_id), [id]);
    assert.deepEqual(state.log, []);
    assert.equal((await api('generate', { id })).status, 403);
  }

  await api('login', login('admin@bookleaf.test'));
  assert.equal((await api('state')).authors.length, 10);
  await api('logout', {});
  assert.equal((await api('state')).user, null);
});

test('concurrent clicks and bulk dispatch deduplicate eligible pending authors', async t => {
  const api = await client(t, {
    asOf,
    compose: () => new Promise(resolve => setTimeout(() => resolve(reply()), 30))
  });
  await api('login', login('admin@bookleaf.test'));

  const pair = await Promise.all([1, 2].map(() => api('generate', { id: 'AUTH001' })));
  assert.deepEqual(pair.map(r => r.status).sort(), [200, 409]);

  // 9 authors have royalty_pending > 0 (all except AUTH008 Farhan); AUTH001 skipped as recent duplicate -> 8 processed
  assert.deepEqual(await api('generate', { id: 'pending' }), { status: 200, count: 8, skipped: 1 });

  const state = await api('state');
  assert.equal(state.log.length, 9);
  assert.ok(!state.log.some(e => e.authorId === 'AUTH008'));
  assert.ok(state.log.every(e => e.status === 'Success'));
});

test('timeouts log a failure and allow immediate retry', async t => {
  let first = true;
  const api = await client(t, {
    asOf,
    compose: () => first ? new Promise(() => {}) : reply(),
    timeout: 15
  });
  await api('login', login('admin@bookleaf.test'));
  await api('generate', { id: 'AUTH001' });
  assert.equal((await api('state')).log[0].status, 'Failed');

  first = false;
  await api('generate', { id: 'AUTH001' });
  assert.equal((await api('state')).log[0].status, 'Success');
});
