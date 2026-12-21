const root=document.querySelector('#root'), modal=document.querySelector('dialog');
let state, page='home', filter='', city='', search='', timer, busy=false;
const paths={
  book:'M12 6Q8 2 2 4v15q6-2 10 2 4-4 10-2V4q-6-2-10 2v15',
  logout:'M10 4H4v16h6m-1-8h13m-5-5 5 5-5 5',
  next:'m9 6 6 6-6 6',close:'M6 6l12 12M6 18 18 6',
  check:'M20 6 9 17l-5-5',clock:'M12 7v5l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  search:'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  send:'M22 2 9 15m13-13-8 20-5-7-7-5Z',back:'M21 12H3m7-7-7 7 7 7',
  arrow:'M3 12h18m-7-7 7 7-7 7',mail:'M2 5h20v14H2zM2 5l10 8L22 5'
};
const icon=k=>'<svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const brand='<strong class="brand">'+icon('book')+'BookLeaf</strong>';
const scene=`<svg class="scene" viewBox="0 0 440 280" aria-hidden="true">
<circle cx="267" cy="130" r="110" fill="#ffbf70"/>
<path fill="#ec865e" d="M167 177q60-100 202-80a110 110 0 0 1-202 80"/>
<path d="M144 87q20-6 37 9q1-14 21-21M112 121q14-2 25 6 3-10 14-13" fill="none" stroke="#ffdfae" stroke-width="3"/>
<g stroke="#153e38" stroke-width="4" stroke-linejoin="round">
<path d="M23 224h375v51H25Q-10 250 23 224" fill="#dd7951"/>
<path d="M54 232h327v35H54q-16-16 0-35" fill="#fff0d3"/>
<path d="M92 175h319q32 23 0 49H92Z" fill="#86bba1"/>
<path d="M99 184h265q18 15 0 31H99Z" fill="#fff0d3"/>
<g transform="rotate(-9 360 175)"><path d="M53 122h310v53H53q-40-27 0-53" fill="#edae4c"/>
<path d="M82 131h272v35H82q-16-17 0-35" fill="#fff0d3"/></g>
</g>
<path stroke="#c6b592" stroke-width="1.6" d="M110 195h241m-124 10h136M69 245h285m-248 10h254M97 188l246-39"/>
<path fill="#c5553e" d="M273 246h37v34l-18-9-19 9z"/>
</svg>`;
const escapeHtml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const money=n=>'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2});
const date=(s,time=false)=>s?new Date(s).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata',...(time?{hour:'2-digit',minute:'2-digit'}:{})}):'—';
const initials=a=>a.name.split(' ').map(n=>n[0]).join('');
const pill=s=>'<span class="pill '+s.split(' ')[0]+'">'+escapeHtml(s)+'</span>';
const action=(cmd,label,cls='')=>`<button class="${cls}" data-action="${cmd}">${label}</button>`;
const avatar=a=>`<span class="avatar">${initials(a)}</span>`;
const empty=s=>'<div class="empty">'+s+'</div>';
const admin=()=>state.user.role==='Admin';
function notify(s){
  const box=document.querySelector('#notice');
  box.textContent=s;
  clearTimeout(timer);
  timer=setTimeout(()=>box.textContent='',4200);
}
async function api(path,body){
  const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'Request failed. Try again.');
  return result;
}
function login(){
  root.innerHTML=`<main class="welcome"><section>${brand}<div><small>AUTHOR ROYALTIES</small><h1>Every title.<br>Every royalty.</h1></div>${scene}</section>
    <form><h2>Welcome back</h2><p>Sign in to your BookLeaf workspace.</p>
    <label>Email address<input required name="email" type="email" autocomplete="username" value="ananya@example.test"></label>
    <label>Password<input required name="password" type="password" autocomplete="current-password" value="demo-books"></label>
    <button class="primary">Sign in ${icon('arrow')}</button>
    <hr><small>EXPLORE THE DEMO</small><div class="row">${action('login:ananya','Author')}${action('login:admin','Admin')}</div>
    <p class="hint">Sample records only. Email delivery is off.</p></form></main>`;
}
function totals(list){
  const sum=k=>money(list.reduce((n,a)=>n+a[k],0));
  return `<div class="totals"><article><span>Total earned</span><b>${sum('earned')}</b>${scene}</article>
  <article><span>Total paid</span><b>${sum('paid')}</b><i>${icon('check')}</i></article>
  <article><span>Pending payout</span><b>${sum('pending')}</b><i>${icon('clock')}</i></article></div>`;
}
function table(headers,rows){
  return rows.length?`<div class="scroll"><table><thead><tr>${headers.map(h=>'<th>'+h+'</th>').join('')}</tr></thead>
  <tbody>${rows.map(row=>{
    let i=0;
    return row.replaceAll('<td>',()=>'<td data-label="'+headers[i++]+'">');
  }).join('')}</tbody></table></div>`:empty('No matching records.');
}
function line(cmd,cols){
  return `<tr data-action="${cmd}"><td>${action(cmd,cols[0],'name') /* keyboard target */}</td>${cols.slice(1).map(c=>'<td>'+c+'</td>').join('')}<td>${icon('next')}</td></tr>`;
}
const head=(title,sub,button='')=>`<div class="head"><div><h1>${title}</h1><p>${sub}</p></div>${button}</div>`;
function authorRows(){
  const list=state.authors.filter(a=>(!filter||a.payment===filter)&&(!city||a.city===city)&&a.name.toLowerCase().includes(search.toLowerCase()));
  return table(['Author','City','Books','Earned','Pending','Payout status',''],list.map(a=>line('author:'+a.id,[
    avatar(a)+escapeHtml(a.name),a.city,a.books.length,money(a.earned),money(a.pending),pill(a.payment)])));
}
function overview(){
  const list=state.authors;
  const select=(key,label,opts)=>`<select aria-label="${label}" id="${key}"><option value="">${label}</option>${opts.map(s=>'<option>'+s+'</option>').join('')}</select>`;
  const count=list.filter(a=>a.pending>0).length;
  return head('Author overview',list.length+' authors · '+list.reduce((n,a)=>n+a.books.length,0)+' titles',
    action('confirm',icon('send')+'Generate pending summaries ('+count+')','primary'))+totals(list)+
    `<section class="panel"><div class="toolbar"><label class="search">${icon('search')}<input id="search" aria-label="Search authors" placeholder="Search authors" value="${escapeHtml(search)}"></label>
    ${select('city','All cities',[...new Set(list.map(a=>a.city))])}${select('filter','All statuses',['Fully paid','Pending','Overdue','In production'])}</div>
    <div id="results">${authorRows()}</div></section>`;
}
function authorPage(a){
  const rows=a.books.map(b=>line('book:'+b.id,[
    `<span class="cover c${Number(b.id.slice(1))%4}"></span><span>${escapeHtml(b.title)}<em>${b.genre}</em></span>`,
    b.copies,money(b.earned),money(b.paid),money(b.pending),date(b.lastPayout),pill(b.payment)]));
  return (admin()?action('home',icon('back')+'All authors','back'):'')+
    head(admin()?escapeHtml(a.name):'My royalties',a.books.length+' titles · '+a.copies.toLocaleString('en-IN')+' copies sold'+(admin()?' · '+a.city:''),
    admin()?action('generate:'+a.id,icon('mail')+'Generate summary','primary'):'')+
    totals([a])+`<section class="panel"><h2>${admin()?'Books':'My books'}</h2>${table(['Title','Sold','Earned','Paid','Pending','Last payout','Status',''],rows)}</section>`;
}
function history(a){
  const rows=a.books.flatMap(b=>b.payouts.map(p=>({...p,title:b.title}))).sort((a,b)=>b.date.localeCompare(a.date));
  return rows.length?table(['Date','Book','Amount'],rows.map(p=>`<tr><td>${date(p.date)}</td><td>${escapeHtml(p.title)}</td><td>${money(p.amount)}</td></tr>`)):empty('No payouts recorded yet.');
}
function logs(){
  return head('Notification log','Open a row to review the draft. Success means the draft was saved locally.')+
    '<section class="panel">'+(state.log.length?table(['Author','Time (IST)','Status',''],state.log.map(e=>line('log:'+e.requestId,[
      avatar(e)+escapeHtml(e.name),date(e.completedAt||e.created,true),pill(e.status)]))):empty('No summaries yet. Generate one from the author overview.'))+'</section>';
}
function render(){
  if(!state.user)return login();
  const user=state.user;
  const nav=(p,title)=>action(p,title,page===p||p==='home'&&page.startsWith('author:')?'active':'');
  let content;
  if(!admin()){
    const a=state.authors[0];
    content=page==='history'?head('Payout history','Payments across all titles')+'<section class="panel">'+history(a)+'</section>':authorPage(a);
  } else if(page.startsWith('author:')){
    const a=state.authors.find(a=>a.id===page.split(':')[1]);
    content=authorPage(a)+'<section class="panel"><h2>Payout history</h2>'+history(a)+'</section>';
  } else content=page==='logbook'?logs():overview();
  root.innerHTML=`<header><div>${brand}<nav>${admin()?nav('home','Authors')+nav('logbook','Notification log'):nav('home','My books')+nav('history','Payout history')}</nav>
    <div class="account">${avatar(user)}<span>${escapeHtml(user.name)}<em>${user.role}</em></span><button aria-label="Sign out" title="Sign out" data-action="logout">${icon('logout')}</button></div></div></header>
    <main>${content}<footer>Demo data · ${date(state.asOf)} · No emails are sent</footer></main>`;
  if(document.querySelector('#city')){
    document.querySelector('#city').value=city;
    document.querySelector('#filter').value=filter;
  }
}
function openModal(title,body){
  modal.innerHTML=action('close',icon('close')+'<span>Close</span>','close')+'<h2 id="modal-title">'+escapeHtml(title)+'</h2>'+body;
  modal.showModal();
}
function bookModal(id){
  const b=state.authors.flatMap(a=>a.books).find(b=>b.id===id);
  const items=[['ISBN',b.isbn],['Genre',b.genre],['Status',b.status],['Publication date',date(b.publishedOn)],['MRP',money(b.mrp)],['Platforms',b.platforms.join(', ')||'—'],['Copies sold',b.copies],['Earned',money(b.earned)],['Paid',money(b.paid)],['Pending',money(b.pending)],['Last payout',date(b.lastPayout)]];
  openModal(b.title,pill(b.payment)+'<dl>'+items.map(([k,v])=>'<dt>'+k+'</dt><dd>'+escapeHtml(v)+'</dd>').join('')+'</dl>');
}
async function refresh(){state=await api('state');render();}
async function handle(cmd){
  if(busy)return;
  const [op,id]=cmd.split(':');
  if(op==='close')return modal.close();
  if(op==='book')return bookModal(id);
  if(op==='log'){
    const e=state.log.find(e=>e.requestId===id);
    return openModal(e.subject||'Summary status','<pre>'+escapeHtml(e.message||e.error||e.status)+'</pre>');
  }
  if(op==='confirm')return openModal('Generate summaries?', '<p>This includes all authors with a pending balance, even outside your current filters. No email will be sent.</p>'+action('generate:pending','Generate drafts','primary'));
  busy=true;
  try{
    if(op==='login'||op==='logout'){
      const loginData=id?{email:id+'@example.test',password:'demo-books'}:op==='login'?Object.fromEntries(new FormData(document.querySelector('form'))):{};
      await api(op,loginData);
      page='home';filter=city=search='';
    } else if(op==='generate'){
      modal.close();
      const result=await api('generate',{id});
      page='logbook';
      notify(result.count+' processed'+(result.skipped?' · '+result.skipped+' recent duplicates skipped':''));
    } else page=cmd;
    await refresh();
    window.scrollTo(0,0);
  }catch(err){notify(err.message);}
  finally{busy=false;}
}
document.addEventListener('click',event=>{
  const el=event.target.closest('[data-action]');
  if(el){event.preventDefault();handle(el.dataset.action);}
});
document.addEventListener('submit',event=>{event.preventDefault();handle('login');});
document.addEventListener('input',event=>{
  const {id,value}=event.target;
  if(id==='search')search=value;
  else if(id==='city')city=value;
  else if(id==='filter')filter=value;
  else return;
  document.querySelector('#results').innerHTML=authorRows();
});
refresh().catch(e=>notify(e.message));
