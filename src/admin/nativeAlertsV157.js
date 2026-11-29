'use strict';
// Native Android FCM lane. Existing web-push remains independent.
const crypto = require('node:crypto');
const PACKAGE = 'com.townpizzaplanet.owner';
const validId = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const validToken = x => typeof x === 'string' && x.length >= 20 && x.length <= 4096 && /^[A-Za-z0-9_:\-.]+$/.test(x);
function enabled(env) { return env.TPP_NATIVE_ALERTS === '1' && env.TPP_STAGING !== '1' && (env.NODE_ENV === 'production' || env.RENDER === 'true' || !!env.RENDER_SERVICE_ID); }
function makeMessage(token, payload, now = Date.now()) {
  if (!validToken(token)) return null;
  const order = payload.type === 'new-order';
  if (!order && payload.type !== 'test') return null;
  const deadline = order ? Number(payload.deadlineAt) : now + 60000;
  if (!Number.isFinite(deadline) || deadline <= now || (order && !payload.orderId)) return null;
  return { token, data: { type: payload.type, orderId: order ? String(payload.orderId).slice(0,120) : '', title: order ? 'NEW ORDER — TOWN PIZZA PLANET' : 'TPP native alert test', body: order ? 'Open TPP Owner to review the pending order.' : 'Native order alert received.', sentAt: String(now), createdAt: String(Number(payload.createdAt)||now), deadlineAt: String(deadline) }, android: { priority:'high', ttl: Math.min(60000, deadline-now), restrictedPackageName:PACKAGE } };
}
function createService({ env=process.env, getDb, clock=Date.now, getMessaging, log=console }={}) {
  let messaging;
  const epoch = () => crypto.createHmac('sha256', String(env.ADMIN_PASSWORD||'')).update('tpp-native-alert-v157').digest('hex');
  function collections() { const db = getDb(); if (!db) throw Error('Native alert database unavailable'); return {devices:db.collection('owner_native_devices_v157'),sessions:db.collection('owner_sessions_v156')}; }
  function ready() { return enabled(env) && (!!getMessaging || !!env.TPP_FIREBASE_SERVICE_ACCOUNT_JSON); }
  function client() {
    if (!ready()) throw Error('Native alerts are not configured');
    if (getMessaging) return getMessaging();
    if (!messaging) {
      const {initializeApp,cert,getApps}=require('firebase-admin/app');
      const {getMessaging: messagingFor}=require('firebase-admin/messaging');
      const account=JSON.parse(env.TPP_FIREBASE_SERVICE_ACCOUNT_JSON);
      if (!account.project_id || !account.client_email || !account.private_key) throw Error('Invalid Firebase service account');
      const app=getApps().find(x=>x.name==='tpp-native-v157')||initializeApp({credential:cert(account),projectId:account.project_id},'tpp-native-v157');
      messaging=messagingFor(app);
    }
    return messaging;
  }
  async function register(session, body) {
    if (!ready()) throw Error('Native alerts are not configured');
    if (!session?._id || +session.expiresAt <= clock() || !validId(body?.deviceId) || !validToken(body?.token)) throw Error('Invalid device registration');
    const {devices}=collections();
    await devices.updateOne({_id:body.deviceId},{$set:{token:body.token,sessionId:session._id,authEpoch:epoch(),updatedAt:new Date(clock()),expiresAt:new Date(+session.expiresAt)}},{upsert:true});
    return true;
  }
  async function unregister(session,id) { if (!validId(id)) throw Error('Invalid device'); await collections().devices.deleteOne({_id:id,sessionId:session._id}); }
  async function activeDevices(id,sessionId) {
    const {devices,sessions}=collections(); const now=new Date(clock());
    const filter={authEpoch:epoch(),expiresAt:{$gt:now}}; if(id)filter._id=id; if(sessionId)filter.sessionId=sessionId;
    const list=await devices.find(filter).sort({updatedAt:-1}).limit(20).toArray();
    const ids=[...new Set(list.map(x=>x.sessionId))];
    if(!ids.length)return [];
    const live=await sessions.find({_id:{$in:ids},expiresAt:{$gt:now}},{projection:{_id:1}}).toArray();
    const allowed=new Set(live.map(x=>x._id));
    return list.filter(x=>allowed.has(x.sessionId));
  }
  async function send(payload,id,sessionId) {
    if (!ready())return 0;
    try {
      const list=await activeDevices(id,sessionId); if(!list.length)return 0;
      const sender=client();
      const result=await Promise.all(list.map(async d=>{
        const message=makeMessage(d.token,payload,clock()); if(!message)return false;
        try{await sender.send(message);return true;}catch(e){
          const code=String(e?.code||'unknown');log.warn('Native FCM send failed:',/^[a-z0-9/-]{1,100}$/i.test(code)?code:'unknown');
          if(code==='messaging/registration-token-not-registered')await collections().devices.deleteOne({_id:d._id,token:d.token}).catch(()=>{});
          return false;
        }
      }));
      const sent=result.filter(Boolean).length;log.info(`Native FCM accepted: ${sent}/${list.length}`);return sent;
    } catch {log.warn('Native FCM unavailable; existing web alerts remain active');return 0;}
  }
  function install(app, requireAuth) {
    app.post('/api/native-alerts/register',requireAuth,async(req,res)=>{try{await register(req.adminSession,req.body);res.json({success:true});}catch{res.status(ready()?400:503).json({success:false,error:ready()?'Registration failed':'Native alerts not configured'});}});
    app.post('/api/native-alerts/unregister',requireAuth,async(req,res)=>{try{await unregister(req.adminSession,req.body?.deviceId);res.json({success:true});}catch{res.status(400).json({success:false,error:'Unregister failed'});}});
    app.post('/api/native-alerts/test',requireAuth,async(req,res)=>{
      if(!ready())return res.status(503).json({success:false,error:'Native alerts not configured'});
      const id=req.body?.deviceId,sessionId=req.adminSession._id;
      if(!validId(id))return res.status(400).json({success:false,error:'Invalid device'});
      try{if(!(await activeDevices(id,sessionId)).length)return res.status(409).json({success:false,error:'Enable native alerts first'});
        if(req.body?.delayed===true){setTimeout(()=>send({type:'test'},id,sessionId),15000);return res.json({success:true,scheduled:true,delaySeconds:15});}
        const sent=await send({type:'test'},id,sessionId);return res.json({success:sent>0,sent});
      }catch{res.status(503).json({success:false,error:'Native test unavailable'});}
    });
  }
  return {ready,register,unregister,activeDevices,send,install};
}
const service=createService({getDb:()=>{const db=require('../db/database');return db.getDatabaseMode()==='mongo'?db.getMongoose()?.connection?.db:null;}});
module.exports={...service,createService,makeMessage,enabled,PACKAGE};
