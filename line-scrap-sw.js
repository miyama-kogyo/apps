self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('push',event=>{
  const data=event.data?.json();
  if(!data?.tag?.startsWith('scrap-'))return;
  const base={body:data.body,tag:data.tag,icon:'./assets/abn-notify-icon.png',data:{line:data.line}};
  const show=options=>self.registration.showNotification(data.title,options);
  // Compact banners may display only the icon, even when the expanded image is supported.
  event.waitUntil(data.image
    ?show({...base,icon:data.image,image:data.image}).catch(()=>show(base))
    :show(base));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const url=new URL('./line_dropped_items.html',self.location.href);
  url.searchParams.set('line',event.notification.data.line);
  url.searchParams.set('view','history');
  event.waitUntil(self.clients.openWindow(url.href));
});
