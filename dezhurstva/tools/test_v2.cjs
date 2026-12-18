// Isolated checks with no real profiles, endpoints, keys or network.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');

test('An installation without the optional lock starts normally, without writing identity or accessing credentials',()=>{
  let starts=0;
  const panel={setAttribute(){},addEventListener(){}};
  const document={createElement:()=>panel,body:{append(){}},getElementById(){},addEventListener(){}};
  const ctx=vm.createContext({document,window:{addEventListener(){}},store:{get:()=>null},init(){starts++}});
  vm.runInContext(read('access2.js')+'\naccess2.start(init)',ctx);
  assert.equal(starts,1);
});

test('Local key requires ES256 signature, origin, RP, challenge, user verification and the registered ID',async()=>{
  const keys=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const pk=keys.publicKey.export({type:'spki',format:'der'}).toString('base64');
  const hash=s=>crypto.createHash('sha256').update(s).digest();
  const origin='https://example.invalid', hostname='example.invalid';
  const id=Buffer.from('local fixture');
  let error='';
  async function get({publicKey}){
    const challenge=Buffer.from(publicKey.challenge).toString('base64url');
    const json=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:error==='nonce'?'old':challenge,
      origin:error==='origin'?'https://other.invalid':origin,crossOrigin:error==='frame'}));
    const auth=Buffer.concat([hash(error==='rp'?'other.invalid':hostname),Buffer.from([error==='uv'?1:5,0,0,0,1])]);
    const signature=crypto.sign('sha256',Buffer.concat([auth,hash(json)]),keys.privateKey);
    if(error==='signature')signature[signature.length-1]^=1;
    return {type:'public-key',rawId:error==='id'?Buffer.from('other'):id,response:{signature,authenticatorData:auth,clientDataJSON:json}};
  }
  const code=read('access2.js');
  const doc={createElement:()=>({setAttribute(){},addEventListener(){}}),body:{append(){}},getElementById(){}};
  const ctx=vm.createContext({document:doc,store:{get:()=>null},navigator:{credentials:{get}},location:{hostname,origin},
    crypto:crypto.webcrypto,atob,btoa,TextDecoder,TextEncoder});
  const verify=vm.runInContext(code.replace('return {control,enabled,locked:', 'return {verify,control,enabled,locked:')+'\naccess2.verify',ctx);
  const rec={v:1,id:id.toString('base64'),pk};
  await verify(rec);
  for(error of ['nonce','origin','frame','rp','uv','id','signature'])await assert.rejects(verify(rec));
});

test('Reconnecting never automatically submits offline edits, and stale or changed forms stay local',async()=>{
  const form={action:'https://example.invalid/fixture',entry:'example'};
  const data={config:{form,deadline:15},months:{},cal:{},doctors:{example:{}}};
  const storage=new Map([['k','{}'],['k:offline2','1']]);
  let posted=0,live=true,stale=true;
  const ctx=vm.createContext({state:{tab:'wish',me:'example'},W:{},wKey:'k',C:data.config,D:data,
    BASE:'https://example.invalid/',wishSignals:{loading:false},sendingWishes:new Set(),navigator:{onLine:false},access2:{locked:()=>false},
    selectedWishTarget:()=>({mk:'2030-01',open:true}),siteNow(){},wishEditingMatches:()=>true,
    document:{getElementById(){}},URL,AbortController,setTimeout,clearTimeout,
    store:{get:k=>storage.get(k),set:(k,v)=>storage.set(k,v)},syncWishControls(){},syncTime(){},toast(){},
    DOMParser:class{parseFromString(){return {getElementById:()=>({textContent:JSON.stringify(data)})}}},
    fetch:async()=>({ok:true,headers:{has:()=>stale},text:async()=>''}),
    refreshWishSignals:async()=>live,send(){posted++}});
  const draft=vm.runInContext(read('draft2.js')+'\ndraft2',ctx);
  draft.network();ctx.navigator.onLine=true;draft.network();
  assert.equal(posted,0);await draft.submit();assert.equal(posted,0);
  stale=false;live=false;await draft.submit();assert.equal(posted,0);
  live=true;data.months['2030-01']={};await draft.submit();assert.equal(posted,0);
  data.months={};await draft.submit();assert.equal(posted,1);
});
