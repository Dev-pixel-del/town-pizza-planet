const express = require('express');
const v10 = require('./reliabilityV10');
/* TPP_INVENTORY_V1211 */
const invV1211=require('../admin/inventoryV1211');
const accountsV125 = require('./accountsV125');
const liveTrackingV1210 = require('./liveTrackingV1210');
const rewardsV126 = require('../admin/rewardsV126');
const customV122 = require('../admin/customizationV122');
const offersV124 = require('../admin/offersV124');
const path = require('path');
const { getCatalog, getCatalogLookup, calculateDelivery } = require('./orderData');
const { createOrder, getOrderById, getAllOrders } = require('../db/database');
const { EXTRA_CHEESE_PRICE } = require('../data/menu');
const { isBlocked, updateState, getState, getOrderMeta, appendAudit, applyRawMaterialsForOrder } = require('../admin/adminStore');
const { createOrderAlert, alertView, expirePendingOrders } = require('../ownerAlerts');

function createOrderRouter(getWhatsAppClient = () => null) {
  const router = express.Router();
  router.use((req,res,next)=>{res.setHeader('Cache-Control','no-store');v10.device(req,res);accountsV125.middleware(req,res,next);});
  accountsV125.register(router,{getCatalog,getAllOrders,publicOrder:v10.publicOrder});
  liveTrackingV1210.register(router,{getOrderById,getState,owns:(o,req,phone)=>accountsV125.owns(o,req,phone,v10.owns)});
  rewardsV126.registerCustomer(router,{getState,getAllOrders});
  /* TPP_CRM_V1213 */ require('../admin/crmV1213').registerCustomer(router,{getState,updateState,getAllOrders});
  /* TPP_PLANNER_V121516 */ require('../admin/plannerV121516').registerCustomer(router,{getState,updateState,getCatalog});
  /* TPP_SMART_V1217 */ require('../admin/smartV1217').registerCustomer(router,{getState,getAllOrders,getCatalog});

  function currentComboOfDay() {
    const s=getState();
    const weekday=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',weekday:'short'}).format(new Date());
    const wd={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6}[weekday] ?? new Date().getDay();
    return s.settings?.comboOfDay?.[String(wd)] || null;
  }
  /* TPP_TRACKING_POLISH_V12103 */
  async function ensureAutoDriver(order) {return require('../admin/soleDriverV12103').assignSole(order,{getState,updateState,getOrderMeta,appendAudit});}

  router.get('/catalog', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ success: true, catalog: getCatalog() }); });
  router.get('/history', (req, res) => {
    try { const phone = String(req.query.phone || '').replace(/\D/g, ''); if (!phone) return res.json({ success: true, orders: [] }); return res.json({ success: true, orders: getAllOrders().filter(o=>accountsV125.owns(o,req,phone,v10.owns)).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,10).map(v10.publicOrder) }); }
    catch (err) { console.error('❌ Order history failed:', err); return res.status(500).json({ success: false, error: 'Could not load order history.' }); }
  });
  router.get('/status/:orderId', async (req, res) => {
    try {
      const orderId = String(req.params.orderId || '').trim(); const phone = String(req.query.phone || '').replace(/\D/g, '');
      if (!orderId || !phone) return res.status(400).json({ success: false, error: 'Order ID and phone number are required.' });
      const order = getOrderById(orderId); if (!order || !accountsV125.owns(order,req,phone,v10.owns)) return res.status(403).json({ success: false, error: 'Order access denied.' });
      try { await expirePendingOrders(); } catch (expiryError) { console.warn('⚠️ Order alert expiry check failed:', expiryError?.message || expiryError); }
      const meta=await ensureAutoDriver(order);
      const enriched={...v10.publicOrder(order),admin:{driver:meta.driver||'',driverPhone:meta.driverPhone||'',driverAssignedAt:meta.driverAssignedAt||null,driverAutoAssigned:Boolean(meta.driverAutoAssigned),feedback:meta.feedback||null,restaurantNote:meta.customerNote||meta.restaurantNote||order.restaurant_note||''},confirmation:alertView(order)};
      return res.json({ success: true, order: enriched });
    } catch (err) { console.error('❌ Order status failed:', err); return res.status(500).json({ success:false, error:'Could not load order status.' }); }
  });
  router.post(['/place','/quote'], async (req, res) => {
    const quoteOnly=req.path==='/quote';
    let attempt, rewardRelease, inventoryRelease1211;
    try {
      if(!quoteOnly){attempt=v10.prepare(req,getAllOrders());
      if(attempt.code)return res.status(attempt.code).json({success:false,error:attempt.error});
      if(attempt.existing)return res.json(v10.reply(attempt.existing));
      try{rewardRelease=rewardsV126.lock(req.tppAccount?.id);}catch(e){return res.status(409).json({success:false,error:e.message});}}
      const body = req.body || {};
      const name = String(body.name || '').trim(); const address = String(body.address || '').trim(); const phone = String(body.phone || '').replace(/\D/g, '');
      const language = String(body.language || 'en').trim(); const landmark = String(body.landmark || '').trim(); const restaurantNote = String(body.restaurantNote || '').trim().slice(0,300); const zoneId = String(body.deliveryZone || '').trim();
      const paymentMethod = String(body.paymentMethod || 'COD').trim().toUpperCase();
      const location = body.location && typeof body.location === 'object' ? { latitude:Number(body.location.latitude), longitude:Number(body.location.longitude), accuracy:Number(body.location.accuracy) } : null;
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!quoteOnly && name.length < 2) return res.status(400).json({ success:false, error:'Please enter your name.' });
      if (body.accountExpected===true && !req.tppAccount) return res.status(401).json({success:false,error:'Account session expired. Sign in again.'});
      if (req.tppAccount && phone!==req.tppAccount.phone) return res.status(403).json({success:false,error:'Use your signed-in mobile number.'});
      if (phone.length < 10 || phone.length > 15) return res.status(400).json({ success:false, error:'Please enter a valid mobile number.' });
      if (!quoteOnly && address.length < 5) return res.status(400).json({ success:false, error:'Please enter your complete delivery address.' });
      if (!zoneId) return res.status(400).json({ success:false, error:'Please choose your delivery area.' });
      if (rawItems.length > 100) return res.status(400).json({success:false,error:'Too many cart lines.'});
      if (!rawItems.length) return res.status(400).json({ success:false, error:'Your cart is empty.' });
      if (paymentMethod !== 'COD') return res.status(400).json({ success:false, error:'Only Cash on Delivery is available.' });
      if (isBlocked(phone)) return res.status(403).json({ success:false, error:'This phone number is currently unable to place orders.' });

      const ordering = getCatalog().ordering;
      if (!ordering.open) return res.status(423).json({ success:false, code:'ORDERING_UNAVAILABLE', error:ordering.reason || 'Ordering is currently unavailable.' });
      const lookup = getCatalogLookup(); const normalized = [];
      for (const raw of rawItems) {
        const id = String(raw.id || '').trim().toUpperCase(); const item = lookup.get(id); const qty = Number(raw.qty);
        if (!item || !Number.isInteger(qty) || qty < 1 || qty > 50) continue;
        if (item.available === false) continue;
        const extraCheese = !item.isCombo && id.startsWith('P') && Boolean(raw.extraCheese);
        const variantKey = String(raw.variantKey || '').trim(); const variant = !item.isCombo && Array.isArray(item.variants) ? item.variants.find(v => String(v.key) === variantKey) : null;
        if (Array.isArray(item.variants) && item.variants.length && id === 'D1' && !variant) continue;
        const basePrice = item.isCombo ? Number(item.price) : (variant ? Number(variant.price) : Number(item.price));
        let custom;
        try {custom=customV122.validate(item,raw);} catch(e){return res.status(409).json({success:false,error:e.message});}
        if(item.customization && Array.isArray(item.variants)&&item.variants.length&&!variant)return res.status(409).json({success:false,error:'Choose a valid size.'});
        const unitPrice = basePrice + (extraCheese ? EXTRA_CHEESE_PRICE : 0) + custom.extra; if (!Number.isFinite(unitPrice)) continue;
        if(item.customization && (typeof raw.price!=='number'||raw.price!==unitPrice))return res.status(409).json({success:false,error:'Dish price changed. Edit this item in your cart.'});
        const displayName = variant ? `${item.name} - ${variant.label}` : item.name;
        normalized.push({ id, name:`${displayName}${extraCheese ? ' + Extra Cheese':''}${custom.choices.length?' + '+custom.choices.map(o=>o.label).join(' + '):''}`, customizationRevision:item.customization?.revision||null, options:custom.choices, price:unitPrice, originalPrice:unitPrice, discount:0, qty, extraCheese, variantKey:variant ? variant.key : null, variantLabel:variant ? variant.label : null, isCombo:Boolean(item.isCombo), packType:item.packType || null, category:item.category || null, comboOfDay:false });
      }
      if (normalized.length !== rawItems.length) return res.status(409).json({success:false,error:'One or more items are unavailable or invalid. Please review your cart.'});
      if (!normalized.length) return res.status(400).json({ success:false, error:'No valid items were found in your cart.' });
      // Securely apply the current Combo of the Day discount only when the cart item
      // explicitly requests it and its pack matches today's configured offer.
      const cod=currentComboOfDay();
      for(const [index,raw] of rawItems.entries()){
        if(!raw.comboOfDay) continue;
        if(!cod || cod.enabled===false) return res.status(409).json({success:false,error:'The daily offer has changed. Please review your cart.'});
        const id=String(raw.id||'').toUpperCase();
        if(id!==String(cod.packId||'').toUpperCase()) return res.status(409).json({success:false,error:'The daily offer has changed. Please review your cart.'});
        const found=normalized[index];
        if(!found?.isCombo) return res.status(400).json({success:false,error:'Invalid offer.'});
        const base=Number(found.price); const discount=offersV124.dailyDiscount(getState().settings,base);
        if(typeof raw.price!=='number'||raw.price!==Math.max(0,base-discount))return res.status(409).json({success:false,error:'Daily offer price changed. Review your cart.'}); found.originalPrice=base; found.discount=discount; found.price=Math.max(0,base-discount); found.comboOfDay=true; found.name=`${found.name} — Combo of the Day`;
      }
      if(!quoteOnly){try{inventoryRelease1211=invV1211.lock(getState());}catch(e){return res.status(409).json({success:false,error:e.message});}}
      const stockError1211=invV1211.check(getState(),normalized);if(stockError1211)return res.status(409).json({success:false,error:stockError1211});
      const subtotal = normalized.reduce((sum,item)=>sum + item.price * item.qty,0); const delivery = calculateDelivery(zoneId, subtotal);
      if (!delivery.valid) return res.status(400).json({ success:false,error:delivery.error,code:'MINIMUM_ORDER',minimumOrder:delivery.minimumOrder,amountNeeded:delivery.amountNeeded||0 });
      let coupon;
      try{coupon=offersV124.evaluate({settings:getState().settings,orders:getAllOrders(),req,phone,items:normalized,subtotal,charge:delivery.charge,code:body.couponCode});}catch(e){return res.status(409).json({success:false,error:e.message});}
      if(coupon && normalized.some((x,i)=>typeof rawItems[i].price!=='number'||rawItems[i].price!==x.price))return res.status(409).json({success:false,error:'Menu prices changed. Review your cart.'});
      if(coupon)delivery.charge-=coupon.deliveryDiscount;
      let rewards;try{rewards=rewardsV126.calculate({state:getState(),orders:getAllOrders(),account:req.tppAccount,body,subtotal,coupon,items:normalized});}catch(e){return res.status(409).json({success:false,error:e.message});}
      if(rewards?.redeem && normalized.some((x,i)=>typeof rawItems[i].price!=='number'||rawItems[i].price!==x.price))return res.status(409).json({success:false,error:'Menu prices changed. Review your cart.'});
      const total = subtotal + delivery.charge - (coupon?.discount||0) - (rewards?.discount||0);
      /* TPP_ORDER_INTEGRITY_V159 */
      try{require('../admin/orderIntegrityV159').validateCheckout(normalized,subtotal,total,delivery.charge,coupon,rewards);}catch(e){return res.status(409).json({success:false,error:e.message});}
      if(quoteOnly)return res.json({success:true,subtotal,total,deliveryCharge:delivery.charge,coupon,rewards});
      if((coupon || rewards?.redeem) && (typeof body.expectedTotal!=='number'||body.expectedTotal!==total))return res.status(409).json({success:false,error:'Coupon total changed. Apply the coupon again.'});
      const userId = `${phone}@web`;
      const orderId = await createOrder(userId,name,normalized,subtotal,total,{ address, landmark, language, payment_method:'COD', location, delivery_zone:delivery.zone.name, delivery_zone_id:delivery.zone.id, delivery_charge:delivery.charge, free_delivery:delivery.charge===0, estimated_minutes:delivery.estimatedMinutes||30, restaurant_note:restaurantNote, coupon, rewards, customer_account_id:req.tppAccount?.id||null, customer_device_hash:req.tppDevice, checkout_request_key:attempt.id, checkout_payload_hash:attempt.fingerprint, source:'web' });
      const order = getOrderById(orderId);
      try { await ensureAutoDriver(order); } catch (driverError) { console.error('Automatic driver assignment failed:',driverError?.message || driverError); }
      try { await createOrderAlert(order); } catch (alertError) { console.error('⚠️ Owner order alert failed:', alertError?.message || alertError); }
      // Deduct raw materials only after the order exists. Never fail an otherwise
      // successful customer order because inventory bookkeeping has an error.
      try { await applyRawMaterialsForOrder(order, normalized); }
      catch (inventoryError) { console.error('⚠️ Raw-material deduction failed:', inventoryError); }

      const orderMessage = ['🔔 *NEW WEB ORDER — TOWN PIZZA PLANET*',`🆔 Order ID: ${orderId}`,`👤 Customer: ${name}`,`📱 Phone: ${phone}`,'',...normalized.map((item,i)=>`${i+1}. ${item.name} × ${item.qty} — ₹${item.price*item.qty}`),'',`🧾 *Subtotal: ₹${subtotal}*`,`🚚 Delivery: ${delivery.charge===0?'FREE':`₹${delivery.charge}`}`,coupon?`Coupon ${coupon.code}: −₹${coupon.discount+coupon.deliveryDiscount} (total savings)`:null,`💰 *TOTAL: ₹${total}*`,'💵 Payment: Cash on Delivery',`📍 Area: ${delivery.zone.name}`,`🏠 Address: ${address}`,landmark?`📌 Landmark: ${landmark}`:null,restaurantNote?`📝 Restaurant note: ${restaurantNote}`:null,location&&Number.isFinite(location.latitude)&&Number.isFinite(location.longitude)?`🛰️ GPS: ${location.latitude}, ${location.longitude} (±${Number.isFinite(location.accuracy)?Math.round(location.accuracy):'?'}m)\n🗺️ https://maps.google.com/?q=${location.latitude},${location.longitude}`:'🛰️ GPS: Not provided',`⏱️ Estimated delivery: about ${delivery.estimatedMinutes||30} minutes`,'','📞 9448769098 / 6362648283'].filter(Boolean).join('\n');
      const client = getWhatsAppClient();
      const ownerPhone = String(process.env.OWNER_PHONE || '').replace(/\D/g,'');

      // WhatsApp is a notification channel, never part of order success.
      // Try to deliver the owner alert independently after the order is saved.
      if (ownerPhone) {
        void (async () => {
          if (!client) {
            console.warn('⚠️ Order saved but WhatsApp client is unavailable; owner notification skipped.');
            return;
          }

          const maxAttempts = 5;
          let lastError = null;
          for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
              // Wait for the real WhatsApp ready state, but do not block the
              // customer response. The wait is bounded per attempt.
              const start = Date.now();
              while (global.__TPP_WHATSAPP_READY !== true && Date.now() - start < 10000) {
                await new Promise(r => setTimeout(r, 500));
              }
              if (global.__TPP_WHATSAPP_READY !== true) {
                throw new Error('WhatsApp client is not ready.');
              }

              const target = `${ownerPhone}@s.whatsapp.net`;
              await client.sendMessage(target, orderMessage);
              console.log(`✅ Owner WhatsApp notification sent for order ${orderId}.`);
              return;
            } catch (err) {
              lastError = err;
              if (attempt < maxAttempts) {
                await new Promise(r => setTimeout(r, 2000 * attempt));
              }
            }
          }

          console.error(
            `⚠️ Web order owner notification failed after ${maxAttempts} attempts:`,
            lastError?.message || lastError
          );
        })();
      }
      return res.json({ success:true,orderId,total,subtotal,deliveryCharge:delivery.charge,deliveryZone:delivery.zone.name,estimatedMinutes:delivery.estimatedMinutes||30,order:v10.publicOrder(order) });
    } catch (err) { console.error('❌ Web order failed:',err); return res.status(500).json({ success:false,error:'Could not place the order. Please try again.' }); } finally {inventoryRelease1211?.();rewardRelease?.();attempt?.release?.();}
  });

  router.post('/feedback/:orderId', async (req, res) => {
    try {
      const orderId = String(req.params.orderId || '').trim();
      const phone = String(req.body?.phone || '').replace(/\D/g,'');
      const rating = Number(req.body?.rating);
      const feedback = String(req.body?.feedback || '').trim().slice(0,500);
      if (!orderId || phone.length < 10) return res.status(400).json({success:false,error:'Order ID and phone number are required.'});
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({success:false,error:'Please choose a rating from 1 to 5.'});
      const order = getOrderById(orderId);
      if (!order || !accountsV125.owns(order,req,phone,v10.owns)) return res.status(403).json({success:false,error:'Feedback access denied.'});
      if (order.status !== 'delivered') return res.status(409).json({success:false,error:'Reviews are available after delivery.'});
      let savedFeedback;
      await updateState(s => {
        const current = s.orderMeta[orderId] || {};
        if (current.feedback) { savedFeedback = current.feedback; return s; }
        savedFeedback = { rating, feedback, submittedAt: new Date().toISOString() };
        s.orderMeta[orderId] = {
          ...current,
          feedback: savedFeedback,
          updatedAt: new Date().toISOString()
        };
        return s;
      });
      return res.json({success:true, feedback:savedFeedback});
    } catch (err) {
      console.error('❌ Feedback failed:', err);
      return res.status(500).json({success:false,error:'Could not submit feedback.'});
    }
  });

  router.get('/', (req,res)=>res.sendFile(path.join(process.cwd(),'public','order','index.html')));
  return router;
}
module.exports = { createOrderRouter };
