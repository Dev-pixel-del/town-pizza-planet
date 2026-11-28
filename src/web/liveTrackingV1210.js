/* TPP_LIVE_TRACKING_V1210 */
/* TPP_TRACKING_FIX_V12102 */
/* TPP_TRACKING_POLISH_V12103 */
'use strict';
const {createStore,enabled,assigned}=require('../admin/staffV127');
/* TPP_TRACKING_AUTH_BRIDGE_V14 */
const productionStaff=require('../admin/staffProductionV13');
/* TPP_GPS_HOUR_V12105 */
const {fresh,gpsIsLive}=require('../admin/driverV129');
const {roughEta}=require('./etaV154');
const valid=(lat,lng)=>typeof lat==='number'&&Number.isFinite(lat)&&Math.abs(lat)<=90&&typeof lng==='number'&&Number.isFinite(lng)&&Math.abs(lng)<=180;
/* TPP_TRACKING_ARC_V121031 */
function point(lat,lng){return valid(lat,lng)?{lat,lng}:null;}
function orderPin(loc){if(!loc||typeof loc!=='object')return null;const numeric=v=>typeof v==='number'?v:typeof v==='string'&&v.trim()!==''&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())?Number(v):NaN;return point(numeric(loc.latitude??loc.lat),numeric(loc.longitude??loc.lng??loc.lon));}
function snapshot(o,s,staff,now=Date.now()){
 if(!o||!['received','accepted','preparing','ready','out_for_delivery'].includes(o.status))return {active:false};
 const dispatched=o.status==='out_for_delivery';
 const m=s.orderMeta?.[o.order_id]||{};if(m.historyArchivedAt)return {active:false};
 const d=m.driverV129||{},a=staff.find(x=>x.id===d.staffId&&x.role==='driver'&&x.active===true&&x.driverId===d.driverId);
 const drivers=s.drivers||[],driver=drivers.find(x=>String(x.id)===d.driverId&&x.active!==false);
 const linked=!!(a&&driver&&assigned({admin:{driver:m.driver}},a,drivers));
 const g=dispatched&&linked&&(d.pickedUpAt||d.dispatchLinkedAt)?fresh(d.location,now):null;
 const rider=g&&valid(g.lat,g.lng)&&g.accuracy>=0&&g.accuracy<=5000?{lat:g.lat,lng:g.lng,accuracy:g.accuracy,at:g.at}:null;
 const loc=o.location||{},cfg=s.settings?.liveTrackingV1210||{};
 return {active:true,dispatched,status:o.status,rider,gpsState:!dispatched?'waiting_dispatch':!m.driver?'waiting_assignment':rider?(gpsIsLive(g,now)?'live':'last_known'):d.location?'stale':'waiting_gps',destination:orderPin(loc),restaurant:point(cfg.lat,cfg.lng),driver:dispatched?String(m.driver||'').slice(0,100):'',phone:dispatched?String(m.driverPhone||'').replace(/[^\d+]/g,'').slice(0,20):'',etaAt:(()=>{const t=Date.parse(o.created_at),n=Number(o.estimated_minutes);return Number.isFinite(t)&&n>0&&n<=1440?new Date(t+n*60000).toISOString():null;})(),serverAt:new Date(now).toISOString()};
}
// Optional explicitly configured local OSRM service only. Never send GPS to a public demo endpoint.
const cache=new Map(),pending=new Map();
function routingBase(){try{const u=new URL(process.env.TPP_LOCAL_OSRM_URL||'');if(u.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.username||u.password||u.search||u.hash||u.pathname!=='/')return null;return u.origin;}catch{return null;}}
async function road(id,d){const base=routingBase();if(!base||!d.rider||!d.destination)return null;const key=id+':'+d.rider.lat+','+d.rider.lng+':'+d.destination.lat+','+d.destination.lng;const now=Date.now();for(const [k,v] of cache)if(now-v.at>120000)cache.delete(k);const old=cache.get(key);if(old&&now-old.at<30000)return old.value;if(pending.has(key))return pending.get(key);if(pending.size>=10)return null;const task=(async()=>{let value=null;try{const p=d.rider,q=d.destination;const url=base+`/route/v1/driving/${p.lng},${p.lat};${q.lng},${q.lat}?overview=simplified&geometries=geojson&steps=false`;const r=await fetch(url,{signal:AbortSignal.timeout(2500),redirect:'error'});if(r.ok){const j=await r.json(),x=j.routes?.[0],coords=x?.geometry?.coordinates;if(j.code==='Ok'&&Number.isFinite(x.duration)&&x.duration>=0&&x.duration<=86400&&Number.isFinite(x.distance)&&x.distance>=0&&Array.isArray(coords)&&coords.length>=2&&coords.length<=5000&&coords.every(p=>Array.isArray(p)&&valid(p[1],p[0])))value={seconds:x.duration,meters:x.distance,points:coords.map(p=>[p[1],p[0]]),at:new Date().toISOString()};}}catch{}if(cache.size>=200)cache.delete(cache.keys().next().value);cache.set(key,{at:Date.now(),value});return value;})();pending.set(key,task);try{return await task;}finally{pending.delete(key);}}
function register(router,{getOrderById,getState,owns,staffStore=productionStaff.select(createStore()),isEnabled=enabled,route=road}){
 // Public restaurant pin only: no customer or rider coordinates.
 router.get('/tracking-origin-v121031',(req,res)=>{res.setHeader('Cache-Control','no-store');const cfg=getState().settings?.liveTrackingV1210||{};return res.json({success:true,restaurant:point(cfg.lat,cfg.lng)});});
 router.get('/live-delivery-v1210/:orderId',async(req,res)=>{res.setHeader('Cache-Control','private, no-store');try{const id=String(req.params.orderId||''),phone=String(req.query.phone||'').replace(/\D/g,'');const before=getOrderById(id);if(!before||!owns(before,req,phone))return res.status(403).json({success:false,error:'Order access denied.'});const staff= isEnabled()?await staffStore.list():[];const o=getOrderById(id);if(!o||!owns(o,req,phone))return res.status(403).json({success:false,error:'Order access denied.'});let d=snapshot(o,getState(),staff);const r=d.active&&d.gpsState==='live'&&d.rider?await route(o.order_id,d):null; // recheck authorization and assignment after awaiting routing
 const latestStaff=isEnabled()?await staffStore.list():[];const current=getOrderById(o.order_id);if(!current||!owns(current,req,phone))return res.status(403).json({success:false,error:'Order access denied.'});const latest=snapshot(current,getState(),latestStaff);const same=d.rider&&latest.rider&&d.rider.at===latest.rider.at&&d.rider.lat===latest.rider.lat&&d.rider.lng===latest.rider.lng&&JSON.stringify(d.destination)===JSON.stringify(latest.destination);d=latest;return res.json({success:true,tracking:{...d,route:same&&d.gpsState==='live'?r:null,roughEta:roughEta(d)}});}catch(e){return res.status(503).json({success:false,error:'Tracking temporarily unavailable.'});}});
}
function registerAdmin(app,{requireAuth,guard,wrap,err,getState,updateState,audit}){
 app.get('/api/admin/live-tracking-v1210',requireAuth,guard,wrap((req,res)=>{const s=getState().settings?.liveTrackingV1210||{};res.json({success:true,restaurant:point(s.lat,s.lng),routingConfigured:!!routingBase()});}));
 app.put('/api/admin/live-tracking-v1210',requireAuth,guard,wrap(async(req,res)=>{const b=req.body||{},p=b.clear===true?null:point(b.lat,b.lng);if(!p&&b.clear!==true)return err(res,400,'Enter valid latitude and longitude.');await updateState(s=>{s.settings.liveTrackingV1210=p||{};return s;});await audit('admin','tracking.restaurant_pin',{configured:!!p});res.json({success:true,restaurant:p});}));
}
module.exports={snapshot,register,registerAdmin,road,routingBase};
