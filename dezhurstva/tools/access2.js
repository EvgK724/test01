// Optional, installation-local screen lock. It does not grant identity or server rights.
// Never touch dezh:me, the existing owner key, push subscriptions or answers.
const access2=(()=>{
  const key='dezh:screen-lock:v1';
  const random=n=>crypto.getRandomValues(new Uint8Array(n));
  const encode=data=>btoa(String.fromCharCode(...new Uint8Array(data)));
  const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
  const sha=x=>crypto.subtle.digest('SHA-256',typeof x==='string'?new TextEncoder().encode(x):x);
  const challengeText=x=>encode(x).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const enabled=()=>!!store.get(key);
  const capable=()=>window===window.top&&window.isSecureContext&&!!(window.PublicKeyCredential&&navigator.credentials?.create&&navigator.credentials?.get&&window.crypto?.subtle);
  const check=ok=>{if(!ok)throw Error('CHECK')};
  let locked=enabled(),hiddenAt=0,boot=null,attempt=null,revision=0,busy=false;
  const panel=document.createElement('dialog');
  panel.className='info-dialog access2';
  panel.id='access2';
  panel.setAttribute('aria-labelledby','access2Title');
  document.body.append(panel);
  const frame=document.getElementById('appFrame');
  const glyph='<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="4" y="10" width="16" height="12" rx="4"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 15v2"/></svg>';
  function control(){
    return '<button type="button" class="entry" data-act="access2" aria-haspopup="dialog"><span class="entry-icon">'+glyph+'</span><span class="entry-label"><b>Защита входа</b><small>'+(enabled()?'Включена · заблокировать':'Ключ доступа · по желанию')+'</small></span>'+symbol('right')+'</button>';
  }
  // ES256 WebAuthn signatures use DER, Web Crypto takes a fixed-size r || s.
  function rawSignature(signature) {
    const bytes=new Uint8Array(signature),raw=new Uint8Array(64);
    check(bytes[0]===48&&bytes[1]===bytes.length-2&&bytes.length<=72);
    let offset=2;
    for(const start of [0,32]){
      check(bytes[offset++]===2);
      let len=bytes[offset++];
      check(len>=1&&len<=33&&offset+len<=bytes.length&&bytes[offset]<128);
      if(len>1&&bytes[offset]===0){check(bytes[offset+1]>=128);offset++;len--}
      check(len<=32);
      raw.set(bytes.slice(offset,offset+len),start+32-len);
      offset+=len;
    }
    check(offset===bytes.length);
    return raw;
  }
  async function checkResponse(response,challenge,create){
    const data=JSON.parse(new TextDecoder().decode(response.clientDataJSON));
    check(data.origin===location.origin&&!data.crossOrigin&&data.challenge===challengeText(challenge));
    check(data.type===(create?'webauthn.create':'webauthn.get'));
    const auth=new Uint8Array(create?response.getAuthenticatorData():response.authenticatorData);
    check(auth.length>=37&&(auth[32]&5)===5&&encode(auth.slice(0,32))===encode(await sha(location.hostname)));
    return auth;
  }
  async function create(){
    const challenge=random(32);
    const credential=await navigator.credentials.create({publicKey:{
      challenge:challenge.slice(),rp:{id:location.hostname,name:'Дежурства ПСО'},
      user:{id:random(32),name:'ПСО · '+encode(random(3)),displayName:'Дежурства ПСО'},
      pubKeyCredParams:[{type:'public-key',alg:-7}],timeout:60000,attestation:'none',
      authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'preferred',userVerification:'required'}
    }});
    check(credential?.type==='public-key');
    const r=credential.response;
    await checkResponse(r,challenge,true);
    const pk=r.getPublicKey();
    check(pk&&r.getPublicKeyAlgorithm()===-7&&credential.rawId.byteLength);
    return {v:1,id:encode(credential.rawId),pk:encode(pk)};
  }
  async function verify(record) {
    const challenge=random(32);
    const answer=await navigator.credentials.get({publicKey:{
      challenge:challenge.slice(),timeout:60000,rpId:location.hostname,userVerification:'required',
      allowCredentials:[{type:'public-key',id:decode(record.id)}]
    }});
    check(record.v===1&&answer?.type==='public-key'&&encode(answer.rawId)===record.id);
    const r=answer.response,auth=await checkResponse(r,challenge,false);
    const bytes=new Uint8Array(auth.length+32);
    bytes.set(auth);
    bytes.set(new Uint8Array(await sha(r.clientDataJSON)),auth.length);
    const pub=await crypto.subtle.importKey('spki',decode(record.pk),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    check(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pub,rawSignature(r.signature),bytes));
  }
  const action=(id,label,primary=false)=>'<button type="button" class="btn'+(primary?' primary':'')+'" data-key="'+id+'">'+label+'</button>';
  function show(title,description,content){
    panel.innerHTML='<div class="access2-body"><span class="eyebrow">'+glyph+' Дежурства ПСО</span><h2 tabindex="-1" id="access2Title">'+title+'</h2><p class="lead">'+description+'</p>'+content+'<p class="access2-error" role="alert"></p></div>';
    if(!panel.open)panel.showModal();
    panel.scrollTop=0;
    panel.querySelector('h2').focus({preventScroll:true});
  }
  const close=action('close','Закрыть');
  const recover=action('recovery','Ввести резервный код');
  function settings(switching=false){
    if(locked)return;
    attempt=null;
    if(enabled())return show('Вход защищён',switching?'Для смены фамилии сначала выключите защиту ключом доступа.':'При открытии и после минуты в фоне приложение попросит ключ доступа.',
      action('lock','Заблокировать сейчас',true)+action('disable','Выключить защиту')+close);
    show('Защита входа','При открытии и после минуты в фоне iPhone попросит Face ID, Touch ID или код устройства. Способ проверки выбирает система.',
      '<p class="lead small">Защита действует в этой копии приложения. Она не скрывает опубликованный график по ссылке и не даёт прав ЕЮ. После очистки данных сайта защита сбросится.</p>'+
      (capable()?action('create','Создать ключ доступа',true):'<p>Откройте приложение в Safari на iPhone с настроенным кодом доступа.</p>')+close);
  }
  function mask(value){
    document.documentElement.classList.toggle('screen-locked2',value);
    frame.inert=value;
  }
  function lock(){
    if(!enabled())return;
    locked=true;attempt=null;mask(true);revision++;
    show('Вход в приложение','Подтвердите вход ключом доступа на этом устройстве.',
      (capable()?action('unlock','Открыть ключом',true):'')+recover);
  }
  function dismiss(){
    attempt=null;revision++;panel.close();panel.replaceChildren();
  }
  function enter(){
    locked=false;hiddenAt=0;dismiss();mask(false);
    if(boot){const init=boot;boot=null;init();return}
    const control=document.querySelector('[data-act="access2"]');
    if(control)control.outerHTML=access2.control();
    networkStatus();
    if(inOffice()&&editor&&backFromSleep&&!enrolling)void openOffice();
    officeMount.style.visibility='';
    refreshActive();
    if(state.tab==='wish')void refreshWishSignals(true);
  }
  function remove(previous){
    check(previous&&store.get(key)===previous);
    store.del(key);
    check(!enabled());enter();toast('Защита входа выключена. Привязка сохранена.');
  }
  function recovery(){
    show('Восстановление входа','Введите 32 символа резервного кода. Это выключит местную блокировку. Профиль и ответы сохранятся.',
      '<label>Резервный код<input id="recover2" type="password" maxlength="64" autocomplete="off" spellcheck="false"></label>'+
      action('reset','Выключить защиту',true)+action('back','Назад'));
  }
  const normal=s=>s.replace(/[\s-]/g,'').toUpperCase();
  async function handle(id){
    if(busy)return;
    if(id==='close'&&!locked){dismiss();return}
    if(id==='lock'||id==='back'){lock();return}
    if(id==='recovery'&&locked){recovery();return}
    const previous=store.get(key),turn=revision;
    const valid=()=>check(turn===revision&&panel.open&&store.get(key)===previous);
    const buttons=panel.querySelectorAll('button');
    const error=panel.querySelector('.access2-error');
    error.textContent='';
    busy=true;buttons.forEach(b=>b.disabled=true);
    try {
      if((id==='unlock'&&locked)||(id==='disable'&&!locked)){
        await verify(JSON.parse(previous));valid();
        if(id==='disable')remove(previous);else enter();
      }else if(id==='reset'&&locked){
        const code=normal(panel.querySelector('#recover2').value);
        const hash=encode(await sha(code));valid();
        check(/^[A-F0-9]{32}$/.test(code)&&hash===JSON.parse(previous).recovery);remove(previous);
      }else if(id==='create'&&!previous&&!locked){
        const record=await create();valid();
        const code=Array.from(random(16),v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
        record.recovery=encode(await sha(code));valid();
        attempt={record,end:code.slice(-4)};
        show('Сохраните резервный код','Запишите его в надёжное место. Он поможет открыть приложение при потере ключа. Не отправляйте его коллегам.',
          '<code dir="ltr">'+code.match(/.{4}/g).join(' ')+'</code><label>Последние 4 символа кода<input id="confirm2" type="text" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>'+
          action('enable','Проверить ключ и включить',true)+action('close','Отмена'));
      }else if(id==='enable'&&!locked&&!previous&&attempt){
        if(normal(panel.querySelector('#confirm2').value)!==attempt.end){error.textContent='Сверьте последние четыре символа.';return}
        const record=attempt.record;
        await verify(record);valid();
        const text=JSON.stringify(record);store.set(key,text);
        check(store.get(key)===text);dismiss();render(true);toast('Защита входа включена.');
      }
    }catch{
      if(turn===revision)error.textContent=id==='reset'?'Сверьте резервный код. Блокировка сохранена.':
        locked?'Ключ не подтверждён. Повторите вход или используйте резервный код.':
        'Проверка не завершена. Настройки не изменены. Повторите попытку.';
    }finally{
      buttons.forEach(b=>b.disabled=false);busy=false;
    }
  }
  panel.addEventListener('click',e=>{const b=e.target.closest('button[data-key]');if(b)void handle(b.dataset.key)});
  panel.addEventListener('cancel',e=>{e.preventDefault();if(!locked&&!busy)dismiss()});
  function suspend(){
    if(!enabled())return;
    if(!hiddenAt)hiddenAt=Date.now();
    document.documentElement.classList.add('access-background2');
  }
  function resume(){
    if(document.hidden)return;
    document.documentElement.classList.remove('access-background2');
    if(!enabled()){if(locked)enter();return}
    if(!locked&&hiddenAt&&Math.abs(Date.now()-hiddenAt)>=60000)lock();
    hiddenAt=0;
  }
  function start(init){
    boot=init;
    document.addEventListener('visibilitychange',()=>document.hidden?suspend():resume(),true);
    window.addEventListener('pagehide',suspend);
    window.addEventListener('pageshow',resume);
    window.addEventListener('storage',e=>{
      if(e.key!==key&&e.key!==null)return;
      if(enabled())lock();else if(locked)enter();
    });
    if(enabled())lock();else{boot=null;init()}
  }
  return {control,enabled,locked:()=>locked,settings,start};
})();
