/* TPP operations V8. All routes require the existing admin session. */
const {compute}=require('./businessV7');
const active=new Set(['received','preparing','ready','out_for_delivery']);
const dateIST=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
function register(app,{requireAuth,allOrders,getState,getCatalog,itemCost,getOrderById,updateOrderStatus,updateState,appendAudit}){
 const err=(res,code,error)=>res.status(code).json({success:false,error});
 const busy=new Set();
 app.post('/api/operations/orders/:id/cancel',requireAuth,async(req,res)=>{
  const id=String(req.params.id),reason=String(req.body?.reason||'').trim();
  if(reason.length<3||reason.length>200)return err(res,400,'Enter a cancellation reason (3–200 characters).');
  if(busy.has(id))return err(res,409,'Cancellation already in progress.');busy.add(id);
  try{const o=getOrderById(id);if(!o)return err(res,404,'Order not found.');if(!active.has(o.status))return err(res,409,'Only active orders can be cancelled.');
   const from=o.status;await updateOrderStatus(id,'cancelled');
   await updateState(s=>{const m=s.orderMeta[id]||{};s.orderMeta[id]={...m,ownerAlert:{...(m.ownerAlert||{}),state:'rejected',cancellationReason:reason,rejectedAt:new Date().toISOString()},cancellation:{reason,from,at:new Date().toISOString()}};return s});
   await appendAudit('order.cancelled_by_owner',{orderId:id,from,reason});res.json({success:true,status:'cancelled'});
  }catch(e){err(res,500,'Cancellation could not be fully saved. Refresh the order and inspect its status before retrying.');}finally{busy.delete(id)}
 });
 app.get('/api/operations/packs',requireAuth,(req,res)=>{const c=getCatalog();res.json({success:true,combos:c.combos,familyPacks:c.familyPacks})});
 async function savePack(req,res,creating){try{const type=req.params.type;if(!['combo','family'].includes(type))return err(res,400,'Invalid pack type.');const b=req.body||{},name=String(b.name||'').trim();
  if(name.length<2||name.length>100||!num(b.price)||b.price<=0||!num(b.cost)||!['veg','nonveg'].includes(b.dietType)||typeof b.available!=='boolean'||!Array.isArray(b.items)||!b.items.length||b.items.length>30||b.items.some(x=>typeof x!=='string'||!x.trim()||x.length>200))return err(res,400,'Enter a name, positive selling price, nonnegative cost, food type, availability and at least one included item.');
  const c=getCatalog(),list=c[type==='family'?'familyPacks':'combos']||[],prefix=type==='family'?'F':'C';let id=String(req.params.id||'').toUpperCase();if(!creating&&!list.some(p=>p.id===id))return err(res,404,'Pack not found.');
  await updateState(s=>{s.packOverrides[type]||={};if(creating){id=prefix+(Math.max(0,...[...list.map(p=>p.id),...Object.keys(s.packOverrides[type])].map(k=>Number(String(k).slice(1))||0))+1)}const old=s.packOverrides[type][id]||{};s.packOverrides[type][id]={...old,name,description:String(b.description||'').slice(0,1000),items:b.items.map(x=>x.trim()),price:b.price,cost:b.cost,dietType:b.dietType,...(typeof b.image==='string'?{image:b.image.slice(0,500)}:{})};s.availability[id]=b.available;return s});await appendAudit(creating?'pack.created_v8':'pack.updated_v8',{id,type});res.json({success:true,id});}catch(e){err(res,500,'Could not save pack.');}}
 app.post('/api/operations/packs/:type',requireAuth,(q,r)=>savePack(q,r,true));app.put('/api/operations/packs/:type/:id',requireAuth,(q,r)=>savePack(q,r,false));
 app.put('/api/operations/packs/:type/:id/availability',requireAuth,async(req,res)=>{try{const type=req.params.type,id=String(req.params.id).toUpperCase();if(!['combo','family'].includes(type)||typeof req.body?.available!=='boolean')return err(res,400,'Invalid availability.');if(!(getCatalog()[type==='family'?'familyPacks':'combos']||[]).some(p=>p.id===id))return err(res,404,'Pack not found.');await updateState(s=>{s.availability[id]=req.body.available;return s});await appendAudit('pack.availability_changed',{id,available:req.body.available});res.json({success:true});}catch(e){err(res,500,'Could not change availability.');}});
 app.get('/api/operations/day-end',requireAuth,(req,res)=>{try{const day=String(req.query.date||dateIST()),ts=Date.parse(day+'T12:00:00+05:30');if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(ts)||new Date(ts+19800000).toISOString().slice(0,10)!==day)return err(res,400,'Invalid date.');const d=compute(allOrders(),getState().expenses,getCatalog(),1,ts,i=>itemCost(i.id,i.isCombo?(i.packType||'combo'):null));res.json({success:true,date:day,summary:d.summary,status:d.status,expenseCats:d.expenseCats});}catch(e){err(res,500,'Could not calculate day-end report.');}});
}
module.exports={register};
