'use strict';
const crypto=require('node:crypto');
const TTL_MS=90*24*60*60*1000;
const valid=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
function createStore({getCollection,password,allowMemory=false,clock=Date.now}){
 const memory=new Map();
 const digest=t=>crypto.createHmac('sha256',password).update('tpp-owner-v156:'+t).digest('hex');
 const col=()=>{const c=getCollection();if(!c&&!allowMemory)throw Error('Persistent owner sessions unavailable');return c;};
 async function issue(prior){
  const c=col(),now=clock(),token=crypto.randomBytes(32).toString('hex');
  const doc={_id:digest(token),createdAt:now,expiresAt:new Date(now+TTL_MS)};
  if(c){await c.deleteMany({expiresAt:{$lte:new Date(now)}});await c.insertOne(doc);if(valid(prior))await c.deleteOne({_id:digest(prior)});}
  else{for(const [id,d] of memory)if(+d.expiresAt<=now)memory.delete(id);memory.set(doc._id,doc);if(valid(prior))memory.delete(digest(prior));}
  return token;
 }
 async function find(token){if(!valid(token))return null;const c=col(),id=digest(token),now=clock();const d=c?await c.findOne({_id:id,expiresAt:{$gt:new Date(now)}}):memory.get(id);return d&&+d.expiresAt>now?d:null;}
 async function revoke(token){if(!valid(token))return;const c=col(),id=digest(token);if(c)await c.deleteOne({_id:id});else memory.delete(id);}
 return {issue,find,revoke};
}
function cookie(token,secure,maxAge=Math.floor(TTL_MS/1000)){return `tpp_admin_session=${token}; Max-Age=${maxAge}; HttpOnly; Path=/; SameSite=Lax${secure?'; Secure':''}`;}
module.exports={createStore,cookie,TTL_MS};
