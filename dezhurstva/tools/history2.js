// Read-only archive. Only published working assignments can reach reports.
// No new persistent state, personal contact data, requests or draft schedules.
const history2 = (() => {
  const clean = value => String(value).toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
  const valid = () => WORK.filter(k => /^\d{4}-(0[1-9]|1[0-2])$/.test(k) && workMonth(k));
  const periods = annual => annual ? [...new Set(valid().map(k => k.slice(0,4)))] : valid();
  const title = p => p.length === 4 ? p + ' год' : monthTitle(p);
  const numberOf = n => n+' '+plural(n,'смена','смены','смен');
  const minuteText = mins => Math.floor(mins/60)+' ч'+(mins%60 ? ' '+(mins%60)+' мин' : '');
  const range = p => valid().filter(k => k === p || (p.length === 4 && k.startsWith(p+'-')));
  const blank = () => ({n:0,mins:0,full:0,off:0});
  function add(row, day) {
    row.n++;
    row.mins += day.mins;
    if (day.mins === 1440) row.full++;
    if (day.off) row.off++;
  }
  function summarize(period, words='', selected=null) {
    const keys = range(period);
    const all = new Map(), months = keys.map(k=>({key:k,...blank()}));
    const total = blank(), shifts = [];
    function ensure(id) {
      if (!all.has(id) && IDS.includes(id)) {
        const name = nameOf(id);
        if ((selected == null || selected === id) &&
            clean(words).split(/\s+/).every(w => clean(name).includes(w))) {
          all.set(id,{id,name,shifts:[],...blank()});
        }
      }
      return all.get(id);
    }
    for (const month of months) {
      const k = month.key;
      for (const id of D.months[k].order) ensure(id);
      for (let n=1;n<=daysIn(k);n++) {
        const day = DAY[k+'-'+pad(n)];
        if (!day || day.mk!==k) continue;
        for (const id of new Set(day.who)) {
          const row = ensure(id);
          if (!row) continue;
          const shift = {key:day.key, mk:k, date:dateText(day), name:row.name, mins:day.mins,
            start:hhmm(day.start),end:hhmm(day.end),next:ymd(day.end)!==day.key,off:day.off};
          row.shifts.push(shift);
          shifts.push(shift);
          add(row,day);
          add(month,day);
          add(total,day);
        }
      }
    }
    const rows=[...all.values()];
    return {period,keys,annual:period.length===4,months,total,shifts,rows,
      filtered:!!clean(words)||selected!=null,
      scope:selected!=null?'Мои смены':clean(words)?'Поиск по врачам':'Всё отделение'};
  }
  // Accept 2026, 12.2026, 2026-12, and localized month names. A typed date
  // is a jump suggestion only, never an implicit change of report scope.
  function find(text) {
    const parts=clean(text).split(/\s+/).filter(Boolean);
    let year='', month='';
    const name=[];
    for (const part of parts) {
      const ymd=/^(\d{4})[./-](0?[1-9]|1[0-2])$/.exec(part);
      const mdy=/^(0?[1-9]|1[0-2])[./-](\d{4})$/.exec(part);
      if (ymd || mdy) {
        year=ymd?ymd[1]:mdy[2];month=pad(+(ymd?ymd[2]:mdy[1]));
      } else if (/^\d{4}$/.test(part)) year=part;
      else {
        const word=part.replace(/\.$/,'');
        const index=word.length>=3 ? MON.findIndex((m,i)=>[m,GEN[i]].some(v=>clean(v).startsWith(word))) : -1;
        if(index<0) name.push(part);
        else month=pad(index+1);
      }
    }
    if (!year&&!month) return null;
    const matches=periods(!month).filter(p=>(!year||p.startsWith(year))&&(!month||p.endsWith('-'+month))).reverse();
    return {matches,name:name.join(' ')};
  }
  function coverage(r) {
    if (!r.annual) return 'По рабочему графику';
    return r.keys.length === 12 ? 'Все 12 месяцев' : 'Неполный год · '+r.keys.length+' из 12 месяцев';
  }
  function subtitle(r) {
    return r.annual && r.keys.length<12 ? r.keys.map(k=>MON[+k.slice(5)-1].toLowerCase()).join(', ') : '';
  }
  function entry(month='') {
    const p=valid().includes(month)?month:'';
    return `<button type="button" class="entry h2-entry" data-history2-open="${esc(p)}" aria-haspopup="dialog">
      <span class="entry-icon"><svg aria-hidden="true" class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4v15q0 2 2 2h16M8 16v-4m5 4V5m5 11V9"/></svg></span>
      <span class="entry-label"><b>Архив и нагрузка</b><small>За месяц и год · PDF и Excel</small></span>${symbol('right')}</button>`;
  }
  function metrics(r) {
    const t=r.total;
    return `<div class="h2-overview">
      <div class="h2-eyebrow"><strong>${r.scope}</strong><span>${esc(coverage(r))}</span></div>
      ${subtitle(r)?`<p class="h2-range">${esc(subtitle(r))}</p>`:''}
      <p class="h2-hours">${minuteText(t.mins)}</p>
      <dl class="h2-facts"><div><dt>Смен</dt><dd>${t.n}</dd></div><div><dt>Суточных</dt><dd>${t.full}</dd></div><div><dt>В выходные</dt><dd>${t.off}</dd></div></dl>
    </div>`;
  }
  function breakdown(r) {
    if (!r.annual) return '';
    const max=Math.max(1,...r.months.map(m=>m.mins));
    return `<details class="h2-grid"><summary>По месяцам</summary>${r.months.map(m=>
      `<button type="button" data-h2="period" data-value="${m.key}" class="h2-month">
        <span><b>${esc(MON[+m.key.slice(5)-1])}</b> <span>${numberOf(m.n)}</span></span>
        <span class="h2-track" aria-hidden="true"><i style="width:${(100*m.mins/max).toFixed(2)}%"></i></span>
        <span>${minuteText(m.mins)}</span>${symbol('right')}</button>`).join('')}</details>`;
  }
  function doctorList(r) {
    const max=Math.max(1,...r.rows.map(row=>row.mins));
    return `<div class="h2-list"><h3>По врачам</h3>${r.rows.map(row=>
      `<details><summary>
        <span class="h2-person"><b>${esc(row.name)}</b><span>${minuteText(row.mins)}</span></span>
        <span class="h2-track" aria-hidden="true"><i style="width:${(100*row.mins/max).toFixed(2)}%"></i></span>
        <span class="h2-count">${numberOf(row.n)} · ${row.full} ${plural(row.full,'суточная','суточные','суточных')} · ${row.off} в выходные</span>
        ${symbol('right')}</summary>
        ${row.shifts.length?`<ul>${row.shifts.map(s=>
          `<li><span>${esc(s.date)}</span><span>${s.start} – ${s.end}${s.next?' (+1)':''}</span></li>`).join('')}</ul>`:'<p>Смен нет.</p>'}
      </details>`).join('')}</div>`;
  }
  function reportText(r) {
    return title(r.period)+' · '+coverage(r)+(subtitle(r)?' ('+subtitle(r)+')':'')+(r.filtered?' · по выбранным врачам':'');
  }
  const note='Считаем по дате начала. Суточная смена длится 24 часа. Выходные включают нерабочие праздники.';
  const sumHeaders=['Смены','Часы','Суточные','В выходные'];
  const values=row=>[row.n,minuteText(row.mins),row.full,row.off];
  function asXML(v) {
    return esc(String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/_x([0-9a-f]{4})_/ig,'_x005F_x$1_'));
  }
  // Simple, formula-free OOXML. Durations use [h]:mm so a 300-hour month
  // cannot wrap at 24 h. Whole minutes remain available for arithmetic.
  async function excel(r) {
    const zip = new (await loadZip())();
    const prefix='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const mainNS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const relNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const type='application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const doc=(path,content)=>zip.file(path,prefix+content);
    const summary=(key,item)=>[key,item.n,item.mins/1440,item.full,item.off,item.mins];
    const totals=summary('Всего',r.total);
    const sheets=[
      {name:'Врачи',header:['Врач',...sumHeaders,'Минуты'],widths:[34,12,16,16,19,14],
       rows:r.rows.map(x=>summary(x.name,x)).concat([totals]),time:2},
      {name:'Месяцы',header:['Месяц',...sumHeaders,'Минуты'],widths:[34,12,16,16,19,14],
       rows:r.months.map(x=>summary(monthTitle(x.key),x)).concat([totals]),time:2},
      {name:'Смены',header:['Дата начала','Врач','Начало','Конец','Часы','Суточная','Выходной','Минуты'],
       widths:[18,34,13,16,14,16,16,14],time:4,
       rows:r.shifts.map(s=>[s.key,s.name,s.start,s.end+(s.next?' (+1)':''),s.mins/1440,s.mins===1440?1:0,s.off?1:0,s.mins])}
    ];
    doc('[Content_Types].xml',`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${type}styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${type}worksheet+xml"/>`).join('')}</Types>`);
    const rels=list=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([kind,path],i)=>`<Relationship Id="rId${i+1}" Type="${relNS}/${kind}" Target="${path}"/>`).join('')}</Relationships>`;
    doc('_rels/.rels',rels([['officeDocument','xl/workbook.xml']]));
    doc('xl/_rels/workbook.xml.rels',rels([...sheets.map((_,i)=>['worksheet','worksheets/sheet'+(i+1)+'.xml']),['styles','styles.xml']]));
    doc('xl/workbook.xml',`<workbook xmlns="${mainNS}" xmlns:r="${relNS}"><sheets>${sheets.map((s,i)=>`<sheet name="${s.name}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
    doc('xl/styles.xml',`<styleSheet xmlns="${mainNS}">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm"/></numFmts>
      <fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Arial"/></font><font><b/><color rgb="FF0A554F"/><sz val="11"/><name val="Arial"/></font></fonts>
      <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF153B46"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE1F4F0"/></patternFill></fill></fills>
      <borders count="1"><border/></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="6">${[[0,0,0],[1,2,0],[2,3,0],[0,0,164],[2,3,164],[2,0,0]].map(([f,b,n])=>`<xf xfId="0" numFmtId="${n}" fontId="${f}" fillId="${b}" borderId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`).join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
    const col=i=>String.fromCharCode(i+65);
    const cell=(label,v,style)=>typeof v==='number'?`<c r="${label}" s="${style}"><v>${v}</v></c>`:
      `<c r="${label}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${asXML(v)}</t></is></c>`;
    sheets.forEach((s,i)=>{
      const last=col(s.header.length-1);
      const body=[[reportText(r)],[note+' (+1) — следующий день.'],s.header,...s.rows];
      const data=body.map((row,j)=>{
        const sum=i<2 && j===body.length-1;
        const cells=row.map((v,k)=>cell(col(k)+(j+1),v,j===0?5:j===1?0:j===2?1:k===s.time?(sum?4:3):sum?2:0)).join('');
        return `<row r="${j+1}" ht="${j<2?42:j===2?29:24}" customHeight="1">${cells}</row>`;
      }).join('');
      doc('xl/worksheets/sheet'+(i+1)+'.xml',`<worksheet xmlns="${mainNS}">
        <sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
        <cols>${s.widths.map((w,j)=>`<col min="${j+1}" max="${j+1}" width="${w}" customWidth="1"/>`).join('')}</cols>
        <sheetData>${data}</sheetData><mergeCells count="2"><mergeCell ref="A1:${last}1"/><mergeCell ref="A2:${last}2"/></mergeCells>
        <pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/></worksheet>`);
    });
    return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
  }

  // Print with the existing local PDF library. Raster pages keep the system's
  // Cyrillic glyphs on iPhone without downloading a remote font or sending data.
  async function pdf(r) {
    const {PDFDocument}=await loadPdf();
    const out=await PDFDocument.create();
    out.setTitle('Нагрузка ПСО · '+title(r.period));
    const canvas=document.createElement('canvas');
    const ink='#192f3e', muted='#465968', mint='#0b645c', white='#ffffff';
    const width=595, height=842, scale=2.5;
    canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx) throw Error('canvas');
    ctx.scale(scale,scale);
    const rect=(x,y,w,h,fill)=>{ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);};
    const text=(s,x,y,sz=11,b=false,fill=ink,align='left',max=518)=>{
      ctx.fillStyle=fill;ctx.textAlign=align;ctx.textBaseline='middle';
      ctx.font=(b?'bold ':'')+sz+'px "Arial",sans-serif';
      ctx.fillText(String(s),x,y,max);
    };
    let cursor=0;
    function header() {
      rect(0,0,width,height,white);
      rect(34,34,4,43,mint);
      text('ДЕЖУРСТВА ПСО     /     НАГРУЗКА',49,40,11,true,mint);
      text(title(r.period),49,65,21,true);
      text(r.filtered?'По выбранным врачам':'Всё отделение',560,40,11,true,ink,'right');
      text(coverage(r),560,65,11,false,muted,'right',240);
      rect(34,92,527,54,'#e1f4ef');
      ['Смены','Часы','Суточные','В выходные'].forEach((s,i)=>{
        const x=[46,141,311,428][i];
        text(s,x,106,10,true,mint);
        text(values(r.total)[i],x,129,15,true,ink,'left',i===1?162:97);
      });
      cursor=163;
    }
    async function flush(){
      rect(34,766,527,1,'#bccdcd');
      text('По дате начала смены. Суточная смена длится 24 часа.',34,783,10,false,muted);
      text('Выходные включают нерабочие праздники. Предварительные графики исключены.',34,799,10,false,muted);
      text(String(out.getPageCount()+1),560,783,11,true,mint,'right');
      const png=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('image')),'image/png'));
      const image=await out.embedPng(await png.arrayBuffer());
      out.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
    }
    function line(fields,head,index) {
      rect(34,cursor,527,23,head?'#1a3a47':index%2?'#f0f5f6':white);
      fields.forEach((v,i)=>text(v,[45,273,392,464,552][i],cursor+11.5,head?10:11,
        head||i===0,head?white:ink,i?'right':'left',[166,55,111,68,82][i]));
      cursor+=23;
    }
    async function table(columns,rows) {
      if(cursor+69>754){await flush();header();}
      line(columns,true);
      for(let i=0;i<rows.length;i++){
        if(cursor+23>754){await flush();header();line(columns,true);}
        line(rows[i],false,i);
      }
      cursor+=17;
    }
    try {
      header();
      await table(['Врач',...sumHeaders],r.rows.map(row=>[row.name,...values(row)]));
      if(r.annual)await table(['Месяц',...sumHeaders],r.months.map(m=>[monthTitle(m.key),...values(m)]));
      else if(r.rows.length===1 && r.shifts.length)await table(['Дата','Начало','Окончание','Суточная','Выходной'],
        r.shifts.map(s=>[s.date,s.start,s.end+(s.next?' (+1 день)':''),s.mins===1440?'Да':'—',s.off?'Да':'—']));
      await flush();
      return await out.save();
    } finally {canvas.width=canvas.height=0;}
  }

  function show(button) {
    const options=valid();
    const fallback=mkOf(siteNow());
    let current=options.includes(button.dataset.history2Open) ? button.dataset.history2Open :
      options.includes(fallback)?fallback:options[options.length-1];
    let lastMonth=current, mine=false, report, revision=0;
    const dialog=document.createElement('dialog');
    dialog.className='info-dialog h2-panel';
    dialog.setAttribute('aria-labelledby','h2-title');
    dialog.innerHTML=`<header><h2 id="h2-title">Архив и нагрузка</h2>
      <button type="button" class="icon-btn" data-h2="close" aria-label="Закрыть архив" autofocus>×</button></header>
      <div class="h2-body">${!options.length?'<p>Рабочих графиков пока нет. Они появятся после утверждения.</p>':`
        <div class="h2-seg" role="group" aria-label="Период отчёта">
          <button type="button" data-h2="unit" data-value="month">Месяц</button>
          <button type="button" data-h2="unit" data-value="year">Год</button>
        </div>
        <div class="h2-selector">
          <button type="button" class="icon-btn" data-h2="prev" aria-label="Предыдущий период">${symbol('right')}</button>
          <div class="h2-period"><select aria-label="Выберите период"></select>${symbol('right')}</div>
          <button type="button" class="icon-btn" data-h2="next" aria-label="Следующий период">${symbol('right')}</button>
        </div>
        <div class="h2-query">
          <input type="search" autocorrect="off" autocomplete="off" spellcheck="false" maxlength="80"
            aria-label="Поиск по фамилии, месяцу или году" placeholder="Врач, месяц, год">
          ${IDS.includes(state.me)?'<button type="button" class="chip" data-h2="mine" aria-pressed="false">Мои</button>':''}
        </div>
        <div class="h2-note" role="status" aria-atomic="true"></div>
        <div class="h2-report"></div>
        <div class="h2-exports" role="group" aria-label="Сохранить отчёт">
          <button type="button" class="btn" data-h2="export" data-value="pdf">${symbol('print')} PDF</button>
          <button type="button" class="btn" data-h2="export" data-value="xlsx">Excel</button>
        </div>
        <p class="h2-save" role="status"></p>
        <p class="h2-caption">Только рабочие графики. ${note} (+1) — следующий день.</p>
      `}</div>`;
    document.body.append(dialog);
    dialog.addEventListener('close',()=>{
      revision++;dialog.remove();
      if(button.isConnected && !document.querySelector('dialog[open]'))button.focus({preventScroll:true});
    },{once:true});
    const get=s=>dialog.querySelector(s);
    get('[data-h2="close"]').onclick=()=>dialog.close();
    if (!current) {dialog.showModal();return;}
    const input=get('input'), list=get('select'), prev=get('[data-h2="prev"]'), next=get('[data-h2="next"]');
    const mineButton=get('[data-h2="mine"]'), data=get('.h2-report'), message=get('.h2-note');
    const exports=get('.h2-exports'), save=get('.h2-save');
    const downloads=new Map();
    function draw() {
      revision++;
      message.classList.remove('h2-sr');
      downloads.clear();
      save.textContent='';
      for(const b of exports.children) {
        b.disabled=false;
        b.classList.remove('primary');
        b.innerHTML=b.dataset.value==='xlsx'?'Excel':symbol('print')+' PDF';
      }
      mineButton?.setAttribute('aria-pressed',String(mine));
      const jump=find(input.value);
      exports.hidden=true;
      report=null;
      if(jump){
        message.textContent=jump.matches.length?'Выберите период':'Такого периода нет в рабочих графиках.';
        data.innerHTML=`<div class="h2-options">${jump.matches.map(key=>
          `<button type="button" class="btn" data-h2="found" data-value="${key}">${esc(title(key))} ${symbol('right')}</button>`).join('')}
          <button type="button" class="link" data-h2="reset">Очистить поиск</button></div>`;
        return;
      }
      const r=summarize(current,input.value,mine?state.me:null);
      if(!r.rows.length) {
        message.textContent=mine?'В этом графике вас нет.':'За этот период совпадений нет.';
        data.innerHTML='<button type="button" class="link" data-h2="reset">Показать всех врачей</button>';
        return;
      }
      report=r;exports.hidden=false;
      message.textContent=title(current)+'. '+numberOf(r.total.n)+', '+minuteText(r.total.mins)+'. '+coverage(r);
      message.classList.add('h2-sr');
      data.innerHTML=metrics(r)+breakdown(r)+doctorList(r);
    }
    function choose(key) {
      const annual=key.length===4;
      const all=periods(annual);
      if(!all.includes(key))return;
      current=key;
      if(!annual)lastMonth=current;
      if(find(input.value))input.value=find(input.value).name;
      prev.disabled=key===all[0]; next.disabled=key===all[all.length-1];
      prev.setAttribute('aria-label',annual?'Предыдущий год':'Предыдущий месяц');
      next.setAttribute('aria-label',annual?'Следующий год':'Следующий месяц');
      list.innerHTML=all.map(p=>`<option value="${p}" ${p===key?'selected':''}>${esc(title(p))}</option>`).join('');
      for(const b of dialog.querySelectorAll('[data-h2="unit"]'))b.setAttribute('aria-pressed',String((b.dataset.value==='year')===annual));
      draw();
    }
    async function prepare(b,kind) {
      if (!report || !['xlsx','pdf'].includes(kind))return;
      if (downloads.has(kind)) {await shareFile(downloads.get(kind));return;}
      const r=report, seq=revision, label=kind==='pdf'?'PDF':'Excel';
      b.disabled=true;
      save.textContent='Готовим '+label+' на этом устройстве…';
      try {
        const bytes=await (kind==='pdf'?pdf(r):excel(r));
        if(seq!==revision||!dialog.open)return;
        const output=new File([bytes],'Нагрузка ПСО — '+title(r.period)+(r.filtered?' (выборка)':'')+'.'+kind,
          {type:kind==='pdf'?'application/pdf':XLSX_TYPE});
        downloads.set(kind,output);
        b.textContent='Сохранить '+label;
        b.classList.add('primary');
        save.textContent='Отчёт готов. Нажмите «Сохранить '+label+'».';
        b.focus({preventScroll:true});
      } catch {
        if(seq===revision)save.textContent='Не удалось создать отчёт. Проверьте подключение и повторите.';
      } finally {if(seq===revision)b.disabled=false;}
    }
    list.onchange=()=>choose(list.value);
    input.oninput=()=>{mine=false;draw();};
    dialog.addEventListener('click',e=>{
      const b=e.target.closest('button[data-h2]');
      if(!b||b.disabled)return;
      const {h2:action,value}=b.dataset;
      if(action==='export'){void prepare(b,value);return;}
      if(action==='mine') {input.value='';mine=!mine;draw();return;}
      if(action==='reset'){input.value='';mine=false;draw();input.focus();return;}
      if(action==='period'||action==='found') {
        choose(value);
        dialog.scrollTop=0;list.focus({preventScroll:true});return;
      }
      if(action==='unit'){
        const y=current.slice(0,4);
        choose(value==='year'?y:lastMonth.startsWith(y)?lastMonth:range(y).slice(-1)[0]);return;
      }
      if(action==='prev'||action==='next'){
        const keys=periods(current.length===4);
        choose(keys[keys.indexOf(current)+(action==='next'?1:-1)]);
        if(b.disabled)list.focus({preventScroll:true});
      }
    });
    choose(current);
    dialog.showModal();
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('button[data-history2-open]');
    if(button&&!button.disabled&&!document.querySelector('.h2-panel[open]'))show(button);
  });
  return {entry,show};
})();
