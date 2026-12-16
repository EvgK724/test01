// Network first. Cache only the public schedule and the app's own static shell.
// Never store requests for votes, notes, private links, printed sheets, or other apps.
const SHELL = 'dezhurstva-v9';
const here = new URL('./',self.location);
const page = here.href;
const icons = ['icon-180.png','icon-192.png','icon-512.png','manifest.webmanifest'];
const assets = new Set(icons.map(p=>new URL(p,here).href));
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
  await Promise.all(['dezhurstva-v2','dezhurstva-v3','dezhurstva-v4','dezhurstva-v5','dezhurstva-v6','dezhurstva-v7','dezhurstva-v8'].map(name=>caches.delete(name)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req = event.request;
  if(req.method!=='GET')return;
  const u=new URL(req.url);
  if(u.origin!==here.origin || !u.pathname.startsWith(here.pathname))return;
  const path=u.pathname.slice(here.pathname.length);
  const isPage=path===''||path==='index.html';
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
      if(stored)return stored;
      throw error;
    }
  })());
});
