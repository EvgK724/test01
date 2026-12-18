// The personal view is a projection of the existing schedule. It does not own
// identity, credentials or votes. Only published working shifts enter timers or ICS.
const personal2 = (() => {
  const candidates = (id, mk) => myKeys(id, mk).map(k => DAY[k]).filter(isWorking);
  const localLabel = date => wall(date).getUTCDate() + NB + GEN[wall(date).getUTCMonth()];
  const signedDay = (day, today) => {
    const delta = Math.round((Date.parse(ymd(day)) - Date.parse(ymd(today))) / 86400000);
    return ({'-1':'Вчера',0:'Сегодня',1:'Завтра'})[delta] || localLabel(day);
  };
  function interval(ms) {
    // Don't report zero before the actual boundary.
    const all=Math.max(1,Math.ceil(ms/60000)), d=Math.floor(all/1440);
    if(all===1440)return '24'+NB+'ч';
    const h=Math.floor(all/60)%24, m=all%60;
    return [d && d+NB+plural(d,'день','дня','дней'),h && h+NB+'ч',m && m+NB+'мин'].filter(Boolean).join(' ');
  }
  function timerLabel(day,now) {
    return interval((now>=day.start ? day.end : day.start)-now);
  }
  const jumpCalendar = '<button type="button" class="p2-link" data-act="p2-reminders" aria-controls="p2-reminders">'+symbol('calendar')+'Календарь и напоминания'+symbol('right')+'</button>';
  function heroMarkup(id,now) {
    const day=nextDuty(id,now);
    if (!day) {
      const last=WORK.at(-1);
      const note=last?'В календаре есть график по '+monthTitle(last).toLowerCase()+' включительно.':'График ещё не утверждён.';
      return `<section class="card hero p2-hero"><h3 class="eyebrow">Ближайшее дежурство</h3>
        <p class="date">Нет новых смен</p><p class="lead">${esc(note)}</p>${jumpCalendar}</section>`;
    }
    const live=now>=day.start, full=day.mins===1440;
    const percent=Math.max(0,Math.min(100,Math.floor((now-day.start)/(day.end-day.start)*100)));
    const tint=live?' p2-live':'';
    const endName=signedDay(day.end,now);
    const startName=signedDay(day.start,now);
    const label='Открыть дежурство в графике, '+dateText(day)+', с '+hhmm(day.start)+' до '+hhmm(day.end)+' '+localLabel(day.end);
    return `<section class="card hero p2-hero${tint}" data-p2-shift="${day.key}" data-p2-date="${ymd(now)}">
      <div class="hero-head"><h3 class="eyebrow">${live?'Вы на дежурстве':'Ближайшее дежурство'}</h3>
        <span class="shift-type">${symbol(full?'clock':'moon')}${full?'Сутки':'Ночь'}</span>
      </div>
      <button type="button" class="next-shift" data-act="jump" data-k="${day.key}" aria-label="${esc(label)}">
        <span class="date">${day.d}${NB}${GEN[day.m-1]} <small>${WD[day.wd]}</small></span>${symbol('right')}
      </button>
      <div class="hero-times p2-hours">
        <span><b>${hhmm(day.start)}</b><small>${startName}</small></span>
        <span class="p2-length">${dur(day.mins)}</span>
        <span><b>${hhmm(day.end)}</b><small>${endName}</small></span>
      </div>
      ${live?`<span class="elapsed" role="progressbar" aria-label="Прошло смены" aria-valuenow="${percent}"><i style="width:${percent}%"></i></span>`:''}
      <div class="shift-meta"><span>${live?'До конца смены':'До начала'}</span>
        <strong class="when" role="timer" aria-label="${live?'До конца смены':'До начала смены'}">${timerLabel(day,now)}</strong>
      </div>
      ${jumpCalendar}
    </section>`;
  }
  // Update only this card, even while the user is composing an objection.
  // Never rely on decrementing a counter while a phone is asleep.
  let timer=0;
  function scheduleTick(now) {
    clearTimeout(timer);
    timer=setTimeout(tick,60000-(Number(now)%60000)+80);
  }
  function tick() {
    if (document.hidden || state.tab!=='me' || !state.me || state.picking || inOffice()) return;
    const card=view.querySelector('.p2-hero');
    if (!card) return;
    const now=siteNow(), day=nextDuty(state.me,now), live=day && now>=day.start;
    if (card.dataset.p2Shift!==day?.key || (day && card.dataset.p2Date!==ymd(now)) || (!!live)!==card.classList.contains('p2-live')) {
      const focus=card.contains(document.activeElement)?document.activeElement.dataset.act:null;
      card.outerHTML=heroMarkup(state.me,now);
      if(focus) {
        const updated=view.querySelector('.p2-hero');
        const target=updated?.querySelector(focus==='jump'?'.next-shift':'.p2-link') || updated?.querySelector('.p2-link');
        target?.focus({preventScroll:true});
      }
    } else if (day) {
      const value=card.querySelector('[role="timer"]');
      const text=timerLabel(day,now);
      if(value.textContent!==text)value.textContent=text;
      if(live) {
        const progress=card.querySelector('.elapsed'), p=Math.floor((now-day.start)/(day.end-day.start)*100);
        progress.setAttribute('aria-valuenow',String(p));
        progress.firstElementChild.style.width=p+'%';
      }
    }
    if(day)scheduleTick(now);
  }
  document.addEventListener('visibilitychange',tick);

  function miniCalendar(mk,now,rows) {
    const first=DAY[mk+'-01'], today=ymd(now);
    if (!first) return '';
    const mine=new Set(rows.map(day=>day.key)), cells=[];
    for (let d=1;d<=daysIn(mk);d++) {
      const day=DAY[mk+'-'+pad(d)];
      const current=today===day.key?' aria-current="date"':'';
      const offset=d===1?' style="grid-column:'+((first.wd+6)%7+1)+'"':'';
      if(!mine.has(day.key)){
        cells.push(`<span${current||' aria-hidden="true"'}${offset}>${d}</span>`);
      } else {
        const full=day.mins===1440;
        const label=dateText(day)+', '+(full?'сутки':'ночь')+', с '+hhmm(day.start)+' до '+hhmm(day.end)+' '+localLabel(day.end)+'. Открыть в графике';
        cells.push(`<button type="button" class="${full?'p2-all-day':'p2-night'}" data-act="jump" data-k="${day.key}" aria-label="${esc(label)}"${current}${offset}><b>${d}</b>${symbol(full?'clock':'moon')}</button>`);
      }
    }
    return `<div class="p2-mini" role="group" aria-label="Мои дежурства, ${esc(monthTitle(mk))}">
      ${WD_MON.map(w=>'<small aria-hidden="true">'+w+'</small>').join('')}${cells.join('')}
    </div><div class="p2-key"><span>${symbol('moon')}Ночь</span><span>${symbol('clock')}Сутки</span></div>`;
  }

  function myMonth(id,now,mk) {
    if(!workMonth(mk)) {
      const pending=D.months[mk]?.status==='preliminary';
      return `<section class="card shifts p2-month">${monthBar()}
        <p class="lead">${pending?'Смены появятся в личном календаре после утверждения графика.':'Рабочий график ещё не опубликован.'}</p>
        ${pending?`<button type="button" class="btn" data-act="ackview" data-mk="${esc(mk)}">Открыть предварительный график</button>`:''}
      </section>`;
    }
    const rows=candidates(id,mk), marks=D.months[mk].marks?.filter(x=>x.who===id)||[];
    const n=rows.length, total=rows.reduce((s,d)=>s+d.mins,0), full=rows.filter(d=>d.mins===1440).length;
    const next=nextDuty(id,now);
    const metrics=n?`<div class="summary-grid">
      <div><strong>${n}</strong><small>${plural(n,'дежурство','дежурства','дежурств')}</small></div>
      <div><strong>${full}</strong><small>суточных</small></div>
      <div><strong>${dur(total)}</strong><small>всего</small></div>
    </div>`:'<p class="lead">В этом месяце у вас нет дежурств.</p>';
    const list=rows.map(d=>{
      const current=next?.key===d.key, past=d.end<=now, live=current && now>=d.start;
      const name=past?'Прошло':live?'На смене':current?'Ближайшее':'';
      return `<li class="shift-row ${d.mins===1440?'full':''} ${past?'ended':''} ${current?'up-next':''}">
        <button type="button" data-act="jump" data-k="${d.key}" aria-label="${esc([dateText(d),name,'с '+hhmm(d.start)+' до '+hhmm(d.end)+' '+localLabel(d.end),dur(d.mins)].filter(Boolean).join(', '))}">
          <span class="date-block"><b>${d.d}</b><small>${WD[d.wd]}</small></span>
          <span class="slot"><b>${hhmm(d.start)} – ${hhmm(d.end)}</b><small>${kind(d)} · ${dur(d.mins)}</small></span>
          <span class="shift-end">${past?symbol('check'):current?'<b>'+name+'</b>':symbol('right')}</span>
        </button>
      </li>`;
    }).join('')+marks.map(x=>`<li class="mark"><b>${esc(x.label)}</b> ${esc(rangeText(x.from,x.to))}</li>`).join('');
    return `<section class="card shifts p2-month">${monthBar()}
      ${n?miniCalendar(mk,now,rows):''}${metrics}
      ${list?`<ul class="shift-list" aria-label="Ваши смены">${list}</ul>`:''}
    </section>`;
  }

  function reminders(id,mk) {
    const exportable=workMonth(mk)&&candidates(id,mk).length>0;
    return `<section class="card reminders p2-calendar" id="p2-reminders" aria-labelledby="p2-title">
      <h3 id="p2-title" tabindex="-1">${symbol('calendar')}Календарь и напоминания</h3>
      <p class="lead small">Подпишитесь один раз. В календаре обновятся утверждённые смены. Напоминания запланированы на 19:00 накануне и за час до начала по времени отделения (UTC+5).</p>
      <a class="btn primary" href="${esc(webcal(id))}" data-act="p2-webcal">Добавить в Календарь</a>
      <div class="row2"><a class="btn" href="${esc(google(id))}" target="_blank" rel="noopener noreferrer" data-act="p2-webcal">Google Календарь</a>
        <button type="button" class="btn" data-act="copy">Скопировать ссылку</button>
      </div>
      ${exportable?`<div class="p2-static">
        <h4>Без подписки · ${esc(monthTitle(mk))}</h4>
        <p class="lead small">Разовая копия без обновлений. Если уже подписаны или добавляли эти смены, повторный импорт может создать дубликаты.</p>
        <button type="button" class="btn" data-act="p2-file" data-mk="${esc(mk)}">Сохранить смены в .ics</button>
      </div>`:''}
    </section>`;
  }
  // Stable UIDs match cal/<id>.ics generated by tools/build.py. No notes,
  // phone numbers, agenda links or app credentials are exported.
  function fold(line) {
    const utf8=new TextEncoder();
    let part='',n=0;
    for(const c of line) {
      const len=utf8.encode(c).length;
      if(n+len>75){part+='\r\n ';n=1;}
      part+=c;n+=len;
    }
    return part;
  }
  function snapshot(id,mk) {
    if (!IDS.includes(id)||!/^[a-zA-Z0-9_-]+$/.test(id)||!workMonth(mk))return null;
    const days=candidates(id,mk);
    if(!days.length)return null;
    const stamp=d=>d.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
    const published=new Date(D.updated);
    const created=stamp(Number.isFinite(+published)?published:siteNow());
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//PSO//Duty//RU','CALSCALE:GREGORIAN','METHOD:PUBLISH',
      'X-WR-CALNAME:Дежурства ПСО','X-WR-TIMEZONE:Asia/Yekaterinburg'];
    for(const d of days) {
      const eve=localDate(d.y,d.m,d.d-1,19), before=Math.round((d.start-eve)/60000);
      const alarm='-PT'+Math.floor(before/60)+'H'+(before%60?before%60+'M':'');
      lines.push('BEGIN:VEVENT','UID:'+d.key+'-'+id+'@dezhurstva.evgk724.github.io',
        'DTSTAMP:'+created,'DTSTART:'+stamp(d.start),'DTEND:'+stamp(d.end),
        'SUMMARY:Дежурство ПСО','TRANSP:OPAQUE',
        'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Завтра дежурство ПСО в '+hhmm(d.start),
        'TRIGGER:'+alarm,'END:VALARM','BEGIN:VALARM','ACTION:DISPLAY',
        'DESCRIPTION:Через час дежурство ПСО в '+hhmm(d.start),'TRIGGER:-PT1H','END:VALARM','END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return new File([lines.map(fold).join('\r\n')+'\r\n'],'Дежурства ПСО '+mk+'.ics',{type:'text/calendar'});
  }
  const attempted=new Set();
  function allow(id,mk,subscription) {
    if(!attempted.has(id+'|all') && !attempted.has(id+'|'+mk) &&
       (!subscription || ![...attempted].some(item=>item.startsWith(id+'|')))) return true;
    return window.confirm('Вы уже открывали календарь. Если смены добавлены, повторное добавление может создать дубликаты. Продолжить?');
  }
  async function saveCalendar(id,mk) {
    try {
      const file=snapshot(id,mk);
      if(!file || !allow(id,mk,false))return;
      let share=false;
      try{share=!!navigator.share && navigator.canShare?.({files:[file]});}catch{}
      if(share) {
        try {
          await navigator.share({files:[file]});
          attempted.add(id+'|'+mk);
          return;
        }catch(e){if(e?.name==='AbortError')return;}
      }
      const a=document.createElement('a'), url=URL.createObjectURL(file);
      try {
        a.href=url;a.download=file.name;document.body.appendChild(a);a.click();
        attempted.add(id+'|'+mk);
        toast('Откройте файл .ics в приложении календаря.');
      }finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    }catch{toast('Не удалось сохранить смены. Повторите попытку.');}
  }
  function handle(b,e) {
    const action=b.dataset.act;
    if(action==='p2-reminders'){
      const block=view.querySelector('#p2-reminders');
      block?.querySelector('h3')?.focus({preventScroll:true});
      block?.scrollIntoView({block:'start',behavior:scrollMode()});
      return true;
    }
    if(action==='p2-webcal') {
      if(!state.me || !allow(state.me,state.month,true))e.preventDefault();
      else attempted.add(state.me+'|all');
      return true;
    }
    if(action!=='p2-file')return false;
    if(b.dataset.mk===state.month && state.tab==='me' && !state.picking)void saveCalendar(state.me,state.month);
    return true;
  }
  function render(id,now,mk) {
    scheduleTick(now);
    return {hero:heroMarkup(id,now),month:myMonth(id,now,mk),calendar:reminders(id,mk)};
  }
  return {render,handle};
})();
