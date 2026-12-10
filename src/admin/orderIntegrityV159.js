'use strict';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const amount=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const idOf=x=>typeof x==='string'&&x.trim().length>0;
const validLine=i=>!!i&&idOf(i.id)&&idOf(i.name)&&Number.isSafeInteger(i.qty)&&i.qty>=1&&i.qty<=50&&amount(i.price);
const validLines=x=>Array.isArray(x)&&x.length>0&&x.length<=100&&x.every(validLine);
const sameMoney=(a,b)=>Math.abs(a-b)<0.000001;
function hiddenByEmptyEdit(order,edits){return Array.isArray(edits?.items)&&edits.items.length===0&&validLines(order?.items)&&amount(order.subtotal)&&amount(order.total)&&amount(order.delivery_charge)&&sameMoney(order.items.reduce((s,i)=>s+i.price*i.qty,0),order.subtotal);}
// Do not write to MongoDB. Only ignore the known destructive empty edit when the original is intact.
function safeEdits(order,edits){const out={...(edits||{})};if(hiddenByEmptyEdit(order,out)){for(const k of ['items','subtotal','total','delivery_charge'])delete out[k];}return out;}
function prepareEdit(current,body){
  const edits={};
  if(typeof body.address==='string')edits.address=body.address.trim();
  if(typeof body.landmark==='string')edits.landmark=body.landmark.trim();
  if(!own(body,'items')){if(own(body,'delivery_charge')&&body.delivery_charge!==current.delivery_charge)throw Error('Reload the order before changing delivery charges.');return edits;}
  if(!Array.isArray(body.items)||!body.items.length||body.items.length>100)throw Error('An order must contain at least one valid item. Nothing was saved.');
  const original=current.items||[];const used=new Set();
  const items=body.items.map(row=>{
    const index=row?.sourceIndex;
    if(!Number.isSafeInteger(index)||index<0||index>=original.length||used.has(index))throw Error('Order item reference is missing or stale. Reopen the order and retry.');
    const before=original[index];
    if(!validLine(row)||row.id!==before?.id)throw Error('Invalid item ID, name, price or quantity. Nothing was saved.');
    used.add(index);return {...before,id:before.id,name:row.name.trim(),price:row.price,qty:row.qty};
  });
  const charge=own(body,'delivery_charge')?body.delivery_charge:current.delivery_charge;
  if(!amount(charge))throw Error('Invalid delivery charge.');
  const same=items.length===original.length&&body.items.every((r,i)=>r.sourceIndex===i&&r.id===original[i].id&&r.name.trim()===original[i].name&&r.price===original[i].price&&r.qty===original[i].qty)&&charge===current.delivery_charge;
  if(same)return edits; // Keep exact confirmed prices, coupons, rewards and totals on address/driver/status edits.
  const promo=current.coupon||current.rewards?.redeem||Number(current.rewards?.discount||0)>0||original.some(i=>i.comboOfDay||Number(i.discount||0)>0);
  if(promo)throw Error('Item or delivery-price changes on discounted orders require separate reconciliation. No changes were saved.');
  if(items.some(i=>i.price<=0))throw Error('Item prices must be greater than zero for an ordinary COD order.');
  edits.items=items;edits.subtotal=items.reduce((sum,i)=>sum+i.price*i.qty,0);edits.delivery_charge=charge;edits.total=edits.subtotal+charge;
  if(!amount(edits.total)||edits.total<=0)throw Error('Invalid order total. Nothing was saved.');
  return edits;
}
function validateCheckout(items,subtotal,total,charge,coupon,rewards){
  if(!validLines(items)||items.some(i=>!amount(i.originalPrice)||i.originalPrice<=0||i.price>i.originalPrice|| (i.price===0&&!(i.comboOfDay&&Number(i.discount)>0))))throw Error('One or more cart items have an invalid price or details. Refresh your cart and try again.');
  const discount=coupon?.discount??0, reward=rewards?.discount??0;
  if(![subtotal,total,charge,discount,reward].every(amount)||!sameMoney(items.reduce((s,i)=>s+i.price*i.qty,0),subtotal)||!sameMoney(subtotal+charge-discount-reward,total))throw Error('Order total could not be verified. Refresh your cart and try again.');
  if(total===0&&discount+reward===0&&!items.some(i=>i.comboOfDay&&Number(i.discount)>0))throw Error('Invalid zero-value order. Refresh your cart and try again.');
}
module.exports={validLine,validLines,hiddenByEmptyEdit,safeEdits,prepareEdit,validateCheckout};
