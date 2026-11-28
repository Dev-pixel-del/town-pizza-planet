/* TPP_RELIABILITY_V10 */
const crypto=require('node:crypto');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const phoneOf=o=>String(o?.user_id||'').split('@')[0].replace(/\D/g,'');
function device(req,res){
  const match=String(req.headers.cookie||'').match(/(?:^|;\s*)tpp_customer_device=([a-f0-9]{64})(?:;|$)/);
  let key=match?.[1];if(!key){key=crypto.randomBytes(32).toString('hex');res.append('Set-Cookie',`tpp_customer_device=${key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${req.secure||req.headers['x-forwarded-proto']==='https'?'; Secure':''}`);}
  req.tppDevice=hash(key);return req.tppDevice;
}
function owns(order,req,phone){return !!order&&valid(order.customer_device_hash)&&order.customer_device_hash===req.tppDevice&&phoneOf(order)===phone&&phone.length>=10&&phone.length<=15;}
function publicOrder(order){const {customer_account_id,customer_device_hash,checkout_request_key,checkout_payload_hash,...safe}=order||{};return safe;}
function reply(order){return {success:true,orderId:order.order_id,total:order.total,subtotal:order.subtotal,deliveryCharge:order.delivery_charge,deliveryZone:order.delivery_zone,estimatedMinutes:order.estimated_minutes||30,order:publicOrder(order)};}
const locks=new Set();
function prepare(req,orders){
 const key=String(req.headers['x-tpp-checkout-key']||'');if(!valid(key))return {code:400,error:'Please reload the ordering app before placing an order.'};
 const id=hash(req.tppDevice+':'+key+(req.tppAccount?':'+req.tppAccount.id:'')),fingerprint=hash(JSON.stringify(req.body||{}));
 const existing=orders.find(o=>o.checkout_request_key===id);
 if(existing){if(existing.checkout_payload_hash!==fingerprint)return {code:409,error:'Checkout changed. Please review your cart and try again.'};if(locks.has(id))return {code:409,error:'Order is being saved. Please retry in a moment.'};return {existing};}
 if(locks.has(id))return {code:409,error:'Order is being saved. Please retry in a moment.'};
 locks.add(id);return {id,fingerprint,release:()=>locks.delete(id)};
}
module.exports={device,owns,publicOrder,reply,prepare};
