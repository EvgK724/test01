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
  return {start:api.startRelease,context,sent,signed};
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
  const draft={month:'2027-01',version:2,status:'draft'};
  const queued={...draft,status:'queue'};
  const review={...draft,status:'preliminary',votes:{ready:true,signed:false}};
  const approved={...review,votes:{ready:true,signed:true}};
  for(const state of [null,draft,review,{...approved,status:'final'}])assert.equal(pendingPhase(state),'');
  for(const [state,phase] of [[queued,'preliminary'],[approved,'final']]){
    const ticket={month:'2027-01',version:2,phase};
    assert.equal(pendingPhase(state),phase);
    assert.equal(sameDelivery(state,ticket),true);
    for(const change of [{month:'2027-02'},{version:1},{phase:'draft'}]){
      assert.equal(sameDelivery(state,{...ticket,...change}),false);
    }
  }
});
