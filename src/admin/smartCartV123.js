/* TPP_SMART_CART_V123 */
'use strict';
const defaults=()=>({mode:'auto',featuredIds:[],limit:4,maxPrice:0});
function clean(raw,ids){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid settings');
 const {mode,featuredIds,limit,maxPrice}=raw;
 if(!['auto','manual','off'].includes(mode))throw Error('Choose a valid recommendation mode');
 if(!Array.isArray(featuredIds)||featuredIds.length>20||featuredIds.some(x=>typeof x!=='string'||!/^[A-Z0-9_-]{1,40}$/.test(x))||new Set(featuredIds).size!==featuredIds.length)throw Error('Choose up to 20 unique dishes');
 if(ids&&featuredIds.some(x=>!ids.has(x)))throw Error('Choose existing menu dishes');
 if(!Number.isInteger(limit)||limit<1||limit>6||!Number.isInteger(maxPrice)||maxPrice<0||maxPrice>10000)throw Error('Invalid suggestion count or price cap');
 return {mode,featuredIds:featuredIds.slice(),limit,maxPrice};
}
function config(settings){try{return clean(settings?.smartCartV123||defaults());}catch{return defaults();}}
function register(app,{requireAuth,getState,updateState,appendAudit,getCatalog}){
 app.get('/api/admin/smart-cart',requireAuth,(req,res)=>{res.setHeader('Cache-Control','no-store');res.json({success:true,config:config(getState().settings)});});
 app.put('/api/admin/smart-cart',requireAuth,async(req,res)=>{let next;try{next=clean(req.body,new Set(getCatalog().categories.flatMap(c=>c.items).map(i=>i.id)));}catch(e){return res.status(400).json({success:false,error:e.message});}
 try{await updateState(s=>{s.settings.smartCartV123=next;return s;});await appendAudit('smart_cart.updated',{mode:next.mode,featuredCount:next.featuredIds.length,limit:next.limit,maxPrice:next.maxPrice});res.json({success:true,config:next});}catch(e){console.error('Smart cart settings:',e.message);res.status(500).json({success:false,error:'Could not save smart cart settings'});}});
}
module.exports={defaults,clean,config,register};
