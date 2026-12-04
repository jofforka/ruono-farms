import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  fields, need, orderCustomer, publishCatalogue, resolve, takeStock, transitions, validate
} from '../../../commerce-rules.mjs';

const digest = value => createHash('sha256').update(value).digest();
const catalogueData = config => ({ ...Object.fromEntries(fields.map(field => [field, config[field]])), ...(config.festiveOffers === undefined ? {} : { festiveOffers: config.festiveOffers }) });
const publicOrder = row => ({ id:row.id, status:row.status, totalKobo:row.data.totalKobo });
const adminOrder = row => ({ id:row.id, status:row.status, createdAt:row.created_at, ...row.data });
const orderId = /^[\w-]{24}$/;
const requestId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const origin = 'https://jofforka.github.io';
const headers = {
  'Content-Type':'application/json; charset=utf-8',
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Headers':'authorization, content-type',
  'Access-Control-Allow-Methods':'GET, POST, PUT, PATCH, OPTIONS',
  'Vary':'Origin'
};

async function readJson(request, limit = 64000) {
  need(/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? ''), 'Expected JSON.', 415);
  need(Number(request.headers.get('content-length')) <= limit, 'Request is too large.', 413);
  need(request.body, 'Expected a JSON object.');
  const reader = request.body.pipeThrough(new TextDecoderStream()).getReader();
  let received = 0;
  const chunks = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      received += new TextEncoder().encode(value).length;
      if (received > limit) {
        await reader.cancel();
        need(false, 'Request is too large.', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let data;
  try { data = JSON.parse(chunks.join('')); } catch { need(false, 'Invalid JSON.'); }
  need(data && typeof data === 'object' && !Array.isArray(data), 'Expected a JSON object.');
  return data;
}

function restClient(url, secret) {
  return async (path, data) => {
    const response = await fetch(`${url}/rest/v1/${path}`, {
      method:data === undefined ? 'GET' : 'POST',
      headers:{ apikey:secret, Authorization:`Bearer ${secret}`, 'Content-Type':'application/json' },
      body:data === undefined ? undefined : JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) {
      need(result?.message !== 'ruono_reserved_variant', 'Keep variants with open orders in inventory. They may be made inactive.', 409);
      need(result?.message !== 'ruono_promotion_unavailable','Promotion is no longer available. Review your order.',409);
      throw new Error(`Ruono database request failed (${response.status}, ${result?.code ?? 'unknown'}).`);
    }
    return result;
  };
}

// Checkout release is independent of the optional legacy administrator credential.
export function checkoutReleaseEnabled(env) {
  return env.get('RUNO_ORDERS_ENABLED') === 'true'
    && Boolean(env.get('SUPABASE_URL') && env.get('SUPABASE_ANON_KEY') && env.get('SUPABASE_SERVICE_ROLE_KEY'));
}

export function commerceHandler({ db, adminToken, checkoutEnabled, authenticate, rateLimitSecret = adminToken ?? '' }) {
  const adminHash = adminToken?.length >= 32 ? digest(`Bearer ${adminToken}`) : null;
  const read = async () => {
    const [row] = await db('ruono_catalogue?id=eq.1&select=revision,data');
    if (!row) throw new Error('Ruono catalogue has not been seeded.');
    return { revision:row.revision, ...row.data };
  };
  const findOrder = async (column, value) => {
    const [row] = await db(`ruono_orders?${column}=eq.${encodeURIComponent(value)}&limit=1`);
    return row;
  };
  const rpc = (name, data) => db(`rpc/ruono_${name}`, data);

  async function applyPromotion(quote,input,customerId){
    if(input.promotionCode==null||input.promotionCode==='')return quote;
    need(customerId,'Sign in to use a promotion.',401);
    need(typeof input.promotionCode==='string'&&/^[A-Z0-9-]{3,32}$/.test(input.promotionCode),'Invalid promotion code.');
    const promo=await rpc('promotion_quote',{p_code:input.promotionCode,p_customer:customerId,p_subtotal:quote.subtotalKobo,p_delivery:quote.deliveryKobo});
    need(promo,'Promotion is unavailable or its limit has been reached.',409);
    return {...quote,promotion:promo,discountKobo:promo.discountKobo,totalKobo:quote.totalKobo-promo.discountKobo};
  }
  async function placeOrder(input, client, customerId = null) {
    need(typeof input.requestId === 'string' && requestId.test(input.requestId), 'Invalid order request key.');
    const requestHash = digest(JSON.stringify(input)).toString('hex');
    const order = randomBytes(18).toString('base64url');
    for (let attempt = 0; attempt < 4; attempt++) {
      const config = await read();
      const previous = await findOrder('request_id', input.requestId);
      if (previous) {
        need((previous.customer_user_id ?? null) === customerId && previous.request_hash === requestHash, 'This request key already belongs to another order.', 409);
        return publicOrder(previous);
      }
      if (attempt === 0) {
        const clientHash = createHmac('sha256', rateLimitSecret).update('ruono-checkout:'+client).digest('hex');
        need(await rpc('attempt', { client:clientHash }), 'Too many order attempts. Try again later.', 429);
      }
      const customer = orderCustomer(input);
      const quote = await applyPromotion(resolve(config, input, true),input,customerId);
      need(input.expectedKobo === quote.totalKobo, 'The order total changed. Review the new quote before placing the order.', 409);
      takeStock(config, quote.stock, -1);
      const orderData = { ...quote, stock:[...quote.stock], fulfillment:input.fulfillment, customer };
      if (await rpc(quote.promotion?'place_promoted_order':customerId ? 'place_customer_order' : 'place_order', quote.promotion?{p_revision:config.revision,p_next:catalogueData(config),p_order:order,p_request:input.requestId,p_hash:requestHash,p_data:orderData,p_customer:customerId,p_code:input.promotionCode}: {
        expected_revision:config.revision, next_data:catalogueData(config), order_id:order,
        idempotency_id:input.requestId, payload_hash:requestHash, order_data:orderData, ...(customerId ? {customer_id:customerId} : {})
      })) return publicOrder({ id:order, status:'pending_confirmation', data:orderData });
    }
    need(false, 'The store is busy. Retry the same order.', 503);
  }

  async function setStatus(id, status) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const config = await read();
      const row = await findOrder('id', id);
      need(row, 'Order not found.', 404);
      if (row.status === status) return publicOrder(row);
      need(transitions[row.status]?.includes(status), 'This order status transition is invalid.', 409);
      if (status === 'cancelled') takeStock(config, new Map(row.data.stock), 1);
      if (await rpc('change_order_status', {
        expected_revision:config.revision, next_data:status === 'cancelled' ? catalogueData(config) : null,
        order_id:id, expected_status:row.status, next_status:status
      })) return publicOrder({ ...row, status });
    }
    need(false, 'The store is busy. Try the status update again.', 503);
  }

  return async function handle(request) {
    const json = (value, status = 200) => Response.json(value, { status, headers });
    try {
      const requestOrigin = request.headers.get('origin');
      need(!requestOrigin || requestOrigin === origin, 'Cross-origin request denied.', 403);
      if (request.method === 'OPTIONS') return new Response(null, { status:204, headers });

      const [, path] = new URL(request.url).pathname.match(/\/ruono-commerce\/(.+)$/) ?? [];
      const { method } = request;
      if (path?.startsWith('admin/')) {
        const authorization=request.headers.get('authorization') ?? '';
        if (!(adminHash && timingSafeEqual(adminHash,digest(authorization)))) {
          const user=authenticate && await authenticate(authorization);
          need(user?.id,'Admin authentication required.',401);
          const [member]=await db('ruono_staff_members?user_id=eq.'+encodeURIComponent(user.id)+'&active=eq.true&select=role');
          need(member && ['owner','super_admin'].includes(member.role),'Administrator access required.',403);
        }
      }
      if ((['management/me','management/orders','management/staff','management/inventory','management/expenses','management/transactions','management/suppliers','management/acquisitions','management/valuation','management/reconciliation','management/market-requests','management/stock-losses','management/promotions','management/expense-allocations','management/contribution','management/settlement','management/variant-controls','management/finance-readiness','management/profit-basis','management/earnings','management/payouts','management/delivery-workspace','management/payout-corrections','management/system-status','management/audit','management/returns'].includes(path) && method === 'GET') || (['management/opening-stock','management/restock','management/pos','management/expenses','management/expense-review','management/financial-summary','management/acquire-stock','management/suppliers','management/payment-event','management/agreement-draft','management/agreement-withdraw','management/market-quote','management/market-fulfil','management/stock-loss','management/staff-access','management/staff-active','management/dispatch-status','management/promotion-draft','management/promotion-active','management/allocate-expense','management/confirm-settlement','management/variant-control','management/agreement-activate','management/profit-review','management/payout-action','management/profit-review-void','management/delivery-assign','management/delivery-progress','management/payout-correction','management/accounting-report','management/stock-return'].includes(path) && method === 'POST')) {
        need(authenticate, 'Management authentication unavailable.', 503);
        const user = await authenticate(request.headers.get('authorization'));
        need(user?.id, 'Authentication required.', 401);
        const [member] = await db('ruono_staff_members?user_id=eq.' + encodeURIComponent(user.id) + '&active=eq.true&select=role,display_name');
        need(member && ['super_admin','owner','operations_staff'].includes(member.role), 'Management access denied.', 403);
        if(path==='management/system-status'||path==='management/audit'){
          need(member.role==='super_admin','Developer administrator access required.',403);
          if(path==='management/audit'){
            const before=new URL(request.url).searchParams.get('before');
            need(before===null||(/^[1-9][0-9]{0,18}$/.test(before)&&BigInt(before)<=9223372036854775807n),'Invalid audit cursor.');
            const rows=await rpc('admin_audit_page',{p_actor:user.id,p_before:before});
            return json(rows.map(({audit_id,...row})=>row));
          }
          const config=await read();
          return json({catalogueRevision:config.revision,products:config.products.length,variants:config.products.reduce((n,p)=>n+p.variants.length,0),checkoutEnabled:checkoutEnabled===true,legacyAdminConfigured:!!adminHash,role:member.role});
        }
        if(path==='management/market-requests'||path==='management/market-quote'||path==='management/market-fulfil'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          if(method==='GET'){
            const rows=await db('ruono_market_requests?select=id,access_token,name,phone,locality,shopping_list,status,quote_items,goods_kobo,delivery_kobo,quote_expires,created_at,updated_at&order=created_at.desc&limit=100');
            return json(rows);
          }
          const x=await readJson(request,16000);
          need(typeof x.id==='string'&&requestId.test(x.id),'Invalid request.');
          if(path==='management/market-fulfil'){
            need(['preparing','delivered'].includes(x.status),'Invalid status.');
            return json(await rpc('market_fulfil',{p_actor:user.id,p_id:x.id,p_status:x.status}));
          }
          const expiry=Date.parse(x.expires);
          need(typeof x.items==='string'&&x.items.trim().length>=3&&x.items.length<=4000&&Number.isSafeInteger(x.goodsKobo)&&x.goodsKobo>0&&x.goodsKobo<=100000000000&&Number.isSafeInteger(x.deliveryKobo)&&x.deliveryKobo>=0&&x.deliveryKobo<=100000000000&&Number.isFinite(expiry)&&expiry>Date.now()&&expiry<=Date.now()+30*86400000,'Invalid quotation.');
          const result=await rpc('quote_market',{p_actor:user.id,p_id:x.id,p_items:x.items.trim(),p_goods:x.goodsKobo,p_delivery:x.deliveryKobo,p_expiry:new Date(expiry).toISOString()});
          return json(result);
        }
        if (path === 'management/valuation') {
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          return json(await rpc('inventory_valuation_report',{p_actor:user.id}));
        }
        if (path === 'management/suppliers' || path === 'management/acquisitions') {
          need(['owner', 'super_admin'].includes(member.role), 'Administrator access required.', 403);
          if (path === 'management/acquisitions') {
            const supplier = new URL(request.url).searchParams.get('supplier');
            need(supplier === null || requestId.test(supplier), 'Invalid supplier.', 400);
            const filter = supplier ? '&supplier_id=eq.' + supplier : '';
            return json(await db('ruono_inventory_acquisitions?select=id,supplier_id,sku,quantity,unit_cost_kobo,reference,kind,created_at&order=created_at.desc,id.desc&limit=100' + filter));
          }
          if (method === 'GET') return json(await db('ruono_suppliers?select=id,name,active&order=name.asc,id.asc'));
          const { id, name, active, create } = await readJson(request, 4096);
          need(typeof id === 'string' && requestId.test(id) &&
            typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 160 &&
            typeof active === 'boolean' && typeof create === 'boolean', 'Invalid supplier record.');
          const supplier = await rpc('save_supplier', {
            p_actor: user.id, p_id: id, p_name: name.trim(), p_active: active, p_create: create
          });
          need(supplier, 'The supplier record changed. Refresh and try again.', 409);
          return json(supplier, create ? 201 : 200);
        }
        if(path==='management/acquire-stock'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=await readJson(request,4096);
          need(typeof x.requestId==='string'&&requestId.test(x.requestId)&&typeof x.sku==='string'&&x.sku.length>0&&x.sku.length<=128&&Number.isInteger(x.quantity)&&x.quantity>0&&x.quantity<=1000000000&&Number.isInteger(x.revision)&&x.revision>=0&&(x.unitCostKobo===null||(Number.isSafeInteger(x.unitCostKobo)&&x.unitCostKobo>=0&&x.unitCostKobo<=100000000000))&&typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.trim().length<=200&&['opening','purchase'].includes(x.kind),'Invalid acquisition.');
          need(x.supplierId==null||(typeof x.supplierId==='string'&&requestId.test(x.supplierId)&&x.kind==='purchase'),'Invalid supplier.');
          return json(await rpc('acquire_stock',{p_actor:user.id,p_request:x.requestId,p_sku:x.sku,p_quantity:x.quantity,p_revision:x.revision,p_unit_cost:x.unitCostKobo,p_reference:x.reference.trim(),p_kind:x.kind,p_supplier:x.supplierId??null}),201);
        }
        if(['management/agreement-activate','management/profit-basis','management/profit-review','management/earnings','management/payouts','management/payout-action','management/profit-review-void'].includes(path)){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          if(path==='management/earnings')return json(await rpc('earnings_register',{p_actor:user.id}));
          if(path==='management/payouts')return json(await rpc('payout_register',{p_actor:user.id}));
          const x=method==='GET'?Object.fromEntries(new URL(request.url).searchParams):await readJson(request,4096);
          if(path==='management/profit-review-void'){need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.reason==='string'&&x.reason.trim().length>=3&&x.reason.length<=500,'Valid review reference and reason required.');return json(await rpc('void_profit_review',{p_actor:user.id,p_id:x.id,p_reason:x.reason.trim()}));}
          if(path==='management/agreement-activate'){need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.length<=200&&x.attested===true,'Approved agreement evidence required.');return json(await rpc('activate_agreement',{p_actor:user.id,p_id:x.id,p_reference:x.reference.trim()}));}
          if(path==='management/payout-action'){
            need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.earningId==='string'&&requestId.test(x.earningId)&&['request','approve','record_paid','cancel'].includes(x.action)&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.length<=500,'Invalid payout action.');
            const t=Date.parse(x.paidAt);
            if(x.action==='record_paid')need(typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.length<=200&&Number.isFinite(t)&&t<=Date.now()&&x.attested===true,'Actual external payment evidence required.');
            return json(await rpc('payout_action',{p_actor:user.id,p_id:x.id,p_earning:x.earningId,p_action:x.action,p_note:x.note.trim(),p_reference:x.action==='record_paid'?x.reference.trim():null,p_paid_at:x.action==='record_paid'?new Date(t).toISOString():null}));
          }
          need(['pos','online'].includes(x.channel)&&typeof x.transaction==='string'&&(x.channel==='pos'?requestId:orderId).test(x.transaction),'Invalid transaction.');
          const basis=await rpc('profit_review_basis',{p_actor:user.id,p_channel:x.channel,p_transaction:x.transaction});
          const fingerprint=digest(JSON.stringify(basis)).toString('hex');
          if(method==='GET')return json({basis,fingerprint});
          need(typeof x.id==='string'&&requestId.test(x.id)&&x.fingerprint===fingerprint&&x.attested===true&&typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.length<=200&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.length<=500,'Review changed or all-cost evidence missing.',409);
          return json(await rpc('record_profit_review',{p_actor:user.id,p_id:x.id,p_channel:x.channel,p_transaction:x.transaction,p_expected:basis,p_reference:x.reference.trim(),p_note:x.note.trim()}),201);
        }
        if(path==='management/agreement-draft'||path==='management/agreement-withdraw'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=await readJson(request,4096);
          need(typeof x.id==='string'&&requestId.test(x.id),'Invalid draft identifier.');
          if(path==='management/agreement-withdraw'){
            need(typeof x.reason==='string'&&x.reason.trim().length>=3&&x.reason.trim().length<=500,'Invalid withdrawal reason.');
            return json(await rpc('withdraw_investor_draft',{p_actor:user.id,p_id:x.id,p_reason:x.reason.trim()}));
          }
          const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
          need(typeof x.email==='string'&&x.email.trim().length<=254&&x.email.includes('@')&&['capital','strategic_partner'].includes(x.type)&&Number.isSafeInteger(x.capitalKobo)&&x.capitalKobo>=0&&x.capitalKobo<=100000000000000&&(x.type!=='capital'||x.capitalKobo>0)&&Number.isInteger(x.shareBps)&&x.shareBps>=1&&x.shareBps<=10000&&date(x.start)&&(x.end===null||(date(x.end)&&x.end>=x.start))&&['monthly','quarterly','annual','manual'].includes(x.cadence)&&typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.trim().length<=200,'Invalid agreement terms.');
          return json(await rpc('create_investor_draft',{p_actor:user.id,p_id:x.id,p_email:null,p_type:x.type,p_capital:x.capitalKobo,p_bps:x.shareBps,p_start:x.start,p_end:x.end,p_cadence:x.cadence,p_reference:x.reference.trim()}),201);
        }
        if(path==='management/variant-controls'){
          return json(await db('ruono_variant_controls?select=sku,barcode,reorder_level&order=sku'));
        }
        if(path==='management/variant-control'||path==='management/finance-readiness'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          if(method==='GET')return json(await rpc('financial_release_readiness',{p_actor:user.id}));
          const x=await readJson(request,2048);
          need(typeof x.sku==='string'&&x.sku.length>0&&x.sku.length<=128&&(x.barcode===null||(typeof x.barcode==='string'&&/^[0-9A-Z-]{4,32}$/.test(x.barcode)))&&Number.isInteger(x.reorderLevel)&&x.reorderLevel>=0&&x.reorderLevel<=1000000000,'Invalid variant controls.');
          return json(await rpc('set_variant_controls',{p_actor:user.id,p_sku:x.sku,p_barcode:x.barcode,p_level:x.reorderLevel}));
        }
        if(path==='management/returns'||path==='management/stock-return'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=method==='GET'?Object.fromEntries(new URL(request.url).searchParams):await readJson(request,4096);
          if(method==='GET'){
            need(['pos','online'].includes(x.channel)&&typeof x.transaction==='string'&&(x.channel==='pos'?requestId:orderId).test(x.transaction),'Invalid transaction.');
            return json(await rpc('return_workspace',{p_actor:user.id,p_channel:x.channel,p_transaction:x.transaction}));
          }
          need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.refundId==='string'&&requestId.test(x.refundId)&&typeof x.sku==='string'&&x.sku.length>=1&&x.sku.length<=128&&Number.isInteger(x.quantity)&&x.quantity>0&&x.quantity<=1000000000&&['resellable','unsellable'].includes(x.condition)&&typeof x.evidence==='string'&&x.evidence.trim().length>=3&&x.evidence.length<=500,'Invalid stock return.');
          return json(await rpc('record_stock_return',{p_actor:user.id,p_id:x.id,p_refund:x.refundId,p_sku:x.sku,p_qty:x.quantity,p_condition:x.condition,p_evidence:x.evidence.trim()}),201);
        }
        if(path==='management/settlement'||path==='management/confirm-settlement'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=method==='GET'?Object.fromEntries(new URL(request.url).searchParams):await readJson(request,4096);
          if(method==='GET'){need(['pos','online'].includes(x.channel)&&typeof x.transaction==='string'&&(x.channel==='pos'?requestId:orderId).test(x.transaction),'Invalid transaction.');return json(await rpc('settlement_report',{p_actor:user.id,p_channel:x.channel,p_transaction:x.transaction}));}
          const t=Date.parse(x.settledAt);
          need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.paymentId==='string'&&requestId.test(x.paymentId)&&['bank_statement','provider_statement','cash_count'].includes(x.source)&&typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.length<=200&&Number.isSafeInteger(x.amountKobo)&&x.amountKobo>=0&&x.amountKobo<=200000000000&&Number.isSafeInteger(x.feeKobo)&&x.feeKobo>=0&&x.feeKobo<=100000000000&&Number.isFinite(t)&&t<=Date.now()&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.length<=500&&(x.reverse==null||(typeof x.reverse==='string'&&requestId.test(x.reverse))),'Invalid settlement evidence.');
          return json(await rpc('confirm_settlement',{p_actor:user.id,p_id:x.id,p_payment:x.paymentId,p_source:x.source,p_reference:x.reference.trim(),p_amount:x.amountKobo,p_fee:x.feeKobo,p_settled:new Date(t).toISOString(),p_note:x.note.trim(),p_reverse:x.reverse??null}),201);
        }
        if(path==='management/reconciliation'||path==='management/payment-event'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=method==='GET'?Object.fromEntries(new URL(request.url).searchParams):await readJson(request,4096);
          need(['pos','online'].includes(x.channel)&&typeof x.transaction==='string'&&(x.channel==='pos'?requestId:orderId).test(x.transaction),'Invalid transaction.');
          if(method==='GET')return json(await rpc('payment_reconciliation',{p_actor:user.id,p_channel:x.channel,p_transaction:x.transaction}));
          const occurred=Date.parse(x.occurredAt);
          need(typeof x.id==='string'&&requestId.test(x.id)&&['receipt','refund'].includes(x.kind)&&Number.isSafeInteger(x.amountKobo)&&x.amountKobo>0&&x.amountKobo<=100000000000&&(x.feeKobo===null||(Number.isSafeInteger(x.feeKobo)&&x.feeKobo>=0&&x.feeKobo<=100000000000))&&['cash','transfer','card'].includes(x.method)&&typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.trim().length<=200&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.trim().length<=500&&Number.isFinite(occurred)&&occurred<=Date.now(),'Invalid payment evidence.');
          return json(await rpc('record_payment_event',{p_actor:user.id,p_id:x.id,p_channel:x.channel,p_transaction:x.transaction,p_kind:x.kind,p_amount:x.amountKobo,p_fee:x.feeKobo,p_method:x.method,p_reference:x.reference.trim(),p_note:x.note.trim(),p_occurred:new Date(occurred).toISOString()}),201);
        }
        if(['management/payout-corrections','management/payout-correction','management/accounting-report'].includes(path)){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          if(method==='GET')return json(await rpc('payout_correction_register',{p_actor:user.id}));
          const x=await readJson(request,4096);
          if(path==='management/accounting-report'){
            const start=Date.parse(x.start),end=Date.parse(x.end);
            need(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end-start<=366*86400000,'Invalid reporting period.');
            return json(await rpc('period_accounting_report',{p_actor:user.id,p_start:new Date(start).toISOString(),p_end:new Date(end).toISOString()}));
          }
          need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.payoutId==='string'&&requestId.test(x.payoutId)&&['propose','approve','record_recovered','cancel'].includes(x.action)&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.length<=500,'Invalid correction action.');
          const evidence=['propose','record_recovered'].includes(x.action),at=Date.parse(x.recoveredAt);
          if(evidence)need(Number.isSafeInteger(x.amountKobo)&&x.amountKobo>0&&typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.length<=200&&x.attested===true,'Documented correction evidence required.');
          if(x.action==='record_recovered')need(Number.isFinite(at)&&at<=Date.now(),'Actual recovery date required.');
          return json(await rpc('payout_correction_action',{p_actor:user.id,p_id:x.id,p_payout:x.payoutId,p_action:x.action,p_amount:evidence?x.amountKobo:null,p_reference:evidence?x.reference.trim():null,p_note:x.note.trim(),p_at:x.action==='record_recovered'?new Date(at).toISOString():null}));
        }
        if(path==='management/financial-summary'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=await readJson(request,1024);
          const start=Date.parse(x.start),end=Date.parse(x.end);
          need(typeof x.start==='string'&&typeof x.end==='string'&&Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end-start<=366*86400000,'Invalid reporting period.');
          const args={p_actor:user.id,p_start:new Date(start).toISOString(),p_end:new Date(end).toISOString()};
          const [summary,cash]=await Promise.all([rpc('financial_summary',args),rpc('cash_period_summary',args)]);
          return json({...summary,cash});
        }
        if(path==='management/transactions'){
          const sales=await db('ruono_pos_sales?select=id,total_kobo,payment_method,created_at&order=created_at.desc&limit=100');
          const orders=await db('ruono_orders?select=id,status,created_at,data&order=created_at.desc&limit=100');
          return json({sales,orders:orders.map(o=>({id:o.id,status:o.status,created_at:o.created_at,total_kobo:o.data.totalKobo}))});
        }
        if(path==='management/expenses'){
          if(method==='GET')return json(await db('ruono_expenses?select=id,amount_kobo,category,description,payment_method,status,created_at,review_note&order=created_at.desc&limit=100'+(member.role==='operations_staff'?'&actor_id=eq.'+encodeURIComponent(user.id):'')));
          const x=await readJson(request,4096);
          need(typeof x.requestId==='string'&&requestId.test(x.requestId)&&Number.isSafeInteger(x.amountKobo)&&x.amountKobo>0&&x.amountKobo<=100000000000&&typeof x.category==='string'&&x.category.trim().length>=1&&x.category.trim().length<=80&&typeof x.description==='string'&&x.description.trim().length>=3&&x.description.trim().length<=500&&['cash','transfer','card'].includes(x.paymentMethod),'Invalid expense.');
          const e=await rpc('submit_expense',{p_actor:user.id,p_request:x.requestId,p_amount:x.amountKobo,p_category:x.category.trim(),p_description:x.description.trim(),p_payment:x.paymentMethod});
          need(e,'Expense request conflict.',409);return json(e,201);
        }
        if(path==='management/expense-review'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=await readJson(request,4096);
          need(typeof x.id==='string'&&requestId.test(x.id)&&['approved','rejected'].includes(x.status)&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.trim().length<=500,'Invalid review.');
          const e=await rpc('review_expense',{p_actor:user.id,p_id:x.id,p_status:x.status,p_note:x.note.trim()});
          need(e,'Expense already reviewed or missing.',409);return json(e);
        }
        if (path === 'management/pos') {
          const input=await readJson(request);
          need(typeof input.requestId==='string' && requestId.test(input.requestId) && ['cash','transfer','card'].includes(input.paymentMethod) && Number.isSafeInteger(input.expectedKobo) && input.expectedKobo>0 && Array.isArray(input.lines) && input.lines.every(l=>l?.kind==='product'),'Invalid POS sale.');
          const hash=digest(JSON.stringify(input)).toString('hex');
          for(let attempt=0;attempt<4;attempt++){
            // Read the stock revision before looking up a concurrent retry's receipt.
            const c=await read();
            const [previous]=await db('ruono_pos_sales?request_id=eq.'+encodeURIComponent(input.requestId)+'&limit=1');
            if(previous){need(previous.actor_id===user.id && previous.request_hash===hash,'Request conflict.',409);const {request_hash,...receipt}=previous;return json(receipt);}
            const quote=resolve(c,input,false);
            need(quote.totalKobo===input.expectedKobo,'Price changed. Review quote.',409);
            takeStock(c,quote.stock,-1);
            const receipt=await rpc('commit_pos',{p_actor:user.id,p_request:input.requestId,p_revision:c.revision,p_next:catalogueData(c),p_lines:quote.lines,p_total:quote.totalKobo,p_payment:input.paymentMethod,p_hash:hash});
            if(receipt)return json(receipt,201);
          }
          need(false,'Inventory busy. Retry the same sale.',503);
        }
        if(path==='management/stock-losses'||path==='management/stock-loss'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          if(method==='GET')return json(await db('ruono_stock_losses?select=id,sku,quantity,before_qty,after_qty,reason,evidence,unit_cost_kobo,loss_cost_kobo,created_at&order=created_at.desc&limit=100'));
          const x=await readJson(request,4096);
          need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.sku==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(x.sku)&&Number.isInteger(x.quantity)&&x.quantity>0&&x.quantity<=1000000000&&Number.isInteger(x.revision)&&x.revision>=0&&['spoilage','damage','theft','count_correction','other'].includes(x.reason)&&typeof x.evidence==='string'&&x.evidence.trim().length>=3&&x.evidence.length<=500,'Invalid stock adjustment.');
          return json(await rpc('record_stock_loss',{p_actor:user.id,p_id:x.id,p_sku:x.sku,p_quantity:x.quantity,p_revision:x.revision,p_reason:x.reason,p_evidence:x.evidence.trim()}),201);
        }
        if (path === 'management/inventory') {
          const c=await read();
          return json({revision:c.revision,products:c.products.map(p=>({name:p.name,active:p.active,variants:p.variants.map(v=>({id:v.id,name:v.name,stock:v.stock,priceKobo:v.priceKobo,active:v.active}))}))});
        }
        if (path === 'management/restock') {
 need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
 const {sku,quantity,revision,reason}=await readJson(request,2048);
 need(typeof sku==='string' && /^[a-zA-Z0-9-]{1,64}$/.test(sku) && Number.isInteger(quantity) && quantity>0 && quantity<=1000000000 && Number.isInteger(revision) && revision>=0 && typeof reason==='string' && reason.trim().length>=3 && reason.trim().length<=200,'Invalid restock entry.');
 const c=await read();need(c.revision===revision,'Catalogue changed. Refresh inventory.',409);
 const v=c.products.flatMap(p=>p.variants).find(v=>v.id===sku);need(v && Number.isInteger(v.stock) && v.stock+quantity<=1000000000,'Record opening stock first or check quantity.',409);
 return json({revision:await rpc('restock',{p_actor:user.id,p_sku:sku,p_quantity:quantity,p_revision:revision,p_reason:reason.trim()})});
 }
 if (path === 'management/opening-stock') {
 need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const {sku,quantity,revision}=await readJson(request,2048);
          need(typeof sku==='string' && /^[a-zA-Z0-9-]{1,64}$/.test(sku) && Number.isInteger(quantity) && quantity>=0 && quantity<=1000000000 && Number.isInteger(revision) && revision>=0,'Invalid stock entry.');
          const c=await read();
          need(c.revision===revision,'Catalogue changed. Refresh inventory.',409);
          const v=c.products.flatMap(p=>p.variants).find(v=>v.id===sku);
          need(v && v.stock==null,'Opening stock already recorded or variant missing.',409);
          return json({revision:await rpc('set_opening_stock',{p_actor:user.id,p_sku:sku,p_quantity:quantity,p_revision:revision})});
        }
        if (path === 'management/orders') return json((await db('ruono_orders?select=id,status,created_at,data&order=created_at.desc&limit=100')).map(row=>({id:row.id,status:row.status,createdAt:row.created_at,totalKobo:row.data.totalKobo})));
        if(['management/expense-allocations','management/contribution','management/allocate-expense'].includes(path)){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          if(path==='management/expense-allocations')return json(await rpc('expense_allocation_register',{p_actor:user.id}));
          const x=method==='GET'?Object.fromEntries(new URL(request.url).searchParams):await readJson(request,4096);
          need(['pos','online'].includes(x.channel)&&typeof x.transaction==='string'&&(x.channel==='pos'?requestId:orderId).test(x.transaction),'Invalid transaction.');
          if(path==='management/contribution')return json(await rpc('transaction_contribution',{p_actor:user.id,p_channel:x.channel,p_transaction:x.transaction}));
          need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.expenseId==='string'&&requestId.test(x.expenseId)&&Number.isSafeInteger(x.amountKobo)&&x.amountKobo>0&&x.amountKobo<=100000000000&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.length<=500&&(x.reverse==null||(typeof x.reverse==='string'&&requestId.test(x.reverse))),'Invalid expense allocation.');
          return json(await rpc('allocate_expense',{p_actor:user.id,p_id:x.id,p_expense:x.expenseId,p_channel:x.channel,p_transaction:x.transaction,p_amount:x.amountKobo,p_note:x.note.trim(),p_reverse:x.reverse??null}),201);
        }
        if(['management/promotions','management/promotion-draft','management/promotion-active'].includes(path)){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          if(method==='GET')return json(await db('ruono_promotions?select=id,code,kind,value,minimum_kobo,starts_at,ends_at,max_uses,per_customer,active&order=created_at.desc&limit=100'));
          const x=await readJson(request,4096);
          need(typeof x.id==='string'&&requestId.test(x.id),'Invalid promotion identifier.');
          if(path==='management/promotion-active'){need(typeof x.active==='boolean','Invalid status.');return json(await rpc('set_promotion_active',{p_actor:user.id,p_id:x.id,p_active:x.active}));}
          const start=Date.parse(x.start),end=Date.parse(x.end);
          need(typeof x.code==='string'&&/^[A-Z0-9-]{3,32}$/.test(x.code)&&['fixed','percentage','free_delivery'].includes(x.kind)&&Number.isSafeInteger(x.value)&&(x.kind==='fixed'?x.value>0&&x.value<=100000000000:x.kind==='percentage'?x.value>0&&x.value<=10000:x.value===0)&&Number.isSafeInteger(x.minimumKobo)&&x.minimumKobo>=0&&x.minimumKobo<=100000000000&&Number.isFinite(start)&&Number.isFinite(end)&&end>start&&Number.isInteger(x.maxUses)&&x.maxUses>=1&&x.maxUses<=1000000&&Number.isInteger(x.perCustomer)&&x.perCustomer>=1&&x.perCustomer<=Math.min(1000,x.maxUses),'Invalid promotion terms.');
          return json(await rpc('create_promotion',{p_actor:user.id,p_id:x.id,p_code:x.code,p_kind:x.kind,p_value:x.value,p_min:x.minimumKobo,p_start:new Date(start).toISOString(),p_end:new Date(end).toISOString(),p_max:x.maxUses,p_per:x.perCustomer}),201);
        }
        if(['management/delivery-workspace','management/delivery-assign','management/delivery-progress'].includes(path)){
          if(method==='GET')return json(await rpc('delivery_workspace',{p_actor:user.id}));
          const x=await readJson(request,4096);
          need(typeof x.id==='string'&&orderId.test(x.id),'Invalid order reference.');
          if(path==='management/delivery-assign'){
            need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
            need(typeof x.staffId==='string'&&requestId.test(x.staffId),'Invalid staff reference.');
            return json(await rpc('assign_delivery',{p_actor:user.id,p_order:x.id,p_staff:x.staffId}));
          }
          need(['in_transit','handover_recorded'].includes(x.state),'Invalid delivery state.');
          if(x.state==='handover_recorded')need(typeof x.reference==='string'&&x.reference.trim().length>=3&&x.reference.length<=200&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.length<=500,'Delivery evidence required.');
          return json(await rpc('delivery_progress',{p_actor:user.id,p_order:x.id,p_state:x.state,p_reference:x.state==='handover_recorded'?x.reference.trim():null,p_note:x.state==='handover_recorded'?x.note.trim():null}));
        }
        if(path==='management/staff-access'||path==='management/staff-active'||path==='management/dispatch-status'){
          need(['owner','super_admin'].includes(member.role),'Administrator access required.',403);
          const x=await readJson(request,4096);
          if(path==='management/staff-access'){
            need(typeof x.email==='string'&&x.email.trim().length>=3&&x.email.trim().length<=254&&x.email.includes('@')&&typeof x.name==='string'&&x.name.trim().length>=1&&x.name.trim().length<=120&&typeof x.active==='boolean','Invalid staff details.');
            return json(await rpc('manage_operations_staff',{p_actor:user.id,p_email:x.email.trim(),p_name:x.name.trim(),p_active:x.active}));
          }
          if(path==='management/staff-active'){
            need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.active==='boolean','Invalid staff access change.');
            return json(await rpc('set_operations_active',{p_actor:user.id,p_target:x.id,p_active:x.active}));
          }
          need(typeof x.id==='string'&&orderId.test(x.id)&&typeof x.status==='string'&&['confirmed','packed','fulfilled','cancelled'].includes(x.status)&&typeof x.note==='string'&&x.note.trim().length>=3&&x.note.length<=500,'Invalid dispatch update.');
          for(let attempt=0;attempt<4;attempt++){
            const config=await read(),row=await findOrder('id',x.id);
            need(row,'Order not found.',404);
            if(row.status===x.status)return json(publicOrder(row));
            need(transitions[row.status]?.includes(x.status),'Invalid status transition.',409);
            if(x.status==='cancelled')takeStock(config,new Map(row.data.stock),1);
            if(await rpc('dispatch_transition',{p_actor:user.id,p_revision:config.revision,p_next:x.status==='cancelled'?catalogueData(config):null,p_order:x.id,p_expected:row.status,p_status:x.status,p_note:x.note.trim()}))return json(publicOrder({...row,status:x.status}));
          }
          need(false,'Order changed. Refresh and retry.',409);
        }
        if (path === 'management/staff') {
          need(['super_admin','owner'].includes(member.role), 'Management access denied.', 403);
          return json(await db('ruono_staff_members?select=user_id,display_name,role,active&order=display_name'));
        }
        return json(member);
      }
      if(path==='market/request'&&method==='POST'){
        const x=await readJson(request,20000);
        const str=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max;
        need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.token==='string'&&requestId.test(x.token)&&str(x.name,1,120)&&typeof x.phone==='string'&&/^[1-9][0-9]{7,14}$/.test(x.phone)&&str(x.locality,2,200)&&str(x.list,3,4000)&&x.website==='','Invalid shopping list or contact details.');
        const client=request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()||'unknown';
        const result=await rpc('submit_market',{p_id:x.id,p_token:x.token,p_name:x.name,p_email:null,p_phone:x.phone,p_locality:x.locality,p_list:x.list,p_client:digest(client).toString('hex')});
        need(!result.limited,'Too many requests. Try again later.',429);
        return json(result,201);
      }
      if(path==='market/status'&&method==='POST'){
        const x=await readJson(request,2048);
        need(typeof x.id==='string'&&requestId.test(x.id)&&typeof x.token==='string'&&requestId.test(x.token)&&(x.decision==null||['accepted','declined'].includes(x.decision)),'Invalid private request link.');
        const result=await rpc('market_customer',{p_id:x.id,p_token:x.token,p_decision:x.decision??null});
        need(result,'Request not found.',404);
        return json(result);
      }
      if (path === 'catalogue' && method === 'GET') return json({ ...publishCatalogue(await read()), checkoutEnabled });
      if (path === 'quote' && method === 'POST') {
        const input = await readJson(request);
        let customerId=null;if(input.promotionCode){const user=authenticate&&await authenticate(request.headers.get('authorization'));need(user?.id,'Sign in to use a promotion.',401);customerId=user.id;}
        const { stock, ...quote } = await applyPromotion(resolve(await read(), input, input.fulfillment != null),input,customerId);
        return json(quote);
      }
      if (path === 'orders' && method === 'POST') {
        need(checkoutEnabled, 'Online ordering is currently closed.', 503);
        const client = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
        const authorization=request.headers.get('authorization');let customerId=null;if(authorization){const user=authenticate&&await authenticate(authorization);need(user?.id,'Sign in again before placing your order.',401);customerId=user.id;}return json(await placeOrder(await readJson(request), client, customerId), 201);
      }
      if(path==='customer/earnings'&&method==='GET'){
        const user=authenticate&&await authenticate(request.headers.get('authorization'));need(user?.id,'Authentication required.',401);
        const agreements=await db('ruono_investor_agreements?beneficiary_id=eq.'+encodeURIComponent(user.id)+'&select=id,reference&limit=100');
        if(!agreements.length)return json([]);
        const names=new Map(agreements.map(a=>[a.id,a.reference]));
        const rows=await db('ruono_earnings_entries?agreement_id=in.('+agreements.map(a=>a.id).join(',')+')&select=id,agreement_id,amount_kobo,share_bps,created_at,ruono_profit_reviews(ruono_profit_review_voids(review_id)),ruono_earnings_payouts(status,paid_at)&order=created_at.desc&limit=100');
        return json(rows.filter(e=>names.has(e.agreement_id)).map(e=>{const review=e.ruono_profit_reviews;const v=review?.ruono_profit_review_voids;const payout=Array.isArray(e.ruono_earnings_payouts)?e.ruono_earnings_payouts[0]:e.ruono_earnings_payouts;return {id:e.id,reference:names.get(e.agreement_id),amountKobo:String(e.amount_kobo),shareBps:e.share_bps,createdAt:e.created_at,status:payout?.status==='paid'?'paid_recorded':v&&(Array.isArray(v)?v.length: true)?'voided':'provisional',paidAt:payout?.status==='paid'?payout.paid_at:null};}));
      }
      if(path==='customer/orders'&&method==='GET'){const user=authenticate&&await authenticate(request.headers.get('authorization'));need(user?.id,'Authentication required.',401);const rows=await db('ruono_orders?customer_user_id=eq.'+encodeURIComponent(user.id)+'&select=id,status,created_at,data&order=created_at.desc&limit=100');return json(rows.map(row=>({...publicOrder(row),createdAt:row.created_at})));}
      if (path === 'track' && method === 'POST') {
        const { id } = await readJson(request, 1024);
        need(typeof id === 'string' && orderId.test(id), 'Order not found.', 404);
        const row = await findOrder('id', id);
        need(row, 'Order not found.', 404);
        return json(publicOrder(row));
      }
      if (path === 'admin/catalogue' && method === 'GET') return json(await read());
      if (path === 'admin/catalogue' && method === 'PUT') {
        const { revision, ...data } = await readJson(request, 4000000);
        need(Number.isInteger(revision) && revision >= 0 && revision < 2147483647, 'Invalid catalogue revision.');
        const next = validate(data);
        need(await rpc('save_catalogue', { expected_revision:revision, next_data:next }), 'The catalogue changed. Reload before saving.', 409);
        return json({ revision:revision + 1, ...next });
      }
      if (path === 'admin/orders' && method === 'GET') {
        return json((await db('ruono_orders?order=created_at.desc&limit=100')).map(adminOrder));
      }
      const order = path?.match(/^admin\/orders\/([\w-]{24})$/);
      if (order && method === 'PATCH') {
        const { status } = await readJson(request, 1024);
        return json(await setStatus(order[1], status));
      }
      return json({ error:'Endpoint not found.' }, 404);
    } catch (error) {
      if (!error.status) console.error(error.message);
      return json({ error:error.status ? error.message : 'Store temporarily unavailable.' }, error.status ?? 500);
    }
  };
}

if (globalThis.Deno) {
  const { env, serve } = Deno;
  const adminToken = env.get('RUNO_ADMIN_TOKEN');
  serve(commerceHandler({
    db:restClient(env.get('SUPABASE_URL'), env.get('SUPABASE_SERVICE_ROLE_KEY')),
    adminToken,
    rateLimitSecret:env.get('SUPABASE_SERVICE_ROLE_KEY'),
    authenticate: async authorization => {
      if (!/^Bearer [^\s]+$/.test(authorization ?? '')) return null;
      const response = await fetch(env.get('SUPABASE_URL') + '/auth/v1/user', {headers:{apikey:env.get('SUPABASE_ANON_KEY'),Authorization:authorization}});
      return response.ok ? await response.json() : null;
    },
    checkoutEnabled:checkoutReleaseEnabled(env)
  }));
}
