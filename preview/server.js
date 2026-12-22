import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadSampleAuthors } from '../data/demo.js';
import { summarize, indiaDate, prepare, finish } from '../src/royalty.js';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']]
]);

function demoReply(modelBody) {
  let ctx = {};
  try {
    ctx = JSON.parse(modelBody?.messages?.[1]?.content || '{}');
  } catch {
    ctx = {};
  }

  const introduction = ctx.publishedCount > 0
    ? 'Thank you for partnering with BookLeaf Publishing. Here is your latest royalty and sales overview across your titles.'
    : 'Thank you for partnering with BookLeaf Publishing. Here is the latest update on your upcoming release.';

  let statusNote;
  if (ctx.overallStatus === 'Overdue') {
    statusNote = 'We take full responsibility for the delay on your pending balance, and our operations team is reviewing your payout details to share a clear resolution within 48 hours.';
  } else if (ctx.belowMinimumThreshold) {
    statusNote = 'Since your accumulated balance is currently below our minimum payout threshold, it stays safely credited to your account and rolls over automatically into the next quarterly cycle.';
  } else if (ctx.overallStatus === 'Fully paid') {
    statusNote = 'All earned royalties for your published titles are completely settled, and we appreciate the readers you continue to reach with us.';
  } else {
    statusNote = 'Your book is progressing through our editorial and production workflow, and we will keep you posted by email as each stage completes.';
  }

  if (Array.isArray(ctx.inProductionBooks) && ctx.inProductionBooks.length > 0 && ctx.publishedCount > 0) {
    const first = ctx.inProductionBooks[0];
    statusNote += ` For ${first.title} (${first.stage}), our production team will share your next milestone update shortly.`;
  }

  const closing = ctx.overallStatus === 'Overdue'
    ? 'Please reply if your linked bank details have changed so our team can prioritize your payout right away.'
    : 'Please let us know if you have any questions about your sales figures, production timeline, or linked bank account.';

  return { choices: [{ message: { content: JSON.stringify({ introduction, statusNote, closing }) } }] };
}

/**
 * Create the local reference preview HTTP server backed by bookleaf_sample_data.json.
 * @param {{ compose?: Function, timeout?: number, asOf?: string }} [options]
 */
export function preview({ compose = demoReply, timeout = 5000, asOf = indiaDate() } = {}) {
  const sessions = new Map();
  const log = [];
  const authors = loadSampleAuthors().map(a => summarize(a, asOf));
  const accounts = [
    { name: 'Operations', email: 'admin@bookleaf.test', role: 'Admin' },
    ...authors.map(({ author_id, name, email }) => ({ name, email, id: author_id, role: 'Author' }))
  ];

  async function generate(author) {
    const entry = {
      requestId: randomUUID(),
      authorId: author.author_id,
      name: author.name,
      status: 'Queued',
      created: Date.now()
    };
    log.unshift(entry);
    const input = prepare({ requestId: entry.requestId, author }, asOf);
    let timer;
    try {
      const response = await Promise.race([
        Promise.resolve().then(() => compose(input.modelBody)),
        new Promise((_, reject) => { timer = setTimeout(reject, timeout); })
      ]);
      Object.assign(entry, finish(input, response));
    } catch {
      Object.assign(entry, finish(input, null));
    } finally {
      clearTimeout(timer);
    }
  }

  return createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (!['127.0.0.1', 'localhost'].includes(req.headers.host?.split(':')[0])) return send(403, {});

    if (req.method === 'GET' && assets.has(req.url)) {
      const [filePath, type] = assets.get(req.url);
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
      return res.end(readFileSync(new URL(filePath, import.meta.url)));
    }

    const sid = /(?:^|; *)demo=([a-f0-9-]+)/.exec(req.headers.cookie || '')?.[1];
    const user = sessions.get(sid);

    if (req.method === 'GET' && req.url === '/api/state') {
      if (!user) return send(200, { user: null });
      return send(200, {
        user,
        asOf,
        authors: user.role === 'Admin' ? authors : authors.filter(a => a.author_id === user.id),
        log: user.role === 'Admin' ? log : []
      });
    }

    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json'
      || (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
      return send(403, {});
    }

    let data;
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return send(413, {});
      }
      data = JSON.parse(body) ?? {};
    } catch {
      return send(400, {});
    }

    if (req.url === '/api/login') {
      const account = accounts.find(a => a.email === data.email);
      if (!account || data.password !== 'demo-books') return send(401, { error: 'Check your email and password.' });
      sessions.delete(sid);
      const key = randomUUID();
      sessions.set(key, account);
      res.setHeader('Set-Cookie', 'demo=' + key + '; HttpOnly; Path=/; SameSite=Strict');
      return send(200, {});
    }

    if (req.url === '/api/logout') {
      sessions.delete(sid);
      res.setHeader('Set-Cookie', 'demo=; Max-Age=0; HttpOnly; Path=/; SameSite=Strict');
      return send(200, {});
    }

    if (user?.role !== 'Admin') return send(403, { error: 'Admin login required.' });
    if (req.url !== '/api/generate') return send(404, {});

    const selected = authors.filter(a => data.id === 'pending' ? a.royalty_pending > 0 : a.author_id === data.id);
    if (!selected.length) return send(400, { error: 'No eligible authors selected.' });

    const eligible = selected.filter(a => !log.some(e => e.authorId === a.author_id
      && (e.status === 'Queued' || (e.status === 'Success' && Date.now() - e.created < 60000))));
    if (!eligible.length) {
      return send(409, { error: 'Already generated. Check the notification log or retry in a minute.' });
    }

    await Promise.all(eligible.map(generate));
    send(200, { count: eligible.length, skipped: selected.length - eligible.length });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4173);
  preview().listen(port, '127.0.0.1', () => console.log('BookLeaf local preview at http://127.0.0.1:' + port));
}
