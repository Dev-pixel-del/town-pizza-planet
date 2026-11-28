'use strict';
// TPP_STOREFRONT_V121 — settings are stored with the existing admin state.
const LANGS=['en','kn','hi','ur'], THEMES=['olive','burgundy','gold'], SECTIONS=['categories','offers','featured','collections'];
const defaults=()=>({theme:'olive',heroItem:'',heroImage:'',copy:Object.fromEntries(LANGS.map(l=>[l,{headline:'',subheadline:'',announcement:''}])),announcementEnabled:false,announcementStart:'',announcementEnd:'',featuredIds:[],sections:SECTIONS.slice(),showCollections:true,budget:199});
function clean(input={}){
 const d=defaults();if(!input||typeof input!=='object'||Array.isArray(input))return d;
 const str=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
 d.theme=THEMES.includes(input.theme)?input.theme:d.theme;d.heroItem=/^[A-Z0-9_-]{1,32}$/.test(input.heroItem||'')?input.heroItem:'';
 d.heroImage=typeof input.heroImage==='string'&&/^\/uploads\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp)$/i.test(input.heroImage)?input.heroImage:'';
 for(const l of LANGS){const c=input.copy?.[l];d.copy[l]={headline:str(c?.headline,70),subheadline:str(c?.subheadline,150),announcement:str(c?.announcement,180)};}
 d.announcementEnabled=input.announcementEnabled===true;
 for(const k of ['announcementStart','announcementEnd']){const v=str(input[k],40);if(v&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)))d[k]=new Date(v).toISOString();}
 if(Array.isArray(input.featuredIds))d.featuredIds=[...new Set(input.featuredIds.filter(x=>typeof x==='string'&&/^[A-Z0-9_-]{1,32}$/.test(x)))].slice(0,12);
 if(Array.isArray(input.sections))d.sections=[...new Set(input.sections.filter(x=>SECTIONS.includes(x))),...SECTIONS.filter(x=>!input.sections.includes(x))];
 d.showCollections=input.showCollections!==false;const budget=Number(input.budget);if(Number.isInteger(budget)&&budget>=50&&budget<=10000)d.budget=budget;
 return d;
}
function publicConfig(raw,now=Date.now()){const d=clean(raw);d.announcementEnabled=d.announcementEnabled&&(!d.announcementStart||now>=Date.parse(d.announcementStart))&&(!d.announcementEnd||now<Date.parse(d.announcementEnd));return d;}
function register(app,{requireAuth,getState,updateState,appendAudit,getCatalog}){
 const config=()=>clean(getState().settings?.storefrontV121);
 app.get('/api/storefront',(req,res)=>{res.setHeader('Cache-Control','no-store');res.json({success:true,storefront:publicConfig(config())});});
 app.get('/api/admin/storefront',requireAuth,(req,res)=>{res.setHeader('Cache-Control','no-store');res.json({success:true,storefront:config()});});
 app.put('/api/admin/storefront',requireAuth,async(req,res)=>{try{
 if(!req.body||typeof req.body!=='object'||Array.isArray(req.body))return res.status(400).json({success:false,error:'Invalid settings'});
 const d=clean(req.body);for(const k of ['announcementStart','announcementEnd'])if(req.body[k]&&!d[k])return res.status(400).json({success:false,error:'Invalid announcement date'});
 if(d.announcementStart&&d.announcementEnd&&Date.parse(d.announcementStart)>=Date.parse(d.announcementEnd))return res.status(400).json({success:false,error:'Announcement end must follow start'});
 const ids=new Set((getCatalog().categories||[]).flatMap(c=>c.items||[]).map(i=>i.id));if((d.heroItem&&!ids.has(d.heroItem))||d.featuredIds.some(x=>!ids.has(x)))return res.status(400).json({success:false,error:'Select existing menu dishes'});
 if(req.body.heroImage&&!d.heroImage)return res.status(400).json({success:false,error:'Select a valid uploaded image'});
 await updateState(s=>{s.settings=s.settings||{};s.settings.storefrontV121=d;return s;});await appendAudit('storefront.updated',{theme:d.theme,featuredCount:d.featuredIds.length});res.json({success:true,storefront:d});
 }catch(e){console.error('Storefront settings save:',e.message);res.status(500).json({success:false,error:'Could not save storefront settings'});}});
}
module.exports={clean,publicConfig,register};
