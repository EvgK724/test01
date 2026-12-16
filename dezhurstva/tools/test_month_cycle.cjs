// Run with node --test. Check the code shipped to the browser with a fictional roster.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
function block(from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert(start >= 0 && end > start, 'Missing source block ' + from);
  return source.slice(start, end);
}
const mk = '2027-01';
const iso = '2026-12-17T04:30:00Z';
const ids = ['a', 'b'];
const receipts = ['a', 'b'].map(x => x.repeat(8) + '-0000-4000-9000-111111111111');
const hash = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const draft = {status: 'preliminary', version: 2, confirm: {need:ids, digest:hash(42), version:2,
  published:'2026-12-16T00:15:00Z', receiptIds:receipts, agreedCount:2, disagreed:0}};
const packet = {identity:'self-declared', schema:1, ok:true, sourceComplete:true, month:mk,
  version:2, digest:draft.confirm.digest, nonce:'1'.repeat(32), rosterHash:hash(ids), required:2,
  receiptIds:receipts, agreed:2, disagreed:0, ambiguous:0, waiting:0, allAgreed:true, checkedAt:iso};

function app() {
  const D = {months:{[mk]:structuredClone(draft)}, files:{[mk]:'example.xlsx'}};
  const ctx = {D, DAY:{}, MK:[mk], state:{me:'a'}, store:new Map(), C:{deadline:15},
               TextEncoder, crypto:crypto.webcrypto};
  vm.runInNewContext([
    block('const EKATERINBURG =', 'const userReducedMotion'),
    block('function shiftMonth(', 'function monthTitle('),
    block('function myKeys(', 'function watchCodes('),
    block('const DL =', 'const state ='),
    block('async function sha256Hex(', 'async function pinnedOffice('),
    block('function awaitingOwner(', 'async function checkVotes('),
    block('function ackKey(', 'function pendingAcks('),
    block('function validateWishDraft(', 'function wishDraftErrors('),
    block('function pubFile(', 'async function shareFile(')
  ].join('\n'), ctx);
  return ctx;
}

test('Distinct regular labels even for a shared prefix or identical surnames', () => {
  const {doctorCodes} = app();
  const names = {a:'Лекова', b:'Леонова', c:'Иванова', d:'Иванова'};
  const labels = doctorCodes(Object.keys(names), id=>names[id]);
  assert.equal(labels.a,'Лек');
  assert.equal(labels.b,'Лео');
  assert.equal(new Set(Object.values(labels)).size,4);
});

test('15th to 16th boundary is in UTC+05 and skips existing months', () => {
  const {D, wishTarget} = app();
  delete D.months[mk];
  const last = Date.parse('2026-12-15T18:59:59.999Z');
  assert.equal(wishTarget(last).mk, mk);
  assert.equal(+wishTarget(last).deadline,last);
  assert.equal(wishTarget(last + 1).mk, '2027-02');
  D.months[mk] = draft;
  assert.equal(wishTarget(last).mk, '2027-02');
});

test('Pages Date is the response time even when the object Age exceeds the receipt tolerance', async () => {
  const c = app();
  let now = Date.parse(iso), local = now, age = 136;
  Object.assign(c, {
    Date:class extends Date {static now(){return local}},
    BASE:'https://example.invalid/duty/', location:{protocol:'https:'}, document:{hidden:false},
    URL, AbortController, setTimeout, clearTimeout, refreshTimeDisplay(){},
    fetch:async(url, options)=>{
      assert.equal(url.href, c.BASE+'data/schedule.json');
      assert.equal(options.method,'HEAD');
      assert.equal(options.cache,'no-store');
      return {ok:true, headers:new Map([['date',new Date(now).toUTCString()],['age',String(age)]])};
    }
  });
  vm.runInContext(block('let timeCorrection =', 'function refreshTimeDisplay(')+'\nthis.readClock=clockNow;',c);
  await c.syncTime(true);
  assert.equal(c.readClock(), now);
  assert(await c.acceptCount(packet,mk,packet.nonce,c.readClock()));
  assert(!await c.acceptCount({...packet,checkedAt:new Date(now-121000).toISOString()},mk,packet.nonce,c.readClock()));

  delete c.D.months[mk];
  now = Date.parse('2026-12-15T18:59:59Z');
  age = 599;
  local = now+7200000;
  await c.syncTime(true);
  assert.equal(c.wishTarget(c.readClock()).mk,mk);
  local+=1000;
  assert.equal(c.wishTarget(c.readClock()).mk,'2027-02');
});

test('January stays preliminary at unanimity and becomes working only on the final state', () => {
  const c=app();
  c.C.ownerCycle=mk;
  vm.runInContext(block('function statusPills(', 'function monthGen('),c);
  const before=c.statusPills(mk);
  assert.match(before,/Предварительный/);
  assert.match(before,/Все согласны/);
  assert.doesNotMatch(before,/Рабочий/);
  c.D.months[mk].status='final';
  assert.match(c.statusPills(mk),/Рабочий/);
  assert.doesNotMatch(c.statusPills(mk),/Предварительный/);
});

test('Reject zero full days on a requested holiday, allow an explicit one', () => {
  const {validateWishDraft} = app();
  const cal = {verified:true, off:[mk+'-03',mk+'-04']};
  const w = {yes:[mk+'-03'], no:[], vac:[], yesWd:[], noWd:[], only:true, freeWe:0,
             total:{mode:'eq',n:1}, full:{mode:'eq',n:0}};
  assert(validateWishDraft(w,mk,cal).some(x=>x.code==='WANT_ZERO_FULL'));
  assert.equal(validateWishDraft(w,mk,{...cal,verified:false}).length,0);
  w.full.n=1;
  assert.equal(validateWishDraft(w,mk,cal).length,0);
  w.total.n=2;
  w.full.n=2;
  w.yes.push(mk+'-04');
  assert(validateWishDraft(w,mk,cal).some(x=>x.code==='COUNTS_INCOMPATIBLE'));
});

test('Receipt validation checks time, complete roster, revision, IDs, counts and extra fields', async () => {
  const {acceptCount} = app();
  const valid = changes=>acceptCount({...packet,...changes},mk,packet.nonce,Date.parse(iso));
  assert(await valid({}));
  for(const patch of [
    {version:1}, {digest:hash(41)}, {nonce:'bad'}, {rosterHash:hash(['b','a'])},
    {waiting:1}, {agreed:'2'}, {sourceComplete:false}, {allAgreed:false}, {extra:1},
    {checkedAt:'2026-12-17T04:20:00Z'}, {checkedAt:iso.slice(0,-1)},
    {receiptIds:receipts.slice().reverse()}, {receiptIds:[receipts[0],receipts[0]]},
    {receiptIds:[receipts[0].replace('-4000-', '-2000-')]}
  ]) assert.equal(await valid(patch),false,Object.keys(patch)[0]);
});

test('An opaque POST is pending. Only this doctor and version may use the receipt', () => {
  const {ackState, ackKey, D, store, state} = app();
  const c=D.months[mk].confirm;
  const reply={who:state.me, m:mk, ok:true, ver:2, digest:c.digest, receiptId:receipts[0]};
  c.receiptIds=[];
  store.set(ackKey(mk), JSON.stringify(reply));
  assert(ackState(mk).pending);
  c.receiptIds=receipts;
  assert(ackState(mk).done);
  state.me='b';
  assert(!ackState(mk).done);
  state.me='a';
  c.digest=hash(111);
  assert(!ackState(mk).done);
});

test('Unanimous preliminary data cannot leak into active shifts or printable files', () => {
  const {D,DAY,nextDuty,pubFile,awaitingOwner} = app();
  DAY[mk+'-03']={mk,who:['a'],end:Date.parse('2027-01-04T03:00Z')};
  assert(awaitingOwner(D.months[mk].confirm));
  assert.equal(nextDuty('a',Date.parse(iso)),null);
  assert.throws(()=>pubFile(mk,'xlsx'), /утверждение/);
  assert.throws(()=>pubFile(mk,'pdf'), /утверждение/);
  D.months[mk].status='final';
  assert.equal(nextDuty('a',Date.parse(iso)).mk,mk);
});

test('Four equal destinations stay in this window. Organizer entry is a profile button.', () => {
  const css=fs.readFileSync(path.join(__dirname,'interface.css'),'utf8');
  const nav=block('<nav class="tabs','</nav>');
  assert.deepEqual([...nav.matchAll(/data-tab="(.*?)"/g)].map(x=>x[1]),['me','all','wish','files']);
  assert(!nav.includes('href')&&!nav.includes('<a '));
  assert(css.includes('grid-template-columns:repeat(4,minmax(0,1fr))'));
  assert(!css.includes('with-office')&&!source.includes('pso-tab-open'));
  const profile={isOrganizer:()=>true,symbol:()=>''};
  vm.runInNewContext(block('function officeCard(', 'function setOfficeStep('),profile);
  assert.match(profile.officeCard(),/^<button .*data-act="office-open"/);
  assert(!profile.officeCard().includes('href'));
  profile.isOrganizer=()=>false;assert.equal(profile.officeCard(),'');
  assert.doesNotMatch(block('async function openOffice(', 'function setupOffice('),/location[. ]|window.open|<iframe/);
});

test('Installed app fills both edges even if layout and visual viewport both launch short',()=>{
  const ctx={};
  vm.runInNewContext(block('function pageExtent(', '(function bindScreen()'),ctx);
  const sample={root:706,layout:660,visual:660,offset:0,editing:false,phone:true,width:326,sw:375,sh:812,top:53};
  const result=props=>ctx.pageExtent({...sample,...props});
  const h=props=>result(props).height;
  assert.equal(result({}).minimum,'706px');
  assert.equal(h({reachable:()=>false}),'');
  assert.equal(h({root:660,reachable:()=>false}),'');
  assert.equal(result({root:660,reachable:()=>false}).minimum,'706px');
  assert.equal(h({root:660,reachable:y=>y===704}),'706px');
  assert.equal(h({sw:326,sh:706}),'');
  assert.equal(h({layout:812,root:812}),'706px');
  assert.equal(h({root:706,layout:706,visual:706,sw:326}),'');
  assert.equal(h({width:390,sw:390,root:844,layout:797,sh:844,visual:797,top:47}),'');
  assert.equal(h({width:390,sw:390,root:844,layout:844,sh:844,visual:755,top:47}),'755px');
  assert.equal(h({phone:false}),'660px');
  assert.equal(h({visual:440,offset:38,editing:true}),'478px');
  assert(result({visual:440,offset:38,editing:true}).keyboard);
  assert(!result({editing:true}).keyboard);
  assert.equal(h({visual:0}),'');
  assert.equal(h({visual:undefined}),'');
  assert.equal(h({root:326,layout:326,visual:326,width:706}),'');
  const css=fs.readFileSync(path.join(__dirname,'interface.css'),'utf8');
  assert(css.includes('html,body{height:100vh}')&&css.includes('display-mode:standalone'));
  assert(css.includes('.top .wrap{padding-top:var(--safe-top)}'));
  assert(!css.slice(css.indexOf('#appFrame{'),css.indexOf('#appFrame>main')).includes('padding-top:'));
});

test('Floating four-way navigation overlays scrolling content with a reachable end',()=>{
  const css=fs.readFileSync(path.join(__dirname,'interface.css'),'utf8');
  const section=(from,to)=>css.slice(css.indexOf(from),css.indexOf(to,css.indexOf(from)+from.length));
  const shell=section('#appFrame{','body{font-weight');
  assert(shell.includes('height:var(--page-height,100%)')&&!shell.includes('position:fixed'));
  const band=section('.tabs-wrap{','nav.tabs{');
  assert(band.includes('position:absolute')&&band.includes('pointer-events:none')&&!band.includes('background'));
  assert(band.includes('safe-area-inset-bottom')&&band.includes('safe-area-inset-left'));
  const tabs=section('nav.tabs{','.tab{');
  assert(tabs.includes('border-radius:999px')&&tabs.includes('pointer-events:auto'));
  assert(tabs.includes('-webkit-backdrop-filter:blur(')&&tabs.includes('backdrop-filter:blur('));
  assert(css.includes('prefers-reduced-transparency:reduce'));
  assert(css.includes('calc(var(--tabs-h) + 16px)')&&css.includes('calc(var(--tabs-h) + 12px)'));
  assert(!source.includes('--visible-edge'));
  assert(source.indexOf('id="appFrame"')<source.indexOf('<main id="main"'));
  assert(source.includes('</nav></div>\n</div>'));
});

test('Title stays put on contact, follows the gesture gradually and stops at every intermediate point',()=>{
  const ctx={};
  vm.runInNewContext(block('function titlePosition(', 'let titleLast='),ctx);
  const pos=y=>ctx.titlePosition(y,68,false).shift;
  assert.equal(pos(-4),0);assert.equal(pos(0),0);assert.equal(pos(32),0);
  assert(pos(40)>0 && pos(40)<2);
  assert.equal(pos(62),15);assert.equal(pos(72),25);assert.equal(pos(91),44);
  for(let y=1;y<200;y++) assert(pos(y)>=pos(y-1) && pos(y)-pos(y-1)<=1.0001);
  assert.equal(pos(500),71);
  assert.equal(ctx.titlePosition(40,68,true).shift,8);
  assert.doesNotMatch(block('function titlePosition(', 'function monthBar()'),/\.animate\(|setTimeout|setInterval|requestAnimationFrame|touchstart/);
});

test('The previous private bookmark cannot give device access', async()=>{
  const id='x'.repeat(55),url='https://script.google.com/macros/s/'+id+'/exec';
  const ctx={OFFICE_PIN:crypto.createHash('sha256').update(url).digest('hex'),crypto:crypto.webcrypto,
             window:{crypto:crypto.webcrypto},TextEncoder};
  vm.runInNewContext(block('async function sha256Hex(', '// Old bookmarks'),ctx);
  assert.equal(await ctx.pinnedOffice(url),url);
  assert.equal(await ctx.pinnedOffice(id),url);
  for(const rejected of [url+'?x=y',url.replace('script.google.com','example.invalid'),'y'.repeat(55)]) {
    assert.equal(await ctx.pinnedOffice(rejected),'');
  }
  assert(source.includes('state.me===C.organizer&&!state.picking'));
  assert(!source.includes('Екатеринбург'));
  assert(!source.includes('a.href=privateOffice'));
  assert(!source.includes('store.set(OFFICE_KEY'));
  assert(!source.includes('id="pairLink"'));
  assert(!source.includes('target="_blank" rel="noopener noreferrer">\u0024{inside}'));
});

test('File sharing falls back only with a second gesture. Cancellation stays private.',async()=>{
 const dlg={open:false,showModal(){this.open=true},close(){this.open=false;this.onclose?.()}};
 const save={},hint={},ui={saveFileDialog:dlg,saveFileNow:save,saveFileHint:hint};
 let written=0;
 const navigator={canShare:()=>true,share:async()=>{throw {name:'AbortError'}}};
 const document={getElementById:id=>ui[id],body:{append(){}},
   createElement:()=>({click(){written++},remove(){}})};
 const ctx={document,navigator,URL:{createObjectURL:()=>'blob:local',revokeObjectURL(){}},setTimeout:fn=>fn()};
 vm.runInNewContext(block('async function shareFile(', 'let orgOpen ='),ctx);
 const pdf={type:'application/pdf',name:'demo.pdf'};
 await ctx.shareFile(pdf);
 assert.equal(dlg.open,false);assert.equal(written,0);
 navigator.share=async()=>{throw {name:'NotAllowedError'}};
 await ctx.shareFile(pdf);
 assert.equal(dlg.open,true);assert.equal(save.textContent,'Сохранить PDF');
 assert.equal(written,0);dlg.close();
 assert.equal(save.onclick,null);
 navigator.canShare=()=>false;await ctx.shareFile({name:'demo.xlsx'});
 assert.equal(dlg.open,true);assert.equal(save.textContent,'Сохранить Excel');
 assert.equal(written,0);save.onclick();assert.equal(dlg.open,false);assert.equal(written,1);
 navigator.canShare=()=>{throw {name:'SecurityError'}};
 await ctx.shareFile(pdf);assert.equal(dlg.open,true);dlg.close();assert.equal(written,1);
});


test('Device secrets stay within nonextractable Web Crypto keys. An incorrect response must fail.',async()=>{
 const body=fs.readFileSync(path.join(__dirname,'device.js'),'utf8');
 const ctx={window:{isSecureContext:true,indexedDB:{},crypto:crypto.webcrypto},crypto:crypto.webcrypto,
   TextEncoder,navigator:{onLine:true},clockNow:()=>Date.now(),setTimeout,clearTimeout,AbortController};
 ctx.window.top=ctx.window;
 vm.runInNewContext(body,ctx);
 const url='https://example.invalid/device';
 const api=ctx.deviceService(url);
 const key=await crypto.webcrypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const d={key,id:'a'.repeat(32)};
 let calls=0,signed;
 ctx.fetch=async(endpoint,opts)=>{
   assert.equal(endpoint,url);assert.equal(opts.credentials,'omit');
   assert.equal(opts.method,'POST');assert.equal(opts.cache,'no-store');assert.equal(opts.referrerPolicy,'no-referrer');
   const request=JSON.parse(opts.body);
   assert(!('key' in request));
   const nonce=JSON.parse(request.body)[1];
   const q='request-v2\n'+d.id+'\n'+request.body;
   signed=await crypto.webcrypto.subtle.verify('HMAC',key,Buffer.from(request.mac,'hex'),Buffer.from(q));
   const text=JSON.stringify({ok:true,nonce:calls===2?'old':nonce,value:'ok'});
   const mac=Buffer.from(await crypto.webcrypto.subtle.sign('HMAC',key,Buffer.from('reply-v2\n'+d.id+'\n'+text))).toString('hex');
   const packet={body:calls===1?text+' ':text,mac};
   calls++;
   return {ok:true,json:()=>packet};
 };
 assert.equal(await api.call(d,'probe'),'ok');assert(signed);
 await assert.rejects(api.call(d,'probe'),/SIGNATURE/);
 await assert.rejects(api.call(d,'probe'),/SIGNATURE/);
 ctx.window.top={};
 await assert.rejects(api.call(d,'probe'),/DEVICE_STORAGE/);
 assert.equal(calls,3);assert(!body.includes('localStorage'));
});

test('A clock error can retry once with signed server time and a new nonce. Ambiguous writes never retry.',async()=>{
 const body=fs.readFileSync(path.join(__dirname,'device.js'),'utf8');
 const ctx={window:{isSecureContext:true,indexedDB:{},crypto:crypto.webcrypto},crypto:crypto.webcrypto,
   TextEncoder,navigator:{onLine:true},clockNow:()=>Date.now()+7200000,setTimeout,clearTimeout,AbortController};
 ctx.window.top=ctx.window;
 vm.runInNewContext(body,ctx);
 const api=ctx.deviceService('https://example.invalid/phone');
 const key=await crypto.webcrypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const d={key,id:'b'.repeat(32)},calls=[];
 ctx.fetch=async(url,opts)=>{
   const [clock,nonce]=JSON.parse(JSON.parse(opts.body).body);
   calls.push({clock,nonce});
   const ok=Math.abs(Date.now()-clock)<180000;
   const text=JSON.stringify({ok,nonce,now:Date.now(),error:ok?'':'CLOCK',value:ok?'saved':null});
   const mac=Buffer.from(await crypto.webcrypto.subtle.sign('HMAC',key,Buffer.from('reply-v2\n'+d.id+'\n'+text))).toString('hex');
   return {ok:true,json:()=>({body:text,mac})};
 };
 assert.equal(await api.call(d,'ownerSavePlan'),'saved');
 assert.equal(calls.length,2);
 assert.notEqual(calls[0].nonce,calls[1].nonce);
 assert(Math.abs(Date.now()-calls[1].clock)<2000);
 let unconfirmed=0;
 ctx.fetch=async()=>{unconfirmed++;throw Error('No reply')};
 await assert.rejects(api.call(d,'ownerShareCycle'),/NO_REPLIES/);
 assert.equal(unconfirmed,1);
});
