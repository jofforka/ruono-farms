import {element as el,request} from './commerce-api.js';
import {decimal,phoneNumber,calculate,money,message,lineTotal} from './billing-core.mjs';
const base='https://vfdhiovzzuaaqnsaithj.supabase.co/rest/v1/';
const key='sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W';
export async function mountBilling(target,token,isCurrent,role){
 const api=async(path,data,method='GET')=>{
  const r=await fetch(base+path,{method,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json',Prefer:'return=representation'},body:data===undefined?undefined:JSON.stringify(data),cache:'no-store'});
  if(!r.ok)throw Error('Billing request failed ('+r.status+'). Refresh before retrying.');
  return r.json();
 };
 const status=el('p','Loading billing…');status.setAttribute('role','status');target.append(status);
 const field=(form,label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
 const btn=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;return b;};
 const panel=(label)=>{const n=el('section');n.className='commerce-panel';n.append(el('h3',label));target.append(n);return n;};
 const accountPanel=panel('Bank transfer settings'), compose=panel('Create customer bill'), history=panel('Recent invoices and receipts');
 let account,products=[],busy=false,pending=null,draftId=crypto.randomUUID();
 const latest=async()=> (await api('ruono_billing_accounts?select=id,bank_name,account_number,account_name&order=id.desc&limit=1'))[0];
 const report=e=>{if(isCurrent())status.textContent=e.message;};
 function accountView(){
  accountPanel.replaceChildren(el('h3','Bank transfer settings'),el('p',account?account.bank_name+' · '+account.account_number+' · '+account.account_name:'No payment account configured. An owner must save verified details before invoicing.'));
  if(role!=='owner')return;
  const form=el('form');const bank=field(form,'Bank name'),number=field(form,'Account number (10 digits)'),name=field(form,'Registered account name');
  bank.required=number.required=name.required=true;bank.maxLength=100;name.maxLength=150;number.inputMode='numeric';number.pattern='[0-9]{10}';number.maxLength=10;
  if(account){bank.value=account.bank_name;number.value=account.account_number;name.value=account.account_name;}
  const check=field(form,'I verified these account details with the business bank.');check.type='checkbox';check.required=true;
  const save=el('button','Save verified payment details');save.type='submit';form.append(save);accountPanel.append(form);
  form.onsubmit=async e=>{e.preventDefault();if(busy||pending||!isCurrent())return;const data={bank_name:bank.value.trim(),account_number:number.value.trim(),account_name:name.value.trim()};if(account&&Object.keys(data).every(k=>account[k]===data[k])){status.textContent='These details are already saved.';return;}if(!confirm('Save this account for all new invoices? Old unpaid bills using a different account cannot be shared from billing.'))return;
   busy=true;save.disabled=true;try{account=(await api('ruono_billing_accounts',data,'POST'))[0];if(isCurrent()){accountView();preview.hidden=true;status.textContent='Payment account saved. Review invoice details before sharing.';}}catch(err){report(err);}finally{busy=false;save.disabled=false;}
  };
 }
 const form=el('form');compose.append(el('p','Create a bill for a WhatsApp or offline order. Billing alone does not reserve stock or record sales in the accounting ledger.'),form);
 const name=field(form,'Customer name');name.required=true;name.maxLength=150;
 const phone=field(form,'Customer WhatsApp number');phone.type='tel';phone.required=true;phone.maxLength=24;phone.placeholder='080… or +234…';
 const select=field(form,'Catalogue item (optional)','select');select.append(new Option('Choose a product or add a custom item',''));
 const lines=el('div');form.append(btn('Add selected product',()=>{if(busy||pending)return;const p=products.find(x=>x.id===select.value);if(p)addLine(p.name,p.priceKobo/100);}),btn('Add custom item',()=>{if(!busy&&!pending)addLine();}),lines);
 const delivery=field(form,'Delivery fee (₦)'),discount=field(form,'Discount (₦)');
 for(const i of [delivery,discount])Object.assign(i,{type:'number',min:'0',step:'0.01',max:'1000000000',value:'0',required:true});
 const total=el('strong','Total: —');total.setAttribute('aria-live','polite');form.append(total);
 const preview=el('textarea');preview.readOnly=true;preview.rows=10;preview.setAttribute('aria-label','Invoice message preview');preview.hidden=true;
 const review=btn('Preview invoice',()=>{try{const d=draft();preview.value=message({...d,bank_snapshot:account,total_kobo:calculate(d.items,d.delivery_kobo,d.discount_kobo).total});preview.hidden=false;status.textContent='Review the message and save the invoice.';}catch(e){report(e);}});
 const save=el('button','Save invoice');save.type='submit';form.append(review,save,preview);
 function addLine(description='',price=''){
  if(lines.children.length>=50)return;
  const row=el('fieldset');row.append(el('legend','Invoice item'));
  const item=field(row,'Product / description');item.value=description;item.required=true;item.maxLength=180;item.dataset.item='name';
  const qty=field(row,'Quantity / weight');Object.assign(qty,{type:'number',min:'0.001',max:'10000',step:'0.001',value:'1',required:true});qty.dataset.item='quantity';
  const unit=field(row,'Unit price (₦)');Object.assign(unit,{type:'number',min:'0',max:'1000000000',step:'0.01',value:String(price),required:true});unit.dataset.item='price';
  const amount=el('p','Line total: —');amount.dataset.item='amount';
  row.append(amount,btn('Remove item',()=>{if(!pending&&!busy){row.remove();recalculate();}}));lines.append(row);recalculate();
 }
 function items(){return [...lines.children].map(r=>({name:r.querySelector('[data-item=name]').value.trim(),quantity:decimal(r.querySelector('[data-item=quantity]').value,3,10000000)/1000,unitKobo:decimal(r.querySelector('[data-item=price]').value,2,100000000000)}));}
 function amounts(){return {delivery_kobo:decimal(delivery.value,2,100000000000),discount_kobo:decimal(discount.value,2,100000000000)};}
 function recalculate(){preview.hidden=true;for(const r of lines.children){try{const x={quantity:decimal(r.querySelector('[data-item=quantity]').value,3,10000000)/1000,unitKobo:decimal(r.querySelector('[data-item=price]').value,2,100000000000)};r.querySelector('[data-item=amount]').textContent='Line total: '+money(lineTotal(x));}catch{r.querySelector('[data-item=amount]').textContent='Line total: —';}}
  try{const a=amounts();total.textContent='Total: '+money(calculate(items(),a.delivery_kobo,a.discount_kobo).total);}catch{total.textContent='Total: —';}}
 form.oninput=recalculate;
 function draft(){if(!account)throw Error('Save verified payment account details first.');if(!form.reportValidity())throw Error('Complete the required fields.');const data={id:draftId,customer_name:name.value.trim(),customer_phone:phoneNumber(phone.value),items:items(),...amounts(),account_id:account.id};calculate(data.items,data.delivery_kobo,data.discount_kobo);return data;}
 const freeze=value=>{for(const i of form.querySelectorAll('input,select,button'))i.disabled=value;};
 form.onsubmit=async e=>{e.preventDefault();if(busy||!isCurrent())return;
  try{if(!pending){pending=draft();if(!confirm('Save this invoice with the displayed amount and payment details?')){pending=null;return;}}
   busy=true;freeze(true);
   let rows=await api('ruono_bills?select=*&id=eq.'+pending.id);
   if(!rows.length)rows=await api('ruono_bills',pending,'POST');
   if(!rows.length)throw Error('Invoice save was not confirmed.');
   pending=null;draftId=crypto.randomUUID();if(!isCurrent())return;form.reset();delivery.value=discount.value='0';lines.replaceChildren();freeze(false);addLine();status.textContent='Invoice saved. Open it below to share via WhatsApp.';await loadHistory(rows[0].id);
  }catch(err){report(err);if(pending&&isCurrent()){status.textContent+=' Retry the same invoice or reopen billing and check recent invoices.';save.disabled=false;save.textContent='Retry invoice save';}}finally{busy=false;if(!pending&&isCurrent()){freeze(false);save.textContent='Save invoice';}}
 };
 const search=el('input');search.type='search';search.placeholder='Search customer or invoice reference';search.setAttribute('aria-label','Search recent invoices');
 const list=el('div');history.append(search,btn('Refresh invoices',()=>{if(!busy)loadHistory().catch(report);}),list);
 let records=[];
 function draw(openId){list.replaceChildren();const q=search.value.toLowerCase();for(const b of records.filter(x=>(x.customer_name+' '+x.customer_phone+' '+x.id).toLowerCase().includes(q))){
  const card=el('details');card.className='commerce-panel';card.open=b.id===openId;
  card.append(el('summary',b.customer_name+' · '+money(b.total_kobo)+' · '+(b.paid_at?'Paid':'Unpaid')),el('p','RF-'+b.id),el('p',new Date(b.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})));
  const text=el('textarea');text.readOnly=true;text.rows=10;text.value=message(b);text.setAttribute('aria-label','Saved invoice message');card.append(text);
  const share=btn(b.paid_at?'Open receipt in WhatsApp':'Open bill in WhatsApp',async()=>{
   if(busy||!isCurrent())return;
   const win=window.open('about:blank','_blank');if(!win){status.textContent='Allow pop-ups to open WhatsApp.';return;}win.opener=null;
   busy=true;try{const current=(await api('ruono_bills?select=*&id=eq.'+b.id))[0];if(!current||!isCurrent())throw Error('Invoice unavailable.');const active=await latest();if(!current.paid_at&&(!active||active.id!==current.account_id))throw Error('Payment account changed. Do not send this old bill; create a replacement and notify the customer.');win.location.replace('https://wa.me/'+current.customer_phone+'?text='+encodeURIComponent(message(current)));status.textContent='WhatsApp opened. Review the message and tap Send.';}catch(e){win.close();report(e);}finally{busy=false;}
  });card.append(share);
  if(!b.paid_at){const pay=el('form'),ref=field(pay,'Verified full-payment bank reference');ref.required=true;ref.minLength=3;ref.maxLength=200;const checked=field(pay,'I checked the bank and confirmed the full invoice amount was received.');checked.type='checkbox';checked.required=true;const submit=el('button','Confirm full payment');submit.type='submit';pay.append(submit);card.append(pay);
   pay.onsubmit=async e=>{e.preventDefault();if(busy||!isCurrent()||!confirm('Confirm the full payment? This records an invoice receipt, not a bank transfer or an accounting sale.'))return;busy=true;submit.disabled=true;
   try{const rows=await api('ruono_bills?id=eq.'+b.id+'&payment_reference=is.null',{payment_reference:ref.value.trim()},'PATCH');if(rows.length!==1)throw Error('Payment was not newly recorded. Refresh to verify.');if(isCurrent()){status.textContent='Full payment confirmed. Receipt available.';await loadHistory(b.id);}}catch(err){report(err);}finally{busy=false;submit.disabled=false;}};
  }
  list.append(card);
 }if(!list.children.length)list.append(el('p','No matching recent invoices.'));
 }
 search.oninput=()=>draw();
 async function loadHistory(openId){const rows=await api('ruono_bills?select=*&order=created_at.desc&limit=100');if(!isCurrent())return;records=rows;draw(openId);}
 try{account=await latest();if(!isCurrent())return;accountView();addLine();await loadHistory();if(!isCurrent())return;status.textContent='Billing ready. WhatsApp requires manual Send; only record verified full payments.';}
 catch(e){report(e);freeze(true);return;}
 try{const data=await request('management/inventory',{token});if(!isCurrent())return;products=data.products.filter(p=>p.active===true).flatMap(p=>(p.variants||[]).filter(v=>v.active===true&&Number.isSafeInteger(v.priceKobo)&&v.priceKobo>=0).map(v=>({id:v.id,name:[p.name,v.name,v.packSize].filter(Boolean).join(' · '),priceKobo:v.priceKobo}))).sort((a,b)=>a.name.localeCompare(b.name));for(const p of products)select.append(new Option(p.name+' — '+money(p.priceKobo),p.id));}catch{if(isCurrent())status.textContent+=' Catalogue unavailable; custom items still work.';}
}
