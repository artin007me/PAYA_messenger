'use strict';

self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  let data;
  try{data=event.data.json();}catch{return;}
  if(!Number.isSafeInteger(data?.peer)||!data.peer||!Number.isSafeInteger(data.id)||!Number.isSafeInteger(data.account))return;
  const body={
   mention:'You were mentioned in a group.',
   reply:'Someone replied to your message.',
   message:'You received a new message.',
  }[data.kind];
  if(!body)return;
  await self.registration.showNotification('PAYA',{
   body,icon:new URL('assets/images/paya-icon-v2-192.png',self.registration.scope).href,
   tag:'paya-'+data.account+'-'+data.peer,data,
  });
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const data=event.notification.data;
  if(!data)return;
  const scope=new URL(self.registration.scope);
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const app=clients.find(client=>{
   const url=new URL(client.url);
   return url.origin===scope.origin&&(url.pathname===scope.pathname||url.pathname===scope.pathname+'index.php');
  });
  if(app){
   app.postMessage({type:'paya-notification',data});
   await app.focus();
   return;
  }
  for(const key of ['peer','id','account'])scope.searchParams.set(key,String(data[key]));
  await self.clients.openWindow(scope.href);
 })());
});
