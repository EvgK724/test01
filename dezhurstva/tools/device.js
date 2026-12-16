// The phone endpoint serves no HTML and never sees browser cookies. A Google-
// authenticated owner issues each short-lived, single-use enrollment code.
// Store a non-extractable Web Crypto key only. No drafts in browser storage.
function deviceService(endpoint) {
  let serverOffset=null;
  const utf8 = new TextEncoder();
  const hex = bytes => Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('');
  const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
  const tag = {name:'HMAC',hash:'SHA-256'};
  const check = () => {
    if(window.top!==window||!window.isSecureContext||!window.crypto?.subtle||!window.indexedDB)throw Error('DEVICE_STORAGE');
  };
  function record(value) {
    check();
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('dezhurstva-device',1);
      const fail=()=>reject(Error('DEVICE_STORAGE'));
      request.onerror=fail;request.onblocked=fail;
      request.onupgradeneeded=()=>request.result.createObjectStore('access');
      request.onsuccess=()=>{
        const db=request.result;
        try {
          const tx=db.transaction('access',value===undefined?'readonly':'readwrite'), entries=tx.objectStore('access');
          const action=value===undefined?entries.get('active'):value===null?entries.delete('active'):entries.put(value,'active');
          tx.oncomplete=()=>{db.close();resolve(action.result)};
          tx.onabort=tx.onerror=()=>{db.close();fail()};
        }catch{db.close();fail()}
      };
    });
  }
  async function exchange(data,credential,nonce) {
    check();
    if(navigator.onLine===false)throw Error('DISCONNECTED');
    const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),65000);
    let response;
    try{
      const res=await fetch(endpoint,{method:'POST',mode:'cors',cache:'no-store',credentials:'omit',
        referrerPolicy:'no-referrer',headers:{'Content-Type':'text/plain;charset=UTF-8'},
        body:JSON.stringify(data),signal:ac.signal});
      if(!res.ok)throw Error();
      response=await res.json();
    }catch{throw Error('NO_REPLIES')}
    finally{clearTimeout(timer)}
    if(response?.error==='BUSY'||response?.error==='UNAVAILABLE')throw Error('BUSY');
    if(response?.error==='DENIED')throw Error('DEVICE_DENIED');
    if(typeof response?.body!=='string'||typeof response.mac!=='string'||!/^[0-9a-f]{64}$/.test(response.mac))throw Error('SIGNATURE');
    const bytes=Uint8Array.from(response.mac.match(/../g),x=>parseInt(x,16));
    const valid=await crypto.subtle.verify('HMAC',credential.key,bytes,utf8.encode('reply-v2\n'+credential.id+'\n'+response.body));
    if(!valid)throw Error('SIGNATURE');
    const packet=JSON.parse(response.body);
    if(packet.nonce!==nonce)throw Error('SIGNATURE');
    if(Number.isSafeInteger(packet.now))serverOffset=packet.now-Date.now();
    if(packet.ok!==true){
      const error=Error(packet.error||'CHECK_FAILED');
      // Only this signed, pre-dispatch rejection is safe to retry.
      error.clockRejected=packet.error==='CLOCK'&&Number.isSafeInteger(packet.now);
      throw error;
    }
    return packet.value;
  }
  async function call(credential,method,...args) {
    check();
    for(let attempt=0;attempt<2;attempt++){
      const nonce=random(16),id=credential.id;
      const time=serverOffset===null?clockNow():Date.now()+serverOffset;
      const body=JSON.stringify([Math.round(time),nonce,method,args]);
      const mac=hex(new Uint8Array(await crypto.subtle.sign('HMAC',credential.key,utf8.encode('request-v2\n'+id+'\n'+body))));
      try{return await exchange({v:2,id,body,mac},credential,nonce)}
      catch(err){if(attempt||!err.clockRejected)throw err}
    }
  }
  async function enroll(code) {
    check();
    if(!/^\d{16}$/.test(code))throw Error('INVALID_CODE');
    if(navigator.onLine===false)throw Error('DISCONNECTED');
    const id=random(16),key=random(32),nonce=random(16);
    const local={id,key:await crypto.subtle.importKey('raw',utf8.encode(key),tag,false,['sign','verify'])};
    // Commit before registering so a lost response doesn't strand a paired phone.
    await record(local);
    const saved=await record();
    if(saved?.id!==id||!saved.key||saved.key.extractable)throw Error('DEVICE_STORAGE');
    try{
      const ok=await exchange({v:2,code,id,nonce,key},saved,nonce);
      if(ok?.paired!==true)throw Error('NO_REPLIES');
    }catch(e){
      if(e.message==='DEVICE_DENIED'){await discard(saved);throw Error('INVALID_CODE')}
      // Never retry enrollment automatically. A signed read can confirm its outcome.
      try{if((await call(saved,'probe'))?.active)return saved}
      catch(again){if(again.message==='DEVICE_DENIED')await discard(saved)}
      throw e;
    }
    return saved;
  }
  async function discard(credential) {
    if(credential && (await record())?.id===credential.id)await record(null);
  }
  // Only authorize a nonce-bound probe of this phone. No private key or
  // editable dashboard request is shared with the notification service.
  async function notificationProof(at,nonce,sub) {
    const key=await record();
    if(!key?.id||!key.key||key.key.extractable)throw Error('PHONE');
    const id=key.id;
    const data=['alerts-owner-v1',id,at,nonce,sub.endpoint,sub.p256dh,sub.auth];
    const n=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(JSON.stringify(data))))).slice(0,32);
    const body=JSON.stringify([at,n,'probe',[]]);
    const mac=hex(new Uint8Array(await crypto.subtle.sign('HMAC',key.key,utf8.encode('request-v2\n'+id+'\n'+body))));
    return {v:2,id,body,mac};
  }
  // Only a verified phone-service response sets this offset. Bind a single
  // read-only probe to the exact release, independent of push permissions.
  function releaseProof(nonce,month,phase,version) {
    if(serverOffset===null)throw Error('PHONE');
    return notificationProof(Math.round(Date.now()+serverOffset),nonce,{
      endpoint:'pso:release:v1',p256dh:month,auth:phase+'/'+version
    });
  }
  function refreshProof(nonce) {
    if(serverOffset===null)throw Error('PHONE');
    return notificationProof(Math.round(Date.now()+serverOffset),nonce,{
      endpoint:'pso:refresh:v1',p256dh:'dashboard',auth:'read'
    });
  }
  function boardAge(at){
    const checked=Date.parse(at);
    if(serverOffset===null||!Number.isFinite(checked))return Infinity;
    const ms=Date.now()+serverOffset-checked;
    return ms < -15000 ? Infinity : Math.max(0,ms);
  }
  return {read:()=>record(),discard,enroll,call,notificationProof,releaseProof,refreshProof,boardAge};
}

// A delayed aggregate used to make all date buttons inert. Only a new,
// authenticated dashboard can unlock editing. No write is ever replayed.
function checkedOfficeApi(phone,key,refresh,current) {
  const maxAge=15*60*1000;
  let checkedAt=null,inFlight=null;
  const guard=()=>{if(!current())throw Error('DEVICE_DENIED')};
  const call=async(method,args)=>{
    guard();
    const value=await phone.call(key,method,...args);
    guard();
    return value;
  };
  async function sync(){
    guard();
    if(!inFlight)inFlight=Promise.resolve().then(refresh).catch(()=>false).finally(()=>{inFlight=null});
    const ok=await inFlight;
    guard();
    return ok===true;
  }
  return async(method,...args)=>{
    if(method!=='ownerDashboard'){
      // If a long edit crosses a refresh boundary, re-fetch the checkpoint
      // first. The server still validates the original ticket and revision.
      if(checkedAt&&phone.boardAge(checkedAt)>=maxAge)await sync();
      return call(method,args);
    }
    let record;
    try{record=await call(method,args)}
    catch(error){
      if(!['PREVIOUS_REQUIRED','CONFLICTING_APPROVALS_FOR_BASE_VERSION'].includes(error.message)||!await sync())throw error;
      record=await call(method,args);
      checkedAt=record?.checkedAt||null;
      return record;
    }
    if(record?.month&&(!record.checkedAt||phone.boardAge(record.checkedAt)>=maxAge)&&await sync()){
      record=await call(method,[record.month]);
    }
    checkedAt=record?.checkedAt||null;
    return record;
  };
}
