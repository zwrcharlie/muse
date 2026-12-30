const version='muse-pages-rtc-v6',assets=['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'].map(p=>new URL(p,self.registration.scope).href);
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(assets)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('muse-pages-')&&k!==version).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||!assets.includes(e.request.url))return;
 e.respondWith(fetch(e.request,{cache:"no-cache"}).then(async r=>{if(r.ok)try{await (await caches.open(version)).put(e.request,r.clone())}catch{}return r}).catch(()=>caches.match(e.request)))});

// Only intercept virtual streams under this application's scope. Never cache video.
const pathPrefix=new URL('./_rtc/',self.registration.scope).href;
const slots=new Map();
self.addEventListener('message',e=>{
 if(e.data?.type!=='muse-stream'||!e.source?.id||!e.source.url.startsWith(self.registration.scope))return;
 const {key,size}=e.data;
 if(!/^[a-f0-9]{32}$/.test(key))return;
 if(!size){if(slots.get(key)?.id===e.source.id)slots.delete(key);return}
 if(!Number.isSafeInteger(size)||size<1||size>2147483648)return;
 for(const [k,x] of slots)if(x.id===e.source.id||Date.now()-x.at>14400000)slots.delete(k);
 slots.set(key,{id:e.source.id,size,at:Date.now()});e.ports[0]?.postMessage('ready')
});
function fromTab(client,key,offset,length){
 return new Promise((resolve,reject)=>{
  const ch=new MessageChannel();
  const end=()=>{clearTimeout(t);ch.port1.close()};
  const t=setTimeout(()=>{end();reject(Error('timeout'))},22000);
  ch.port1.onmessage=e=>{
   end();
   if(!(e.data instanceof ArrayBuffer)||e.data.byteLength!==length)reject(Error('disconnected'));
   else resolve(new Uint8Array(e.data))
  };
  client.postMessage({type:'muse-read',key,offset,length},[ch.port2])
 })
}
function parseRange(raw,size){
 if(raw===null)return {offset:0,length:size,status:200};
 const m=/^bytes=(\d*)-(\d*)$/i.exec(raw);
 if(!m||!m[1]&&!m[2])return null;
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
 const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;
 if(!(start>=0&&end>=start&&end<size))return null;
 return {offset:start,length:end-start+1,status:206}
}
async function serve(e){
 const key=e.request.url.slice(pathPrefix.length),slot=slots.get(key);
 if(!slot||e.clientId&&e.clientId!==slot.id)return new Response(null,{status:404});
 const client=await self.clients.get(slot.id);
 if(!client)return new Response(null,{status:410});
 const size=slot.size,range=parseRange(e.request.headers.get('Range'),size);
 if(!range)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
 const {status,offset,length}=range;
 const headers={'Content-Type':'video/mp4','Content-Length':String(length),'Accept-Ranges':'bytes','Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin'};
 if(status===206)headers['Content-Range']='bytes '+offset+'-'+(offset+length-1)+'/'+size;
 let pos=offset,cancelled=false;
 const body=e.request.method==='HEAD'?null:new ReadableStream({
  async pull(controller){
   const n=Math.min(pos===offset?65536:524288,offset+length-pos);
   if(!n){controller.close();return}
   const part=await fromTab(client,key,pos,n);
   if(cancelled)return;
   pos+=part.byteLength;controller.enqueue(part);
   if(pos===offset+length)controller.close()
  },
  cancel(){cancelled=true}
 });
 return new Response(body,{status,headers})
}
self.addEventListener('fetch',e=>{
 if(e.request.url.startsWith(pathPrefix)&&['GET','HEAD'].includes(e.request.method))e.respondWith(serve(e))
})
