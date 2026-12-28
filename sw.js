'use strict';
// A Pages game is one self-contained HTML file. Keep the last verified copy
// available while checking the origin, even on slow or intermittent networks.
const root=self.registration.scope;
const prefix='tianque-offline:'+encodeURIComponent(root)+':';
const store=prefix+'pages-v1';
const extras=['app.webmanifest','crest-180.png','crest-192.png','crest-512.png'];
const versionTag=/<meta name="skyreach-build" content="([a-f0-9]{16})">/;
const channel='tianque-update';
let pending;

async function getFile(path,query,signal,headers={}){
  const url=new URL(path,root);
  url.searchParams.set('build',query);
  const res=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers,signal});
  if(!res.ok&&res.status!==304)throw Error('Release unavailable');
  return res;
}
async function companion(path,build,signal){
  const res=await getFile(path,build,signal);
  if(res.status!==200)throw Error('Incomplete asset');
  if(path==='app.webmanifest'){
    const data=await res.clone().json();
    if(data.start_url!=='./'||!data.icons?.length)throw Error('Invalid manifest');
  }else if(!res.headers.get('Content-Type')?.startsWith('image/png')||!(await res.clone().blob()).size){
    throw Error('Invalid game icon');
  }
  return [root+path,res];
}
async function refresh(signal){
  const cache=await caches.open(store);
  const saved=await cache.match(root);
  const prior=saved?.headers.get('X-Tianque-Build');
  const tag=saved?.headers.get('ETag');
  // A conditional request normally returns 304. When validators aren't
  // available, ask just for the first KiB containing the release marker.
  const headers=tag?{'If-None-Match':tag}:prior?{Range:'bytes=0-1023'}:{};
  let res=await getFile('index.html',Date.now(),signal,headers);
  if(res.status===304&&prior)return {build:prior};
  let expected;
  if(res.status===206){
    expected=versionTag.exec(await res.text())?.[1];
    if(!expected)throw Error('Invalid release header');
    if(expected===prior)return {build:prior};
    res=await getFile('index.html',expected,signal);
  }
  if(res.status!==200||!res.headers.get('Content-Type')?.includes('text/html'))throw Error('Invalid game response');
  const html=await res.text();
  const build=versionTag.exec(html)?.[1];
  if(!build||(expected&&expected!==build)||!html.includes('<meta name="skyreach-pack" content="offline">')||
      !html.includes('id="play"')||!html.includes('id="field"')||!html.trimEnd().endsWith('</html>')){
    throw Error('Incomplete game');
  }
  if(build===prior)return {build};
  const assets=await Promise.all(extras.map(path=>companion(path,build,signal)));
  await Promise.all(assets.map(([url,response])=>cache.put(url,response)));
  // Commit the game last, in one Cache.put. Never delete it before a download.
  const metadata=new Headers({'Content-Type':'text/html; charset=utf-8','X-Tianque-Build':build});
  if(res.headers.has('ETag'))metadata.set('ETag',res.headers.get('ETag'));
  await cache.put(root,new Response(html,{headers:metadata}));
  return {build,changed:true};
}
function check(){
  if(!pending){
    const abort=new AbortController();
    const timer=setTimeout(()=>abort.abort(),25000);
    pending=refresh(abort.signal).finally(()=>{clearTimeout(timer);pending=null});
  }
  return pending;
}
self.addEventListener('install',e=>e.waitUntil(check().then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  // Old deployments used one entry per build. Don't evict other projects
  // sharing this github.io origin.
  for(const name of await caches.keys()){
    if(name.startsWith(prefix)&&/^[a-f0-9]{16}$/.test(name.slice(prefix.length)))await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('message',e=>{
  if(e.data?.type!==channel)return;
  e.waitUntil((async()=>{
    let result;
    try{result=await check()}
    catch{
      const saved=await (await caches.open(store)).match(root);
      result={build:saved?.headers.get('X-Tianque-Build'),offline:true};
    }
    const targets=result.changed?await self.clients.matchAll({type:'window'}):[e.source];
    for(const client of targets)client?.postMessage({type:channel,...result});
  })());
});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  const path=(url.origin+url.pathname).replace(/index%2ehtml$/i,'index.html');
  const key=path===root+'index.html'?root:path;
  if(key!==root&&!extras.some(name=>root+name===key))return;
  e.respondWith((async()=>{
    const cached=await (await caches.open(store)).match(key,{ignoreVary:true});
    return cached||fetch(e.request);
  })());
});
