// Private to one editor instance. Only aggregate targets live across DOM
// refreshes. The candidate vector exists solely in the current preview.
const targets2 = (()=>{
 let scope='', goals=new Map(), expanded=false;
 const title='Настроить нагрузку';
 const allowed=()=>!!db?.checkedAt && !!db.canPublish && !db.votes?.signed &&
   ['draft','preliminary'].includes(db.status) && !destroyed;
 const invalidMonth='Число назначений не совпадает с календарём месяца. Обновите данные кабинета.';
 function validMonth(...vectors){
   if(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(db.month))return false;
   const [y,m]=db.month.split('-').map(Number);
   const days=new Date(Date.UTC(y,m,0)).getUTCDate();
   return vectors.every(v=>Array.isArray(v)&&v.length===days);
 }
 const offDay=i=>db.off.includes(date(i));
 const fixedByHand=(i,base,original)=>db.fixes[date(i)] || base[i]!==original[i] ||
   reserves().includes(db.roster[base[i]]) || db.rules?.[db.roster[base[i]]]?.reserve;
 const range=(k,quota)=>!quota?.mandatory||quota.mode==='any'||
   (quota.mode==='eq'&&k===quota.n)||(quota.mode==='min'&&k>=quota.n)||(quota.mode==='max'&&k<=quota.n);
 const weekday=i=>(new Date(date(i)+'T12:00Z').getUTCDay()+6)%7;
 const acceptsShortRest=(w,rule,i)=>rule.shortRest||
   (i>=2&&w.yes.includes(date(i-2))&&w.yes.includes(date(i)));
 function count(v,r){
   let total=0,full=0;
   for(let i=0;i<v.length;i++)if(v[i]===r){total++;if(offDay(i))full++}
   return {total,full};
 }
 function bounds(id,base,original,requested){
   const w=db.wishes[id],rule=db.rules?.[id]||{},r=db.roster.indexOf(id);
   const request=requested.get(id)||{},reserve=reserves().includes(id)||rule.reserve;
   const locked=[],possible=[];
   for(let i=0;i<base.length;i++){
     if(fixedByHand(i,base,original)){if(base[i]===r){locked.push(i);possible.push(i)}}
     else if(!reserve&&!unavailable(id,i))possible.push(i);
   }
   const extra=db.extraTotals?.[id];
   // Reachable (total, 24-hour shifts) pairs for this doctor. The three
   // states distinguish the most recent shift, including the preceding month.
   const unit=base.length+1;
   let ready=new Set(),yesterday=new Set(),twoDaysAgo=new Set();
   (db.previous[1]===id?yesterday:db.previous[0]===id?twoDaysAgo:ready).add(0);
   for(let i=0;i<base.length;i++){
     const assigned=new Set(),fixed=locked.includes(i);
     if(possible.includes(i)){
       const increment=unit+Number(offDay(i));
       for(const pair of ready)assigned.add(pair+increment);
       if(acceptsShortRest(w,rule,i))for(const pair of twoDaysAgo)assigned.add(pair+increment);
     }
     if(fixed)ready=new Set();
     else for(const pair of twoDaysAgo)ready.add(pair);
     twoDaysAgo=fixed?new Set():yesterday;
     yesterday=assigned;
   }
   const totalsSet=new Set(),fullsSet=new Set();
   for(const state of [ready,yesterday,twoDaysAgo])for(const pair of state){
     const total=Math.floor(pair/unit),full=pair%unit;
     if(Number.isInteger(rule.limit)&&total>rule.limit)continue;
     if(Number.isInteger(rule.overnight)&&full>rule.overnight)continue;
     if(request.total!=null&&total!==request.total)continue;
     if(request.full!=null&&full>request.full)continue;
     if(!reserve||locked.length){
       if(!range(total,w.total)&&extra?.length!==total)continue;
       if(!range(full,w.full))continue;
     }
     totalsSet.add(total);fullsSet.add(full);
   }
   const totals=[...totalsSet].sort((a,b)=>a-b),fulls=[...fullsSet].sort((a,b)=>a-b);
   return {id,r,w,rule,reserve,possible,totals,fulls,
     min:totals[0],max:totals.at(-1),minFull:fulls[0],maxFull:fulls.at(-1)};
 }
 function agrees(vector,id,goal) {
    const actual=count(vector,db.roster.indexOf(id));
    return (goal.total==null||actual.total===goal.total)&&(goal.full==null||actual.full<=goal.full);
 }
 function reviewed(vector,base,original,requested){
   return validMonth(vector,base,original) && vector.every((r,i)=>
     r===base[i] || (!fixedByHand(i,base,original)&&db.order.includes(db.roster[r])&&
       !reserves().includes(db.roster[r])&&!db.rules?.[db.roster[r]]?.reserve)) &&
     Array.from(requested).every(([id,g])=>agrees(vector,id,g)) && !conflicts(vector).length;
 }
 // Ordered assignments, increasing number of changed dates. At each depth
 // retain a lower bound on remaining changes for both all shifts and 24h shifts.
 // Yield between batches so an iPhone can display progress and cancel the search.
 function *solve(base,original,requested,limit=140000) {
   if(!validMonth(base,original))return {message:invalidMonth};
   const size=base.length;
   if(!requested.size)return {message:'Укажите цель или предел хотя бы для одного врача.'};
   if(conflicts(base).length)return {message:'Исправьте отмеченные в календаре нарушения перед подбором.'};
   if(Array.from(requested).every(([id,g])=>agrees(base,id,g)))return {message:'Текущий вариант уже соответствует выбранной нагрузке.',ok:true};
   const profiles=choicesForEdit().map(id=>bounds(id,base,original,requested));
   for(const p of profiles)if(!p.totals.length||!p.fulls.length||p.max<p.minFull)
     return {message:n(p.id)+' — цель несовместима с квотой, доступными датами или ручными назначениями.'};
   const off=base.map((_,i)=>offDay(i)), keys=base.map((_,i)=>date(i)), dow=base.map((_,i)=>weekday(i));
   const fullCount=off.filter(Boolean).length;
   const sum=k=>profiles.reduce((s,p)=>s+p[k],0);
   if(sum('min')>size||sum('max')<size)return {message:'Сверьте число смен. В месяце '+size+' дат, а с этими целями закрыть их все нельзя.'};
   if(sum('minFull')>fullCount||profiles.reduce((s,p)=>s+Math.min(p.max,p.maxFull),0)<fullCount)
      return {message:'Сверьте лимиты суточных смен. На этот месяц их нужно '+fullCount+'.'};
   const possible=base.map((_,i)=>profiles.filter(p=>p.possible.includes(i)));
   for(const p of profiles){
     p.total=0;p.full=0;
     p.wanted=keys.map((k,i)=>p.w.yes.includes(k)?6:p.w.yesWd.includes(dow[i])?1:0);
     p.suffix=Array.from({length:size+1},()=>({assigned:0,assignedFull:0,can:0,canFull:0,must:0,mustFull:0}));
     for(let i=size-1;i>=0;i--){
       const s=p.suffix[i]={...p.suffix[i+1]};
       if(base[i]===p.r){s.assigned++;if(off[i])s.assignedFull++}
       if(possible[i].includes(p)){
         s.can++;if(off[i])s.canFull++;
         if(possible[i].length===1){s.must++;if(off[i])s.mustFull++}
       }
     }
   }
   const byIndex=new Map(profiles.map(p=>[p.r,p]));
   function remaining(i){
     let add=0,drop=0,addFull=0,dropFull=0;
     for(const p of profiles){
       const s=p.suffix[i];
       if(p.total+s.can<p.min||p.total+s.must>p.max||p.full+s.canFull<p.minFull||p.full+s.mustFull>p.maxFull)return Infinity;
       const total=p.total+s.assigned,full=p.full+s.assignedFull;
       add+=Math.max(0,p.min-total);drop+=Math.max(0,total-p.max);
       addFull+=Math.max(0,p.minFull-full);dropFull+=Math.max(0,full-p.maxFull);
     }
     return Math.max(add,drop,addFull,dropFull);
   }
   const vector=base.slice(),assigned=i=>i<0?db.previous[i+2]:db.roster[vector[i]];
   function canPick(p,i){
     if(p.total>=p.max||(off[i]&&p.full>=p.maxFull)||assigned(i-1)===p.id)return false;
     return assigned(i-2)!==p.id||acceptsShortRest(p.w,p.rule,i);
   }
   function rank(p,i){
     const s=p.suffix[i];
     return (p.r===base[i]?1000:0)+40*(p.min>p.total+s.assigned)+30*(off[i]&&p.minFull>p.full+s.assignedFull)+p.wanted[i]-p.total/size;
   }
   // Ranking never relaxes a hard rule. Break ties in favour of accepted
   // dates, free weekends, adequate rest and a smaller spread of assignments.
   function penalty(){
     let cost=0;
     for(const p of profiles){
       let weekends=0;
       for(let i=0;i<size;i++){
         if(vector[i]===p.r){
           if(i>=2&&vector[i-2]===p.r)cost+=30;
           if(i>=3&&vector[i-3]===p.r)cost+=6;
           if(base[i]!==p.r)cost-=p.wanted[i]*10;
         }else if(base[i]===p.r)cost+=p.wanted[i]*10;
         if(i<size-1&&dow[i]===5&&vector[i]!==p.r&&vector[i+1]!==p.r)weekends++;
       }
       cost+=Math.max(0,(p.w.freeWe||0)-weekends)*180+p.total*p.total+p.full*p.full*4;
     }
     return cost;
   }
   let nodes=0,chosen=null,score=Infinity,accepted=0;
   function *visit(i,budget){
     if(++nodes%384===0)yield nodes;
     if(remaining(i)>budget)return;
     if(i===size){
       if(!reviewed(vector,base,original,requested))return;
       accepted++;
       const value=penalty();
       if(value<score){chosen=vector.slice();score=value}
       return;
     }
     const options=budget===0?[byIndex.get(base[i])]:possible[i].slice().sort((a,b)=>rank(b,i)-rank(a,i));
     for(const p of options){
       if(!p||!canPick(p,i))continue;
       vector[i]=p.r;p.total++;if(off[i])p.full++;
       yield*visit(i+1,budget-Number(p.r!==base[i]));
       p.total--;if(off[i])p.full--;
       if(nodes>=limit||accepted>=24)return;
     }
   }
   for(let k=remaining(0);k<=size && nodes<limit;k++){
     yield*visit(0,k);
     if(chosen)return {candidate:chosen,nodes};
   }
   return {message:nodes>=limit?'Подбор достиг лимита расчёта. Задайте меньше условий и попробуйте снова.':'Нет подходящего варианта. Измените цели или проверьте закреплённые даты и обязательные квоты.',nodes};
 }
 function render(el){
   if(!allowed()){scope='';goals.clear();expanded=false;return}
   const source=p0()?.vector;
   if(!validMonth(source,edit||source)){
     scope='';goals.clear();expanded=false;
     add(el,'p',invalidMonth,'caution').setAttribute('role','status');
     return;
   }
   const identity=JSON.stringify([db.month,db.ticket,db.roster]);
   if(identity!==scope){scope=identity;goals.clear();expanded=false}
   if(!edit){
     expanded=false;
     const button=btn(el,title,()=>{
       if(!allowed()||waiting||edit||!button.isConnected)return;
       expanded=true;startEdit(day,false);
       const destination=main.querySelector('.load2 > summary');
       destination?.focus({preventScroll:true});destination?.scrollIntoView({block:'start'});
     },'quiet load2-enter');
     return;
   }
   const initial=edit,original=p0().vector.slice(),record=db,revision=db.revision;
   const panel=more(el,'Нагрузка по врачам',expanded);
   panel.classList.add('load2');
   const valid=()=>panel.isConnected&&allowed()&&db===record&&db.revision===revision&&edit===initial&&!waiting;
   panel.ontoggle=()=>{if(panel.isConnected)expanded=panel.open};
   const base=initial.slice();
   add(panel,'p','Цель — число смен за месяц. Лимит суток входит в общее число смен. Прочерк оставляет выбор расчёту.','soft');
   const protectedCount=base.filter((r,i)=>r!==original[i]).length;
   if(protectedCount)add(panel,'p','Ручные правки закреплены. Таких дат — '+protectedCount+'.','caution');
   const settings=elRow(panel,'load2-list'), indicators=[];
   let run=0,working=false;
   const actions=elRow(panel,'load2-actions');
   const propose=btn(actions,'Подобрать смены',start,'');
   const reset=btn(actions,'Сбросить цели',()=>{if(valid()){goals.clear();update('Цели сброшены. Назначения сохранены без изменений.')}});
   const info=add(panel,'p','','load2-status soft');
   info.setAttribute('role','status');
   const result=elRow(panel,'load2-result');
   const note=add(panel,'p','Цели действуют в открытом кабинете. Сохраняются только назначения после нажатия «Сохранить».','tiny');
   for(const id of planDoctors()){
     const p=bounds(id,base,original,new Map()),current=count(base,p.r);
     const entry=add(settings,'details','','load2-doctor'),summary=add(entry,'summary');
     tag(summary,id);
     const measured=add(summary,'span','','load2-now');
     const shown=add(summary,'span','','load2-goal');
     const form=elRow(entry,'load2-settings');
     const rules=[];
     if(p.rule.rule)rules.push(p.rule.rule);
     if(p.w.total.mandatory)rules.push('Смены — '+quantity(p.w.total));
     if(p.w.full.mandatory)rules.push('Суточные — '+quantity(p.w.full));
     if(db.extraTotals?.[id])rules.push('Особый вариант — даты '+db.extraTotals[id].join(', '));
     if(p.reserve)rules.push('Резерв меняется только вручную в календаре');
     if(rules.length)add(form,'small',rules.join('. '),'load2-rule');
     function select(caption,key,options){
       const wrap=add(form,'label',caption);
       const menu=add(wrap,'select');
       menu.setAttribute('aria-label',caption+' · '+n(id));
       menu.dataset.field=key;
       add(menu,'option','—').value='';
       for(const q of options)add(menu,'option',String(q)).value=String(q);
       menu.disabled=p.reserve||!options.length;
       menu.onchange=()=>{
         if(!valid()||menu.disabled)return;
         const val=menu.value,goal={...goals.get(id)};
         if(val==='')delete goal[key];
         else if(options.includes(Number(val)))goal[key]=Number(val);
         else return;
         if(Object.keys(goal).length)goals.set(id,goal);else goals.delete(id);
         update();
       };
       return menu;
     }
     // Keep previous settings visible after a manual edit locks an extra date.
     const withPrevious=(xs,key)=>[...new Set([...xs,goals.get(id)?.[key]].filter(Number.isInteger))].sort((a,b)=>a-b);
     const maxFull=Math.min(p.maxFull??0,p.max??0);
     const total=select('Цель смен','total',withPrevious(p.totals,'total'));
     const full=select('Максимум суток','full',withPrevious(p.fulls.filter(x=>x<=maxFull),'full'));
     const clear=btn(form,'Сбросить для врача',()=>{if(valid()){goals.delete(id);update();total.focus()}},'quiet load2-clear');
     clear.setAttribute('aria-label','Сбросить цели · '+n(id));
     indicators.push(()=>{
       const goal=goals.get(id)||{};
       total.value=goal.total??'';full.value=goal.full??'';
       clear.hidden=!goals.has(id);
       measured.textContent='Смен '+current.total+' · суточных '+current.full;
       shown.hidden=clear.hidden&&!p.reserve;
       shown.textContent=p.reserve?'Резерв · вручную':[
         goal.total!=null?'Цель '+goal.total:'',goal.full!=null?'Суток до '+goal.full:'',
         goals.has(id)?(agrees(base,id,goal)?'выполнено':'нужна правка'):''
       ].filter(Boolean).join(' · ');
       shown.className='load2-goal '+(agrees(base,id,goal)?'good':'caution');
     });
   }
   function update(message=''){
     run++;working=false;result.replaceChildren();
     for(const sync of indicators)sync();
     const missing=Array.from(goals).filter(([id,g])=>!agrees(base,id,g)).length;
     reset.disabled=!goals.size;propose.disabled=!missing;
     propose.textContent='Подобрать смены';
     info.className='load2-status '+(missing?'caution':'soft');
     info.textContent=message||(missing?'Нужна правка нагрузки. Врачей — '+missing+'.':goals.size?'Все выбранные цели выполнены.':'Расчёт учтёт ограничения и сохранит назначения резерва.');
   }
   function start(){
     if(!valid())return;
     if(working){update('Подбор остановлен. График не изменён.');return}
     const sequence=++run, request=new Map(goals);
     const task=solve(base,original,request);
     working=true;propose.textContent='Остановить подбор';
     result.replaceChildren();info.className='load2-status soft';info.textContent='Проверяю варианты по всем датам…';
     function batch(){
       if(!valid()||sequence!==run)return;
       let outcome;
       try{
         const until=performance.now()+11;
         do{outcome=task.next()}while(!outcome.done&&performance.now()<until);
       }catch{outcome={done:true,value:{message:'Не удалось проверить правила. Обновите данные кабинета.'}}}
       if(!outcome.done){setTimeout(batch,0);return}
       working=false;propose.textContent='Подобрать смены';
       const {candidate,message,ok}=outcome.value;
       if(!candidate){
         info.textContent=message;info.className='load2-status '+(ok?'good':'caution');return;
       }
       const changes=base.flatMap((x,i)=>x===candidate[i]?[]:[i]);
       info.className='load2-status good';info.textContent='Предложено изменений — '+changes.length+'. График пока прежний.';
       const preview=elRow(result,'load2-preview');
       add(preview,'h3','Проверьте замены');
       for(const i of changes){
         const before=db.roster[base[i]],after=db.roster[candidate[i]],w=db.wishes[before];
         const row=elRow(preview,'load2-change');
         add(row,'b',fullDate(date(i))+' · '+(offDay(i)?'сутки':'ночь'));
         add(row,'span',n(before)+' → '+n(after));
         if(w.yes.includes(date(i))||w.yesWd.includes(weekday(i)))add(row,'small','Снимается желаемая смена','caution');
       }
       add(preview,'h3','Нагрузка после замены');
       for(const id of planDoctors()){
         const r=db.roster.indexOf(id),a=count(base,r),b=count(candidate,r);
         if(!changes.some(i=>base[i]===r||candidate[i]===r))continue;
         const row=elRow(preview,'load2-change');
         tag(row,id);
         add(row,'span','Смены '+a.total+' → '+b.total+' · сутки '+a.full+' → '+b.full);
       }
       add(preview,'p','Меняется только личный черновик. Сервер проверит его при сохранении. Врачи ничего не получат.','soft');
       const apply=btn(preview,'Применить к черновику',()=>{
         if(!valid()||sequence!==run||!apply.isConnected)return;
         if(!validMonth(edit,p0().vector)||!edit.every((x,i)=>x===base[i])||!reviewed(candidate,base,original,goals)){
           update('Условия изменились. Подберите смены заново.');return;
         }
         run++;expanded=false;
         applyEdit(candidate.slice());
       },'');
       btn(preview,'Оставить как есть',()=>{if(valid()){update('График не изменён.');propose.focus()}});
       preview.tabIndex=-1;preview.focus({preventScroll:true});preview.scrollIntoView({block:'nearest'});
     }
     setTimeout(batch,0);
   }
   update();
 }
 return {render};
})();
function renderTargets2(el){targets2.render(el)}
