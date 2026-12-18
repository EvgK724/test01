// An offline edit is never queued for automatic delivery. Verify availability
// from live sources, then ask the doctor to confirm the same exact draft.
const draft2=(()=>{
  let checking=false,unsaved=null;
  const offline=()=>navigator.onLine===false;
  const marker=k=>k+':offline2';
  const dirty=k=>!!(k&&store.get(k)&&(!store.get(k.replace('dezh:wish:','dezh:sent:'))||store.get(k+':edited')));
  function description(){
    if(!wKey||!W)return '';
    if(checking)return 'Проверяем месяц и срок подачи…';
    if(wKey===unsaved&&store.get(wKey)!==JSON.stringify(W))return 'Черновик не сохранился. Скопируйте текст перед выходом.';
    if(!dirty(wKey))return '';
    if(offline())return 'Черновик на устройстве. После подключения проверьте даты и отправьте его сами.';
    return store.get(marker(wKey))?'Черновик сохранён без сети. Сверьте даты и нажмите «Проверить и отправить».':'Черновик на устройстве. Изменения ещё не отправлены.';
  }
  function display(){
    const node=document.getElementById('draft2');
    if(node)node.textContent=description();
  }
  function edit(){
    unsaved=store.get(wKey)===JSON.stringify(W)?null:wKey;
    if(offline()||wishSignals.status!=='snapshot')store.set(marker(wKey),'1');
    display();
  }
  function network(){
    if(state.tab==='wish'&&state.me&&W&&!state.picking){
      if(offline()&&dirty(wKey))store.set(marker(wKey),'1');
      display();syncWishControls();
    }
  }
  function markFailed(key){
    store.set(marker(key),'1');
    display();
  }
  async function fresh(mk) {
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),10000);
    try{
      // This static read checks form and calendar drift. A fresh server feed is
      // required too: the service worker may return cached HTML after a failure.
      const res=await fetch(new URL('./',BASE),{cache:'no-store',credentials:'omit',redirect:'error',signal:ctl.signal});
      if(!res.ok||res.headers.has('X-PSO-Offline'))return false;
      const doc=new DOMParser().parseFromString(await res.text(),'text/html');
      const data=JSON.parse(doc.getElementById('data').textContent);
      const c=data.config;
      return !data.months[mk]&&Object.hasOwn(data.doctors,state.me)&&
        c.deadline===C.deadline&&c.form.action===C.form.action&&c.form.entry===C.form.entry&&
        JSON.stringify(data.cal[mk])===JSON.stringify(D.cal[mk]);
    }finally{clearTimeout(timer)}
  }
  async function submit(){
    const t=selectedWishTarget(siteNow()),who=state.me,key=wKey;
    if(checking||sendingWishes.has(key)||!who||!wishEditingMatches(t.mk))return;
    if(offline()){saveWish();markFailed(key);toast('Без сети. Отправьте пожелания после подключения.');return}
    if(!store.get(marker(key)))return send();
    if(wishSignals.loading){toast('Подождите, пока обновится сводка.');return}
    const original=JSON.stringify(W);
    checking=true;display();syncWishControls();
    try{
      const [current,live]=await Promise.all([fresh(t.mk),refreshWishSignals(true),syncTime(true)]);
      if(document.hidden||access2.locked()||state.me!==who||state.tab!=='wish'||state.picking)return;
      if(key!==wKey||JSON.stringify(W)!==original||store.get(key)!==original){
        toast('Выбор изменился. Ещё раз сверьте месяц и даты.');return;
      }
      if(!current||!live||offline()||selectedWishTarget(siteNow()).mk!==t.mk||!selectedWishTarget(siteNow()).open){
        toast('Приём не подтверждён. Обновите сводку. Пожелания не отправлены.');return;
      }
      return send();
    }catch{toast('Не удалось проверить месяц. Повторите при устойчивой связи.')}
    finally{checking=false;display();if(state.tab==='wish')syncWishControls()}
  }
  function label(){
    return checking?'Проверяем…':offline()?'Отправка без сети недоступна':store.get(marker(wKey))?'Проверить и отправить':'Отправить пожелания';
  }
  return {submit,edit,network,description,display,dirty,markFailed,label,blocked:()=>checking||offline(),clear:k=>store.del(marker(k))};
})();
