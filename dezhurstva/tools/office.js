// Runs in the app's own document. The shadow root isolates the editor's style,
// not its authorization. Freshness, permissions and all changes are verified by the server.
function createDutyEditor(host,api,scroller,refreshButton,release) {
const root=host.attachShadow({mode:'open'});
root.append(document.getElementById('officeTemplate').content.cloneNode(true));
const $=id=>id==='cycleReload'?refreshButton:root.getElementById(id);
let loaded=0,destroyed=false;
const motion=()=>host.classList.toggle('still',userReducedMotion());
const motionObserver=new MutationObserver(motion);
motionObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']});motion();
const errors={CLOCK:'Сверьте время на устройстве.',DISCONNECTED:'Для проверки графика нужен интернет.',SIGNATURE:'Не удалось проверить ответ. Повторите запрос.',DEVICE_DENIED:'Проверьте подключение устройства.',NO_REPLIES:'Нет ответа. Прежде чем повторить действие, обновите график.'};
function text(tag,value,cls){const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;}
function quantity(q){return q.mode==='any'?'без ограничения':({eq:'ровно',min:'не меньше',max:'не больше'}[q.mode]||'неизвестное ограничение')+' '+q.n;}
function warningText(w){const d=w.detail;switch(w.code){case 'total':return 'Число смен: пожелание '+quantity(d.wanted)+', получилось '+d.actual;case 'full':return 'Суточные смены: пожелание '+quantity(d.wanted)+', получилось '+d.actual;case 'freeWe':return 'Свободных выходных пар: желательно '+d.wanted+', получилось '+d.actual;case 'yes':return 'Не выполнено «Хочу»: '+shortDates(d);case 'throughDay':return 'Смена через день: '+Number(d.slice(-2));case 'commentNeedsHumanReview':return 'Комментарий требует проверки: '+d;default:return 'Неизвестное предупреждение. До утверждения требуется разбор специалистом.';}}
function shortDates(a){return (a||[]).map(x=>Number(x.slice(-2))).join(', ')||'—';}
const app=$('office'),main=$('contents'),flash=$('flash'),issue=$('issue');
let db,index=0,day=0,edit=null,checked=null,waiting=false;
const wd=['пн','вт','ср','чт','пт','сб','вс'];
const label=m=>new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(m+'-01T12:00:00Z')).replace(/ г\.?$/,'').replace(/^./,c=>c.toUpperCase());
const n=id=>nameOf(id),when=t=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Yekaterinburg'}).format(new Date(t));
const fullDate=k=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',weekday:'short',timeZone:'UTC'}).format(new Date(k+'T12:00:00Z'));
const add=(el,tag,title='',cls='')=>{const x=text(tag,title,cls);el.append(x);return x};
const btn=(el,title,fn,cls='quiet')=>{let b=add(el,'button',title,cls);b.type='button';b.onclick=fn;return b};
const dur=v=>{const m=Math.round(v*60);return Math.floor(m/60)+' ч'+(m%60?' '+m%60+' мин':'')};
const elRow=(el,cls='between')=>add(el,'div','',cls);
const block=(el,cls='')=>add(el,'section','','surface '+cls);
const p0=()=>checked||db.plans[index];
const vk=()=>edit||p0().vector;
// A reserve is eligible in the private picker only. Head counts, workload
// and absence decisions include that person only after an assignment.
const reserves=()=>db.reserve||[];
const choicesForEdit=()=>[...reserves(),...db.order];
const hasAssignment=(id,v=vk())=>v.includes(db.roster.indexOf(id));
const assignedReserve=()=>reserves().filter(id=>hasAssignment(id));
const planDoctors=()=>[...db.order,...assignedReserve()];
const missingRequests=()=>[...db.missing,...(db.reserveMissing||[]).filter(id=>hasAssignment(id))];
const vacationDecisions=()=>[...db.vacation,...(db.reserveVacation||[]).filter(x=>hasAssignment(x.who))];
const date=i=>db.month+'-'+String(i+1).padStart(2,'0');
const who=i=>db.roster[vk()[i]];
const tone=(el,id)=>el.style.setProperty('--tone',color(id));
function tag(el,id){const o=add(el,'span','','nTag');tone(add(o,'span','','dot'),id);add(o,'span',n(id));return o}
function errorText(e){
 const msg=String(e?.message||e),pairs={...errors,
  DRAFT_CONFLICT:'На другом устройстве уже сохранены изменения. Обновите график перед повторной правкой.',
  SAVE_UNCONFIRMED:'Сохранение не подтверждено. Проверьте подключение и обновите график.',
  PRIVATE_EDITS_PENDING:'Есть личные правки. Покажите новую версию врачам или сбросьте правки.',
  FINAL_PENDING:'Утверждение уже получено. Обновите экран.',
  OWNER_REQUIRED:'Устройство отключено. Получите новый код в закрытом кабинете.',PRIVATE_STORAGE_ACL_REQUIRED:'Проверьте владельца и закрытый доступ таблиц. Публикация заблокирована.',
  PREVIEW_CHANGED:'Данные изменились. Обновите график и проверьте его ещё раз.',RESPONSES_CHANGED:'Врачи изменили ответы. Обновите список и проверьте его ещё раз.',
  PUBLICATION_CHANGED:'Изменилась опубликованная версия. Обновите экран.',PREVIOUS_REQUIRED:'Нужен предыдущий месяц для проверки отдыха между дежурствами. Обновите данные.',
  PREVIEW_INVALID:'Проверьте пожелания, суточные смены и отдых между дежурствами.',CALENDAR_REVIEW_REQUIRED:'Для этого года ещё не проверен производственный календарь.',
  CALCULATION_INFEASIBLE:'Не удалось закрыть все даты с этими ограничениями. Проверьте заявки в закрытом кабинете.',INVALID_ONLY:'Одна из заявок ограничена выбранными днями, но дни не указаны.',NO_CHANGES:'Смены не изменились. Повторное согласование не требуется.',BUSY:'Обрабатывается другая операция. Повторите чуть позже.',

 };
 if(msg.includes('PREVIEW_INVALID')){
  if(msg.includes('REST_GAP'))return 'Проверьте интервал между дежурствами.';
  if(/FRIDAY_REQUEST|MAX_FIVE|ONE_OFF/.test(msg))return 'Проверьте ограничения врача и количество суточных смен.';

 }
 if(msg.includes('PREVIEW_INVALID'))return msg.includes('ADJACENT')?'Получаются две смены подряд. Измените одну из соседних дат.':msg.includes('UNAVAILABLE')?'Выбрана недоступная дата. Проверьте пожелания и предыдущий месяц.':msg.includes('MANDATORY_QUOTA')?'Нарушено обязательное количество смен или суток. Проверьте нагрузку.':pairs.PREVIEW_INVALID;
 return Object.entries(pairs).find(([key])=>msg.includes(key))?.[1]||'Нет подтверждения от сервера. Проверьте связь и обновите данные перед повторной попыткой.';
}
async function taskCycle(title,fn){
 if(waiting||destroyed)return;
 waiting=true;app.setAttribute('aria-busy','true');flash.textContent=title;issue.textContent='';
 main.inert=true;$('cycleReload').disabled=true;
 try{await fn();if(flash.textContent===title)flash.textContent='';}
 catch(e){if(destroyed)return;if(/OWNER_REQUIRED|PRIVATE_STORAGE_ACL_REQUIRED/.test(String(e?.message||e))){db=null;checked=null;edit=null;main.replaceChildren();}flash.textContent='';issue.textContent=errorText(e);issue.scrollIntoView({block:'nearest'})}
 finally{waiting=false;if(!destroyed){app.setAttribute('aria-busy','false');main.inert=false;$('cycleReload').disabled=false}}
}
// The durable owner decision and the optional wake-up are separate. Only a
// signed read of the published month can mark delivery as complete.
let delivery=null,deliveryTimer=0;
const pendingPhase=d=>!d?.checkedAt?'':d.status==='queue'?'preliminary':
 d?.status==='preliminary'&&d.votes?.signed?'final':'';
const sameDelivery=(d,t)=>!!t&&d?.month===t.month&&d.version===t.version&&pendingPhase(d)===t.phase;
function endDelivery(){
 clearTimeout(deliveryTimer);delivery=null;
}
function deliveryStatus(){
 const t=delivery;
 if(!sameDelivery(db,t)||destroyed)return;
 const note=main.querySelector('[data-delivery-note]'),retry=main.querySelector('[data-start-release]');
 if(!note||!retry)return;
 const delayed=t.state==='QUEUED'||Date.now()-t.at>180000;
 const phase=main.querySelector('.header .phase');
 if(phase)phase.textContent=delayed?'Запрос сохранён':t.phase==='preliminary'?'Отправляем врачам':'Публикуем рабочий график';
 retry.hidden=!delayed;
 note.textContent=delayed?'Публикация задерживается. Повторный запуск сохранит все ответы.':
   t.state==='STARTED'?'Публикация запущена. Статус обновится автоматически.':
   t.state==='PUBLISHED'?'График доступен. Обновляем кабинет…':'Запускаем публикацию…';
}
function watchDelivery(t){
 clearTimeout(deliveryTimer);
 if(!t||t!==delivery||destroyed||!sameDelivery(db,t))return;
 deliveryStatus();
 if(Date.now()-t.at>180000)return;
 deliveryTimer=setTimeout(async()=>{
   if(destroyed||t!==delivery)return;
   if(document.hidden||officePage.hidden||navigator.onLine===false||waiting||edit||checked||root.querySelector('dialog[open]')){
    watchDelivery(t);return;
   }
   const before=db;
   try{
    const updated=await api('ownerDashboard',t.month);
    if(destroyed||t!==delivery||db!==before||waiting||edit||checked)return;
    if(updated?.month===t.month&&updated.plans?.length&&!sameDelivery(updated,t)){
      displayMonth(updated);return;
    }
    loaded=Date.now();
   }catch{} // The normal refresh and manual reload remain available.
   if(delivery===t)watchDelivery(t);
 },t.state==='PUBLISHED'&&Date.now()-t.at<3000?1000:15000);
}
function startDelivery(month,phase,version){
 endDelivery();
 const t=delivery={month,phase,version,state:'STARTING',at:Date.now()};
 deliveryStatus();
 if(!release?.start){t.state='QUEUED';deliveryStatus();return}
 void release.start(month,phase,version).then(state=>{
   if(destroyed||t!==delivery)return;
   t.state=state;watchDelivery(t);
 }).catch(()=>{if(t===delivery){t.state='QUEUED';deliveryStatus()}});
}
function displayMonth(record){
 db=record;index=0;day=0;edit=null;undoStack=[];checked=db.saved?.plan||null;
 loaded=Date.now();
 if(!pendingPhase(db))endDelivery();
 else if(!sameDelivery(db,delivery))startDelivery(db.month,pendingPhase(db),db.version);
 draw();watchDelivery(delivery);
}
async function fetchMonth(month){
 const record=await api('ownerDashboard',month||null);
 if(destroyed)return;
 if(!record||!record.plans?.length)throw Error('NO_DATA');
 displayMonth(record);
}
function ask(title,body,ok){
 return new Promise(done=>{
   const d=$('decision');$('asktitle').textContent=title;$('askbody').textContent=body;$('accept').textContent=ok;
   d.onclose=()=>done(d.returnValue==='yes');d.returnValue='no';$('decline').onclick=()=>d.close('no');$('accept').onclick=()=>d.close('yes');d.showModal();
 });
}
async function reload(month){
 if(edit&&edit.some((x,i)=>x!==p0().vector[i])&&!await ask('Сбросить местные правки?','Вернётся последняя версия с сервера.','Обновить'))return;
 await taskCycle('Сверяю график и ответы…',()=>fetchMonth(month));
}
function metrics(el){
 const p=p0(),box=elRow(el,'metrics');
 for(const [value,name] of [[p.vector.length+' из '+p.vector.length,'дней закрыто'],[p.matched+' из '+p.wanted,'желаемых дат'],[db.off.length,'суточных смен']]){
  const col=elRow(box,'metric');add(col,'strong',value);add(col,'small',name)
 }
}
function segmented(el,labels,active,fn){
 const bar=elRow(el,'seg');for(const [i,t]of labels.entries()){const b=btn(bar,t[0],()=>fn(i),'');if(t[1])add(b,'span',t[1]);b.setAttribute('aria-pressed',String(i===active))}return bar;
}
function report(el){
 const p=p0(),box=block(el);
 const item=(caption,body,cls='')=>{const node=elRow(box,'reviewitem '+cls);add(node,'b',caption);add(node,'small',body)};
 if(missingRequests().length)item('Нет пожеланий',missingRequests().map(n).join(', ')+'. Использованы общие условия. Сверьте доступность до согласования.');
 if(db.note)item('По вашему решению',db.note,'good');
 for(const w of p.warnings){
   let t=w.code==='yes'?'Не попали в график желаемые даты — '+shortDates(w.detail)+'.':w.code==='throughDay'?'Дежурства через день — '+(+w.detail.slice(-2)-2)+' и '+Number(w.detail.slice(-2))+'.':w.code==='commentNeedsHumanReview'?w.detail:warningText(w);
   item(n(w.id)+(w.code==='commentNeedsHumanReview'?' · комментарий':''),t);
 }
 if(!p.unfinished&&!p.warnings.length&&!missingRequests().length)item('Ограничения соблюдены','Перед показом врачам проверьте смены.','good');
}
function workLoad(el){
 const p=p0(),box=block(el);

 const maximum=Math.max(...Object.values(p.stats).map(x=>x.hours),1);
 for(const id of planDoctors()){
   const v=p.stats[id],w=db.wishes[id],row=add(box,'details','','dataRow');
   const sum=add(row,'summary');tag(sum,id);
   const right=add(sum,'div',v.count+' '+(v.count%10===1&&v.count!==11?'смена':v.count%10>=2&&v.count%10<=4&&(v.count<10||v.count>20)?'смены':'смен')+' · '+dur(v.hours),'count');add(right,'span','  ›');
   const bar=elRow(row,'bar'),fill=add(bar,'i');tone(fill,id);fill.style.width=100*v.hours/maximum+'%';
   const info=elRow(row,'dates');
   const assigned=p.vector.map((x,i)=>db.roster[x]===id?i+1:null).filter(Boolean);
   const list=[assigned.join(', ')+'  ·  суточных смен '+v.full];
   if(w.yes.length)list.push('Желаемые даты — '+shortDates(w.yes));
   if(w.yesWd.length)list.push('Желаемые дни — '+w.yesWd.map(i=>wd[i]).join(', '));
   if(db.rules?.[id]?.rule)list.push(db.rules[id].rule);
   if(w.only)list.push('Только желаемые дни');
   if(w.no.length||w.noWd.length)list.push('Не ставить — '+[w.no.length?shortDates(w.no):'',w.noWd.map(i=>wd[i]).join(', ')].filter(Boolean).join(', '));
   if(w.vac.length)list.push('Отсутствие — '+shortDates(w.vac));
   if(w.freeWe)list.push('Свободных выходных пар — '+w.freeWe);
   if(w.total.mode!=='any')list.push('Число смен — '+quantity(w.total));
   if(db.extraTotals?.[id])list.push('ЕЮ также разрешил даты '+db.extraTotals[id].join(', '));
   if(w.full.mode!=='any')list.push('Суточных — '+quantity(w.full));
   if(w.note&&!w.note.startsWith('Owner explicit missing policy:'))list.push('Комментарий — '+w.note);
   info.textContent=list.join('\n');
 }
}
function voteCount(v){
 return v.people.filter(person=>person.state==='yes').length+' из '+v.people.length;
}
function canFinalizeReview(){
 return !!(!edit&&!checked&&db.status==='preliminary'&&db.checkedAt&&db.canPublish&&
   db.votes?.ready&&!db.votes.signed&&db.votes.people.length&&db.votes.people.every(p=>p.state==='yes'));
}
function voteJump(head){
 const jump=btn(head,'',()=>{
   const panel=$('doctorReplies');
   if(!panel)return;
   const details=panel.closest('details');
   if(details)details.open=true;
   panel.focus({preventScroll:true});
   panel.scrollIntoView({block:'start',behavior:userReducedMotion()?'auto':'smooth'});
   if((edit||checked)&&Date.now()-loaded>60000)void refreshPrivateReplies(db.month);
 },'replyJump');
 jump.setAttribute('aria-controls','doctorReplies');
 add(jump,'span','Ответы врачей');
 const count=add(jump,'span',voteCount(db.votes),'replyCount');
 count.setAttribute('aria-live','polite');
 count.setAttribute('aria-label','Согласились '+count.textContent);
}
// A background update must not discard local changes or replace the proof used
// to publish a different version. Only merge replies for the same signed review.
let readingReplies=false;
async function refreshPrivateReplies(month){
 const before=db;
 if(destroyed||waiting||readingReplies||officePage.hidden||(!edit&&!checked)||
    before?.month!==month||!before.votes||before.votes.signed||!before.checkedAt)return;
 const visible=()=>!destroyed&&!waiting&&!officePage.hidden&&db===before&&(edit||checked);
 readingReplies=true;
 try{
   const next=await api('ownerDashboard',month);
   if(!visible())return;
   if(!next?.checkedAt||next.status!=='preliminary'||!next.votes||next.votes.signed||
      next.month!==month||next.version!==before.version||next.ticket!==before.ticket)throw Error('CHANGED');
   before.votes=next.votes;
   const panel=$('doctorReplies'),counter=main.querySelector('.replyCount');
   if(panel&&counter){
     counter.textContent=voteCount(next.votes);
     counter.setAttribute('aria-label','Согласились '+counter.textContent);
     renderVotes(panel);
   }
 }catch(e){
   if(!visible())return;
   if(/OWNER_REQUIRED|PRIVATE_STORAGE_ACL_REQUIRED|DEVICE_DENIED/.test(String(e?.message||e))){
     db=null;edit=checked=null;main.replaceChildren();issue.textContent=errorText(e);return;
   }
   const notice=main.querySelector('.voteFreshness');
   if(notice)notice.textContent='Не удалось обновить ответы. Показаны последние данные по версии '+before.version+'.';
 }finally{readingReplies=false}
}
function votes(el){
 const box=block(el,'lift');
 box.id='doctorReplies';box.tabIndex=-1;box.setAttribute('aria-labelledby','repliesTitle');
 renderVotes(box);
}
function renderVotes(box){
 const v=db.votes;
 box.replaceChildren();
 const h=elRow(box);add(h,'h2','Ответы врачей').id='repliesTitle';add(h,'span',voteCount(v),'marker');
 if(edit||checked){
   add(box,'p','Врачи согласуют версию '+db.version+'. Правки видны только вам.','soft replyVersion');
   add(box,'p','','voteFreshness').setAttribute('role','status');
 }
 for(const entry of v.people){
   const line=elRow(box,'vote'),r=elRow(line);tag(r,entry.who);
   const states={yes:['Согласие','good'],no:['Есть возражение','bad'],wait:['Нет ответа','soft'],check:['Нужно уточнить','caution']};
   add(r,'strong',...states[entry.state]);if(entry.note)add(line,'small',entry.note);
   if(entry.at)add(line,'small',when(entry.at));
 }
 add(box,'p','Версия '+db.version,'tiny');
 if(canFinalizeReview()){
   const b=btn(box,'Утвердить и опубликовать',async()=>{
    if(!canFinalizeReview()||v!==db.votes)return;
    if(!await ask('Утвердить '+label(db.month).toLowerCase()+'?','Врачи согласились с версией '+db.version+'. Рабочий график появится в приложении, подписках на календарь, Excel и на листе для печати.','Утвердить'))return;
    await taskCycle('Повторно проверяю ответы…',async()=>{
     const result=await api('ownerFinalizeCycle',db.month,v.proof,'APPROVE_AND_PUBLISH');
     if(result?.status!=='FINAL_QUEUED'||result.month!==db.month)throw Error('QUEUE_UNCONFIRMED');
     if(destroyed)return;
     displayMonth({...db,canPublish:false,votes:{...v,signed:true}});
     if(!officePage.hidden)scroller.scrollTo(0,0);
    });
   },'');b.style.cssText='margin-top:14px;width:100%';
 }
}
let undoStack=[];
function stopEdit(){
 edit=null;undoStack=[];issue.textContent='';flash.textContent='';draw();
}
function startEdit(i,open){
 if(waiting||!db.canPublish)return;
 day=i;
 if(!edit){edit=p0().vector.slice();undoStack=[];issue.textContent='';flash.textContent='';draw()}
 if(open)selectShift();
 else main.querySelector('.board')?.scrollIntoView({block:'nearest'});
}
function unavailable(id,i){
 const w=db.wishes[id],k=date(i),dow=(new Date(k+'T12:00Z').getUTCDay()+6)%7,off=db.off.includes(k);
 if(db.fixes[k]&&db.fixes[k]!==id)return 'Смена закреплена';
 if(!w||db.zero.includes(id))return 'Нет дежурств';
 if(db.rules?.[id]?.overnight===1&&off&&Object.entries(db.fixes).some(([day,x])=>day!==k&&x===id&&db.off.includes(day)))return 'Сутки уже назначены';
 if(w.vac.includes(k))return 'Отсутствие';
 if(w.no.includes(k)||w.noWd.includes(dow))return 'Не ставить';
 const wanted=w.yes.includes(k)||w.yesWd.includes(dow);
 const rule=db.rules?.[id];
 if(Number.isInteger(rule?.weekday)&&(dow!==rule.weekday||(!rule.reserve&&!wanted)))return rule.rule;
 if(!wanted&&w.only)return 'Только выбранные даты';
 if([w.total,off&&w.full].some(q=>q&&['eq','max'].includes(q.mode)&&q.n===0))return off?'Без суток':'Нет дежурств';
 return '';
}
// Fast hints while editing. The server validates the entire month again before it stores a draft.
function conflicts(v){
 const result=[],assigned=i=>i<0?db.previous[i+2]:db.roster[v[i]];
 const days=Object.fromEntries(choicesForEdit().map(id=>[id,[]]));
 for(let i=0;i<v.length;i++){
  const id=assigned(i),k=date(i),w=db.wishes[id],why=unavailable(id,i);
  if(why)result.push([i,n(id)+' · '+(i+1)+' — '+why.toLowerCase()]);
  else if(assigned(i-1)===id)result.push([i,n(id)+' · '+(i+1)+' — две смены подряд']);
  else if(assigned(i-2)===id&&!db.rules?.[id]?.shortRest&&!(i>=2&&w.yes.includes(date(i-2))&&w.yes.includes(k)))result.push([i,n(id)+' · '+(i+1)+' — дежурство через день']);
  days[id]?.push(i);
 }
 for(const id of choicesForEdit()){
  if(reserves().includes(id)&&!days[id].length)continue;
  const d=days[id],w=db.wishes[id],f=d.filter(i=>db.off.includes(date(i)));
  const rule=db.rules?.[id];
  const exactLimit=w.total.mandatory&&w.total.mode==='eq'&&w.total.n===rule?.limit;
  if(rule&&d.length>rule.limit&&!exactLimit)result.push([d[rule.limit],n(id)+' · максимум смен — '+rule.limit]);
  if(rule&&f.length>rule.overnight)result.push([f[rule.overnight],n(id)+' · максимум суточных смен — '+rule.overnight]);
  for(const [key,a]of [['total',d],['full',f]]){
   const q=w[key],exception=key==='total'&&db.extraTotals?.[id];
   if(exception&&exception.length===a.length&&a.every((i,j)=>exception[j]===i+1))continue;
   if(q.mandatory&&(q.mode==='eq'&&a.length!==q.n||q.mode==='min'&&a.length<q.n||q.mode==='max'&&a.length>q.n))
    result.push([a.at(-1)??day,n(id)+' · '+(key==='total'?'смены':'сутки')+' — '+quantity(q)+', сейчас '+a.length]);
  }
 }
 return result;
}
function applyEdit(vector){
 undoStack.push({day,vector:edit.slice()});
 edit=vector;issue.textContent='';flash.textContent='';draw();
 const active=main.querySelector('.calendar button[aria-pressed=true]');
 active?.focus({preventScroll:true});
 main.querySelector('.editBar')?.scrollIntoView({block:'nearest'});
}
function selectShift(){
 const dlg=$('shiftPicker'),k=date(day),id=who(day),off=db.off.includes(k),times=db.shift[off?'off':'work'];
 const picker=$('choices');picker.replaceChildren();
 $('slotTitle').textContent=fullDate(k);
 $('slotTime').textContent=(off?'Сутки':'Ночь')+' · '+times.join(' – ');
 $('closePicker').onclick=()=>dlg.close();
 if(db.fixes[k]){
   tag(picker,id);add(picker,'p','Смена закреплена по вашему решению.','soft');
 }else{
   const replace=elRow(picker,'people');
   for(const choice of choicesForEdit()){
    const v=edit.slice();v[day]=db.roster.indexOf(choice);
    const mine=id===choice;
    // Only a direct replacement adds a shift. Swaps are validated against their own vector.
    const rule=db.rules?.[choice];
    const atLimit=!mine&&rule?.reserve&&Number.isInteger(rule.limit)&&edit.filter(x=>x===v[day]).length>=rule.limit;
    const blocked=unavailable(choice,day)||(atLimit?'Достигнут лимит смен на месяц':'');
    const w=db.wishes[choice];
    const row=btn(replace,'',()=>{dlg.close();if(!mine)applyEdit(v)},'person');
    tag(row,choice);
    if(reserves().includes(choice)){
     row.classList.add('reserve');add(row,'small','Резерв','reserve-label');
     row.setAttribute('aria-label',n(choice)+' · резерв'+(blocked?' · '+blocked:''));
    }
    row.disabled=!!blocked;row.setAttribute('aria-pressed',String(mine));
    const reason=mine?'✓':blocked||((w.yes.includes(k)||w.yesWd.includes((new Date(k+'T12:00Z').getUTCDay()+6)%7))?'Хочу':'');
    if(reason)add(row,'small',reason,mine?'good':'');
   }
   const alternatives=[];
   edit.forEach((x,j)=>{
    if(x===edit[day]||db.fixes[date(j)])return;
    const v=edit.slice();[v[j],v[day]]=[v[day],v[j]];
    if(!conflicts(v).length)alternatives.push({j,v});
   });
   if(alternatives.length){
    const select=add(picker,'select','','exchange');
    select.setAttribute('aria-label','Поменять дежурства местами');
    const prompt=add(select,'option','Поменять смены местами…');prompt.value='';
    for(const {j}of alternatives)add(select,'option',fullDate(date(j))+' · '+n(who(j))).value=String(j);
    select.onchange=()=>{
      const option=alternatives.find(o=>String(o.j)===select.value);
      if(option){dlg.close();applyEdit(option.v)}
    };
   }
 }
 dlg.onclose=()=>main.querySelector('.calendar button[aria-pressed=true]')?.focus({preventScroll:true});
 dlg.showModal();
}
async function saveEdit(){
 if(!edit||!edit.some((x,i)=>x!==p0().vector[i]))return;
 const vector=edit.slice(),incomplete=conflicts(vector).length>0;
 if(incomplete&&!db.draftProgress)return;
 await taskCycle('Сохраняю черновик…',async()=>{
   const result=await api('ownerSavePlan',db.month,db.ticket,db.revision,db.draftProgress?{draft:vector}:vector);
   if(!result?.revision||result.plan?.vector?.join(',')!==vector.join(','))throw Error('SAVE_UNCONFIRMED');
   db.revision=result.revision;db.saved={plan:result.plan,at:result.at};checked=result.plan;
   stopEdit();
   main.querySelector('.board')?.scrollIntoView({block:'nearest'});
 });
}
async function discardSaved(){
 if(!await ask('Сбросить сохранённые правки?',db.status==='draft'?'Вернётся автоматический расчёт.':'Вернётся версия, которую видят врачи.','Сбросить'))return;
 await taskCycle('Возвращаю исходную версию…',async()=>{
  const result=await api('ownerSavePlan',db.month,db.ticket,db.revision,null);
  if(!result?.revision||result.plan)throw Error('SAVE_UNCONFIRMED');
  db.revision=result.revision;db.saved=null;checked=null;index=0;stopEdit();
 });
}
function board(el){
 const box=block(el,'board'),h=elRow(box),codes=doctorCodes(db.roster,n);
 add(h,'h2',edit?'Выберите дату':'График');
 if(!edit&&db.canPublish)btn(h,'Изменить',()=>startEdit(day,false));
 if(edit)btn(h,'Отмена',async()=>{
   if(!dirty()||await ask('Отменить правки?', 'Несохранённые назначения будут сброшены.', 'Отменить правки'))stopEdit();
 });
 const grid=elRow(box,'calendar');
 for(const d of wd)add(grid,'span',d,'weekday');
 const offset=(new Date(date(0)+'T12:00Z').getUTCDay()+6)%7;
 const errors=edit?conflicts(edit):checked?.unfinished?conflicts(checked.vector):[];
 vk().forEach((v,i)=>{
  const k=date(i),id=who(i),off=db.off.includes(k),changed=v!==db.plans[index].vector[i];
  const b=btn(grid,'',()=>{
    day=i;
    if(db.canPublish){
     if(edit){
      grid.querySelectorAll('button').forEach((el,j)=>{el.setAttribute('aria-pressed',String(i===j));el.classList.toggle('same',who(i)===who(j))});
      selectShift();
     }else startEdit(i,true);
    }else{draw();main.querySelector('.calendar button[aria-pressed=true]')?.focus({preventScroll:true});}
  },[off?'holiday':'',id===who(day)?'same':'',changed?'changed':'',errors.some(([j])=>i===j)?'invalid':''].join(' '));
  tone(b,id);b.setAttribute('aria-pressed',String(day===i));b.setAttribute('aria-label',fullDate(k)+', '+n(id)+(off?', сутки':', ночь')+(changed?', изменено':''));
  if(db.canPublish)b.setAttribute('aria-haspopup','dialog');
  if(!i)b.style.gridColumnStart=String(offset+1);
  add(b,'b',i+1);add(b,'span',codes[id],'ident').dataset.code=id;
 });
 const keys=elRow(box,'keys');
 for(const id of planDoctors())if(codes[id].length>2){
  const line=elRow(keys,'key');tone(line,id);
  add(line,'b',codes[id]).dataset.code=id;add(line,'span',n(id));
 }
 watchCodes(box,codes);
 if(edit){
   const count=edit.filter((v,i)=>v!==p0().vector[i]).length;
   const bar=elRow(box,'editBar');
   const message=add(bar,'p',errors.length?errors[0][1]:count?'Изменено дат — '+count:'Нажмите на дату, чтобы выбрать врача',errors.length?'bad':'soft');
   message.setAttribute('role','status');
   for(const [,t] of errors.slice(1))add(bar,'p',t,'bad');
   if(errors.length&&db.draftProgress)add(bar,'p','Можно сохранить. Перед согласованием исправьте отмеченные смены.','soft');
   const row=elRow(bar);
   const undo=btn(row,'Отменить шаг',()=>{const item=undoStack.pop();edit=item.vector;day=item.day;draw()});
   undo.disabled=!undoStack.length;
   btn(row,'Сохранить',saveEdit,'').disabled=!count||(!db.draftProgress&&errors.length>0);
   const attach=add(box,'details','','details');
   add(attach,'summary','Из файла');
   const label=add(attach,'label','График в формате JSON');
   const file=add(label,'input');file.type='file';file.accept='application/json,.json';
   file.onchange=async()=>{
    const f=file.files[0];if(!f)return;
    const original=edit;
    try{
     if(f.size>65000)throw Error('SIZE');
     const z=JSON.parse(await f.text());
     if(original!==edit||waiting)return;
     if(z.month!==db.month||!z.duty||Object.keys(z.duty).length!==edit.length)throw Error('MONTH');
     const vector=edit.map((_,i)=>{const one=z.duty[date(i)];if(!Array.isArray(one)||one.length!==1||!choicesForEdit().includes(one[0]))throw Error('ENTRY');return db.roster.indexOf(one[0])});
     applyEdit(vector);
    }catch{issue.textContent='Проверьте месяц и состав. На каждый день нужен один врач.';issue.scrollIntoView({block:'nearest'})}
   };
 }else{
   const picked=elRow(box,'dayInfo'),k=date(day),off=db.off.includes(k),r=elRow(picked);
   add(r,'strong',fullDate(k));tag(r,who(day));
   add(picked,'span',(off?'Сутки':'Ночь')+' · '+db.shift[off?'off':'work'].join(' – '),'soft');
   const all=add(box,'details','','details');add(all,'summary','Все даты списком');
   vk().forEach((v,i)=>{const r=elRow(all,'between dataRow');add(r,'span',fullDate(date(i)));tag(r,who(i));add(r,'small',db.off.includes(date(i))?'Сутки':'Ночь')});
 }
}
function consent(el){
 const box=block(el,'accept lift');
 add(box,'h2',db.status==='draft'?'Перед согласованием':'Повторное согласование');
 if(db.status!=='draft')add(box,'p','После изменения смен всем врачам нужно будет ответить заново.','caution');
 const decisions=vacationDecisions().map(entry=>{
  const l=add(box,'label','','vacRow');add(l,'span',n(entry.who)+' · '+fullDate(entry.date));
  const s=add(l,'select');
  for(const [value,name]of [['','Выбрать отметку'],['vacation','Отпуск в графике'],['private_absence','Не показывать причину']]){const o=add(s,'option',name);o.value=value}
  return {entry,s};
 });
 function check(t){const l=add(box,'label'),c=add(l,'input');c.type='checkbox';add(l,'span',t);return c}
 const a=check('Проверил смены, пожелания и предупреждения.'+(missingRequests().length?' Уточнил ограничения у тех, кто не подал заявку.':''));
 const b=check('Разрешаю показать фамилии, смены и отмеченные отпуска всем, у кого есть доступ к приложению. Пожелания и причины отсутствия останутся закрытыми.');
 const publish=btn(box,db.status==='draft'?'Показать врачам':'Показать новую версию',async()=>{
   if(!a.checked||!b.checked||!db.canPublish||edit||waiting)return;
   const plan=p0();
   if(!await ask('Показать врачам?',label(db.month)+' · версия '+(db.version+1)+'. Предварительный график появится в разделе «График» у всех, кто может открыть приложение по ссылке. Рабочий график и печать появятся только после вашего утверждения.','На согласование'))return;
   await taskCycle('Повторно проверяю заявки и смены…',async()=>{
    const result=await api('ownerShareCycle',{month:db.month,action:'SHOW_PRELIMINARY',ticket:db.ticket,revision:db.revision,vector:plan.vector,proof:plan.proof,warningsAccepted:a.checked,publicConsent:b.checked,entries:decisions.map(({entry,s})=>({...entry,kind:s.value}))});
    if(result?.status!=='QUEUED_FOR_PRELIMINARY'||result.month!==db.month)throw Error('QUEUE_UNCONFIRMED');
    if(destroyed)return;
    // Show the accepted version immediately. A parallel dashboard request
    // would compete with the phone proof for the same server lock.
    displayMonth({...db,status:'queue',version:db.version+1,canPublish:false,plans:[plan],saved:null,votes:null});
    if(!officePage.hidden)scroller.scrollTo(0,0);
   });
 },'');
 function sync(){publish.disabled=!a.checked||!b.checked||decisions.some(x=>!x.s.value)}
 a.onchange=sync;b.onchange=sync;for(const {s} of decisions)s.onchange=sync;sync();
}
function more(el,title,open=false){
 const box=add(el,'details','','surface disclosure');
 add(box,'summary',title);box.open=open;return box;
}
/*__TARGETS2__*/
function draw(){
 main.replaceChildren();
 const d=db,status=d.status,head=add(main,'section','','header');
 const other=[...new Set([d.current,...d.other])];
 if(other.length>1){const switcher=elRow(head);for(const month of other){const b=btn(switcher,label(month),()=>reload(month));b.disabled=month===d.month}}
 const h=elRow(head);
 add(h,'h2',label(d.month),'month-label');
 const stateText={draft:'Черновик · только вы',queue:'Отправляем врачам',preliminary:d.votes?.signed?'Публикуем рабочий график':d.votes?.ready?'Ждёт утверждения':'На согласовании',final:'Рабочий график'}[status];
 add(h,'span',!d.checkedAt?'Требуется обновление':edit?'Правки':checked?'Личный черновик':stateText,'phase');
 if(pendingPhase(d)){
   const box=add(head,'div','','release-line');
   const note=add(box,'p','','soft');note.dataset.deliveryNote='';note.setAttribute('role','status');
   const retry=btn(box,'Повторить запуск',()=>{
    if(waiting||destroyed||db!==d||!pendingPhase(db))return;
    startDelivery(db.month,pendingPhase(db),db.version);
   });
   retry.dataset.startRelease='';retry.hidden=true;deliveryStatus();
 }else if(d.checkedAt&&!edit&&!checked&&release?.show&&['preliminary','final'].includes(status)){
   const box=add(head,'div','','release-line');
   btn(box,'Открыть в «Графике»',()=>release.show(d.month,status,d.version));
 }
 if(!d.checkedAt){
  add(head,'p','Не удалось сверить график. Правки откроются после обновления.','notice');
  btn(head,'Обновить данные',()=>reload(d.month));
  return;
 }else if(!d.previousFinal&&status==='draft'){
  add(head,'p','Сначала утвердите предыдущий месяц.','notice');
 }
 if(d.votes)voteJump(head);
 const layout=elRow(main,'grid-office'),left=elRow(layout,'stack'),right=elRow(layout,'stack');
 if(d.plans.length>1&&!edit&&!checked){
   segmented(left,d.plans.map((p,i)=>[i?'Больше пожеланий':'Ровнее нагрузка',p.matched+' из '+p.wanted+' дат']),index,i=>{index=i;day=0;draw();main.querySelectorAll('.seg button')[i].focus({preventScroll:true})});
 }
 if(checked&&!edit){
  const row=elRow(left,'between savedLine');
  add(row,'span','Сохранено · '+when(d.saved.at),'good');
  btn(row,'Сбросить',discardSaved);
  if(checked.unfinished){
   add(left,'p','Правки сохранены только у вас. До согласования исправьте отмеченные смены.','notice').setAttribute('role','status');
   for(const [,t] of conflicts(checked.vector))add(left,'p',t,'bad');
  }
  for(const id of assignedReserve()){
   const shifts=vk().flatMap((x,i)=>d.roster[x]===id?[i+1]:[]);
   add(left,'p',n(id)+' · резерв · '+shifts.join(', ')+' '+new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d.month+'-01T12:00Z')).replace(/^\d+\s+/,''),'reserve-note');
  }
 }
 board(left);
 renderTargets2(left);
 const historyButton=btn(left,'Архив и нагрузка',()=>history2.show(historyButton));
 historyButton.dataset.history2Open=d.month;
 historyButton.setAttribute('aria-haspopup','dialog');
 if(d.votes){
  const list=checked&&!edit?more(right,'Ответы по версии '+d.version):right;
  votes(list);
 }
 if(!edit){
  if(status==='draft'||checked){
   const warnings=p0().warnings,any=missingRequests().length>0;
   const count=warnings.length+(any?1:0);
   const details=more(right,count?'Проверить · '+count:'Проверка графика',any);
   report(details);
  }
  const extra=more(right,'Нагрузка и пожелания');
  metrics(extra);workLoad(extra);
  add(extra,'p',(d.automated?'Авторасчёт · '+when(d.computedAt):'Проверка · '+when(d.sourceAsOf))+' · Заявки '+(planDoctors().length-missingRequests().length)+' из '+planDoctors().length,'tiny');
  if((status==='draft'||checked)&&d.canPublish&&!checked?.unfinished)consent(right);
 }else{
  const info=more(right,'Условия дежурств');
  for(const hint of d.hints||[])add(info,'p',hint,'soft');
 }
}
$('cycleReload').onclick=()=>reload(db?.month);

function dirty(){return !!edit&&edit.some((x,i)=>x!==p0().vector[i])}
return {
 start:month=>reload(month), refresh:month=>reload(month||db?.month), loadedAt:()=>loaded, busy:()=>waiting,
 editing:()=>!!edit,dirty,confirming:()=>!!root.querySelector('dialog[open]'),
 needsRefresh:()=>!destroyed&&!waiting&&!edit&&!checked&&!root.querySelector('dialog[open]')&&!!db&&!db.checkedAt,
 awaitingRelease:month=>!destroyed&&!waiting&&!edit&&!checked&&!root.querySelector('dialog[open]')&&
   !!db&&(!month||month===db.month)&&(db.status==='queue'||(db.status==='preliminary'&&db.votes?.signed)),
 refreshPrivateReplies,
 canRefreshVotes:month=>!destroyed&&!waiting&&!edit&&!checked&&!root.querySelector('dialog[open]')&&
   db?.month===month&&db.status==='preliminary'&&!db.votes?.signed,
 destroy(){
  destroyed=true;endDelivery();motionObserver.disconnect();
  for(const d of root.querySelectorAll('dialog[open]'))d.close('no');
  db=edit=checked=null;undoStack=[];
  refreshButton.onclick=null;refreshButton.disabled=false;
  root.replaceChildren();
 }
};
}
