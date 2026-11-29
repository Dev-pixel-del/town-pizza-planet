/* TPP_OWNER_ALERT_V143 — persistent browser notifications, not a background audio player */
const CACHE='tpp-admin-v156';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
function adminUrl(value){try{const u=new URL(value||'/admin/',self.location.origin);if(u.origin===self.location.origin&&(u.pathname==='/admin'||u.pathname.startsWith('/admin/')))return u.href;}catch{}return new URL('/admin/',self.location.origin).href;}
async function adminClients(){return (await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(c=>{try{const u=new URL(c.url);return u.origin===self.location.origin&&(u.pathname==='/admin'||u.pathname.startsWith('/admin/'));}catch{return false;}});}
self.addEventListener('push',event=>{
 let d;try{d=event.data?.json();}catch{return;}if(!d||!['new-order','test'].includes(d.type))return;
 const orderId=typeof d.orderId==='string'?d.orderId:'';const isOrder=d.type==='new-order';
 if(isOrder&&(!orderId||!Number.isFinite(Number(d.deadlineAt))||Date.now()>=Number(d.deadlineAt)))return;
 event.waitUntil((async()=>{for(const c of await adminClients().catch(()=>[])){try{c.postMessage({type:'owner-alert-push',payload:d});}catch{}}
 await self.registration.showNotification(String(d.title||'Town Pizza Planet order alert'),{body:String(d.body||'Open Admin to review.'),icon:'/admin-icon-192.png',badge:'/order/icons/icon-192.png',tag:isOrder?`tpp-order-${orderId}`:'tpp-owner-test',renotify:true,requireInteraction:isOrder,silent:false,vibrate:[700,300,700,300,1000],data:{orderId,url:adminUrl(d.url),deadlineAt:d.deadlineAt||null},actions:isOrder?[{action:'accept',title:'ACCEPT ORDER'},{action:'reject',title:'REJECT ORDER'}]:[]});
 })());
});
// Preserve notification actions, but trust the server's confirmed outcome, not HTTP 200 alone.
self.addEventListener('notificationclick',event=>{const d=event.notification.data||{};event.notification.close();event.waitUntil((async()=>{const url=adminUrl(d.url);const action=event.action;const orderId=typeof d.orderId==='string'?d.orderId:'';
 if(orderId&&['accept','reject'].includes(action)){
  try{if(!Number.isFinite(Number(d.deadlineAt))||Date.now()>=Number(d.deadlineAt))throw Error('Order alert expired');
   const r=await fetch('/api/owner-alerts/'+encodeURIComponent(orderId)+'/'+(action==='accept'?'ack':'reject'),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:action==='reject'?JSON.stringify({reason:'Rejected from owner alert notification'}):'{}'});
   const result=await r.json();if(!r.ok||result.ok!==true||result.expired||result.already)throw Error('Order decision not confirmed');
   for(const c of await adminClients())try{c.postMessage({type:'owner-alert-action',action,orderId});}catch{}
   if(action==='reject')return;
  }catch{await self.registration.showNotification('Town Pizza Planet — check order',{body:'The order decision was not confirmed. Open Admin to verify.',tag:'tpp-owner-action-'+orderId,silent:false,data:{url}});}
 }
 const list=await adminClients();const c=list.find(x=>'focus' in x);if(c){await c.focus();if('navigate' in c)await c.navigate(url);return;}if(self.clients.openWindow)await self.clients.openWindow(url);})());});
self.addEventListener('message',event=>{if(event.data?.type!=='tpp-owner-clear'||!event.source?.url)return;const u=new URL(event.source.url);if(u.origin!==self.location.origin||!(u.pathname==='/admin'||u.pathname.startsWith('/admin/')))return;const id=String(event.data.orderId||'');if(id)event.waitUntil(self.registration.getNotifications({tag:`tpp-order-${id}`}).then(list=>list.forEach(n=>n.close())));});
