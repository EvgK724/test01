'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const page='https://example.invalid/test01/dezhurstva/';
const root=path.join(__dirname,'..');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));
const iconSource=size=>manifest.icons.find(icon=>icon.sizes===size+'x'+size).src;
const revision=require('node:crypto').createHash('sha256')
  .update(fs.readFileSync(path.join(root,'icon-512.png'))).digest('hex').slice(0,8);

test('Home Screen, app manifest and notifications use the same artwork revision',()=>{
  const touch='icon-180.png?v='+revision;
  for(const size of [180,192,512]){
    const file='icon-'+size+'.png';
    const png=fs.readFileSync(path.join(root,file));
    assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16),size);
    assert.equal(png.readUInt32BE(20),size);
    assert.equal(png[25],2,'opaque RGB PNG');
    if(size!==180)assert.equal(iconSource(size),file+'?v='+revision);
  }
  for(const file of ['tools/template.html','index.html']){
    const html=fs.readFileSync(path.join(root,file),'utf8');
    assert(html.includes('<link rel="apple-touch-icon" sizes="180x180" href="'+touch+'">'));
  }
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.start_url,'./');
  assert.equal(manifest.scope,'./');
});

function runtime(){
  const calls=[],handlers={},windows=[],notifications=[];
  const client=(url,focused=false)=>({url,type:'window',focused,postMessage:m=>calls.push(['message',url,m.type,m.notice?.kind]),focus:async()=>{calls.push(['focus',url])}});
  const self={location:page+'sw.js',addEventListener:(k,f)=>handlers[k]=f,
    registration:{showNotification:async(t,o)=>{notifications.push([t,o])}},
    clients:{matchAll:async()=>windows,openWindow:async url=>{calls.push(['open',url]);return client(url)}}};
  const source=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
  const context=vm.createContext({self,URL});
  vm.runInContext(source,context);
  async function dispatch(name,event){
    let wait;
    handlers[name]({...event,waitUntil:p=>{wait=p}});
    await wait;
  }
  const push=data=>dispatch('push',{data:{json:()=>data}});
  const click=data=>dispatch('notificationclick',{notification:{data,close:()=>calls.push(['close'])}});
  return {context,client,calls,windows,notifications,push,click,dispatch};
}
const packet=(kind='review')=>({v:1,kind,month:'2027-01',version:kind==='wish'?0:2,
  digest:kind==='wish'?'':'a'.repeat(24),at:1797400000000,until:1797403600000});
test('Five announcements show only month and action, with one tag per topic',async()=>{
  const r=runtime();
  for(const kind of ['review','again','ready','final','wish']){
    await r.push({...packet(kind),body:'sensitive',url:'https://outside.invalid/',doctor:'someone',shifts:[3,4]});
    const [title,o]=r.notifications.at(-1);
    assert.equal(title,'Январь 2027');
    assert.equal(o.data.kind,kind);
    assert(!/sensitive|outside|someone|shifts|https?:/.test(o.body+JSON.stringify(o.data)));
    assert.deepEqual(JSON.parse(JSON.stringify(o.data)),packet(kind));
    assert.equal(o.icon,page+iconSource(192));
  }
  assert.equal(new Set(r.notifications.map(x=>x[1].tag)).size,2);
  assert.match(r.notifications[1][1].body,/Напоминаем/);
  assert.match(r.notifications[2][1].body,/Все врачи/);
});
test('Only an existing window of the installed schedule can be focused or messaged',async()=>{
  const r=runtime();
  r.windows.push(...[page+'private.html',page+'other/',page+'../',page.replace('example','another'),page.replace(/\/$/,'-copy/')].map(u=>r.client(u,true)));
  const target=page+'index.html?start=1';
  r.windows.push(r.client(target));
  const data={...packet('ready'),url:'https://outside.invalid'};
  await r.push(data);await r.click(data);
  assert.deepEqual(r.calls,[['message',target,'pso-notice','ready'],['close'],['focus',target],['message',target,'pso-open','ready']]);
});
test('Cold start uses canonical scope, never a URL supplied by a notification',async()=>{
  const r=runtime();
  for(const k of ['review','again','final','ready','wish'])await r.click({...packet(k),url:'https://example.invalid/elsewhere/'});
  assert.deepEqual(r.calls.filter(x=>x[0]==='open').map(x=>x[1]),Array(5).fill(page));
  assert.equal(r.calls.filter(x=>x[2]==='pso-open').length,5);
});
test('Bad payloads cannot navigate or supply display text',async()=>{
  const r=runtime();
  for(const data of [null,{},'bogus',...[
    {kind:'constructor'},{kind:'toString'},{kind:'__proto__'},{version:-1},{month:'2027-13'},{month:'2027-02/../'},
    {digest:'invalid'},{kind:'wish'},{at:NaN},{until:Infinity},{v:2}
  ].map(x=>({...packet(),...x}))]){
    await r.push(data);
    assert.equal(r.notifications.at(-1)[1].data,null);
    await r.click(data);
  }
  assert(!r.calls.some(c=>c[0]==='message'));
  assert(r.calls.every(c=>c[0]==='close'||c[1]===page));
});
