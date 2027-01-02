const cacheName='shareoff-offline-v1'
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.add('/offline.html')
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('shareoff-offline-')&&key!==cacheName)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const request=event.request
 const url=new URL(request.url)
 if(request.mode==='navigate'&&request.method==='GET'&&url.origin===self.location.origin&&!url.pathname.startsWith('/api/')){
   event.respondWith(fetch(request).catch(async()=>await caches.match('/offline.html')||Response.error()))
 }
})
self.addEventListener('push',event=>{
 event.waitUntil(self.registration.showNotification('ShareOff',{
   body:'You have a coupon expiry reminder.',icon:'/app-icon?size=192',tag:event.data?.json()?.tag
 }))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil(self.clients.openWindow('/notifications'))
})
