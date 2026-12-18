// Network first. Cache only the public schedule and the app's own static shell.
// Never store requests for votes, notes, private links, printed sheets, or other apps.
const SHELL = 'dezhurstva-v20';
const here = new URL('./',self.location);
const page = here.href;
const iconRevision = '?v=f6a070bf';
const icons = ['icon-180.png','icon-192.png','icon-512.png'];
const assets = new Set([...icons,'manifest.webmanifest','vendor/jszip.min.js','vendor/pdf-lib.min.js'].map(p=>new URL(p,here).href));
const validPage = async response =>
  response.ok && !response.redirected && response.headers.get('content-type')?.includes('text/html') &&
  (await response.clone().text()).includes('<script id="data" type="application/json">');

self.addEventListener('install',event=>event.waitUntil((async()=>{
  const current = await caches.open(SHELL);
  const response = await fetch(page,{cache:'no-store',credentials:'omit'});
  if(!await validPage(response))throw Error('Application page unavailable');
  await current.put(page,response);
  await Promise.allSettled([...assets].map(url=>current.add(new Request(url,{cache:'reload',credentials:'omit'}))));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all(['dezhurstva-v2','dezhurstva-v3','dezhurstva-v4','dezhurstva-v5','dezhurstva-v6','dezhurstva-v7','dezhurstva-v8','dezhurstva-v9','dezhurstva-v10','dezhurstva-v11','dezhurstva-v12','dezhurstva-v13','dezhurstva-v14','dezhurstva-v15','dezhurstva-v16','dezhurstva-v17'].map(name=>caches.delete(name)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req = event.request;
  if(req.method!=='GET')return;
  const u=new URL(req.url);
  if(u.origin!==here.origin || !u.pathname.startsWith(here.pathname))return;
  const path=u.pathname.slice(here.pathname.length);
  const isPage=path===''||path==='index.html';
  // Only the current icon revision aliases a static URL. Never store a query string.
  if(u.search===iconRevision && icons.includes(path))u.search='';
  if(!isPage && !assets.has(u.href))return;
  const key=isPage?page:u.href;
  event.respondWith((async()=>{
    try {
      const response=await fetch(req);
      if (response.ok && !response.redirected && (!isPage||await validPage(response))) {
        try{await (await caches.open(SHELL)).put(key,response.clone());}catch{/* Storage is optional. */}
      }
      return response;
    } catch (error) {
      const stored=await caches.match(key,{cacheName:SHELL});
      if(stored&&isPage){
        const headers=new Headers(stored.headers);
        headers.set('X-PSO-Offline','1');
        headers.delete('Content-Encoding');
        headers.delete('Content-Length');
        return new Response(stored.body,{status:stored.status,headers});
      }
      if(stored)return stored;
      throw error;
    }
  })());
});

// Push is just a cue. Schedule content and permission to approve are always
// checked inside the app. Reject arbitrary notification text, routes and URLs.
const notices = {
  review:'Откройте предварительный график и ответьте, согласны ли вы.',
  again:'Напоминаем о согласовании. Проверьте график и дайте ответ.',
  ready:'Все врачи согласились. Можно утвердить график в Кабинете ЕЮ.',
  final:'Рабочий график утверждён. Посмотрите свои дежурства.',
  wish:'Подайте пожелания на дежурства до 15-го включительно.'
};
const months = 'Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь'.split(' ');
function noticeData(input){
  if(input?.v!==1 || !Object.prototype.hasOwnProperty.call(notices,input.kind))return null;
  const {kind,month,version,digest,at,until}=input;
  if(typeof kind!=='string'||typeof month!=='string'||!/^20\d\d-(?:0[1-9]|1[0-2])$/.test(month)||
    !Number.isSafeInteger(version)||typeof digest!=='string'||
    (kind==='wish'?version!==0||digest!=='':version<1||!/^[0-9a-f]{24}$/.test(digest))||
    !Number.isSafeInteger(at)||!Number.isSafeInteger(until)||at>=until||until-at>86400000)return null;
  return {v:1,kind,month,version,digest,at,until};
}
function ourWindow(client){
  if(!client||client.type!=='window')return false;
  try{
    const u=new URL(client.url);
    return u.origin===here.origin && (u.pathname===here.pathname||u.pathname===here.pathname+'index.html');
  }catch{return false}
}
async function appWindows(){
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  return clients.filter(ourWindow);
}
self.addEventListener('push',event=>event.waitUntil((async()=>{
  let n;
  try{n=noticeData(event.data.json())}catch{}
  // Web Push subscriptions are user-visible only. Even a bad payload gets a
  // neutral notification, never an untrusted string or an actionable routing hint.
  const title=n?months[+n.month.slice(5)-1]+' '+n.month.slice(0,4):'Дежурства ПСО';
  const topic=n?(n.kind==='wish'?'wish':'schedule')+'-'+n.month:'update';
  const shown=self.registration.showNotification(title,{
    body:n?notices[n.kind]:'Откройте приложение, чтобы проверить обновления.',
    lang:'ru',icon:new URL('icon-192.png'+iconRevision,here).href,tag:'dezhurstva-'+topic,data:n
  });
  await shown;
  if(n)for(const w of await appWindows())w.postMessage({type:'pso-notice',notice:n});
})()));

// On iOS an installed app may be resumed before JavaScript listeners are ready.
// Keep one short-lived click in a dedicated store, outside the public page cache.
// It contains neither an identity, a subscription, nor schedule / session data.
function clickedNotice(action,entry){
  return new Promise(resolve=>{
    let open;
    try{open=indexedDB.open('dezhurstva-notice-v1',1)}catch{return resolve(null)}
    open.onupgradeneeded=()=>open.result.createObjectStore('notices');
    open.onerror=open.onblocked=()=>resolve(null);
    open.onsuccess=()=>{
      const db=open.result;
      try{
        const tx=db.transaction('notices','readwrite'),store=tx.objectStore('notices');
        let result=null;
        if(action==='save')store.put({time:Date.now(),notice:entry},'clicked');
        else if(action==='clear')store.delete('clicked');
        else{
          const request=store.get('clicked');
          request.onsuccess=()=>{
            const item=request.result,n=noticeData(item?.notice);
            if(!n || Date.now()-item.time>600000 ||
              (action==='ack' && n.at===entry.at && n.month===entry.month && n.kind===entry.kind)){
              if(item)store.delete('clicked');
            }else if(action==='get')result=n;
          };
        }
        tx.oncomplete=()=>{db.close();resolve(result)};
        tx.onerror=tx.onabort=()=>{db.close();resolve(null)};
      }catch{db.close();resolve(null)}
    };
  });
}
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const n=noticeData(event.notification.data);
  event.waitUntil((async()=>{
    const saving=n?clickedNotice('save',n):Promise.resolve();
    const windows=await appWindows();
    let target=windows.find(c=>c.focused)||windows.find(c=>c.visibilityState==='visible')||windows[0];
    // Reuse the installed app's exact start URL. No Google pages, fragments,
    // external links, profile selectors or injected notification destinations.
    if(target){
      try{await target.focus()}catch{}
    }else target=await self.clients.openWindow(page);
    await saving;
    if(n&&ourWindow(target))target.postMessage({type:'pso-open',notice:n});
  })());
});
self.addEventListener('message',event=>{
  if(!ourWindow(event.source))return;
  const {type,notice}=event.data||{};
  if(type==='pso-collect')event.waitUntil(clickedNotice('get').then(n=>{
    if(n)event.source.postMessage({type:'pso-open',notice:n});
  }));
  if(type==='pso-read'&&noticeData(notice))event.waitUntil(clickedNotice('ack',notice));
  if(type==='pso-clear')event.waitUntil(clickedNotice('clear'));
});
