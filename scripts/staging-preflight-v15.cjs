'use strict';
require('node:dns').setServers(['1.1.1.1']);
const fs=require('node:fs');
const {checkStaging}=require('../src/db/reliabilityV152');
async function main(){
 checkStaging(process.env);
 if(process.env.TPP_STAGING!=='1')throw Error('Staging flag missing.');
 const dotenv=require('dotenv');
 if(fs.existsSync('.env')&&Object.keys(dotenv.parse(fs.readFileSync('.env'))).some(k=>k!=='ADMIN_PASSWORD'))throw Error('Unexpected .env keys: staging refused.');
 const {MongoClient}=require('mongodb');
 const c=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
 try{await c.connect();const db=c.db('tpp_staging');const probe=db.collection('tpp_v152_probe');const id=require('node:crypto').randomUUID();await probe.insertOne({_id:id,kind:'synthetic'});try{if(!await probe.findOne({_id:id}))throw Error('Probe read failed');}finally{await probe.deleteOne({_id:id});}console.log('PASS: staging MongoDB read/write/delete; synthetic probe only.');}finally{await c.close();}
}
main().catch(e=>{console.error(JSON.stringify({name:e.name,code:e.code,codeName:e.codeName,cause:e.cause?.code,topology:e.reason?.type,auth:/auth|SCRAM/i.test(e.message),dns:/querySrv|queryTxt|ENOTFOUND|ECONNREFUSED/i.test(e.message),config:/Unsafe staging|Unexpected .env|Staging flag|Staging requires/.test(e.message)}));console.error('FAIL: staging configuration or MongoDB permissions/connectivity. No production connection was attempted.');process.exitCode=1;});
