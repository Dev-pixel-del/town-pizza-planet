/* TPP_ACCOUNTS_V125 — local-only test accounts, no SMS provider */
'use strict';
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const random=()=>crypto.randomBytes(32).toString('hex');
const phoneOf=x=>String(x||'').replace(/\D/g,'');
const validPhone=x=>/^\d{10,15}$/.test(x);
const localEnabled=()=>process.env.TPP_LOCAL_OTP==='1'&&!process.env.MONGODB_URI&&process.env.NODE_ENV!=='production'&&!process.env.RENDER&&!process.env.RENDER_SERVICE_ID; /* TPP_PRODUCTION_AUTH_V13 — guest-only production */
function localRequest(req){return localEnabled()&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)&&/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(String(req.headers.host||''))&&!req.headers['x-forwarded-for']&&!req.headers['x-forwarded-host'];}
function createAccounts({file=path.join(process.cwd(),'data','customer-accounts-v125.local.json'),clock=Date.now,codeSink=(id,code)=>console.log('[LOCAL OTP TEST] Challenge '+id.slice(0,8)+' code: '+code)}={}){
 const challenges=new Map(),sessions=new Map();let sends=[];
 function read(){if(!fs.existsSync(file))return {accounts:[]};const d=JSON.parse(fs.readFileSync(file,'utf8'));if(!Array.isArray(d.accounts))throw Error('Account store invalid');return d;}
 function write(d){fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.'+random()+'.tmp';try{fs.writeFileSync(tmp,JSON.stringify(d,null,2),{mode:0o600});fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}}
 function prune(){const now=clock();for(const [id,x] of challenges)if(x.expires<=now)challenges.delete(id);for(const [id,x] of sessions)if(x.expires<=now)sessions.delete(id);sends=sends.filter(x=>now-x.at<3600000);}
 function issue(phone,device){prune();if(!validPhone(phone)||!device)throw Error('Enter a valid phone number.');const now=clock();if(sends.length>=30||sends.filter(x=>x.phone===phone).length>=5||sends.some(x=>x.phone===phone&&now-x.at<60000))throw Error('Too many requests. Wait before requesting another code.');for(const [id,x] of challenges)if(x.phone===phone&&x.device===device)challenges.delete(id);const id=random(),code=String(crypto.randomInt(100000,1000000)),salt=random();challenges.set(id,{phone,device,salt,digest:hash(salt+code),expires:now+5*60000,tries:0});sends.push({phone,at:now});codeSink(id,code);return {challenge:id,expiresIn:300};}
 function verify(id,code,device){prune();const x=challenges.get(id);if(!x||x.device!==device||x.tries>=5)throw Error('Code expired or invalid. Request a new code.');x.tries++;if(!/^\d{6}$/.test(code)||!crypto.timingSafeEqual(Buffer.from(x.digest,'hex'),Buffer.from(hash(x.salt+code),'hex'))){if(x.tries>=5)challenges.delete(id);throw Error('Incorrect code.');}challenges.delete(id);const d=read();let a=d.accounts.find(a=>a.phone===x.phone);if(!a){a={id:random(),phone:x.phone,name:'',diet:'any',addresses:[],createdAt:new Date(clock()).toISOString(),testOnly:true};d.accounts.push(a);write(d);}const token=random();sessions.set(hash(token),{id:a.id,expires:clock()+12*3600000});return {token,account:a};}
 function session(token){prune();if(!/^[a-f0-9]{64}$/.test(token||''))return null;const s=sessions.get(hash(token));return s?read().accounts.find(a=>a.id===s.id)||null:null;}
 function revoke(token){if(token)sessions.delete(hash(token));}
 function profile(id,input,zones){const d=read(),a=d.accounts.find(a=>a.id===id);if(!a)throw Error('Sign in again.');const name=String(input.name||'').trim();if(name.length<2||name.length>80)throw Error('Enter a name of 2–80 characters.');if(!['any','veg','nonveg'].includes(input.diet))throw Error('Invalid preference.');if(!Array.isArray(input.addresses)||input.addresses.length>10)throw Error('Maximum 10 addresses.');const text=(x,max,required=false)=>{if(typeof x!=='string'||x.length>max||required&&!x.trim())throw Error('Invalid address field.');return x.trim();};const addresses=input.addresses.map(x=>{const zone=text(x.zone,80,true);if(!zones.has(zone))throw Error('Choose a valid delivery area.');return {id:/^[a-f0-9]{32,64}$/.test(x.id||'')?x.id:random(),label:text(x.label,35,true),house:text(x.house,120,true),street:text(x.street,120,true),landmark:text(x.landmark||'',120),zone};});if(new Set(addresses.map(x=>x.id)).size!==addresses.length)throw Error('Duplicate address.');Object.assign(a,{name,diet:input.diet,addresses});write(d);return a;}
 return {issue,verify,session,revoke,profile};
}
const service=createAccounts();
const cookie=(req,name)=>String(req.headers.cookie||'').match(new RegExp('(?:^|;\\s*)'+name+'=([a-f0-9]{64})(?:;|$)'))?.[1]||'';
function middleware(req,res,next){req.tppAccount=null;if(localRequest(req)){try{req.tppAccount=service.session(cookie(req,'tpp_account_v125'));}catch(e){console.error('Account store unavailable');}}next();}
function owns(order,req,phone,guestOwns){if(!order)return false;if(order.customer_account_id||req.tppAccount)return !!req.tppAccount&&order.customer_account_id===req.tppAccount.id&&phoneOf(order.user_id?.split('@')[0])===phone&&req.tppAccount.phone===phone;return guestOwns(order,req,phone);}
function register(router,{getCatalog,getAllOrders,publicOrder}){
 const fail=(res,status,msg)=>res.status(status).json({success:false,error:msg});
 const guard=(req,res,next)=>{if(!localRequest(req))return fail(res,503,'Customer accounts are not enabled. Guest checkout is available.');if(req.method!=='GET'&&(req.headers['x-tpp-account-action']!=='1'||req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`&&req.headers.origin!==`https://${req.headers.host}`))return fail(res,403,'Invalid account request.');next();};
 const auth=(req,res,next)=>req.tppAccount?next():fail(res,401,'Please sign in.');
 const wrap=fn=>(req,res)=>{try{fn(req,res);}catch(e){fail(res,400,e.message);}};
 const pub=a=>({phone:a.phone,name:a.name,diet:a.diet,addresses:a.addresses,testOnly:true});
 const set=(res,name,value,max)=>res.append('Set-Cookie',`${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${max}`);
 router.get('/account', (req,res)=>res.json({success:true,enabled:localRequest(req),account:req.tppAccount?pub(req.tppAccount):null}));
 router.post('/account/otp',guard,wrap((req,res)=>res.json({success:true,...service.issue(phoneOf(req.body?.phone),req.tppDevice)})));
 router.post('/account/verify',guard,wrap((req,res)=>{const x=service.verify(String(req.body?.challenge||''),String(req.body?.code||''),req.tppDevice);service.revoke(cookie(req,'tpp_account_v125'));set(res,'tpp_account_v125',x.token,43200);res.json({success:true,account:pub(x.account)});}));
 router.post('/account/logout',guard,wrap((req,res)=>{service.revoke(cookie(req,'tpp_account_v125'));set(res,'tpp_account_v125','',0);set(res,'tpp_customer_device','',0);res.json({success:true});}));
 router.put('/account/profile',guard,auth,wrap((req,res)=>{const zones=new Set(getCatalog().deliveryZones.map(z=>z.id));res.json({success:true,account:pub(service.profile(req.tppAccount.id,req.body||{},zones))});}));
 router.get('/account/orders',guard,auth,wrap((req,res)=>res.json({success:true,orders:getAllOrders().filter(o=>o.customer_account_id===req.tppAccount.id&&phoneOf(o.user_id?.split('@')[0])===req.tppAccount.phone).slice(0,50).map(publicOrder)})));
}
module.exports={createAccounts,localRequest,middleware,owns,register};
