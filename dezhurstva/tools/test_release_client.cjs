'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=name=>fs.readFileSync(require('node:path').join(__dirname,name),'utf8');

function client() {
  const sent=[],signed=[];
  const context={
    navigator:{},window:{},location:{href:'https://app.invalid/roster/'},
    C:{ownerCycle:'2027-01'},URL,AbortController,setTimeout,clearTimeout,
    WISH_SIGNALS_URL:'https://alerts.invalid/',
    device:{id:'test-device'},isOrganizer:()=>true,
    newReceiptId:()=>'beefcafe-babe-face-abba-cafecafecafe',
    mobileOffice:{
      releaseProof:async(...args)=>{
        signed.push(args);
        return {v:2,id:'test-device',body:'probe',mac:'mock'};
      }
    },
    reply:{},
    fetch:async(url,options)=>{
      const body=JSON.parse(options.body);
      sent.push({url,options,body});
      return {ok:true,json:async()=>({v:1,ok:true,now:1700000000000,
        state:'STARTED',nonce:body.nonce,...context.reply})};
    }
  };
  const api=vm.runInNewContext(source('alerts.js')+'\ndutyAlerts()',context);
  return {start:api.startRelease,refresh:api.refreshBoard,context,sent,signed};
}

test('only a signed request, independent of the notification permission', async()=>{
  const {start,sent,signed}=client();
  for(const phase of ['preliminary','final']){
    assert.equal(await start('2027-01',phase,2),'STARTED');
    const {url,options,body}=sent.at(-1);
    assert.equal(url,'https://alerts.invalid/');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.method,'POST');
    assert.equal(options.keepalive,true);
    assert.equal(options.cache,'no-store');
    assert.match(body.nonce,/^[0-9a-f]{32}$/);
    assert.deepEqual(signed.at(-1),[body.nonce,'2027-01',phase,2]);
    assert.deepEqual(body,{v:1,op:'release',nonce:body.nonce,month:'2027-01',phase,version:2,
      proof:{v:2,id:'test-device',body:'probe',mac:'mock'}});
  }
  assert.equal(sent.length,2);
});

test('invalid scope, non-organizer and lost phone pairing cannot dispatch',async()=>{
  const {start,sent,signed,context}=client();
  for(const args of [
    ['2026-12','preliminary',1],['2027-13','final',1],[['2027-01'],'final',1],
    ['2027-01','draft',1],['2027-01','final','1'],['2027-01','final',0],
    ['2027-01','preliminary',1.5],['2027-01','final',Infinity]
  ])assert.equal(await start(...args),'QUEUED');
  context.isOrganizer=()=>false;
  assert.equal(await start('2027-01','final',1),'QUEUED');
  assert.equal(signed.length,0);
  context.isOrganizer=()=>true;
  context.device=null;
  assert.equal(await start('2027-01','final',1),'QUEUED');
  context.device={id:'other-device'};
  assert.equal(await start('2027-01','final',1),'QUEUED');
  context.mobileOffice.releaseProof=async()=>{throw Error('PHONE')};
  assert.equal(await start('2027-01','final',1),'QUEUED');
  assert.equal(sent.length,0);
});

test('unverified responses cannot report delivery or repeat a decision',async()=>{
  const {start,context,sent}=client();
  const replies=[{ok:false},{nonce:'different'},{state:'UNKNOWN'},{state:'QUEUED'},{now:null},{v:2}];
  for(const reply of replies){
    context.reply=reply;
    assert.equal(await start('2027-01','preliminary',1),'QUEUED');
  }
  context.reply={state:'PUBLISHED'};
  assert.equal(await start('2027-01','preliminary',1),'PUBLISHED');
  assert.equal(sent.length,replies.length+1);
  context.fetch=async()=>{throw Error('NETWORK')};
  assert.equal(await start('2027-01','preliminary',1),'QUEUED');
});

test('only a queued draft or a signed approval may resume a matching publication',()=>{
  const script=source('office.js');
  const guards=script.slice(script.indexOf('const pendingPhase='),script.indexOf('function endDelivery('));
  const {pendingPhase,sameDelivery}=vm.runInNewContext(guards+'\n({pendingPhase,sameDelivery})');
  const draft={month:'2027-01',version:2,status:'draft',checkedAt:'2026-12-16T10:00:00Z'};
  const queued={...draft,status:'queue'};
  const review={...draft,status:'preliminary',votes:{ready:true,signed:false}};
  const approved={...review,votes:{ready:true,signed:true}};
  for(const state of [null,draft,review,{...approved,status:'final'},{...queued,checkedAt:null},{...approved,checkedAt:null}])assert.equal(pendingPhase(state),'');
  for(const [state,phase] of [[queued,'preliminary'],[approved,'final']]){
    const ticket={month:'2027-01',version:2,phase};
    assert.equal(pendingPhase(state),phase);
    assert.equal(sameDelivery(state,ticket),true);
    for(const change of [{month:'2027-02'},{version:1},{phase:'draft'}]){
      assert.equal(sameDelivery(state,{...ticket,...change}),false);
    }
  }
});

test('read refresh is signed, independent of push and does not send a month or an action',async()=>{
  const {refresh,context,sent}=client();
  context.mobileOffice.refreshProof=async nonce=>({id:'test-device',body:'probe',v:2,mac:'mock'});
  context.reply={state:'FRESH'};
  assert.equal(await refresh(),true);
  const packet=sent[0];
  assert.deepEqual(Object.keys(packet.body).sort(),['nonce','op','proof','v']);
  assert.equal(packet.body.op,'fresh');assert.equal(packet.options.keepalive,false);
  assert.equal(packet.options.credentials,'omit');
  context.reply={state:'FRESH',nonce:'wrong'};
  assert.equal(await refresh(),false);
  context.device={id:'new-device'};
  assert.equal(await refresh(),false);
  context.isOrganizer=()=>false;
  assert.equal(await refresh(),false);
  assert.equal(sent.length,2);
});

function verifier(){
  const calls=[],refreshes=[];
  const make=vm.runInNewContext(source('device.js')+'\ncheckedOfficeApi');
  const state={active:true,refreshed:true,age:0,answers:[]};
  const phone={call:async(key,method,...args)=>{
    calls.push([key,method,...args]);
    const answer=state.answers.shift();
    if(answer instanceof Error)throw answer;
    return answer;
  },boardAge:()=>state.age};
  const run=make(phone,1,async()=>{refreshes.push(true);return state.refreshed},()=>state.active);
  return {run,state,calls,refreshes};
}

test('stale view is replaced by one new signed read, never by a guessed success',async()=>{
  const {run,state,calls,refreshes}=verifier();
  const stale={month:'2027-01',checkedAt:null,canPublish:false};
  const good={...stale,checkedAt:'recent',canPublish:true};
  state.answers=[stale,good,good];
  assert.equal(await run('ownerDashboard',null),good);
  assert.equal(await run('ownerDashboard','2027-01'),good);
  assert.deepEqual(calls,[[1,'ownerDashboard',null],[1,'ownerDashboard','2027-01'],[1,'ownerDashboard','2027-01']]);
  assert.equal(refreshes.length,1);
  state.answers=[stale,stale];
  assert.equal(await run('ownerDashboard',null),stale);
  assert.equal(calls.length,5);
  state.refreshed=false;state.answers=[stale];
  assert.equal(await run('ownerDashboard',null),stale);
  assert.equal(calls.length,6);
});

test('missing prior publication can recover, authentication errors stay closed',async()=>{
  for(const failure of ['PREVIOUS_REQUIRED','CONFLICTING_APPROVALS_FOR_BASE_VERSION']){
    const {run,state,calls,refreshes}=verifier();
    const loaded={month:'2027-01',checkedAt:'new'};
    state.answers=[Error(failure),loaded,Error('DEVICE_DENIED')];
    assert.equal(await run('ownerDashboard',null),loaded);
    await assert.rejects(run('ownerDashboard',null),/DEVICE_DENIED/);
    assert.equal(calls.length,3);assert.equal(refreshes.length,1);
  }
});

test('long edits check once before a single write, preserving revision and errors',async()=>{
  for(const method of ['ownerSavePlan','ownerShareCycle','ownerFinalizeCycle']){
    const {run,state,calls,refreshes}=verifier();
    state.answers=[{month:'2027-01',checkedAt:'recent'},Error('PREVIEW_CHANGED')];
    await run('ownerDashboard',null);
    state.age=29*60000;
    await assert.rejects(run(method,'2027-01','ticket','revision'),/PREVIEW_CHANGED/);
    assert.deepEqual(calls,[[1,'ownerDashboard',null],[1,method,'2027-01','ticket','revision']]);
    assert.equal(refreshes.length,1);
    state.active=false;
    await assert.rejects(run(method),/DEVICE_DENIED/);
    assert.equal(calls.length,2);
  }
});

test('concurrent reads share one refresh and discard replies after a profile change',async()=>{
  const {run,state,refreshes}=verifier();
  const stale={month:'2027-01',checkedAt:null,canPublish:false};
  state.answers=[stale,stale,stale,stale];
  await Promise.all([run('ownerDashboard',null),run('ownerDashboard',null)]);
  assert.equal(refreshes.length,1);
  state.answers=[stale];
  const read=run('ownerDashboard',null);
  state.active=false;
  await assert.rejects(read,/DEVICE_DENIED/);
  assert.equal(refreshes.length,1);
});

test('the published poll stays readable during edits but only the reviewed version can be finalized',async()=>{
  const src=source('office.js');
  const block=src.slice(src.indexOf('function voteCount('),src.indexOf('function votes(el)'));
  const poll={month:'2027-01',version:2,status:'preliminary',ticket:'signed',checkedAt:'current',
    canPublish:true,votes:{people:[{state:'yes'},{state:'wait'}],ready:false,signed:false}};
  const answers={people:[{state:'yes'},{state:'yes'}],ready:true,signed:false,proof:'next'};
  const calls=[],panel={},counter={setAttribute(){}},notice={};
  const env={db:poll,edit:[0,1],checked:null,waiting:false,destroyed:false,officePage:{hidden:false},
    $:id=>id==='doctorReplies'?panel:null,main:{querySelector:s=>s==='.replyCount'?counter:notice},
    api:async(...a)=>{calls.push(a);return env.next},renderVotes:el=>assert.equal(el,panel)};
  const {canFinalizeReview,refreshPrivateReplies,voteCount}=vm.runInNewContext(block+
    '\n({canFinalizeReview,refreshPrivateReplies,voteCount})',env);
  assert.equal(voteCount(poll.votes),'1 из 2');
  for(const alt of [{version:3},{month:'2027-02'},{checkedAt:null},{ticket:'different'},{status:'final'}]){
    env.next={...poll,votes:answers,...alt};
    await refreshPrivateReplies(poll.month);
    assert.equal(voteCount(poll.votes),'1 из 2');
    assert(!canFinalizeReview());
  }
  env.next={...poll,votes:answers};
  await refreshPrivateReplies(poll.month);
  assert.equal(counter.textContent,'2 из 2');
  assert.deepEqual(env.edit,[0,1]);
  assert(!canFinalizeReview());
  env.edit=null;env.checked={vector:[1,0]};
  assert(!canFinalizeReview());
  env.checked=null;
  assert(canFinalizeReview());
  assert(calls.every(a=>a.length===2&&a[0]==='ownerDashboard'&&a[1]===poll.month));
  env.db.votes.signed=true;assert(!canFinalizeReview());
  env.db.votes.signed=false;env.db.votes.people[0].state='no';assert(!canFinalizeReview());
});
