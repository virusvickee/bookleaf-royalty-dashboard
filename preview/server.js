import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { demoAuthors } from '../data/demo.js';
import { summarize, indiaDate, prepare, finish } from '../src/royalty.js';

const assets = new Map([['/', ['index.html','text/html']], ['/style.css',['style.css','text/css']], ['/app.js',['app.js','text/javascript']]]);
const demoReply = () => ({choices:[{message:{content:JSON.stringify({
  introduction:'Here is a breakdown of your titles and the royalties they have earned.',
  closing:'Thank you for trusting us with your stories. Please reach out if you have any questions.'
})}}]});

export function preview({compose=demoReply,timeout=5000}={}) {
  const sessions = new Map(), log = [];
  const asOf = indiaDate();
  const authors = demoAuthors(asOf).map(a=>summarize(a,asOf));
  const accounts = [{name:'Operations',email:'admin@example.test',role:'Admin'},
    ...authors.map(({id,name,email})=>({name,email,id,role:'Author'}))];

  async function generate(author) {
    const entry = {requestId:randomUUID(),authorId:author.id,name:author.name,status:'Queued',created:Date.now()};
    log.unshift(entry);
    const input = prepare({requestId:entry.requestId,author},asOf);
    let timer;
    try {
      const response = await Promise.race([Promise.resolve().then(()=>compose(input.modelBody)),
        new Promise((_,reject)=>{timer=setTimeout(reject,timeout)})]);
      Object.assign(entry,finish(input,response));
    } catch {
      Object.assign(entry,finish(input,null));
    } finally {
      clearTimeout(timer);
    }
  }

  return createServer(async (req,res)=>{
    const send = (status,body)=>{
      res.writeHead(status,{'Content-Type':'application/json'});
      res.end(JSON.stringify(body));
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (!['127.0.0.1','localhost'].includes(req.headers.host?.split(':')[0])) return send(403,{});
    if (req.method === 'GET' && assets.has(req.url)) {
      const [path,type]=assets.get(req.url);
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});
      return res.end(readFileSync(new URL(path, import.meta.url)));
    }
    const sid = /(?:^|; *)demo=([a-f0-9-]+)/.exec(req.headers.cookie || '')?.[1];
    const user = sessions.get(sid);
    if (req.method === 'GET' && req.url === '/api/state') {
      if (!user) return send(200,{user:null});
      return send(200,{user,asOf,authors:user.role==='Admin'?authors:authors.filter(a=>a.id===user.id),
        log:user.role==='Admin'?log:[]});
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json'
        || (req.headers.origin && req.headers.origin !== 'http://'+req.headers.host)) return send(403,{});
    let data;
    try {
      let body='';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body+=chunk;
        if (body.length>2048) return send(413,{});
      }
      data=JSON.parse(body) ?? {};
    } catch {return send(400,{});}
    if (req.url === '/api/login') {
      const account = accounts.find(a=>a.email===data.email);
      if (!account || data.password!=='demo-books') return send(401,{error:'Check your email and password.'});
      sessions.delete(sid);
      const key=randomUUID();
      sessions.set(key,account);
      res.setHeader('Set-Cookie','demo='+key+'; HttpOnly; Path=/; SameSite=Strict');
      return send(200,{});
    }
    if (req.url === '/api/logout') {
      sessions.delete(sid);
      res.setHeader('Set-Cookie','demo=; Max-Age=0; HttpOnly; Path=/; SameSite=Strict');
      return send(200,{});
    }
    if (user?.role!=='Admin') return send(403,{error:'Admin login required.'});
    if (req.url !== '/api/generate') return send(404,{});
    const selected = authors.filter(a=>data.id==='pending'?a.pending>0:a.id===data.id);
    if (!selected.length) return send(400,{error:'No authors selected.'});
    const eligible=selected.filter(a=>!log.some(e=>e.authorId===a.id && (e.status==='Queued' ||
      (e.status==='Success' && Date.now()-e.created<60000))));
    if (!eligible.length) return send(409,{error:'Already generated. Check the notification log or retry in a minute.'});
    await Promise.all(eligible.map(generate));
    send(200,{count:eligible.length,skipped:selected.length-eligible.length});
  });
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port=Number(process.env.PORT||4173);
  preview().listen(port,'127.0.0.1',()=>console.log('BookLeaf local preview at http://127.0.0.1:'+port));
}
