/* TPP V15: uploaded images persist in MongoDB; file mode is for local testing. */
'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const MAX_BYTES=5*1024*1024;
const TYPES={jpeg:'.jpg',png:'.png',webp:'.webp'};
const validName=n=>typeof n==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,200}\.(?:jpe?g|png|webp)$/i.test(n);
function bad(message){return Object.assign(new Error(message),{status:400});}
function detect(b){if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';if(b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255)return 'jpeg';if(b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'webp';return null;}
function decode(input){const data=typeof input.data==='string'?input.data:'';if(data.length>Math.ceil(MAX_BYTES/3)*4+100)throw bad('Image must be 5 MB or smaller.');const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(data);if(!m||m[2].length%4!==0)throw bad('Upload a JPEG, PNG or WebP image.');const b=Buffer.from(m[2],'base64');const type=detect(b);if(!type||type!==m[1].toLowerCase()||b.toString('base64')!==m[2])throw bad('Image format is invalid or does not match its declared type.');if(b.length>MAX_BYTES)throw bad('Image must be 5 MB or smaller.');const base=String(input.name||'image').replace(/\.[^.]*$/,'').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,80)||'image';return {name:base+'-'+Date.now()+'-'+crypto.randomBytes(8).toString('hex')+TYPES[type],mime:'image/'+type,data:b,size:b.length};}
function defaultModel(){const db=require('../db/database');if(db.getDatabaseMode()!=='mongo'){if(process.env.NODE_ENV==='production'||process.env.RENDER==='true'||process.env.RENDER_SERVICE_ID)throw Error('Production image storage requires MongoDB');return null;}const m=db.getMongoose();if(!m||m.connection.readyState!==1)throw Error('Image database unavailable');return m.models.TPP_UploadV15||m.model('TPP_UploadV15',new m.Schema({_id:String,mime:String,data:Buffer,size:Number},{collection:'uploaded_images_v15',versionKey:false}));}
function createStore({dir=path.join(process.cwd(),'public','uploads'),model=defaultModel}={}){
 const meta=(name,size)=>({name,path:'/uploads/'+name,size});
 async function save(input){const x=decode(input),M=model();if(M){await M.create({_id:x.name,mime:x.mime,data:x.data,size:x.size});}else{await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,x.name),x.data,{flag:'wx'});}return meta(x.name,x.size);}
 async function get(name){if(!validName(name))return null;const M=model();if(!M)return null;const x=await M.findById(name);return x?{mime:x.mime,data:Buffer.from(x.data)}:null;}
 async function exists(name){if(!validName(name))return false;const M=model();if(M&&await M.exists({_id:name}))return true;try{return (await fs.stat(path.join(dir,name))).isFile();}catch(e){if(e.code==='ENOENT')return false;throw e;}}
 async function list(){const M=model(),found=new Map();let names=[];try{names=await fs.readdir(dir,{withFileTypes:true});}catch(e){if(e.code!=='ENOENT')throw e;}for(const item of names){if(item.isFile()&&validName(item.name)){const stat=await fs.stat(path.join(dir,item.name));found.set(item.name,meta(item.name,stat.size));}}if(M){for(const x of await M.find({},'_id size').lean())found.set(x._id,meta(x._id,x.size));}return [...found.values()].sort((a,b)=>a.name.localeCompare(b.name));}
 async function remove(name){if(!validName(name))throw bad('Invalid image name.');const M=model();if(M)await M.deleteOne({_id:name});try{await fs.unlink(path.join(dir,name));}catch(e){if(e.code!=='ENOENT')throw e;}}
 return {save,get,list,remove,exists};
}
module.exports={...createStore(),createStore,decode,validName,MAX_BYTES};
