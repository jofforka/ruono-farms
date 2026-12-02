import {element as el,money,request} from './commerce-api.js';
export async function mountMarketRequests(target,token,isCurrent){
const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
const status=el('p','Loading market requests…');status.setAttribute('role','status');target.append(status);
const refresh=el('button','Refresh requests');refresh.type='button';target.append(refresh);const output=el('div');target.append(output);let running=false;
const action=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=async()=>{if(!isCurrent()||running)return;running=true;b.disabled=true;try{await fn();await load();}catch(e){if(isCurrent())status.textContent=e.message;}finally{running=false;b.disabled=false;}};return b;};
const textBlock=(text)=>{const p=el('p',text);p.style.whiteSpace='pre-wrap';p.style.overflowWrap='anywhere';return p;};
async function load(){try{
const rows=await api('market-requests');if(!isCurrent())return;output.replaceChildren();status.textContent='Latest 100 market requests. Quotations require customer acceptance before preparation. Send quotations via WhatsApp; opening a chat does not confirm delivery.';
if(!rows.length){output.append(el('p','No market requests received.'));return;}
for(const r of rows){
const card=el('article');card.className='commerce-panel';card.append(el('h3',r.name+' · '+r.status),el('p','Reference: '+r.id),el('p','WhatsApp: +'+r.phone),el('p','Delivery area: '+r.locality),textBlock(r.shopping_list));
if(r.status==='submitted'){
const form=el('form');const field=(label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
const items=field('Itemized costing and quantities','textarea');items.rows=6;items.maxLength=4000;items.minLength=3;items.required=true;items.value=r.shopping_list;
const goods=field('Goods total (₦)');goods.type='number';goods.min='0.01';goods.max='1000000000';goods.step='0.01';goods.required=true;
const delivery=field('Delivery fee (₦)');delivery.type='number';delivery.min='0';delivery.max='1000000000';delivery.step='0.01';delivery.required=true;
const expires=field('Quotation valid until (Nigeria time)');expires.type='datetime-local';expires.required=true;expires.value=new Date(Date.now()+25*3600000).toISOString().slice(0,16);
const total=el('p','Total: —');form.append(total);form.oninput=()=>{total.textContent='Total: '+money(Math.round(Number(goods.value)*100)+Math.round(Number(delivery.value)*100));};
const save=el('button','Issue quotation');save.type='submit';form.append(save);let pending=null;
form.onsubmit=async e=>{e.preventDefault();if(!isCurrent()||running)return;if(!pending&&!confirm('Issue this fixed quotation to the customer?'))return;const expiry=new Date(expires.value+'+01:00');if(!Number.isFinite(+expiry)){status.textContent='Invalid expiry.';return;}pending??={id:r.id,items:items.value.trim(),goodsKobo:Math.round(Number(goods.value)*100),deliveryKobo:Math.round(Number(delivery.value)*100),expires:expiry.toISOString()};running=true;save.disabled=true;[items,goods,delivery,expires].forEach(x=>x.disabled=true);try{const d=await api('market-quote',pending);if(isCurrent()){await load();status.textContent='Quotation saved. Use Send quotation via WhatsApp and tap Send.';}}catch(err){if(isCurrent())status.textContent=err.message+' — retry the same quotation.';}finally{running=false;save.disabled=false;}};
card.append(form);
}else if(r.quote_items){card.append(textBlock(r.quote_items),el('p','Goods: '+money(r.goods_kobo)+' · Delivery: '+money(r.delivery_kobo)+' · Total: '+money(r.goods_kobo+r.delivery_kobo)),el('p','Expires: '+new Date(r.quote_expires).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})));}
if(r.quote_items&&r.status==='quoted'&&Date.parse(r.quote_expires)>Date.now()&&/^[1-9]\d{7,14}$/.test(r.phone)){const link='https://jofforka.github.io/ruono-farms/farmers-market.html#request='+r.id+'.'+r.access_token;const wa=el('a','Send quotation via WhatsApp');wa.className='runo-button';wa.target='_blank';wa.rel='noopener noreferrer';wa.href='https://wa.me/'+r.phone+'?text='+encodeURIComponent('Hello '+r.name+', here is your Ruono Farmers Market quotation.\n'+r.quote_items+'\nGoods: '+money(r.goods_kobo)+'\nDelivery: '+money(r.delivery_kobo)+'\nTotal: '+money(r.goods_kobo+r.delivery_kobo)+'\nReview and accept or decline privately: '+link);card.append(wa);}
if(r.status==='accepted'||r.status==='preparing'){const next=r.status==='accepted'?'preparing':'delivered';card.append(action(next==='preparing'?'Mark preparing':'Confirm delivered',async()=>{if(confirm(next==='preparing'?'Customer accepted the quote. Confirm fulfilment arrangements before preparing?':'Confirm that the order was actually delivered?'))await api('market-fulfil',{id:r.id,status:next});}));}
output.append(card);}
}catch(e){if(isCurrent())status.textContent=e.message;}}
refresh.onclick=()=>{if(!running)load();};await load();
}
