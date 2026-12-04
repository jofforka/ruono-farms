import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { commerceHandler, checkoutReleaseEnabled } from './supabase/functions/ruono-commerce/index.mjs';

const root = 'https://example.test/ruono-commerce/';
const actor = randomUUID();

test('a simultaneous POS retry returns its receipt after the original sale consumes the remaining stock', async () => {
  const input = {
    requestId: randomUUID(),
    paymentMethod: 'cash',
    expectedKobo: 50000,
    lines: [{ kind: 'product', sku: 'sample', quantity: 1 }]
  };
  const receipt = { id: randomUUID(), actor_id: actor, total_kobo: input.expectedKobo };
  const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  let originalCommitted = false;
  const handler = commerceHandler({
    authenticate: async () => ({ id: actor }),
    db: async path => {
      if (path.startsWith('ruono_staff_members?')) return [{ role: 'operations_staff' }];
      if (path.startsWith('ruono_catalogue?')) {
        originalCommitted = true;
        return [{ revision: 2, data: { products: [] } }];
      }
      if (path.startsWith('ruono_pos_sales?')) {
        return originalCommitted ? [{ ...receipt, request_hash: requestHash }] : [];
      }
      assert.fail('A replay must never write a second sale');
    }
  });
  const response = await handler(new Request(root + 'management/pos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff' },
    body: JSON.stringify(input)
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), receipt);
});

test('edge order history uses the verified customer ID and exposes only the public order fields', async () => {
  const customer = randomUUID();
  const row = {
    id: 'sample-order', status: 'pending_confirmation', created_at: '2026-12-02T12:00:00Z',
    data: { totalKobo: 50000, customer: { address: 'Private address' } }
  };
  const handler = commerceHandler({
    authenticate: async authorization => authorization === 'Bearer customer' ? { id: customer } : null,
    db: async path => {
      const query = new URLSearchParams(path.split('?')[1]);
      assert.equal(query.get('customer_user_id'), 'eq.' + customer);
      return [row];
    }
  });
  const anonymous = await handler(new Request(root + 'customer/orders?customer_user_id=' + randomUUID()));
  assert.equal(anonymous.status, 401);
  const signedIn = await handler(new Request(root + 'customer/orders?customer_user_id=' + randomUUID(), {
    headers: { Authorization: 'Bearer customer' }
  }));
  assert.equal(signedIn.status, 200);
  assert.deepEqual(await signedIn.json(), [{
    id: row.id, status: row.status, createdAt: row.created_at, totalKobo: row.data.totalKobo
  }]);
});

test('supplier records and acquisition costs require a business administrator', async () => {
  const handler = commerceHandler({
    authenticate: async () => ({ id: actor }),
    db: async path => {
      assert.match(path, /^ruono_staff_members\?/);
      return [{ role: 'operations_staff' }];
    }
  });
  for (const path of ['management/suppliers', 'management/acquisitions']) {
    const response = await handler(new Request(root + path, { headers: { Authorization: 'Bearer staff' } }));
    assert.equal(response.status, 403);
  }
});

test('administrator can link an unknown-cost purchase to a supplier', async () => {
  const supplierId = randomUUID();
  const acquisitionId = randomUUID();
  const handler = commerceHandler({
    authenticate: async () => ({ id: actor }),
    db: async (path, args) => {
      if (path.startsWith('ruono_staff_members?')) return [{ role: 'owner' }];
      assert.equal(path, 'rpc/ruono_acquire_stock');
      assert.equal(args.p_supplier, supplierId);
      assert.equal(args.p_unit_cost, null);
      assert.equal(args.p_actor, actor);
      return { id: acquisitionId, replayed: false };
    }
  });
  const input = { requestId: randomUUID(), sku: 'sample', quantity: 10, revision: 1, unitCostKobo: null, reference: 'PO-101', kind: 'purchase', supplierId };
  const submit = data => handler(new Request(root + 'management/acquire-stock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify(data)
  }));
  assert.equal((await submit({ ...input, kind: 'opening' })).status, 400);
  assert.equal((await submit({ ...input, unitCostKobo: -1 })).status, 400);
  const response = await submit(input);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).id, acquisitionId);
});

test('financial reconciliation and agreement administration reject operations staff', async () => {
  const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
  for(const [path,method] of [['management/valuation','GET'],['management/reconciliation','GET'],['management/payment-event','POST'],['management/agreement-draft','POST'],['management/agreement-withdraw','POST']]){
    const response=await handler(new Request(root+path,{method,headers:{Authorization:'Bearer staff','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})}));
    assert.equal(response.status,403);
  }
});
test('payment evidence preserves unknown fees and derives actor from authentication', async () => {
 const transaction=randomUUID(),id=randomUUID();
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{
  if(path.startsWith('ruono_staff_members?'))return [{role:'owner'}];
  assert.equal(path,'rpc/ruono_record_payment_event');assert.equal(args.p_actor,actor);assert.equal(args.p_transaction,transaction);assert.equal(args.p_fee,null);assert.equal(args.p_amount,1000);return {id};
 }});
 const data={id,channel:'pos',transaction,kind:'receipt',amountKobo:1000,feeKobo:null,method:'cash',reference:'cash-101',note:'Receipt inspected',occurredAt:'2026-01-01T00:00:00Z',actor:randomUUID()};
 const submit=data=>handler(new Request(root+'management/payment-event',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify(data)}));
 assert.equal((await submit({...data,amountKobo:-1})).status,400);
 assert.equal((await submit(data)).status,201);
});
test('agreement draft uses proposed basis points, not active obligations', async () => {
 const id=randomUUID();
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{
 if(path.startsWith('ruono_staff_members?'))return [{role:'owner'}];
 assert.equal(path,'rpc/ruono_create_investor_draft');assert.equal(args.p_actor,actor);assert.equal(args.p_bps,100);assert.equal(args.p_type,'strategic_partner');return {id,status:'draft'};
 }});
 const response=await handler(new Request(root+'management/agreement-draft',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({id,email:'test@example.test',type:'strategic_partner',capitalKobo:0,shareBps:100,start:'2027-01-01',end:null,cadence:'monthly',reference:'DRAFT-TEST'})}));
 assert.equal(response.status,201);assert.equal((await response.json()).status,'draft');
});

test('market request accepts WhatsApp contact and does not require or send email',async()=>{
 const id=randomUUID(),token=randomUUID();
 const handler=commerceHandler({db:async(path,args)=>{
 assert.equal(path,'rpc/ruono_submit_market');assert.equal(args.p_id,id);assert.equal(args.p_token,token);assert.equal(args.p_phone,'2348000000000');assert.equal(args.p_email,null);return {id,status:'submitted'};
 }});
 const data={id,token,name:'Test',phone:'2348000000000',locality:'Lugbe',list:'Tomatoes 2kg',website:''};
 const send=x=>handler(new Request(root+'market/request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(x)}));
 assert.equal((await send({...data,phone:''})).status,400);
 const response=await send(data);assert.equal(response.status,201);assert.deepEqual(await response.json(),{id,status:'submitted'});
});
test('market requests and quotation controls cannot be accessed by operations staff',async()=>{
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 for(const [path,method] of [['management/market-requests','GET'],['management/market-quote','POST'],['management/market-fulfil','POST']]){
 const response=await handler(new Request(root+path,{method,headers:{Authorization:'Bearer staff','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})}));assert.equal(response.status,403);
 }
});

test('stock losses are administrator-only and validate positive quantities',async()=>{
 const id=randomUUID();const data={id,sku:'sample',quantity:2,revision:1,reason:'spoilage',evidence:'Counted spoiled goods'};
 const submit=(handler,body)=>handler(new Request(root+'management/stock-loss',{method:'POST',headers:{Authorization:'Bearer member','Content-Type':'application/json'},body:JSON.stringify(body)}));
 const staff=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 assert.equal((await submit(staff,data)).status,403);
 const owner=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{if(path.startsWith('ruono_staff_members?'))return [{role:'owner'}];assert.equal(path,'rpc/ruono_record_stock_loss');assert.equal(args.p_actor,actor);assert.equal(args.p_quantity,2);return {id,after_qty:3};}});
 assert.equal((await submit(owner,{...data,quantity:0})).status,400);
 assert.equal((await submit(owner,data)).status,201);
});

test('staff changes and dispatch transitions reject operations staff',async()=>{
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 for(const path of ['staff-access','staff-active','dispatch-status']){
 const response=await handler(new Request(root+'management/'+path,{method:'POST',headers:{Authorization:'Bearer staff','Content-Type':'application/json'},body:'{}'}));assert.equal(response.status,403);
 }
});
test('staff access changes derive actor from verified identity',async()=>{
 const id=randomUUID();
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{if(path.startsWith('ruono_staff_members?'))return [{role:'owner'}];assert.equal(path,'rpc/ruono_set_operations_active');assert.equal(args.p_actor,actor);assert.equal(args.p_target,id);assert.equal(args.p_active,false);return {user_id:id,active:false};}});
 const response=await handler(new Request(root+'management/staff-active',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({id,active:false,actor:randomUUID()})}));assert.equal(response.status,200);
});

test('promotion quotes require authentication and use server-computed totals',async()=>{
 const promotion={id:randomUUID(),code:'TEST10',kind:'percentage',discountKobo:1000};
 const handler=commerceHandler({authenticate:async auth=>auth==='Bearer customer'?{id:actor}:null,db:async(path,args)=>{
 if(path.startsWith('ruono_catalogue?'))return [{revision:1,data:{products:[{id:'p',name:'Product',active:true,variants:[{id:'sku',name:'Pack',active:true,priceKobo:10000,stock:5}]}]}}];
 assert.equal(path,'rpc/ruono_promotion_quote');assert.equal(args.p_customer,actor);assert.equal(args.p_subtotal,10000);assert.equal(args.p_delivery,0);return promotion;
 }});
 const input={lines:[{kind:'product',sku:'sku',quantity:1}],fulfillment:'Pickup',promotionCode:'TEST10',discountKobo:9999};
 const send=auth=>handler(new Request(root+'quote',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:auth}:{})},body:JSON.stringify(input)}));
 assert.equal((await send()).status,401);
 const response=await send('Bearer customer');assert.equal(response.status,200);const q=await response.json();assert.equal(q.totalKobo,9000);assert.equal(q.discountKobo,1000);
});
test('promotion administration rejects operational staff',async()=>{
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 for(const [path,method] of [['promotions','GET'],['promotion-draft','POST'],['promotion-active','POST']]){
 const response=await handler(new Request(root+'management/'+path,{method,headers:{Authorization:'Bearer staff','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})}));assert.equal(response.status,403);
 }
});

test('contribution and expense allocation are administrator-only',async()=>{
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 for(const [path,method] of [['expense-allocations','GET'],['contribution','GET'],['allocate-expense','POST']]){
 const response=await handler(new Request(root+'management/'+path,{method,headers:{Authorization:'Bearer staff','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})}));assert.equal(response.status,403);
 }
});
test('expense allocation uses authenticated actor and validates positive amount',async()=>{
 const id=randomUUID(),expenseId=randomUUID(),transaction=randomUUID();
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{if(path.startsWith('ruono_staff_members?'))return [{role:'owner'}];assert.equal(path,'rpc/ruono_allocate_expense');assert.equal(args.p_actor,actor);assert.equal(args.p_expense,expenseId);assert.equal(args.p_amount,1000);assert.equal(args.p_reverse,null);return {id};}});
 const data={id,expenseId,channel:'pos',transaction,amountKobo:1000,note:'Documented cost allocation',actor:randomUUID()};
 const send=x=>handler(new Request(root+'management/allocate-expense',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify(x)}));
 assert.equal((await send({...data,amountKobo:0})).status,400);assert.equal((await send(data)).status,201);
});

test('settlement evidence requires administrator and verified actor',async()=>{
 const id=randomUUID(),paymentId=randomUUID();const data={id,paymentId,source:'bank_statement',reference:'Statement item 10',amountKobo:9900,feeKobo:100,settledAt:'2026-01-01T00:00:00Z',note:'Statement checked',actor:randomUUID()};
 const submit=(handler,x)=>handler(new Request(root+'management/confirm-settlement',{method:'POST',headers:{Authorization:'Bearer member','Content-Type':'application/json'},body:JSON.stringify(x)}));
 const staff=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 assert.equal((await submit(staff,data)).status,403);
 const owner=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{if(path.startsWith('ruono_staff_members?'))return [{role:'owner'}];assert.equal(path,'rpc/ruono_confirm_settlement');assert.equal(args.p_actor,actor);assert.equal(args.p_payment,paymentId);assert.equal(args.p_fee,100);return {id};}});
 assert.equal((await submit(owner,{...data,feeKobo:null})).status,400);assert.equal((await submit(owner,data)).status,201);
});

test('financial approval endpoints reject operations staff',async()=>{
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 for(const [path,method] of [['profit-basis','GET'],['earnings','GET'],['payouts','GET'],['agreement-activate','POST'],['profit-review','POST'],['profit-review-void','POST'],['payout-action','POST']]){
 const response=await handler(new Request(root+'management/'+path,{method,headers:{Authorization:'Bearer staff','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})}));assert.equal(response.status,403);
 }
});
test('beneficiary earnings uses verified account and excludes other agreements',async()=>{
 const id=randomUUID(),own=randomUUID(),other=randomUUID();
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{
 if(path.startsWith('ruono_investor_agreements?')){assert.ok(path.includes('beneficiary_id=eq.'+actor));return [{id:own,reference:'Own agreement'}];}
 assert.ok(path.includes('agreement_id=in.('+own+')'));
 return [{id,agreement_id:own,amount_kobo:118,share_bps:200,created_at:'2026-12-02T00:00:00Z',ruono_profit_reviews:{ruono_profit_review_voids:null}},{id:randomUUID(),agreement_id:other,amount_kobo:999}];
 }});
 const response=await handler(new Request(root+'customer/earnings',{headers:{Authorization:'Bearer customer'}}));assert.equal(response.status,200);const rows=await response.json();assert.equal(rows.length,1);assert.equal(rows[0].amountKobo,'118');assert.equal(rows[0].status,'provisional');
});

test('delivery workspace is scoped to authenticated staff and assignment requires admin',async()=>{
 const order='delivery-test-order-0001',staffId=randomUUID();
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{
 if(path.startsWith('ruono_staff_members?'))return [{role:'operations_staff'}];
 assert.equal(path,'rpc/ruono_delivery_workspace');assert.equal(args.p_actor,actor);return [];
 }});
 const get=await handler(new Request(root+'management/delivery-workspace',{headers:{Authorization:'Bearer staff'}}));assert.equal(get.status,200);
 const post=await handler(new Request(root+'management/delivery-assign',{method:'POST',headers:{Authorization:'Bearer staff','Content-Type':'application/json'},body:JSON.stringify({id:order,staffId})}));assert.equal(post.status,403);
});
test('delivery handover requires evidence and derives actor from verified identity',async()=>{
 const order='delivery-test-order-0001';
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{
 if(path.startsWith('ruono_staff_members?'))return [{role:'operations_staff'}];
 assert.equal(path,'rpc/ruono_delivery_progress');assert.equal(args.p_actor,actor);assert.equal(args.p_order,order);assert.equal(args.p_state,'handover_recorded');return {state:'handover_recorded'};
 }});
 const send=data=>handler(new Request(root+'management/delivery-progress',{method:'POST',headers:{Authorization:'Bearer staff','Content-Type':'application/json'},body:JSON.stringify(data)}));
 assert.equal((await send({id:order,state:'handover_recorded'})).status,400);
 assert.equal((await send({id:order,state:'handover_recorded',reference:'Receipt 1',note:'Recipient confirmed handover',actor:randomUUID()})).status,200);
});

test('accounting reports and payout corrections require administrator access',async()=>{
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role:'operations_staff'}];}});
 for(const [path,method] of [['accounting-report','POST'],['payout-corrections','GET'],['payout-correction','POST']]){
 const response=await handler(new Request(root+'management/'+path,{method,headers:{Authorization:'Bearer staff','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})}));assert.equal(response.status,403);
 }
});
test('payout recovery requires actual evidence and verified administrator',async()=>{
 const id=randomUUID(),payoutId=randomUUID();
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{
 if(path.startsWith('ruono_staff_members?'))return [{role:'owner'}];
 assert.equal(path,'rpc/ruono_payout_correction_action');assert.equal(args.p_actor,actor);assert.equal(args.p_payout,payoutId);assert.equal(args.p_amount,50);return {status:'recovered'};
 }});
 const send=x=>handler(new Request(root+'management/payout-correction',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify(x)}));
 const data={id,payoutId,action:'record_recovered',amountKobo:50,reference:'Actual recovery evidence',note:'External recovery confirmed',recoveredAt:'2026-01-01T00:00:00Z',attested:true,actor:randomUUID()};
 assert.equal((await send({...data,attested:false})).status,400);
 assert.equal((await send(data)).status,200);
});

test('developer diagnostics and audit are restricted to active super administrators',async()=>{
 for(const role of ['owner','operations_staff']){
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async path=>{assert.match(path,/^ruono_staff_members\?/);return [{role}];}});
 for(const path of ['system-status','audit'])assert.equal((await handler(new Request(root+'management/'+path,{headers:{Authorization:'Bearer user'}}))).status,403);
 }
});
test('developer audit uses verified actor and cursor and excludes internal numeric identifier',async()=>{
 const handler=commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{
 if(path.startsWith('ruono_staff_members?'))return [{role:'super_admin'}];
 assert.equal(path,'rpc/ruono_admin_audit_page');assert.equal(args.p_actor,actor);assert.equal(args.p_before,'999');
 return [{audit_id:998,id:'998',action:'test',entity_type:'order'}];
 }});
 const send=before=>handler(new Request(root+'management/audit?before='+before,{headers:{Authorization:'Bearer developer'}}));
 assert.equal((await send('9999999999999999999')).status,400);
 const r=await send('999');assert.equal(r.status,200);assert.deepEqual(await r.json(),[{id:'998',action:'test',entity_type:'order'}]);
});

test('enabled checkout reserves confirmed inventory for guest pickup and signed-in delivery; retries do not duplicate orders',async()=>{
 const customer=randomUUID();
 let revision=1,writes=0;
 let config={categories:[],products:[{id:'p',name:'Sample goods',active:true,variants:[{id:'sample',name:'Pack',active:true,priceKobo:50000,stock:2}]}],baskets:[],packaging:[],hampers:[],delivery:[{id:'local',name:'Local delivery',active:true,priceKobo:5000}]};
 const orders=[];
 const db=async(path,args)=>{
  if(path.startsWith('ruono_catalogue?'))return [{revision,data:structuredClone(config)}];
  if(path.startsWith('ruono_orders?')){const q=new URLSearchParams(path.split('?')[1]);return orders.filter(o=>q.has('request_id')?'eq.'+o.request_id===q.get('request_id'):q.has('customer_user_id')?'eq.'+o.customer_user_id===q.get('customer_user_id'):false);}
  if(path==='rpc/ruono_attempt')return true;
  if(['rpc/ruono_place_order','rpc/ruono_place_customer_order'].includes(path)){
   assert.equal(args.expected_revision,revision);
   assert.deepEqual(args.order_data.stock,[['sample',1]]);
   assert.equal(args.next_data.products[0].variants[0].stock,config.products[0].variants[0].stock-1);
   assert.equal(args.customer_id??null,path.endsWith('customer_order')?customer:null);
   orders.push({id:args.order_id,request_id:args.idempotency_id,request_hash:args.payload_hash,customer_user_id:args.customer_id??null,status:'pending_confirmation',data:args.order_data});
   config=structuredClone(args.next_data);revision++;writes++;return true;
  }
  assert.fail('Unexpected database operation: '+path);
 };
 const handler=commerceHandler({db,checkoutEnabled:true,authenticate:async auth=>auth==='Bearer customer'?{id:customer}:null});
 const send=(path,data,token)=>handler(new Request(root+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:token}:{})},body:JSON.stringify(data)}));
 const input={requestId:randomUUID(),lines:[{kind:'product',sku:'sample',quantity:1}],fulfillment:'Pickup',expectedKobo:50000,customer:{name:'Synthetic buyer',phone:'08000000000',address:'',note:''}};
 assert.equal((await send('orders',{...input,expectedKobo:1})).status,409);assert.equal(writes,0);
 const pickup=await send('orders',input);assert.equal(pickup.status,201);const receipt=await pickup.json();assert.equal(receipt.status,'pending_confirmation');assert.equal(receipt.totalKobo,50000);
 assert.deepEqual(await (await send('orders',input)).json(),receipt);assert.equal(writes,1);
 assert.equal((await send('orders',input,'Bearer customer')).status,409);
 const delivery={...input,requestId:randomUUID(),fulfillment:'Delivery',zone:'local',expectedKobo:55000,customer:{...input.customer,address:'Synthetic delivery address'}};
 assert.equal((await send('orders',delivery,'Bearer invalid')).status,401);
 const placed=await send('orders',delivery,'Bearer customer');assert.equal(placed.status,201);assert.equal((await placed.json()).totalKobo,55000);assert.equal(writes,2);
 assert.equal((await send('orders',{...input,requestId:randomUUID()})).status,409);assert.equal(writes,2);
 config.products[0].variants[0].stock=null;
 assert.equal((await send('orders',{...input,requestId:randomUUID()})).status,409);assert.equal(writes,2);
 const gated=commerceHandler({db:async()=>assert.fail('Closed checkout must not query inventory'),checkoutEnabled:false});
 assert.equal((await gated(new Request(root+'orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}))).status,503);
});

test('return workspace and recording require admin and validate actor and physical quantity',async()=>{
 const id=randomUUID(),refundId=randomUUID(),transaction=randomUUID();
 const handler=role=>commerceHandler({authenticate:async()=>({id:actor}),db:async(path,args)=>{
 if(path.startsWith('ruono_staff_members?'))return [{role}];
 assert.equal(args.p_actor,actor);
 if(path==='rpc/ruono_return_workspace'){assert.equal(args.p_transaction,transaction);return {items:[],returns:[]};}
 assert.equal(path,'rpc/ruono_record_stock_return');assert.equal(args.p_refund,refundId);assert.equal(args.p_qty,2);return {id};
 }});
 const get=h=>h(new Request(root+'management/returns?channel=pos&transaction='+transaction,{headers:{Authorization:'Bearer member'}}));
 const send=(h,data)=>h(new Request(root+'management/stock-return',{method:'POST',headers:{Authorization:'Bearer member','Content-Type':'application/json'},body:JSON.stringify(data)}));
 const data={id,refundId,sku:'test-sku',quantity:2,condition:'resellable',evidence:'Inspected return',actor:randomUUID()};
 assert.equal((await get(handler('operations_staff'))).status,403);assert.equal((await send(handler('operations_staff'),data)).status,403);
 assert.equal((await get(handler('owner'))).status,200);assert.equal((await send(handler('owner'),{...data,quantity:0})).status,400);assert.equal((await send(handler('owner'),data)).status,201);
});

test('checkout release requires explicit flag and existing Supabase configuration, not a legacy admin token',()=>{
 const values=new Map([['RUNO_ORDERS_ENABLED','true'],['SUPABASE_URL','https://example.invalid'],['SUPABASE_ANON_KEY','fixture-public'],['SUPABASE_SERVICE_ROLE_KEY','fixture-private']]);
 assert.equal(checkoutReleaseEnabled(values),true);
 for(const key of ['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','RUNO_ORDERS_ENABLED']){
 const copy=new Map(values);copy.delete(key);assert.equal(checkoutReleaseEnabled(copy),false);
 }
 values.set('RUNO_ORDERS_ENABLED','false');assert.equal(checkoutReleaseEnabled(values),false);
});
test('legacy admin token is unnecessary for an authenticated administrator and absent token grants no privileges',async()=>{
 for(const role of ['owner','super_admin','operations_staff',null]){
 const handler=commerceHandler({checkoutEnabled:true,authenticate:async auth=>auth==='Bearer fixture'?{id:actor}:null,db:async path=>{
 if(path.startsWith('ruono_staff_members?'))return role?[{role}]:[];
 assert.equal(role==='owner'||role==='super_admin',true);
 assert.match(path,/^ruono_orders\?/);return [];
 }});
 assert.equal((await handler(new Request(root+'admin/orders'))).status,401);
 assert.equal((await handler(new Request(root+'admin/orders',{headers:{Authorization:'Bearer fixture'}}))).status,['owner','super_admin'].includes(role)?200:403);
 }
});
