/* TPP_FOUNDATION_V12104 */
'use strict';
const statuses=new Set(['received','accepted','preparing','ready','out_for_delivery','delivered','cancelled']);
const iso=v=>{if(typeof v!=='string'&&!(v instanceof Date))return null;const t=Date.parse(v);return Number.isFinite(t)?new Date(t).toISOString():null;};
function normalize(v){const events=Array.isArray(v?.events)?v.events.filter(e=>statuses.has(e?.status)&&iso(e.at)).map(e=>({status:e.status,at:iso(e.at)})):[];return {events:events.slice(-128),truncated:!!v?.truncated||events.length>128};}
function record(v,status,at){const out=normalize(v);if(!statuses.has(status)||!iso(at)||out.events.at(-1)?.status===status)return out;out.events.push({status,at:iso(at)});if(out.events.length>128){out.events.shift();out.truncated=true;}return out;}
module.exports={record,normalize,iso,statuses};
