'use strict';
const root=self.registration.scope;
// All project sites on a single github.io host share Cache Storage.
const namePrefix='tianque-offline:'+encodeURIComponent(root)+':',current=namePrefix+'b50a0a8b0944f717';
const known=['./','app.webmanifest','crest-180.png','crest-192.png','crest-512.png'].map(p=>new URL(p,root).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{
  // Never cache an authentication page or a response redirected to an identity provider.
  const entries=await Promise.all(known.map(async url=>{
    const response=await fetch(url,{cache:'reload',credentials:'same-origin',redirect:'error'});
    if(!response.ok)throw Error('Could not load game');
    if(url===root){
      const text=await response.clone().text();
      if(!text.includes('<meta name="skyreach-pack" content="offline">')||!text.includes('id="play"')||!text.includes('id="field"'))throw Error('Missing game data');
    }else if(url.endsWith('webmanifest'))await response.clone().json();
    else if(!response.headers.get('content-type')?.startsWith('image/png'))throw Error('Missing icon');
    return [url,response];
  }));
  const cache=await caches.open(current);
  await Promise.all(entries.map(([url,res])=>cache.put(url,res)));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(namePrefix)&&key!==current)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  let key=url.href;
  if(e.request.mode==='navigate'&&[root,root+'index.html'].includes(url.origin+url.pathname))key=root;
  if(key===root+'index.html')key=root;
  if(!known.includes(key))return;
  e.respondWith((async()=> (await (await caches.open(current)).match(key,{ignoreVary:true}))||fetch(e.request))());
});
