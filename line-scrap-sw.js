self.addEventListener('push',event=>{
  const data=event.data?.json();
  if(!data?.tag?.startsWith('scrap-'))return;
  event.waitUntil(self.registration.showNotification(data.title,{
    body:data.body,tag:data.tag,icon:'./assets/abn-notify-icon.png',data:{line:data.line}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const url=new URL('./line_dropped_items.html',self.location.href);
  url.searchParams.set('line',event.notification.data.line);
  url.searchParams.set('view','history');
  event.waitUntil(self.clients.openWindow(url.href));
});
