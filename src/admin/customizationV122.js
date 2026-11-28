/* TPP_CUSTOMIZATION_V122 */
const crypto=require('node:crypto');
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
function cleanText(x,max){if(typeof x!=='string'||x.length>max)throw Error('Invalid text or text too long.');return x.trim();}
function integer(x,min,max){if(typeof x!=='number'||!Number.isInteger(x)||x<min||x>max)throw Error('Invalid number or range.');return x;}
function normalize(b){
 if(!b||typeof b!=='object'||Array.isArray(b))throw Error('Invalid configuration.');
 const groups=b.groups;if(!Array.isArray(groups)||groups.length>8)throw Error('Maximum eight option groups.');
 const used=new Set();const id=x=>{if(typeof x!=='string'||!/^g?[a-zA-Z0-9_-]{1,40}$/.test(x)||used.has(x))throw Error('Invalid or duplicate option ID.');used.add(x);return x;};
 const out={enabled:b.enabled===true,description:cleanText(b.description||'',500),ingredients:cleanText(b.ingredients||'',500),allergens:cleanText(b.allergens||'',300),portion:cleanText(b.portion||'',100),legacyCheese:b.legacyCheese!==false,groups:groups.map(g=>{
  const gid=id(g.id),name=cleanText(g.name,70);if(!name)throw Error('Group name required.');
  if(!Array.isArray(g.options)||!g.options.length||g.options.length>15)throw Error('Each group needs 1–15 choices.');
  const min=integer(g.min,0,g.options.length),max=integer(g.max,1,g.options.length);if(min>max)throw Error('Minimum cannot exceed maximum.');
  const options=g.options.map(o=>{const oid=id(o.id),label=cleanText(o.label,70);if(!label)throw Error('Choice name required.');return {id:oid,label,price:integer(o.price,0,10000),available:o.available!==false};});
  return {id:gid,name,min,max,options};
 })};return out;
}
function forItem(settings,id){const all=settings?.customizationV122||{};if(!own(all,id))return null;const c=all[id];if(!c?.enabled)return null;return {...c,revision:crypto.createHash('sha256').update(JSON.stringify(c)).digest('hex')};}
function validate(item,raw){const c=item.customization;const selected=raw.optionIds??[];if(!Array.isArray(selected)||selected.length>120||selected.some(x=>typeof x!=='string')||new Set(selected).size!==selected.length)throw Error('Invalid customization selections.');
 if(!c){if(selected.length||raw.customizationRevision)throw Error('Customization changed. Remove this item and add it again.');return {extra:0,choices:[]};}
 if(raw.customizationRevision!==c.revision)throw Error('Dish options changed. Edit this item in your cart.');
 if(raw.extraCheese&&!c.legacyCheese)throw Error('Extra cheese option changed. Edit your cart.');
 const remaining=new Set(selected),choices=[];let extra=0;
 for(const g of c.groups){const chosen=g.options.filter(o=>remaining.has(o.id));if(chosen.length<g.min||chosen.length>g.max)throw Error('Choose the required number of options for '+g.name+'.');for(const o of chosen){if(!o.available)throw Error(o.label+' is no longer available.');remaining.delete(o.id);extra+=o.price;choices.push({group:g.name,label:o.label,price:o.price,id:o.id});}}
 if(remaining.size)throw Error('Unknown customization choice.');return {extra,choices};
}
function register(app,{requireAuth,getState,updateState,appendAudit,getCatalog}){
 app.get('/api/admin/customization',requireAuth,(req,res)=>{res.setHeader('Cache-Control','no-store');res.json({success:true,configs:getState().settings?.customizationV122||{}});});
 app.put('/api/admin/customization/:id',requireAuth,async(req,res)=>{try{const id=String(req.params.id);if(!/^[A-Z][A-Z0-9_-]{0,40}$/.test(id)||!getCatalog().categories.some(c=>c.items.some(i=>i.id===id)))return res.status(404).json({success:false,error:'Dish not found.'});const config=normalize(req.body);await updateState(s=>{s.settings.customizationV122={...(s.settings.customizationV122||{}),[id]:config};return s;});await appendAudit('dish.customization.updated',{id,enabled:config.enabled,groups:config.groups.length});res.json({success:true,config});}catch(e){res.status(400).json({success:false,error:e.message});}});
}
module.exports={normalize,forItem,validate,register};
