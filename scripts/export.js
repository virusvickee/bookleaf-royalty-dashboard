import { mkdirSync, writeFileSync } from 'node:fs';
import { demoAuthors } from '../data/demo.js';
import { summarize, indiaDate, prepare, finish } from '../src/royalty.js';

const out = (file, value) => writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2)+'\n');
for (const dir of ['bubble','n8n']) mkdirSync(dir,{recursive:true});
const asOf = process.argv[2] || indiaDate();
const authors = demoAuthors(asOf).map(a=>summarize(a,asOf));
function csv(file, rows) {
  const keys = Object.keys(rows[0]);
  const quote = v => '"' + String(v??'').replaceAll('"','""') + '"';
  out('bubble/'+file+'.csv', [keys,...rows.map(row=>keys.map(k=>row[k]))].map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n');
}
csv('authors',authors.map(({id,name,city,email})=>({externalId:id,name,city,email})));
const books = authors.flatMap(a=>a.books.map(b=>({...b,author:a.id})));
csv('books',books.map(({id,payouts,pending,payment,platforms,...fields})=>({externalId:id,...fields,platforms:platforms.join(', ')})));
csv('payouts',books.flatMap(b=>b.payouts.map((p,i)=>({externalId:b.id+'-'+i,book:b.id,...p}))));
const sample = authors[0];
const request = {requestId:'fixture-1',author:{id:sample.id,name:sample.name,
  books:sample.books.map(({id,title,status,publishedOn,copies,earned,paid,lastPayout})=>({id,title,status,publishedOn,copies,earned,paid,lastPayout}))}};
out('bubble/webhook.json',request);
out('bubble/callback.json',finish(prepare(request,asOf),{choices:[{message:{content:JSON.stringify({
  introduction:'Here is a closer look at your book sales and royalties.',
  closing:'Thank you for sharing your work with our readers.'
})}}]}));

const nodes = [], connections = {};
function node(name,type,typeVersion,x,y,parameters,extra={}) {
  nodes.push({id:'fcde2a9a-a150-495c-aa54-'+String(nodes.length+1).padStart(12,'0'),
    name,type:'n8n-nodes-base.'+type,typeVersion,position:[x,y],parameters,...extra});
  return name;
}
function wire(from,...to) {
  connections[from] = {main:to.map(name=>[{node:name,type:'main',index:0}])};
}
const start = node('Bubble request','webhook',2,0,0,{
  httpMethod:'POST',path:'bookleaf-royalty',authentication:'headerAuth',
  responseMode:'onReceived',options:{responseCode:202}
},{webhookId:'3132f360-91fc-41d2-b758-d6b874a03add', notesInFlow:true,notes:'Bind Bubble request header credential'});
const validate = node('Validate and prepare','code',2,240,0,{
  jsCode:[summarize,indiaDate,prepare].map(fn=>fn.toString()).join('\n\n')+'\nreturn [{json:prepare($input.first().json.body,indiaDate())}];'
});
const branch = node('Valid snapshot','if',2.2,480,0,{conditions:{
  options:{caseSensitive:true,leftValue:'',typeValidation:'strict',version:2},
  conditions:[{id:'042d4628-fd8f-4b22-bec7-e230d16d8140',leftValue:'={{ $json.valid }}',rightValue:true,
    operator:{type:'boolean',operation:'true',singleValue:true}}],combinator:'and'},options:{}});
function post(name,x,y,url,jsonBody,notes,extra) {
  return node(name,'httpRequest',4.2,x,y,{method:'POST',url,authentication:'genericCredentialType',
    genericAuthType:'httpHeaderAuth',sendBody:true,specifyBody:'json',jsonBody,
    options:{timeout:20000,redirect:{redirect:{followRedirects:false}}}},
    {retryOnFail:true,maxTries:3,waitBetweenTries:1500,notesInFlow:true,notes,...extra});
}
const ai = post('Compose email',720,-120,'https://api.openai.com/v1/chat/completions',
  '={{ $json.modelBody }}','Bind model Authorization header',{onError:'continueRegularOutput'});
const result = node('Build notification','code',2,970,0,{
  jsCode:finish.toString()+'\nreturn [{json:finish($("Validate and prepare").first().json,$input.first().json)}];'
});
const callback = post('Return result to Bubble',1220,0,
  'https://replace-me.invalid/version-test/api/1.1/wf/royalty_result','={{ $json }}',
  'Set fixed app URL and separate Bubble Authorization header',{});
wire(start,validate);
wire(validate,branch);
wire(branch,ai,result);
wire(ai,result);
wire(result,callback);
out('n8n/royalty-summary.json',{name:'BookLeaf | Author royalty summary',active:false,nodes,connections,
  settings:{executionOrder:'v1',executionTimeout:155,saveDataSuccessExecution:'none',saveDataErrorExecution:'none',saveManualExecutions:false},pinData:{}});
console.log('Exported demo data as of '+asOf+' and '+nodes.length+' workflow nodes.');
