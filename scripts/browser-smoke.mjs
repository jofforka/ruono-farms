import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium} from 'playwright';
import {sourceCatalogue} from '../runo-catalogue.js';
import {publishCatalogue} from '../commerce-rules.mjs';

const root=process.cwd(), mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!path.startsWith(root+sep))throw Error('Invalid path');if(!(await stat(path)).isFile())throw Error('Not a file');res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});res.end(await readFile(path));}catch{res.writeHead(404);res.end('Not found');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
await mkdir('browser-artifacts',{recursive:true});
const cfg=structuredClone(sourceCatalogue);for(const p of cfg.products)for(const v of p.variants){v.stock=Number.isSafeInteger(v.priceKobo)&&v.priceKobo>0?10:null;}
const catalogue={...publishCatalogue(cfg),checkoutEnabled:false};
let browser;
async function fixture(viewport,role='operations_staff',enabled=false){
 const ctx=await browser.newContext({viewport,serviceWorkers:'block',reducedMotion:'reduce'});
 let authCalls=0,mutationCalls=0; const bills=[],placed=[],returns=[]; const saleId='22222222-2222-4222-8222-222222222222',refundId='33333333-3333-4333-8333-333333333333'; const bank={id:1,bank_name:'Synthetic Bank',account_number:'0000000000',account_name:'Synthetic Ruono'};
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  const json=(data,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,accept,prefer','Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS'},body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,accept,prefer','Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS'}});
  if(path.endsWith('/auth/v1/token')){authCalls++;return json({access_token:'synthetic-test-token',expires_in:900});}
  if(path.endsWith('/auth/v1/logout'))return json({});
  if(path.endsWith('/auth/v1/user')&&enabled)return json({id:'44444444-4444-4444-8444-444444444444'});
  if(path.endsWith('/rest/v1/ruono_customer_profiles')&&enabled)return json([{full_name:'Synthetic customer',phone:'08000000000',delivery_address:'Synthetic delivery address'}]);
  if(path.endsWith('/management/transactions'))return json({sales:[{id:saleId,total_kobo:50000}],orders:[]});
  if(path.endsWith('/management/returns')&&role==='owner')return json({transaction:saleId,status:'completed',eligible:true,items:[{sku:'synthetic-variant',sold:2,returned:returns.reduce((n,r)=>n+r.quantity,0)}],matched_refunds:[{id:refundId,evidence_reference:'Synthetic refund',amount_kobo:50000}],returns});
  if(path.endsWith('/management/stock-return')&&role==='owner'&&req.method()==='POST'){const x=req.postDataJSON();assert.equal(x.refundId,refundId);assert.equal(x.sku,'synthetic-variant');assert.equal(x.condition,'resellable');assert.equal(x.quantity,1);assert.equal(req.headers().authorization,'Bearer synthetic-test-token');returns.push({...x,created_at:'2026-12-01T10:00:00Z',original_unit_cost_kobo:null});return json(returns.at(-1),201);}
  if(enabled&&path==='/api/quote'&&req.method()==='POST'){
   const x=req.postDataJSON();assert.ok(x.lines.length);assert.ok(['Pickup','Delivery'].includes(x.fulfillment));
   const deliveryKobo=x.fulfillment==='Delivery'?5000:0;
   return json({subtotalKobo:50000,deliveryKobo,totalKobo:50000+deliveryKobo,discountKobo:0,lines:[{name:'Synthetic confirmed product',quantity:1,unitPriceKobo:50000}]});
  }
  if(enabled&&path==='/api/orders'&&req.method()==='POST'){
   const x=req.postDataJSON();assert.match(x.requestId,/^[a-f0-9-]{36}$/);assert.equal(x.expectedKobo,x.fulfillment==='Delivery'?55000:50000);
   assert.equal(req.headers().authorization,x.fulfillment==='Delivery'?'Bearer synthetic-customer-token':undefined);
   placed.push(x);return json({id:'synthetic-order-reference',status:'pending_confirmation',totalKobo:x.expectedKobo},201);
  }
  if(path.endsWith('/management/me'))return json({role,display_name:'Synthetic test user'});
  if(path.endsWith('/management/inventory'))return json(catalogue);
  if(path.endsWith('/rest/v1/ruono_billing_accounts')&&req.method()==='GET')return json([bank]);
  if(path.endsWith('/rest/v1/ruono_bills')){
   const id=url.searchParams.get('id')?.replace(/^eq\./,'');
   if(req.method()==='GET')return json(id?bills.filter(b=>b.id===id):bills);
   if(role==='owner'&&req.method()==='POST'){const x=req.postDataJSON();const b={...x,total_kobo:x.items.reduce((t,i)=>t+Math.round(i.quantity*i.unitKobo),0)+x.delivery_kobo-x.discount_kobo,bank_snapshot:bank,created_at:new Date().toISOString(),paid_at:null};bills.push(b);return json([b],201);}
   if(role==='owner'&&req.method()==='PATCH'){const b=bills.find(b=>b.id===id&&!b.paid_at);if(!b)return json([]);b.paid_at=new Date().toISOString();b.payment_reference=req.postDataJSON().payment_reference;return json([b]);}
   return json({error:'Access denied'},403);
  }
  if(url.hostname==='wa.me')return route.fulfill({status:200,contentType:'text/html',body:'<p>Isolated WhatsApp fixture</p>'});
  if(path.endsWith('/management/suppliers')&&req.method()==='GET')return json([{id:'11111111-1111-4111-8111-111111111111',name:'Synthetic supplier',active:true}]);
  if(path.endsWith('/management/acquisitions'))return json([{created_at:'2026-12-01T10:00:00Z',supplier_id:'11111111-1111-4111-8111-111111111111',sku:'synthetic-variant',quantity:2,unit_cost_kobo:null,reference:'Synthetic unknown cost'}]);
  if(path.endsWith('/management/orders'))return json([]);
  if(path.endsWith('/management/system-status'))return json({catalogueRevision:1,products:catalogue.products.length,variants:269,checkoutEnabled:false,legacyAdminConfigured:true,role});
  if(path.endsWith('/management/audit'))return json([{id:'1',created_at:'2026-01-01T00:00:00Z',actor_name:'Synthetic test user',action:'test_record',entity_type:'order',entity_id:'test-only'}]);
  if(path.endsWith('/catalogue')&&(path.startsWith('/api/')||path.includes('/ruono-commerce/')))return json({...catalogue,checkoutEnabled:enabled,delivery:enabled?[{id:'synthetic-zone',name:'Synthetic local delivery',priceKobo:5000}]:catalogue.delivery});
  if(path.includes('/rest/v1/ruono_site_content'))return json([]);
  if(path.startsWith('/api/')||path.includes('/functions/v1/')||path.includes('/auth/v1/')||path.includes('/rest/v1/')){if(!['GET','HEAD'].includes(req.method()))mutationCalls++;return json({error:'Isolated browser fixture: operation unavailable'},503);}
  if(url.origin===base)return route.continue();
  return route.abort();
 });
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 return {ctx,page,errors,counts:()=>({authCalls,mutationCalls,placed:placed.length,returns:returns.length})};
}
async function visit(page,name){const res=await page.goto(base+'/'+name,{waitUntil:'domcontentloaded'});assert.equal(res.status(),200,name+' did not load');await page.locator('main').first().waitFor({state:'visible'});}
async function nav(page,mobile){const n=page.locator(mobile?'.runo-mobile-nav':'.runo-desktop-nav');await n.waitFor({state:'visible'});for(const name of ['index.html','shop.html','farmers-market.html','specials.html','cart.html','account.html'])assert.equal(await n.locator('a[href="'+name+'"]').count(),1,'missing or duplicate '+name);assert.equal(await n.locator('a[aria-current="page"]').count(),1);}
async function screenshot(page,name){await page.screenshot({path:'browser-artifacts/'+name+'.png',animations:'disabled'});}
try{
 browser=await chromium.launch({headless:true});
 for(const [label,viewport,mobile] of [['desktop',{width:1440,height:900},false],['mobile',{width:390,height:844},true]]){
  const f=await fixture(viewport),p=f.page;
  try{
   await visit(p,'index.html');await nav(p,mobile);await screenshot(p,label+'-home');
   await p.locator((mobile?'.runo-mobile-nav':'.runo-desktop-nav')+' a[href="shop.html"]').click();await p.waitForURL('**/shop.html');await nav(p,mobile);
   await p.locator('#productGrid .card').first().waitFor({state:'visible'});
   await p.locator('#searchInput').fill('Long Grain Rice');
   const rice=p.locator('#productGrid .card').filter({hasText:/Long Grain Rice/i});await rice.first().waitFor({state:'visible'});assert.equal(await rice.count(),1);
   await rice.locator('.addBtn').click();await p.waitForFunction(()=>JSON.parse(localStorage.getItem('runoFarmsCart')||'[]').length>0);
   await screenshot(p,label+'-shop');
   await visit(p,'farmers-market.html');await nav(p,mobile);await p.locator('#fmList').fill('Synthetic browser test, not submitted');assert.equal(await p.locator('#fmList').inputValue(),'Synthetic browser test, not submitted');await screenshot(p,label+'-market');
   await visit(p,'specials.html');await nav(p,mobile);await p.locator('#builder-heading').waitFor({state:'visible'});await screenshot(p,label+'-specials');
   await p.locator('#hamper-enquiry .gift-product-card').first().waitFor({state:'visible'});
   await p.locator('#hamper-enquiry .gift-product-card button[aria-label^="Add one"]').first().click();
   await p.locator('#gift-review .gift-selected-row').first().waitFor({state:'attached'});
   assert.ok(await p.locator('#gift-review .gift-subtotal').innerText());
   if(mobile){await p.locator('.gift-quick-review').waitFor({state:'visible'});await p.locator('.gift-quick-review').click();await p.locator('#gift-review').waitFor({state:'visible'});}
   await screenshot(p,label+'-hamper');
   await visit(p,'cart.html');await nav(p,mobile);
   await visit(p,'checkout.html');await p.waitForFunction(()=>document.getElementById('order-status')?.textContent.includes('currently closed'));assert.equal(await p.locator('#checkoutForm button[type=submit]').isDisabled(),true);
   await visit(p,'management.html');await p.getByRole('link',{name:/Forgot password/}).click();await p.waitForURL('**/account.html?mode=recover');await p.getByRole('button',{name:'Send recovery email'}).waitFor({state:'visible'});
   assert.equal(f.counts().mutationCalls,0,'unexpected external mutation attempt');assert.deepEqual(f.errors,[],label+' browser errors');console.log(label+' storefront, cart, gated checkout and recovery passed');
  }finally{await f.ctx.close();}
 }
 for(const role of ['operations_staff','super_admin']){
  const f=await fixture({width:390,height:844},role),p=f.page;
  try{await visit(p,'management.html');await p.locator('#management-login input[name=email]').fill('synthetic@example.invalid');await p.locator('#management-login input[name=password]').fill('synthetic-test-only-password');await p.locator('#management-login button[type=submit]').click();await p.locator('#management-profile').waitFor({state:'visible'});
   await p.getByRole('button',{name:'Browse workspace'}).click();await p.getByRole('button',{name:'Delivery assignments',exact:true}).waitFor({state:'visible'});
   if(role==='operations_staff'){assert.equal(await p.getByRole('button',{name:'Investors',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'Stock returns',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'Billing and invoices',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'Suppliers',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'Security and audit',exact:true}).count(),0);}
   else{await p.getByRole('button',{name:'Backend configuration',exact:true}).click();await p.getByText('Read-only live backend diagnostics.',{exact:false}).waitFor();assert.equal(await p.getByText('Gated',{exact:true}).count(),1);await p.getByRole('button',{name:'Browse workspace'}).click();await p.getByRole('button',{name:'Security and audit',exact:true}).click();await p.getByText('test_record',{exact:true}).waitFor();await screenshot(p,'developer-audit-mobile');}
   assert.equal(f.counts().authCalls,1);assert.equal(f.counts().mutationCalls,0);assert.deepEqual(f.errors,[]);console.log(role+' isolated management access passed');
  }finally{await f.ctx.close();}
 }

 // Enable checkout only in an isolated browser fixture; all orders are intercepted.
 for(const [label,viewport,signedIn] of [['guest',{width:390,height:844},false],['signed-in',{width:1440,height:900},true]]){
  const f=await fixture(viewport,'operations_staff',true),p=f.page;
  try{
   await visit(p,'shop.html');await p.locator('#searchInput').fill('Long Grain Rice');
   await p.locator('#productGrid .card').filter({hasText:/Long Grain Rice/i}).locator('.addBtn').click();
   await p.waitForFunction(()=>JSON.parse(localStorage.getItem('runoFarmsCart')||'[]').length===1);
   if(signedIn)await p.evaluate(()=>sessionStorage.setItem('ruono-customer-session-v1',JSON.stringify({access_token:'synthetic-customer-token',expiresAt:Date.now()+900000})));
   await visit(p,'checkout.html');const submit=p.locator('#checkoutForm button[type=submit]');
   await p.waitForFunction(()=>!document.querySelector('#checkoutForm button[type=submit]').disabled);
   if(signedIn){await p.waitForFunction(()=>document.getElementById('customerName').value==='Synthetic customer');await p.locator('#fulfillment').selectOption('Delivery');await p.locator('#deliveryZone').selectOption('synthetic-zone');await p.locator('#deliveryAddress').fill('Synthetic delivery address');}
   else{await p.locator('#customerName').fill('Synthetic guest');await p.locator('#customerPhone').fill('08000000000');}
   await submit.click();await p.getByRole('button',{name:'Place order',exact:true}).waitFor();
   assert.match(await p.locator('#checkoutPreview').innerText(),/Synthetic confirmed product/);
   await screenshot(p,'checkout-review-'+label);
   await submit.click();await p.getByText('Order received. Reference:',{exact:false}).waitFor();
   assert.equal(await submit.isDisabled(),true);assert.equal(f.counts().placed,1);
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('runoFarmsCart')||'[]').length),0);
   await p.locator('#order-track-link').waitFor({state:'visible'});
   assert.equal(f.counts().mutationCalls,0);assert.deepEqual(f.errors,[]);console.log(label+' isolated checkout passed');
  }finally{await f.ctx.close();}
 }
 const f=await fixture({width:390,height:844},'owner'),p=f.page;
 try{
  await visit(p,'management.html');await p.locator('#management-login input[name=email]').fill('synthetic@example.invalid');await p.locator('#management-login input[name=password]').fill('synthetic-test-only-password');await p.locator('#management-login button[type=submit]').click();await p.locator('#management-profile').waitFor({state:'visible'});
  await p.getByRole('button',{name:'Browse workspace'}).click();await p.getByRole('button',{name:'Suppliers',exact:true}).click();await p.getByText('Synthetic unknown cost',{exact:true}).waitFor();
  assert.equal(await p.getByText('Unknown',{exact:true}).count(),1);
  await p.getByRole('button',{name:'Edit Synthetic supplier'}).click();assert.equal(await p.getByLabel('Supplier name').inputValue(),'Synthetic supplier');
  await p.getByRole('button',{name:'Clear form'}).click();assert.equal(await p.getByLabel('Supplier name').inputValue(),'');
  await screenshot(p,'supplier-mobile');
  await p.getByRole('button',{name:'Browse workspace'}).click();await p.getByRole('button',{name:'Stock returns',exact:true}).click();
  await p.getByLabel('Recent transactions').selectOption('pos:22222222-2222-4222-8222-222222222222');await p.getByRole('button',{name:'Review returned goods'}).click();await p.getByLabel('Quantity received').fill('1');await p.getByLabel('Inspection / handover evidence').fill('Synthetic inspected goods');p.once('dialog',d=>d.accept());await p.getByRole('button',{name:'Record physical return'}).click();await p.getByText('Historical unit cost: Unknown',{exact:true}).waitFor();assert.equal(f.counts().returns,1);await screenshot(p,'stock-return-mobile');
  await p.getByRole('button',{name:'Browse workspace'}).click();await p.getByRole('button',{name:'Billing and invoices',exact:true}).click();await p.getByText('Billing ready.',{exact:false}).waitFor();
  await p.getByLabel('Customer name',{exact:true}).fill('Synthetic buyer');await p.getByLabel('Customer WhatsApp number').fill('08012345678');await p.getByLabel('Product / description').fill('Rice 1kg');await p.getByLabel('Quantity / weight').fill('1.5');await p.getByLabel('Unit price (₦)').fill('100.01');await p.getByLabel('Delivery fee (₦)').fill('5');await p.getByLabel('Discount (₦)').fill('1');
  await p.getByRole('button',{name:'Preview invoice'}).click();const draft=await p.getByLabel('Invoice message preview').inputValue();assert.match(draft,/154\.02/);assert.match(draft,/0000000000/);const reference=draft.match(/Reference: RF-([^\n]+)/)[1];
  p.once('dialog',d=>d.accept());await p.getByRole('button',{name:'Save invoice',exact:true}).click();await p.getByText('Invoice saved.',{exact:false}).waitFor();const saved=await p.getByLabel('Saved invoice message').inputValue();assert.ok(saved.includes(reference));assert.match(saved,/154\.02/);
  const popupEvent=p.waitForEvent('popup');await p.getByRole('button',{name:'Open bill in WhatsApp'}).click();const popup=await popupEvent;await popup.waitForURL('https://wa.me/**');const wa=new URL(popup.url());assert.equal(wa.pathname,'/2348012345678');assert.equal(wa.searchParams.get('text'),saved);await popup.close();
  await p.getByLabel('Verified full-payment bank reference').fill('SYNTHETIC-TEST');await p.getByLabel('I checked the bank and confirmed the full invoice amount was received.').check();p.once('dialog',d=>d.accept());await p.getByRole('button',{name:'Confirm full payment'}).click();await p.getByRole('button',{name:'Open receipt in WhatsApp'}).waitFor();const receipt=await p.getByLabel('Saved invoice message').inputValue();assert.match(receipt,/PAYMENT RECEIPT/);assert.doesNotMatch(receipt,/0000000000/);await screenshot(p,'billing-mobile');assert.deepEqual(f.errors,[]);assert.equal(f.counts().mutationCalls,0);console.log('owner isolated invoice and receipt workflow passed');
 }finally{await f.ctx.close();}
}finally{await browser?.close();await new Promise(r=>server.close(r));}
