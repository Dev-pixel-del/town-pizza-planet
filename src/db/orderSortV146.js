/* TPP_ORDER_SORT_V146 */
function newestPlaced(a,b){
 const time=o=>{const v=o?.created_at??o?.createdAt;return typeof v==='number'?v:typeof v==='string'&&v.trim()?Date.parse(v):NaN;};
 const x=time(a),y=time(b),vx=Number.isFinite(x),vy=Number.isFinite(y);
 if(vx!==vy)return vx?-1:1;
 if(vx&&x!==y)return y-x;
 return String(b?.order_id??b?.id??'').localeCompare(String(a?.order_id??a?.id??''),'en',{numeric:true});
}
module.exports={newestPlaced};
