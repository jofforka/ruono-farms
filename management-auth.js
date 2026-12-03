import {mountReturns} from './management-returns.js?v=1';
import {mountBilling} from './management-billing.js?v=1';
import {mountDeveloper} from './management-developer.js?v=1';
import {mountAccountingReport,mountPayoutCorrections} from './management-accounting.js?v=1';
import {mountDelivery} from './management-delivery.js?v=1';
import {mountEarnings} from './management-earnings.js?v=2';
import {mountVariantControls,mountFinanceReadiness} from './management-release-controls.js?v=1';
import {mountSettlement} from './management-settlement.js?v=1';
import {mountContribution} from './management-contribution.js?v=1';
import {mountPromotions} from './management-promotions.js?v=1';
import {mountOperations} from './management-operations.js?v=1';
import {mountStockLoss} from './management-stock-loss.js?v=1';
import {mountMarketRequests} from './management-market.js?v=2';
import {mountPayments} from './management-payments.js?v=1';
import {mountValuation} from './management-valuation.js?v=1';
import {mountSuppliers} from './management-suppliers.js?v=1';
import {request} from './commerce-api.js';
import {mountInvestors} from './management-investors.js?v=3';
import {mountSiteContent} from './management-site.js?v=3';
import {mountReports} from './management-reports.js?v=2';
import {mountFinance} from './management-finance.js?v=1';
import {mountCatalogue} from './management-catalogue.js?v=6';
import {mountPOS} from './management-pos.js?v=2';
const base = 'https://vfdhiovzzuaaqnsaithj.supabase.co';
const key = 'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W';
const form = document.getElementById('management-login');
const status = document.getElementById('management-status');
const panel = document.getElementById('management-profile');
const logout = document.getElementById('management-logout');
const modules = {
 super_admin:['Investors','Earnings and payouts','Accounting reports','Payout corrections','Business reports','Products','Ruono Specials','Market requests','Promotions','Delivery settings','Storefront configuration','Backend configuration','Staff permissions','Security and audit','Point of sale','Sales','Inventory','Inventory valuation','Inventory controls','Stock losses','Suppliers','Finance','Billing and invoices','Payment reconciliation','Settlement review','Stock returns','Transaction contribution','Finance readiness','Dispatch','Delivery assignments'],
 owner:['Investors','Earnings and payouts','Accounting reports','Payout corrections','Storefront configuration','Products','Ruono Specials','Market requests','Promotions','Delivery settings','Business reports','Staff management','Approvals','Point of sale','Sales','Inventory','Inventory valuation','Inventory controls','Stock losses','Suppliers','Finance','Billing and invoices','Payment reconciliation','Settlement review','Stock returns','Transaction contribution','Finance readiness','Dispatch','Delivery assignments'],
 operations_staff:['Point of sale','Sales','Inventory','Finance','Delivery assignments']
};
let viewSequence=0;
let currentRole;
async function openModule(name,button) {
 const seq=++viewSequence;
 const target=document.getElementById('management-content');
 for(const b of document.querySelectorAll('.management-nav-group button')) b.setAttribute('aria-current',b===button?'page':'false');
 target.replaceChildren();
 const heading=document.createElement('h2');heading.textContent=name;target.append(heading);
 const note=document.createElement('p');target.append(note);
 if(name==='Backend configuration'||name==='Security and audit'){if(currentRole!=='super_admin')return;note.remove();await mountDeveloper(target,session.access_token,()=>seq===viewSequence&&!!session,name==='Backend configuration'?'status':'audit');return;}
 if(name==='Accounting reports'||name==='Payout corrections'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await (name==='Accounting reports'?mountAccountingReport:mountPayoutCorrections)(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Earnings and payouts'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountEarnings(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Delivery assignments'){note.remove();await mountDelivery(target,session.access_token,()=>seq===viewSequence&&!!session,currentRole);return;}
 if(name==='Investors'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountInvestors(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Storefront configuration'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountSiteContent(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Point of sale'){note.remove();await mountPOS(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(['Finance','Approvals','Sales'].includes(name)){note.remove();await mountFinance(target,session.access_token,()=>seq===viewSequence&&!!session,currentRole,name==='Sales'?'transactions':name==='Approvals'?'approvals':'expenses');return;}
 if(name==='Business reports'){if(!['owner','super_admin'].includes(currentRole)){note.textContent='Administrator access required.';return;}note.remove();mountReports(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 const groups={'Products':['products','categories'],'Ruono Specials':['hampers','festiveOffers','baskets','packaging'],'Delivery settings':['delivery']};
 if(Object.hasOwn(groups,name)){if(!['owner','super_admin'].includes(currentRole)){note.textContent='Administrator access required.';return;}note.remove();await mountCatalogue(target,session.access_token,()=>seq===viewSequence&&!!session,groups[name]);return;}
 if(name==='Promotions'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountPromotions(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Market requests'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountMarketRequests(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Settlement review'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountSettlement(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Stock returns'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountReturns(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Transaction contribution'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountContribution(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Billing and invoices'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountBilling(target,session.access_token,()=>seq===viewSequence&&!!session,currentRole);return;}
 if(name==='Payment reconciliation'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountPayments(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Stock losses'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountStockLoss(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Inventory controls'||name==='Finance readiness'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await (name==='Inventory controls'?mountVariantControls:mountFinanceReadiness)(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Inventory valuation'){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountValuation(target,session.access_token,()=>seq===viewSequence&&!!session);return;}
 if(name==='Suppliers'){
  note.remove();
  await mountSuppliers(target,session.access_token,()=>seq===viewSequence&&!!session);
  return;
 }
 if(['Staff management','Staff permissions','Dispatch'].includes(name)){if(!['owner','super_admin'].includes(currentRole))return;note.remove();await mountOperations(target,session.access_token,()=>seq===viewSequence&&!!session,name==='Dispatch'?'dispatch':'staff');return;}
 const staff=['Staff management','Staff permissions'].includes(name);
 if(name==='Inventory'){
 note.textContent='Loading live catalogue…';
 try{
 const response=await fetch(base+'/functions/v1/ruono-commerce/management/inventory',{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'});
 if(!response.ok)throw Error('Catalogue unavailable.');
 const data=await response.json();
 if(seq!==viewSequence||!session)return;
 const suppliers=currentRole==='operations_staff'?[]:await request('management/suppliers',{token:session.access_token});
 if(seq!==viewSequence||!session)return;
 const controls=new Map((await request('management/variant-controls',{token:session.access_token})).map(x=>[x.sku,x]));if(seq!==viewSequence||!session)return;
 const rows=data.products.flatMap(p=>p.variants.map(v=>({id:v.id,product:p.name,variant:v.name,stock:v.stock,price:v.priceKobo,level:controls.get(v.id)?.reorder_level??5})));
 note.textContent=currentRole==='operations_staff'?'Inventory monitoring only. Contact an administrator for stock changes.':'Full catalogue inventory. Enter counted opening stock for untracked variants, or record incoming stock for tracked variants.';
 const summary=document.createElement('div');summary.className='inventory-summary';
 for(const [label,value] of [['Total variants',rows.length],['Stock recorded',rows.filter(r=>r.stock!=null).length],['Awaiting count',rows.filter(r=>r.stock==null).length],['Low stock (reorder level)',rows.filter(r=>r.stock>0&&r.stock<=r.level).length],['Out of stock',rows.filter(r=>r.stock===0).length]]){const card=document.createElement('article');const number=document.createElement('strong');number.textContent=value;const caption=document.createElement('span');caption.textContent=label;card.append(number,caption);summary.append(card);}target.append(summary);
 const tools=document.createElement('div');tools.className='inventory-tools';target.append(tools);
 const filter=document.createElement('select');filter.setAttribute('aria-label','Stock status');for(const [value,label] of [['all','All variants'],['untracked','Awaiting count'],['tracked','Stock recorded'],['low','Low stock (reorder level)'],['zero','Out of stock']]){const option=document.createElement('option');option.value=value;option.textContent=label;filter.append(option);}
 const search=document.createElement('input');search.type='search';search.placeholder='Search products or variants';search.setAttribute('aria-label','Search inventory');tools.append(search,filter);
 const wrap=document.createElement('div');wrap.className='management-table';target.append(wrap);
 function draw(){wrap.replaceChildren();const table=document.createElement('table');const head=table.createTHead().insertRow();for(const label of ['Product','Variant','Stock','Price','Action']){const th=document.createElement('th');th.scope='col';th.textContent=label;head.append(th);}const body=table.createTBody();for(const row of rows.filter(r=>(r.product+' '+r.variant).toLowerCase().includes(search.value.toLowerCase())&&(filter.value==='all'||(filter.value==='untracked'&&r.stock==null)||(filter.value==='tracked'&&r.stock!=null)||(filter.value==='low'&&r.stock>0&&r.stock<=r.level)||(filter.value==='zero'&&r.stock===0)))){const tr=body.insertRow();for(const value of [row.product,row.variant,row.stock==null?'Untracked':row.stock===0?'0 · Out of stock':row.stock<=row.level?row.stock+' · Low':row.stock,row.price==null?'Enquire':new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(row.price/100)])tr.insertCell().textContent=value;const cell=tr.insertCell();if(currentRole==='operations_staff'){cell.textContent='View only';continue;}{const opening=row.stock==null;const entry=document.createElement('form');const qty=document.createElement('input');qty.type='number';qty.min=opening?'0':'1';qty.max='1000000000';qty.step='1';qty.required=true;qty.placeholder=opening?'Count':'Add qty';qty.setAttribute('aria-label','Opening stock for '+row.product+' '+row.variant);const save=document.createElement('button');save.type='submit';save.textContent=opening?'Set stock':'Restock';const reason=document.createElement('input');reason.placeholder='Delivery reference / reason';reason.setAttribute('aria-label','Restock reason');reason.minLength=3;reason.maxLength=200;entry.append(qty);if(!opening)entry.append(reason);const cost=document.createElement('input');cost.type='number';cost.min='0';cost.max='1000000000';cost.step='0.01';cost.placeholder='Unit cost ₦ (optional)';cost.setAttribute('aria-label','Verified unit acquisition cost in naira');const ref=document.createElement('input');ref.placeholder='Purchase reference';ref.setAttribute('aria-label','Purchase reference');ref.maxLength=200;const supplier=document.createElement('select');supplier.setAttribute('aria-label','Stock supplier');const unlinked=document.createElement('option');unlinked.value='';unlinked.textContent='No supplier selected';supplier.append(unlinked);for(const record of suppliers.filter(record=>record.active)){const option=document.createElement('option');option.value=record.id;option.textContent=record.name;supplier.append(option);}entry.append(cost,ref);if(!opening)entry.append(supplier);entry.append(save);cell.append(entry);let pending;entry.addEventListener('submit',async e=>{e.preventDefault();if(save.disabled||!session||!entry.reportValidity())return;const costed=cost.value!=='';const acquisition=!opening||costed;const reference=ref.value.trim()||reason.value.trim();if(acquisition&&(Number(qty.value)<=0||reference.length<3)){note.textContent='Stock acquisitions require a positive quantity and a reference of at least three characters.';return;}save.disabled=true;try{if(acquisition){pending??={requestId:crypto.randomUUID(),sku:row.id,quantity:Number(qty.value),revision:data.revision,unitCostKobo:costed?Math.round(Number(cost.value)*100):null,reference,kind:opening?'opening':'purchase',supplierId:supplier.value||null};for(const el of [qty,cost,ref,reason,supplier])el.disabled=true;}const res=await fetch(base+'/functions/v1/ruono-commerce/management/'+(acquisition?'acquire-stock':'opening-stock'),{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(acquisition?pending:{sku:row.id,quantity:Number(qty.value),revision:data.revision,reason:reason.value.trim()})});if(!res.ok)throw Error('Stock not saved. Refresh inventory and check the count.');if(seq===viewSequence&&session)await openModule(name,button);}catch(err){if(seq===viewSequence)note.textContent=err.message;}finally{save.disabled=false;}});}}wrap.append(table);}
 search.addEventListener('input',draw);filter.addEventListener('change',draw);draw();
 }catch(error){if(seq===viewSequence&&session)note.textContent=error.message;}return;
 }
 const orders=['Overview','Sales','Business reports','Dispatch'].includes(name);
 if(!staff&&!orders){note.textContent='This module is not operational yet. No records can be changed here.';return;}
 note.textContent='Loading verified business records…';
 try{
 const response=await fetch(base+'/functions/v1/ruono-commerce/management/'+(staff?'staff':'orders'),{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'});
 if(!response.ok)throw Error('Unable to load records ('+response.status+').');
 const rows=await response.json();
 if(seq!==viewSequence||!session)return;
 note.textContent=staff?'Active and inactive staff accounts. Read-only.':'Latest 100 online orders. Use Sales for POS records and Accounting reports for reviewed financial data.';
 if(!rows.length){const p=document.createElement('p');p.textContent='No records found.';target.append(p);return;}
 const table=document.createElement('table');const head=table.createTHead().insertRow();
 for(const label of staff?['Name','Role','Status']:['Order','Status','Date','Order value']){const th=document.createElement('th');th.scope='col';th.textContent=label;head.append(th);}
 const body=table.createTBody();
 for(const row of rows){const tr=body.insertRow();for(const value of staff?[row.display_name,row.role,row.active?'Active':'Inactive']:[row.id,row.status,new Date(row.createdAt).toLocaleDateString('en-NG'),Number.isFinite(row.totalKobo)?new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(row.totalKobo/100):'Unavailable'])tr.insertCell().textContent=value;}
 const wrap=document.createElement('div');wrap.className='management-table';wrap.append(table);target.append(wrap);
 }catch(error){if(seq===viewSequence&&session)note.textContent=error.message;}
}
function renderWorkspace(role) {
 currentRole=role;
 const grid=document.getElementById('management-modules');
 grid.replaceChildren();
 const allowed=new Set(['Overview',...modules[role]]);
 const sections=[
  ['Workspace',['Overview','Business reports','Accounting reports','Finance readiness']],
  ['Store and customers',['Products','Ruono Specials','Market requests','Promotions','Storefront configuration','Delivery settings']],
  ['Daily operations',['Point of sale','Sales','Dispatch','Delivery assignments']],
  ['Inventory',['Inventory','Inventory valuation','Inventory controls','Stock losses','Suppliers']],
  ['Finance',['Finance','Approvals','Billing and invoices','Payment reconciliation','Settlement review','Stock returns','Transaction contribution']],
  ['Investors and partners',['Investors','Earnings and payouts','Payout corrections']],
  ['Administration',['Staff management','Staff permissions','Backend configuration','Security and audit']]
 ];
 const toggle=document.createElement('button');toggle.type='button';toggle.className='management-nav-toggle';toggle.textContent='Browse workspace';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','management-nav-body');
 const content=document.createElement('div');content.id='management-nav-body';content.className='management-nav-body';
 const search=document.createElement('input');search.type='search';search.placeholder='Find a module';search.setAttribute('aria-label','Find a management module');content.append(search);
 const groups=[];const buttons=new Map();
 for(const [title,names] of [...sections,['Other modules',[...allowed].filter(n=>!sections.some(([,items])=>items.includes(n)))]]){
  const visible=names.filter(n=>allowed.has(n));if(!visible.length)continue;
  const group=document.createElement('section');group.className='management-nav-group';
  const heading=document.createElement('h3');heading.textContent=title;group.append(heading);
  for(const name of visible){const button=document.createElement('button');button.type='button';button.textContent=name;button.addEventListener('click',()=>{openModule(name,button);toggle.setAttribute('aria-expanded','false');content.classList.remove('is-open');document.getElementById('management-content').focus({preventScroll:true});});group.append(button);buttons.set(name,button);}
  groups.push(group);content.append(group);
 }
 const empty=document.createElement('p');empty.className='management-nav-empty';empty.textContent='No matching modules.';empty.hidden=true;content.append(empty);
 toggle.onclick=()=>{const open=toggle.getAttribute('aria-expanded')!=='true';toggle.setAttribute('aria-expanded',String(open));content.classList.toggle('is-open',open);if(open)search.focus();};
 search.oninput=()=>{const query=search.value.trim().toLowerCase();let found=0;for(const group of groups){let count=0;for(const button of group.querySelectorAll('button')){const visible=button.textContent.toLowerCase().includes(query);button.hidden=!visible;if(visible)count++;}group.hidden=!count;found+=count;}empty.hidden=found>0;};
 grid.append(toggle,content);
 openModule('Overview',buttons.get('Overview'));
}
let session;
let timer;
async function signOut() {
  const token = session?.access_token;
  session = undefined;
  viewSequence++;
  document.getElementById('management-content').replaceChildren();
  clearTimeout(timer);
  panel.hidden = true;
  document.body.classList.remove('management-signed-in');
  document.getElementById('management-modules').replaceChildren();
  document.getElementById('management-role').textContent = '';
  form.hidden = false;
  form.reset();
  status.textContent = 'Signed out locally.';
  if (token) {
    try { await fetch(base+'/auth/v1/logout',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token}}); } catch {}
  }
}
logout.addEventListener('click',signOut);
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button');
  if(button.disabled)return;
  button.disabled=true;
  status.textContent='Verifying account…';
  try {
    const response=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email:form.elements.email.value.trim(),password:form.elements.password.value})});
    if(!response.ok)throw Error('Unable to sign in. Check your credentials or try again later.');
    session=await response.json();
    if(!session.access_token)throw Error('Authentication unavailable.');
    const identity=await fetch(base+'/functions/v1/ruono-commerce/management/me',{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'});
    if(!identity.ok)throw Error('Management access could not be verified.');
    const member=await identity.json();
    const roles={super_admin:'Developer Super Admin',owner:'Business Owner',operations_staff:'Operations Staff'};
    if(!Object.hasOwn(roles,member.role))throw Error('Management access denied.');
    document.getElementById('management-role').textContent=roles[member.role];
    renderWorkspace(member.role);
    form.reset();
    form.hidden=true;
    panel.hidden=false;
    document.body.classList.add('management-signed-in');
    status.textContent='Identity verified.';
    timer=setTimeout(signOut,Math.max(0,Math.min(900,Number(session.expires_in)||0))*1000);
  }catch(error){
    await signOut();
    status.textContent=error.message;
  }finally{form.elements.password.value='';button.disabled=false;}
});
