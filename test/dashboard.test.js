import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { demoAuthors } from '../data/demo.js';
import { indiaDate, summarize, prepare, finish } from '../src/royalty.js';
import { preview } from '../preview/server.js';

const asOf='2026-12-21';
const authors=demoAuthors(asOf);
const request=author=>({author,requestId:'fixture-1'});
const reply=(introduction='Here is your royalty update.')=>({choices:[{message:{content:JSON.stringify({
  introduction,closing:'Thank you for sharing your stories with us.'
})}}]});
test('IST date and the strict 90-day boundary with and without a payout',()=>{
  assert.equal(indiaDate(new Date('2026-12-20T18:30:00Z')),asOf);
  const a=structuredClone(authors[3]);
  const b=a.books[0];
  b.publishedOn='2026-09-22';
  assert.equal(summarize(a,asOf).payment,'Pending');
  b.publishedOn='2026-09-21';
  assert.equal(summarize(a,asOf).payment,'Overdue');
  b.lastPayout='2026-09-22'; b.paid=50;
  assert.equal(summarize(a,asOf).payment,'Pending');
  b.lastPayout='2026-09-21';
  assert.equal(summarize(a,asOf).payment,'Overdue');
  b.paid=b.earned;
  assert.equal(summarize(a,asOf).payment,'Fully paid');
});
test('rollups reconcile across books to the paise',()=>{
  const a=summarize(authors[0],asOf);
  assert.deepEqual([a.earned,a.paid,a.pending,a.copies],[56510,40180,16330,1568]);
  assert.deepEqual(authors.map(x=>summarize(x,asOf).payment),['Pending','Overdue','Fully paid','Overdue','Pending','In production']);
  const decimal=structuredClone(authors[3]);
  Object.assign(decimal.books[0],{earned:0.3,paid:0.1});
  assert.equal(summarize(decimal,asOf).pending,0.2);
});
test('reject malformed and conflicting records before model call',()=>{
  for(const patch of [{copies:-1},{earned:0.123},{paid:999999},{publishedOn:'2026-02-31'},{lastPayout:'2090-01-01'}]){
    const author=structuredClone(authors[3]);
    Object.assign(author.books[0],patch);
    const input=prepare(request(author),asOf);
    assert.equal(input.valid,false);
    assert.equal(finish(input,null).status,'Failed');
  }
  assert.throws(()=>prepare({},asOf),/identifiers/);
});
test('draft variants retain authoritative figures and policy',()=>{
  const draft=i=>finish(prepare(request(authors[i]),asOf),reply()).message;
  assert.match(draft(0),/Dear Ananya Rao,[\s\S]+₹16,330.00[\s\S]+45 days/);
  assert.match(draft(0),/Postcards from Home — In production/);
  assert.match(draft(1),/overdue/);
  assert.match(draft(2),/All your royalties have been paid/);
  assert.doesNotMatch(draft(2),/45 days/);
  assert.match(draft(5),/no royalties due yet/);
});
test('reject unavailable and malformed AI content without leaking upstream errors',()=>{
  const input=prepare(request(authors[0]),asOf);
  assert.ok(!JSON.stringify(input.modelBody).includes('@example.test'));
  for(const r of [null,{error:'private details'},reply('Expect ₹60 tomorrow.'),reply('<script>alert()</script>')]){
    const result=finish(input,r);
    assert.equal(result.status,'Failed');
    assert.equal(result.message,'');
    assert.doesNotMatch(JSON.stringify(result),/private details/);
  }
});
test('exported n8n code processes actual example payload and both branches',()=>{
  const read=f=>JSON.parse(readFileSync(f,'utf8'));
  const flow=read('n8n/royalty-summary.json');
  const node=name=>flow.nodes.find(n=>n.name===name);
  assert.equal(node('Bubble request').parameters.authentication,'headerAuth');
  assert.equal(node('Compose email').onError,'continueRegularOutput');
  assert.equal(node('Return result to Bubble').parameters.genericAuthType,'httpHeaderAuth');
  assert.equal(flow.connections['Valid snapshot'].main[1][0].node,'Build notification');
  for (const n of flow.nodes) {
    if (n.type.endsWith('.code')) {
      const fn=n.name==='Build notification'?finish:prepare;
      assert.ok(n.parameters.jsCode.includes(fn.toString()),'Regenerate workflow with npm run build');
    }
  }
  function run(name,json,prior){
    const fn=new Function('$input','$',node(name).parameters.jsCode);
    return fn({first:()=>({json})},()=>({first:()=>({json:prior})}))[0].json;
  }
  const body=read('bubble/webhook.json');
  const input=run('Validate and prepare',{body});
  assert.equal(run('Build notification',reply(),input).status,'Success');
  assert.equal(run('Build notification',{error:'timeout'},input).status,'Failed');
  body.author.books[0].paid=-1;
  const invalid=run('Validate and prepare',{body});
  assert.equal(run('Build notification',invalid,invalid).status,'Failed');
});
async function client(t,opts){
  const server=preview(opts).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  let cookie='';
  return async(path,body)=>{
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method:body?'POST':'GET',headers:{'content-type':'application/json',cookie},body:JSON.stringify(body)});
    if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
    return {status:r.status,...await r.json()};
  };
}
const login=name=>({email:name+'@example.test',password:'demo-books'});
test('anonymous, author and admin sessions observe different data',async t=>{
  const api=await client(t);
  assert.equal((await api('state')).user,null);
  assert.equal((await api('login',{...login('admin'),password:'bad'})).status,401);
  for(const [name,id] of [['ananya','A1'],['kabir','A2']]){
    await api('login',login(name));
    const state=await api('state');
    assert.deepEqual(state.authors.map(a=>a.id),[id]);
    assert.deepEqual(state.log,[]);
    assert.equal((await api('generate',{id})).status,403);
  }
  await api('login',login('admin'));
  assert.equal((await api('state')).authors.length,6);
  await api('logout',{});
  assert.equal((await api('state')).user,null);
});
test('concurrent clicks and bulk dispatch deduplicate eligible authors',async t=>{
  const api=await client(t,{compose:()=>new Promise(resolve=>setTimeout(()=>resolve(reply()),30))});
  await api('login',login('admin'));
  const pair=await Promise.all([1,2].map(()=>api('generate',{id:'A1'})));
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual(await api('generate',{id:'pending'}),{status:200,count:3,skipped:1});
  const state=await api('state');
  assert.deepEqual(state.log.map(e=>e.authorId).sort(),['A1','A2','A4','A5']);
  assert.ok(state.log.every(e=>e.status==='Success'));
});
test('timeouts log a failure and allow immediate retry',async t=>{
  let first=true;
  const api=await client(t,{compose:()=>first?new Promise(()=>{}):reply(),timeout:15});
  await api('login',login('admin'));
  await api('generate',{id:'A1'});
  assert.equal((await api('state')).log[0].status,'Failed');
  first=false;
  await api('generate',{id:'A1'});
  assert.equal((await api('state')).log[0].status,'Success');
});
