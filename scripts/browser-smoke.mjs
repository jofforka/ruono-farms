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
async function fixture(viewport,role='operations_staff'){
 const ctx=await browser.newContext({viewport,serviceWorkers:'block',reducedMotion:'reduce'});
 let authCalls=0,mutationCalls=0;
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  const json=(data,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,accept','Access-Control-Allow-Methods':'GET,POST,OPTIONS'},body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,accept','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});
  if(path.endsWith('/auth/v1/token')){authCalls++;return json({access_token:'synthetic-test-token',expires_in:900});}
  if(path.endsWith('/auth/v1/logout'))return json({});
  if(path.endsWith('/management/me'))return json({role,display_name:'Synthetic test user'});
  if(path.endsWith('/management/orders'))return json([]);
  if(path.endsWith('/management/system-status'))return json({catalogueRevision:1,products:catalogue.products.length,variants:269,checkoutEnabled:false,legacyAdminConfigured:true,role});
  if(path.endsWith('/management/audit'))return json([{id:'1',created_at:'2026-01-01T00:00:00Z',actor_name:'Synthetic test user',action:'test_record',entity_type:'order',entity_id:'test-only'}]);
  if(path.endsWith('/catalogue')&&(path.startsWith('/api/')||path.includes('/ruono-commerce/')))return json(catalogue);
  if(path.includes('/rest/v1/ruono_site_content'))return json([]);
  if(path.startsWith('/api/')||path.includes('/functions/v1/')||path.includes('/auth/v1/')||path.includes('/rest/v1/')){if(!['GET','HEAD'].includes(req.method()))mutationCalls++;return json({error:'Isolated browser fixture: operation unavailable'},503);}
  if(url.origin===base)return route.continue();
  return route.abort();
 });
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 return {ctx,page,errors,counts:()=>({authCalls,mutationCalls})};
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
   if(role==='operations_staff'){assert.equal(await p.getByRole('button',{name:'Investors',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'Security and audit',exact:true}).count(),0);}
   else{await p.getByRole('button',{name:'Backend configuration',exact:true}).click();await p.getByText('Read-only live backend diagnostics.',{exact:false}).waitFor();assert.equal(await p.getByText('Gated',{exact:true}).count(),1);await p.getByRole('button',{name:'Browse workspace'}).click();await p.getByRole('button',{name:'Security and audit',exact:true}).click();await p.getByText('test_record',{exact:true}).waitFor();await screenshot(p,'developer-audit-mobile');}
   assert.equal(f.counts().authCalls,1);assert.equal(f.counts().mutationCalls,0);assert.deepEqual(f.errors,[]);console.log(role+' isolated management access passed');
  }finally{await f.ctx.close();}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
