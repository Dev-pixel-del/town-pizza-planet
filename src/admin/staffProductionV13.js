/* TPP_PRODUCTION_AUTH_V13 — staff-only durable credentials, no external service */
'use strict';
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const derive=promisify(crypto.scrypt);
const roles=['manager','kitchen','cashier','driver','marketing'];
const random=()=>crypto.randomBytes(32).toString('hex');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
const validToken=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const passwordOk=p=>typeof p==='string'&&p.length>=12&&p.length<=128;
const pub=a=>({id:a.id,username:a.username,name:a.name,role:a.role,driverId:a.driverId,active:a.active,createdAt:a.createdAt});
function mode(env=process.env){
 if(env.TPP_PRODUCTION_STAFF!=='1')return false;
 if(env.TPP_STAGING==='1'){try{require('../db/reliabilityV152').checkStaging(env);return env.TPP_PUBLIC_ORIGIN==='http://localhost:3100';}catch{return false;}}
 return env.NODE_ENV==='production'||env.RENDER==='true'||Boolean(env.RENDER_SERVICE_ID);
}
function secure(req){return (mode()&&process.env.TPP_STAGING!=='1')||req.secure===true;}
function createStore(repo,clock=Date.now){
 const sessions=new Map(),attempts=new Map();let pending=0,writing=false;
 const prune=()=>{const n=clock();for(const [k,v] of sessions)if(v.until<=n)sessions.delete(k);for(const [k,v] of attempts)if(n-v.at>=600000)attempts.delete(k);};
 async function kdf(p,salt){if(pending>=3)throw Error('Authentication busy. Try later.');pending++;try{return await derive(p,salt,64);}finally{pending--;}}
 function revoke(id){for(const [k,v] of sessions)if(v.id===id)sessions.delete(k);}
 async function save(b,id){if(writing)throw Error('Staff update busy. Try again.');writing=true;try{
  const username=String(b.username||'').trim().toLowerCase(),name=String(b.name||'').trim(),role=b.role,driverId=role==='driver'?String(b.driverId||''):'';
  if(!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)||name.length<2||name.length>80||!roles.includes(role)||(role==='driver'&&(!driverId||driverId.length>128)))throw Error('Valid username, name, role and driver link required.');
  const prior=id?await repo.byId(id):null;if(id&&!prior)throw Error('Staff member not found.');if(!prior&&await repo.count()>=100)throw Error('Staff limit reached.');
  const duplicate=await repo.byName(username);if(duplicate&&duplicate.id!==id)throw Error('Username already exists.');
  let secret={};if(!prior||b.password){if(!passwordOk(b.password))throw Error('Password must be 12–128 characters.');const salt=random();secret={salt,hash:(await kdf(b.password,salt)).toString('hex')};}
  const a={...prior,...secret,id:prior?.id||random(),createdAt:prior?.createdAt||new Date(clock()).toISOString(),username,name,role,driverId,active:b.active===true,revision:random()};
  // Atomic per-record update; revision change invalidates every existing session.
  try{await repo.save(a,prior?.revision);}catch(e){if(e.code===11000)throw Error('Username already exists.');throw Error('Staff update failed. Refresh and retry.');}revoke(a.id);return pub(a);
 }finally{writing=false;}}
 async function login(u,p,ip){prune();u=typeof u==='string'?u.trim().toLowerCase().slice(0,128):'';const keys=['global','ip:'+String(ip).slice(0,128),'user:'+u];const limits=[120,40,7];if(sessions.size>=1000||attempts.size>=3000||keys.some((k,i)=>(attempts.get(k)?.count||0)>=limits[i]))throw Error('Too many attempts. Try later.');
  // Reserve attempt slots before asynchronous hashing to prevent parallel bypass.
  for(const k of keys){const a=attempts.get(k)||{at:clock(),count:0};a.count++;attempts.set(k,a);}
  const a=await repo.byName(u);const calculated=await kdf(typeof p==='string'&&p.length<=128?p:'',a?.salt||'dummy-production-staff');const expected=typeof a?.hash==='string'&&/^[a-f0-9]{128}$/.test(a.hash)?Buffer.from(a.hash,'hex'):Buffer.alloc(64);const match=crypto.timingSafeEqual(calculated,expected);
  if(!a||!a.active||!match)throw Error('Invalid credentials.');const current=await repo.byId(a.id);if(!current?.active||current.revision!==a.revision)throw Error('Invalid credentials.');attempts.delete(keys[2]);if(sessions.size>=1000)throw Error('Too many attempts. Try later.');const token=random();sessions.set(digest(token),{id:a.id,rev:a.revision,until:clock()+8*3600000});return {token,staff:pub(a)};
 }
 async function session(t){prune();if(!validToken(t))return null;const key=digest(t),s=sessions.get(key);if(!s)return null;const a=await repo.byId(s.id);if(!a?.active||a.revision!==s.rev||sessions.get(key)!==s||s.until<=clock()){sessions.delete(key);return null;}return pub(a);}
 function logout(t){if(validToken(t))sessions.delete(digest(t));}
 return {save,login,session,logout,list:async()=> (await repo.list()).map(pub)};
}
let instance,model;
async function initialize(){if(!mode())return;const db=require('../db/database');if(db.getDatabaseMode()!=='mongo')throw Error('Production staff requires connected MongoDB.');const m=db.getMongoose();if(!m||m.connection.readyState!==1)throw Error('Staff database not connected.');const schema=new m.Schema({id:{type:String,required:true,unique:true},username:{type:String,required:true,unique:true},name:String,role:String,driverId:String,active:Boolean,createdAt:String,salt:String,hash:String,revision:String},{collection:'staff_credentials_v13',versionKey:false,strict:true,autoIndex:false});model=m.models.TPP_StaffCredentialsV13||m.model('TPP_StaffCredentialsV13',schema);await model.createIndexes();const repo={byId:id=>model.findOne({id}).lean(),byName:username=>model.findOne({username}).lean(),count:()=>model.countDocuments(),list:()=>model.find().limit(100).lean(),save:async(a,revision)=>{const {_id,...fields}=a;if(!revision){await model.create(fields);return;}const r=await model.updateOne({id:a.id,revision},{$set:fields});if(r.matchedCount!==1)throw Error('Concurrent staff update');}};instance=createStore(repo);}
function select(local){return mode()?{save:(...x)=>ready().save(...x),login:(...x)=>ready().login(...x),session:(...x)=>ready().session(...x),logout:(...x)=>ready().logout(...x),list:(...x)=>ready().list(...x)}:local;}
function ready(){if(!instance)throw Error('Staff store unavailable.');return instance;}
module.exports={mode,secure,createStore,initialize,select};
