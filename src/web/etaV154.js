/* TPP V15.4 — coarse GPS-based estimate, never a road route or traffic prediction */
'use strict';
const valid=p=>p&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lng)&&Math.abs(p.lng)<=180;
function distanceKm(a,b){if(!valid(a)||!valid(b))return null;const r=Math.PI/180;const h=Math.sin((b.lat-a.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lng-a.lng)*r/2)**2;return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));}
function roughEta(d,now=Date.now()){
 if(!d.active||!d.dispatched||d.gpsState!=='live'||!valid(d.rider)||!valid(d.destination))return null;
 const age=now-Date.parse(d.rider.at);if(!Number.isFinite(age)||age<0||age>60000||!Number.isFinite(d.rider.accuracy)||d.rider.accuracy<0||d.rider.accuracy>150)return null;
 const km=distanceKm(d.rider,d.destination);if(km===null||km>30)return null;
 // Assumed travel speed and detour range; not calibrated to real traffic. Allow handoff time.
 const min=Math.max(2,Math.ceil(km*1.15/28*60+2));const max=Math.max(min+2,Math.ceil(km*1.65/12*60+4));
 return {min,max,kind:'rough_distance',at:new Date(now).toISOString()};
}
module.exports={distanceKm,roughEta};
