import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=dirname(fileURLToPath(import.meta.url));
const read=file=>readFileSync(resolve(root,file),'utf8');
const files=readdirSync(root);
const pages=files.filter(x=>x.endsWith('.html'));
const publicPages=['index.html','shop.html','farmers-market.html','specials.html','cart.html','account.html','checkout.html','track-order.html','dispatch.html'];
const mobile=['index.html','shop.html','farmers-market.html','specials.html','cart.html','account.html'];
const desktop=[...mobile.slice(0,5),'track-order.html','account.html'];
const localPath=value=>{if(/^([a-z][a-z0-9+.-]*:|\\/\\/|#|\\/)/i.test(value))return null;return value.split(/[?#]/)[0].replace(/^\\.\\//,'')||null;};
test('every HTML page has valid local assets and unique element identifiers',()=>{
 for(const page of pages){
  const html=read(page);
  for(const m of html.matchAll(/(?:href|src)\\s*=\\s*["']([^"'<>]+)["']/gi)){const p=localPath(m[1]);if(p)assert.ok(existsSync(resolve(root,p)),page+' missing '+p);}
  const ids=[...html.matchAll(/\\bid\\s*=\\s*["']([^"'<>]+)["']/gi)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,page+' duplicate ids');
 }
});
test('desktop and mobile menus preserve separate storefront destinations',()=>{
 for(const page of publicPages){
  const html=read(page);
  for(const [nav,expected] of [['runo-mobile-nav',mobile],['runo-desktop-nav',desktop]]){
   const block=[...html.matchAll(/<nav\\b[^>]*class=["'][^"']*["'][^>]*>[\\s\\S]*?<\\/nav>/gi)].map(x=>x[0]).find(x=>x.slice(0,x.indexOf('>')).includes(nav));
   assert.ok(block,page+' missing '+nav);
   const destinations=[...block.matchAll(/<a\\b[^>]*href=["']([^"']+)["']/gi)].map(x=>x[1]);
   assert.deepEqual(destinations,expected,page+' '+nav+' destinations');
  }
 }
});
test('browser scripts and relative module imports pass syntax and existence checks',()=>{
 for(const file of files.filter(x=>x.endsWith('.js'))){
  const checked=spawnSync(process.execPath,['--check',resolve(root,file)],{encoding:'utf8'});
  assert.equal(checked.status,0,file+' '+checked.stderr);
  for(const m of read(file).matchAll(/(?:from\\s*|import\\s*)["'](\\.[^"']+)["']/g)){const p=localPath(m[1]);assert.ok(p&&existsSync(resolve(root,p)),file+' missing module '+m[1]);}
 }
});
test('offline precache contains only existing public assets and excludes sensitive page shells',()=>{
 const worker=read('service-worker.js');
 const core=JSON.parse(worker.match(/const CORE_ASSETS=(\\[[^;]+\\]);/)[1]);
 for(const v of core){const p=localPath(v);assert.ok(p&&existsSync(resolve(root,p)),'missing precache asset '+v);assert.doesNotMatch(p,/^(?:management|admin|dispatch|account|customer-account|customer-order|customer-session|cart|checkout|track-order|order-success|payment)(?:[.-]|\\/)/);}
 assert.match(worker,/r\\.headers\\.has\\("Authorization"\\)/);
 assert.match(worker,/no-store\\|private/);
});
