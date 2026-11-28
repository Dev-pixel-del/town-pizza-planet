/* TPP_CUSTOMER_FLOW_V14_1 — customer-only presentation and browser history */
(function(){
 'use strict';
 if(window.__tppCustomerFlowV141)return;
 window.__tppCustomerFlowV141=true;
 const root=document.getElementById('app');
 if(!root||typeof state!=='object'||typeof render!=='function'||typeof renderView!=='function')return;
 const marker='tppCustomerFlow141';
 const browsing=new Set(['home','menu','bestsellers','combos','family','search']);
 const restoreViews=new Set([...browsing,'checkout','tracking','language','account','profile','rewards']);
 const clean=x=>typeof x==='string'?x.slice(0,200):'';
 let current=null,restoring=false,scheduled=false,serial=0;
 const scrolls=new Map();
 const nextId=()=>Date.now().toString(36)+'-'+(++serial);
 const snapshot=()=>({view:clean(state.view),category:state.view==='menu'?clean(state.category):'',filter:state.view==='menu'?clean(state.filter)||'all':'all',menuSpecial:state.view==='menu'?clean(state.menuSpecial):'',search:['menu','search'].includes(state.view)?clean(state.search):'',vegMode:state.vegMode===true,nonVegMode:state.nonVegMode===true});
 const key=s=>JSON.stringify([s.view,s.category,s.filter,s.menuSpecial,s.view==='search'?s.search:'',s.vegMode,s.nonVegMode]);
 function saveScroll(){if(!current)return;scrolls.set(current.id,window.scrollY||0);if(scrolls.size>120)scrolls.delete(scrolls.keys().next().value);}
 function record(){
  if(restoring||!state.catalog)return;
  const s=snapshot();if(!s.view)return;
  try{
   if(!current){current={id:nextId(),route:s};history.replaceState({...history.state,[marker]:current},'');return;}
   if(key(current.route)===key(s))return; // Catalog refreshes and same-view renders do not add history.
   const entry={id:nextId(),route:s};
   // Do not retain a submitted checkout as the immediate Back destination.
   if(s.view==='tracking'&&current.route.view==='checkout')history.replaceState({...history.state,[marker]:entry},'');
   else history.pushState({[marker]:entry},'');
   current=entry;
  }catch(e){console.warn('Customer navigation history unavailable:',e.message);}
 }
 function restore(e){
  const entry=e.state?.[marker];if(!entry||!entry.route||!state.catalog)return;
  saveScroll();restoring=true;current=entry;
  try{
   const s=entry.route;let v=restoreViews.has(s.view)?s.view:'home';
   if(v==='checkout'&&!state.cart?.length)v='home';
   if(v==='tracking'&&!state.lastOrder?.order_id)v='home';
   if(typeof closeCart==='function')closeCart();
   if(typeof closePizzaCustomizer==='function')closePizzaCustomizer();
   if(typeof closeWaterCustomizer==='function')closeWaterCustomizer();
   if(typeof closeLanguageModal==='function')closeLanguageModal();
   state.view=v;state.category=(state.catalog.categories||[]).some(c=>c.key===s.category)?s.category:null;
   state.filter=['all','veg','nonveg','under300'].includes(s.filter)?s.filter:'all';
   state.menuSpecial=['combos','family'].includes(s.menuSpecial)?s.menuSpecial:null;
   state.search=clean(s.search);state.vegMode=s.vegMode===true;state.nonVegMode=!state.vegMode&&s.nonVegMode===true;
   try{localStorage.setItem('tpp_veg_mode',String(state.vegMode));localStorage.setItem('tpp_nonveg_mode',String(state.nonVegMode));}catch{}
   renderView(false);
   current={id:entry.id,route:snapshot()};history.replaceState({...history.state,[marker]:current},'');
   const y=scrolls.get(entry.id)||0;requestAnimationFrame(()=>requestAnimationFrame(()=>window.scrollTo({top:y,behavior:'instant'})));
  }catch(err){console.warn('Customer Back navigation:',err.message);}
  finally{restoring=false;schedule();}
 }
 const normalize=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
 function cardFor(button,heading){
  for(let n=button.parentElement;n&&n!==root;n=n.parentElement){
   const headings=Array.from(n.querySelectorAll('h1,h2,h3,h4')).map(h=>normalize(h.textContent));
   if(headings.some(heading)&&!headings.some(h=>h.includes('planet smart intelligence')&&!heading(h))&&!headings.some(h=>h.includes('build a meal')&&!heading(h)))return n;
  }
  return null;
 }
 function layout(){
  document.getElementById('tppInstallAppBtn')?.remove();
  if(state.view!=='home')return;
  const buttons=Array.from(root.querySelectorAll('button,a'));
  const meal=buttons.find(b=>normalize(b.textContent)==='open meal planner');
  const smart=buttons.find(b=>normalize(b.textContent)==='open smart assistant');
  const cards=[meal&&cardFor(meal,h=>h.includes('build a meal')&&h.includes('group basket')),smart&&cardFor(smart,h=>h==='planet smart intelligence')].filter(Boolean);
  const view=root.querySelector(':scope > .view-enter')||root;
  // Use the outer rendered view, not a narrow nested menu grid. Move existing nodes, preserving handlers.
  const target=cards.every(c=>view.contains(c))?view:root;
  const install=root.querySelector('#tppInstallCard');
  const ordered=[install,...cards].filter((c,i,a)=>c&&a.indexOf(c)===i&&!c.contains(target));
  const tail=Array.from(target.children).slice(-ordered.length);
  if(ordered.length&&(!ordered.every((c,i)=>tail[i]===c)))for(const c of ordered)target.appendChild(c);
 }
 function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;layout();record();});}
 // The existing app renders asynchronously and has earlier render wrappers. Preserve their behavior.
 const originalRender=render;
 render=function(...args){const result=originalRender.apply(this,args);schedule();return result;};
 // A user navigation may update the DOM without calling render (older homepage add-ons).
 new MutationObserver(schedule).observe(root,{childList:true,subtree:true});
 document.addEventListener('click',saveScroll,true);
 window.addEventListener('popstate',restore);
 try{history.scrollRestoration='manual';}catch{}
 schedule();
})();
