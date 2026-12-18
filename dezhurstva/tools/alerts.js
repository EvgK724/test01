// Phone alerts are optional and separate from access to the app and calendar.
// This is the public VAPID application key. Private material stays on the server.
const ALERT_PUBLIC_KEY='BENxv3TSetbJ3MiBY1RV6SyaVj1vtf0SR9jdcGzDIG9QO8cZK4q3tNZzZY3QVjMFfUZ654CbfcrWmSOHam63T54';
function dutyAlerts(){
  const opt='dezh:phone-alerts:v1', routeKey='dezh:open-alert:v1';
  const sw=navigator.serviceWorker;
  const home=new URL('./',location.href);
  const supported=()=>!!(window===window.top && window.isSecureContext && sw && window.PushManager &&
    window.Notification && typeof Notification.requestPermission==='function' && crypto?.subtle);
  const saved=()=>store.get(opt);
  const active=()=>!!state.me&&saved()===state.me;
  const isPhone=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const installed=()=>navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
  const messages={
    DENIED:'Уведомления отключены. Разрешите их в настройках устройства и повторите.',
    PHONE:'Сначала подключите это устройство в Кабинете ЕЮ.',
    OFFLINE:'Для подключения нужен интернет.',
    BUSY:'Сервис занят. Повторите через несколько секунд.',
    KEY:'Обновите приложение перед подключением.',
    STORAGE:'Разрешите приложению сохранять настройки на устройстве.',
    FAILED:'Не удалось подключить уведомления. Проверьте связь и повторите.',
    REVOKE:'Не удалось отключить уведомления. Проверьте связь и повторите.'
  };
  let changing=false, hint='', registration=null, paired=false, checkedAt=0, checking=false;
  let live=null, deferred=null, lastOpen='', refreshPending=false;
  function control(){
    const on=active(), denied=supported()&&Notification.permission==='denied';
    const label=changing?'Подождите…':on?'Включены':'Включить';
    const help=hint||(!on&&denied?messages.DENIED:'');
    return `<button type="button" class="entry alert-switch" data-act="alert-toggle" role="switch" aria-checked="${on}" aria-label="Уведомления на этом устройстве" ${changing?'disabled':''}>
      ${symbol('bell')}<b>Уведомления</b><span>${on&&!changing?symbol('check'):''}${label}</span>
    </button>${on?'<button class="link alert-check2" type="button" data-act="alert-check2">Проверить подключение</button>':''}<div class="alert-hint" role="status">${esc(help)}</div>`;
  }
  function update(){
    const box=document.getElementById('phoneAlerts');
    if(!box)return;
    const focus=box.contains(document.activeElement);
    box.innerHTML=control();
    if(focus)box.querySelector('button')?.focus({preventScroll:true});
  }
  function ready(){
    if(registration)return Promise.resolve(registration);
    if(!sw?.ready)return Promise.reject(Error('FAILED'));
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('FAILED')),12000);
      sw.ready.then(reg=>{
        clearTimeout(timer);
        if(reg.scope!==home.href || reg.active?.scriptURL!==new URL('sw.js',home).href)return reject(Error('KEY'));
        registration=reg;resolve(reg);
      },e=>{clearTimeout(timer);reject(e)});
    });
  }
  async function request(op,who,subscription){
    const q={v:1,op,nonce:newReceiptId().replaceAll('-','')};
    if(op==='fresh'){
      if(!isOrganizer()||!device?.id)throw Error('PHONE');
      q.proof=await mobileOffice.refreshProof(q.nonce);
      if(!isOrganizer()||!device?.id||device.id!==q.proof.id)throw Error('PHONE');
    }else if(op==='release'){
      const {month,phase,version}=subscription;
      if(!isOrganizer()||typeof month!=='string'||!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)||month<C.ownerCycle||
        !['preliminary','final'].includes(phase)||!Number.isSafeInteger(version)||version<1)throw Error('PHONE');
      Object.assign(q,{month,phase,version,proof:await mobileOffice.releaseProof(q.nonce,month,phase,version)});
      if(!isOrganizer()||!device?.id||device.id!==q.proof.id)throw Error('PHONE');
    }else if(op!=='info'){
      const {endpoint,keys}=subscription.toJSON();
      if(!endpoint||!keys?.p256dh||!keys.auth)throw Error('KEY');
      q.sub={endpoint,p256dh:keys.p256dh,auth:keys.auth};
      if(op!=='off')q.who=who;
      if(op==='bind'&&who===C.organizer){
        const info=await request('info');
        if(info.key!==ALERT_PUBLIC_KEY)throw Error('KEY');
        q.proof=await mobileOffice.notificationProof(info.now,q.nonce,q.sub);
      }
    }
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),35000);
    try{
      const res=await fetch(WISH_SIGNALS_URL,{method:'POST',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',
        cache:'no-store',keepalive:op==='release',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(q),signal:ctrl.signal});
      if(!res.ok)throw Error('FAILED');
      const answer=await res.json();
      if(answer?.v!==1||answer.nonce!==q.nonce||!Number.isSafeInteger(answer.now))throw Error('FAILED');
      if(answer.ok!==true)throw Error(['BUSY','PHONE'].includes(answer.error)?answer.error:'FAILED');
      return answer;
    }finally{clearTimeout(timer)}
  }
  async function refreshBoard(){
    try{return (await request('fresh')).state==='FRESH'}catch{return false}
  }
  async function startRelease(month,phase,version){
    // Starting the worker never sends a plan or a decision. A failed wake
    // leaves the accepted command in its durable queue, safe for a retry.
    try{
      const answer=await request('release',null,{month,phase,version});
      if(['STARTED','PUBLISHED'].includes(answer.state))return answer.state;
    }catch{}
    return 'QUEUED';
  }
  function drop(){
    store.del(opt);store.del(opt+':checked');live=deferred=null;lastOpen='';checkedAt=0;
    try{sessionStorage.removeItem(routeKey)}catch{}
    registration?.active?.postMessage({type:'pso-clear'});
    registration?.getNotifications?.().then(all=>all.filter(x=>x.tag.startsWith('dezhurstva-')).forEach(x=>x.close())).catch(()=>{});
  }
  async function remove(sub){
    if(!sub)return;
    // Either successful remote deletion or invalidation by the push provider
    // is enough to stop delivery. A gone endpoint is pruned on the next send.
    const [remote,local]=await Promise.allSettled([request('off',null,sub),sub.unsubscribe()]);
    if(remote.value?.active!==false && local.value!==true)throw Error('REVOKE');
  }
  async function disconnect(){
    if(!saved())return true;
    if(changing)return false;
    changing=true;hint='';update();
    try{
      const reg=await ready();
      await remove(await reg.pushManager.getSubscription());
      drop();return true;
    }catch{hint=messages.REVOKE;return false}
    finally{changing=false;update()}
  }
  async function toggle(){
    if(changing||!state.me||state.picking)return;
    hint='';
    if(active()){
      const ok=await disconnect();toast(ok?'Уведомления выключены':messages.REVOKE);return;
    }
    if(!supported()||isPhone()&&!installed()){
      hint=isPhone()?'Откройте «Дежурства ПСО» с экрана «Домой».':'На этом устройстве доступны уведомления внутри приложения.';
      update();return;
    }
    if(isOrganizer()&&!paired&&!device){hint=messages.PHONE;update();return}
    if(navigator.onLine===false){hint=messages.OFFLINE;update();return}
    const who=state.me;
    changing=true;hint='';
    let sub=null,cleanup=false;
    try{
      // The platform permission dialog must originate directly from this tap.
      const consent=Notification.permission==='default'?Notification.requestPermission():Notification.permission;
      update();
      const granted=await consent;
      if(granted!=='granted'){if(granted==='denied')hint=messages.DENIED;return}
      const reg=await ready();
      const key=Uint8Array.from(atob(ALERT_PUBLIC_KEY.replaceAll('-','+').replaceAll('_','/')+'='),ch=>ch.charCodeAt(0));
      sub=await reg.pushManager.getSubscription();
      if(sub&&saved()&&saved()!==who){await remove(sub);drop();sub=null}
      if(!sub){
        sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        cleanup=true;
      }
      const serverKey=sub.options?.applicationServerKey;
      if(serverKey && (serverKey.byteLength!==key.length||new Uint8Array(serverKey).some((b,i)=>b!==key[i])))
        throw Error('KEY');
      const ok=await request('bind',who,sub);
      if(!ok.active||state.me!==who)throw Error('FAILED');
      store.set(opt,who);
      if(saved()!==who)throw Error('STORAGE');
      cleanup=false;
      checkedAt=Date.now();store.set(opt+':checked',String(checkedAt));
      toast('Уведомления включены');
    }catch(e){
      if(cleanup&&sub)await remove(sub).catch(()=>{});
      hint=Notification.permission==='denied'?messages.DENIED:messages[e.message]||messages.FAILED;
    }finally{changing=false;update()}
  }
  async function inspect(force=false){
    if(checking||changing||document.hidden)return;
    checking=true;
    try{
      if(isOrganizer()){
        const local=await mobileOffice.read().catch(()=>null);
        const ok=!!local?.id&&!!local.key&&!local.key.extractable;
        if(paired!==ok){paired=ok;refreshCards()}
      }else paired=false;
      if(!saved()||!supported())return;
      if((saved()!==state.me||Notification.permission==='denied')&&!state.picking){await disconnect();return}
      if(!active())return;
      const reg=await ready();
      reg.active?.postMessage({type:'pso-collect'});
      if(!force&&Date.now()-checkedAt<900000)return;
      const sub=await reg.pushManager.getSubscription();
      if(changing||!active())return;
      if(!sub||Notification.permission!=='granted'){
        drop();hint=Notification.permission==='denied'?messages.DENIED:'Включите уведомления заново на этом устройстве.';update();return;
      }
      if(navigator.onLine===false)return;
      const who=state.me;
      const res=await request('status',who,sub);
      if(changing||!active()||who!==state.me)return;
      if(!res.active){drop();hint='Подключите уведомления заново.';update();return}
      checkedAt=Date.now();
      if(checkedAt-Number(store.get(opt+':checked')||0)>30*86400000&&(!isOrganizer()||paired)){
        if((await request('bind',who,sub)).active)store.set(opt+':checked',String(checkedAt));
      }
      hint='';update();
    }catch{
      if(active()&&navigator.onLine!==false){hint='Связь с сервисом не подтверждена. Проверим при следующем открытии.';update()}
    }finally{checking=false}
  }

  const fingerprint=mk=>D.months[mk]?.confirm?.digest?.slice(0,24)||'';
  const readKey=mk=>'dezh:working:'+state.me+':'+mk+':'+fingerprint(mk);
  function published(mk){
    const m=D.months[mk];
    return mk>=C.ownerCycle&&m?.status==='final'&&!!m.finalization?.ownerDecision&&
      m.finalization.digest===m.confirm?.digest&&!!m.final_at;
  }
  function seen(mk){
    if(state.me&&published(mk))store.set(readKey(mk),'1');
    if(live?.month===mk&&live.kind==='final'&&published(mk))live=null;
  }
  function ownerReady(mk){
    return isOrganizer()&&(paired||!!device)&&mk>=C.ownerCycle&&
      D.months[mk]?.status==='preliminary'&&awaitingOwner(D.months[mk].confirm);
  }
  const finals=()=>MK.filter(k=>k>=mkOf(siteNow())&&published(k)&&!store.get(readKey(k)));
  function action(kind,mk,headline,action){
    return `<button type="button" class="entry alert-card" data-act="alert-open" data-kind="${kind}" data-mk="${mk}">
      <span class="entry-icon">${symbol(kind==='ready'?'check':kind==='wish'?'pen':'calendar')}</span>
      <span class="entry-label"><b>${esc(headline)}</b><small>${esc(monthTitle(mk))} · ${esc(action)}</small></span>${symbol('right')}</button>`;
  }
  function cards(){
    if(!state.me||state.picking)return '';
    const waiting=deferred||(live&&!available(live)&&live.until>=clockNow()?live:null);
    const output=[];
    if(waiting)output.push(action('pending',waiting.month,noticeText(waiting),'Открыть в приложении'));
    for(const mk of PRE.filter(ownerReady))if(mk!==waiting?.month)
      output.push(action('ready',mk,'Все врачи согласились','Перейти к утверждению'));
    for(const mk of finals())if(mk!==waiting?.month)
      output.push(action('final',mk,'Рабочий график утверждён','Открыть график'));
    return output.join('');
  }
  function refreshCards(){
    const target=document.getElementById('scheduleAlerts');
    if(target)target.innerHTML=cards();
    badge();
  }
  function noticeText(n){
    return {review:'Проверьте предварительный график',again:'Нужно согласовать график',
      ready:'Все врачи согласились',final:'Рабочий график утверждён',wish:'Подайте пожелания'}[n.kind];
  }
  function wishDue(mk){
    if(!state.me||D.months[mk])return false;
    const submitted=store.get('dezh:sent:'+state.me+':'+mk);
    if(live?.kind==='wish'&&live.month===mk&&clockNow()<=live.until&&
        (!submitted||Date.parse(submitted)<live.at))return true;
    // No public, named list of respondents. Show the deadline on this device
    // without inferring non-receipt from the anonymous counts.
    const now=siteNow(),d=wall(now);
    return !submitted&&mk===shiftMonth(mkOf(now),1)&&[1,5,10,13,14,15].includes(d.getUTCDate())&&d.getUTCHours()>=10;
  }
  function hasNew(){
    return !!state.me&&!!(deferred||PRE.some(ownerReady)||finals().length||
      (live&&live.until>=clockNow()&&!available(live))||wishDue(wishTarget(siteNow()).mk));
  }
  function available(n){
    if(n.kind==='wish')return true;
    const m=D.months[n.month];
    return !!m&&(m.version>n.version || (m.version===n.version&&fingerprint(n.month)===n.digest&&
      (n.kind!=='final'||published(n.month))));
  }
  function showMonth(mk){
    if(!D.months[mk])return;
    leaveOffice();state.picking=false;state.tab='all';state.month=mk;
    state.sel=myKeys(state.me,mk)[0]||mk+'-01';state.focus=null;state.view='grid';
    store.set('dezh:tab','all');seen(mk);render();badge();
  }
  function blocked(){
    return !!(enrolling||changing||editor?.busy()||editor?.dirty()||editor?.editing()||editor?.confirming()||ackBusy.size||
      sendingWishes.size||Object.keys(ackNo).length||Object.values(ackEditing).some(Boolean)||
      officeCode.value||document.querySelector('dialog[open]:not(#ackSheet)')||
      document.activeElement?.matches('input,textarea,select')||(state.tab==='files'&&printReady));
  }
  function remember(n){
    deferred=n;refreshCards();
    try{sessionStorage.setItem(routeKey,JSON.stringify({n,at:Date.now()}))}catch{}
  }
  function forget(){
    deferred=null;
    try{sessionStorage.removeItem(routeKey)}catch{}
  }
  async function refresh(n){
    // Never redirect or present stale content as the month that was tapped.
    if(refreshPending)return;
    refreshPending=true;
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
    try{
      const res=await fetch(location.href.split('#')[0],{cache:'reload',credentials:'omit',redirect:'error',signal:ctrl.signal});
      if(!res.ok)throw Error();
      const source=new DOMParser().parseFromString(await res.text(),'text/html').getElementById('data')?.textContent;
      const m=JSON.parse(source||'{}').months?.[n.month];
      if(!m || m.version<n.version || m.version===n.version&&(m.confirm?.digest?.slice(0,24)!==n.digest||
          n.kind==='final'&&m.status!=='final') || source===document.getElementById('data').textContent)throw Error();
      if(deferred!==n||blocked()||!active())return;
      location.reload();
    }catch{if(deferred===n)toast('Обновление пока недоступно. Повторите в «Мои».')}
    finally{clearTimeout(timer);refreshPending=false}
  }
  async function open(n,restored=false){
    if(!n||!active()||n.kind==='ready'&&!isOrganizer())return;
    document.getElementById('toast').hidden=true;
    document.getElementById('ackSheet')?.close();
    if(blocked()||state.picking){
      remember(n);toast('Завершите правки. Уведомление сохранено в «Мои».');return;
    }
    forget();
    if(live?.kind===n.kind&&live.month===n.month)live=null;
    if(n.kind==='wish'){
      if(shiftMonth(mkOf(siteNow()),1)!==n.month||wall(siteNow()).getUTCDate()>DL||D.months[n.month]){
        toast('Приём на этот месяц завершён');refreshCards();return;
      }
      leaveOffice();wishSignals.selectedMonth=n.month;state.tab='wish';store.set('dezh:tab','wish');
      render();void refreshWishSignals(true);return;
    }
    if(n.kind==='ready'&&!published(n.month))return openReady(n.month);
    if(!available(n)){
      leaveOffice();state.tab='me';store.set('dezh:tab','me');remember(n);render();
      if(!restored)await refresh(n);
      return;
    }
    showMonth(n.month);
    if(D.months[n.month].version>n.version)toast('Открыта более новая версия графика');
    if(PRE.includes(n.month))void checkVotes(n.month);
  }
  async function openReady(mk){
    if(!isOrganizer()||mk<C.ownerCycle)return;
    if(blocked()){toast('Сначала завершите правки');return}
    state.tab='me';store.set('dezh:tab','me');officeY=0;render();
    // The signed dashboard re-checks readiness. Never call a mutation on open.
    await openOffice(mk);
  }
  function allowed(n){
    return n?.v===1 && ['review','again','wish','final','ready'].includes(n.kind)&&
      /^20\d\d-(0[1-9]|1[0-2])$/.test(n.month)&&n.month>=C.ownerCycle&&
      Number.isSafeInteger(n.at)&&Number.isSafeInteger(n.until)&&Number.isSafeInteger(n.version)&&
      (n.kind==='wish'?n.version===0&&n.digest==='':n.version>0&&/^[a-f0-9]{24}$/.test(n.digest))&&
      (n.kind!=='ready'||isOrganizer());
  }
  function onMessage(event){
    const {type,notice:n}=event.data||{};
    if(!active()||event.source?.scriptURL!==new URL('sw.js',home).href||!allowed(n))return;
    if(type==='pso-open'){
      event.source.postMessage({type:'pso-read',notice:n});
      const id=[n.month,n.kind,n.at].join('/');
      if(lastOpen===id)return;
      lastOpen=id;void open(n);return;
    }
    if(type!=='pso-notice')return;
    live=n;
    refreshCards();updateWishStatus();
    if(!document.hidden)toast(monthTitle(n.month)+' · '+noticeText(n));
    if(n.kind!=='wish'&&!document.hidden&&inOffice()&&editor?.awaitingRelease(n.month))void editor.refresh(n.month);
    if(n.kind==='ready')voteUpdated.delete(n.month);
    if(PRE.includes(n.month))void checkVotes(n.month);
    else if(n.kind==='ready'&&!document.hidden&&inOffice()&&editor?.canRefreshVotes(n.month))void editor.refresh(n.month);
  }
  // Check only this device's existing registration. Never subscribe, unbind or message.
  async function diagnostic(button){
    if(changing||!active()||button.disabled)return;
    const who=state.me;
    button.disabled=true;button.textContent='Проверяем…';
    let message='Связь с сервером не подтверждена. Попробуйте позже.';
    try{
      if(!supported())message='Проверка недоступна. Откройте приложение с экрана «Домой».';
      else if(Notification.permission!=='granted')message='Разрешите уведомления в настройках устройства.';
      else if(navigator.onLine===false)message='Для проверки нужен интернет.';
      else{
        const reg=await ready(), sub=await reg.pushManager.getSubscription();
        if(changing||who!==state.me||!active())return;
        if(!sub)message='Подписка на устройстве не найдена. Подключите уведомления заново.';
        else message=(await request('status',who,sub)).active
          ?'Уведомления разрешены. Сервер подтвердил подписку. Доставка на экран не проверялась.'
          :'Сервер не подтвердил подписку. Подключите уведомления заново.';
      }
    }catch{/* Leave the last registration untouched. */}
    finally{
      if(who===state.me&&!changing&&active()){
        hint=message;update();
        if(document.activeElement?.dataset.act==='alert-toggle')
          document.querySelector('[data-act="alert-check2"]')?.focus({preventScroll:true});
      }
    }
  }
  function handle(button){
    const {act,kind,mk}=button.dataset;
    if(act==='alert-check2'){void diagnostic(button);return true}
    if(act==='alert-toggle'){void toggle();return true}
    if(act!=='alert-open')return false;
    if(kind==='ready')void openReady(mk);
    if(kind==='final')showMonth(mk);
    if(kind==='pending')void open(deferred||live);
    return true;
  }
  function start(){
    sw?.addEventListener('message',onMessage);
    function resume(){if(!document.hidden)void inspect()}
    sw?.addEventListener('controllerchange',()=>{registration=null;void inspect(true)});
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('pageshow',resume);
    window.addEventListener('online',()=>void inspect(true));
    if(active())try{
      const item=JSON.parse(sessionStorage.getItem(routeKey));
      if(item&&Math.abs(Date.now()-item.at)<600000&&allowed(item.n))void open(item.n,true);
      else forget();
    }catch{forget()}
    void inspect();
  }
  function resetProfile(){hint='';paired=false;live=null;forget();void inspect(true)}
  return {control,handle,start,inspect,cards,seen,hasNew,wishDue,showMonth,resetProfile,startRelease,refreshBoard,
    changing:()=>changing||refreshPending,disconnect,active,paired:()=>{paired=true;hint='';refreshCards();update()},
    revoked:()=>{paired=false;refreshCards();if(saved()===C.organizer)void disconnect()}};
}
