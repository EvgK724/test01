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

test('The private shell can select only public tabs, without exposing a profile or draft', () => {
  const messages=[];
  const parent={postMessage:(m,origin)=>messages.push([Object.keys(m).sort(),m.tab,origin])};
  const ctx={state:{me:'',tab:'me'},C:{organizer:'a'},location:{search:'?layout=tabs'},
     window:{parent, addEventListener:(type,fn)=>{if(type==='message')ctx.receive=fn;}},
     document:{querySelectorAll:()=>[]},tabsWrap:{hidden:false},URLSearchParams,
     setTabsH(){},badge(){},render(){ctx.syncShell()}};
  vm.runInNewContext(block('let shellOrigin=', 'function officeCard('),ctx);
  const origin='https://n-example-0lu-script.googleusercontent.com';
  const call=(src,url,tab)=>ctx.receive({source:src,origin:url,data:{kind:'pso-tab-open',tab}});
  call({},origin,'wish');
  call(parent,'https://example.invalid','all');
  call(parent,origin+'.invalid','all');
  call(parent,origin,'office');
  assert.deepEqual(messages,[]);
  assert.equal(ctx.tabsWrap.hidden,false);
  call(parent,origin,'all');
  assert.equal(ctx.tabsWrap.hidden,true);
  assert.deepEqual(messages,[[['kind','tab'],'all',origin]]);
  assert.equal(ctx.state.tab,'all');
  ctx.state.me='b';
  call(parent,origin,'files');
  assert.equal(ctx.state.me,'b');
  assert.equal(ctx.state.tab,'files');
  assert.equal(messages.length,2);
});

test('Paired owner tab requires a matching private URL and selection', async()=>{
  const id='x'.repeat(55),url='https://script.google.com/macros/s/'+id+'/exec';
  const ctx={OFFICE_PIN:crypto.createHash('sha256').update(url).digest('hex'),crypto:crypto.webcrypto,
             window:{crypto:crypto.webcrypto},TextEncoder};
  vm.runInNewContext(block('async function sha256Hex(', 'let shellOrigin='),ctx);
  assert.equal(await ctx.pinnedOffice(url),url);
  assert.equal(await ctx.pinnedOffice(id),url);
  for(const rejected of [url+'?x=y',url.replace('script.google.com','example.invalid'),'y'.repeat(55)]) {
    assert.equal(await ctx.pinnedOffice(rejected),'');
  }
  assert(source.includes('state.me===C.organizer&&!state.picking'));
  assert(!source.includes('Екатеринбург'));
  assert(!source.includes('target="_blank" rel="noopener noreferrer">\u0024{inside}'));
});

test('File sharing falls back only with a second gesture. Cancellation stays private.',async()=>{
 const dlg={open:false,showModal(){this.open=true},close(){this.open=false;this.onclose?.()}};
 const save={},hint={},ui={saveFileDialog:dlg,saveFileNow:save,saveFileHint:hint};
 let written=0;
 const navigator={canShare:()=>true,share:async()=>{throw {name:'AbortError'}}};
 const document={getElementById:id=>ui[id],body:{append(){}},
   createElement:()=>({click(){written++},remove(){}})};
 const ctx={document,navigator,inOwnerShell:true,URL:{createObjectURL:()=>'blob:local',revokeObjectURL(){}},setTimeout:fn=>fn()};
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
