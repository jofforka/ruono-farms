import {element as el,money,request} from './commerce-api.js';
export async function mountReturns(target,token,isCurrent){
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 const status=el('p','Select a sale or fulfilled order. Refunds must already be independently reconciled.');status.setAttribute('role','status');target.append(status);
 const field=(form,label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
 const picker=el('form');picker.className='commerce-panel';const recent=field(picker,'Recent transactions','select');recent.append(new Option('Choose or enter reference',''));
 const ch=field(picker,'Channel','select');ch.append(new Option('Physical sale','pos'),new Option('Online order','online'));
 const ref=field(picker,'Transaction reference');ref.required=true;const load=el('button','Review returned goods');load.type='submit';picker.append(load);target.append(picker);
 const body=el('div');target.append(body);let seq=0,busy=false,pending=null;
 recent.onchange=()=>{if(recent.value){const [c,r]=recent.value.split(':');ch.value=c;ref.value=r;}};
 try{const d=await api('transactions');if(!isCurrent())return;for(const r of [...d.sales.map(x=>({...x,ch:'pos'})),...d.orders.map(x=>({...x,ch:'online'}))])recent.append(new Option(r.ch+' · '+r.id,r.ch+':'+r.id));}catch{if(isCurrent())status.textContent='Recent transactions unavailable. Enter a reference manually.';}
 async function show(){const n=++seq;body.replaceChildren();status.textContent='Loading return record…';try{
 const d=await api('returns?channel='+encodeURIComponent(ch.value)+'&transaction='+encodeURIComponent(ref.value.trim()));if(!isCurrent()||seq!==n)return;
 status.textContent='Transaction '+d.transaction+' · '+d.status;body.append(el('p','This records physical goods received, not a payment refund. Resellable items restore stock at historical cost; unknown costs remain unknown. Refunded profit reviews remain blocked.'));
 for(const i of d.items){body.append(el('p',i.sku+' · Sold '+i.sold+' · Already returned '+i.returned));}
 if(d.eligible&&d.matched_refunds.length&&d.items.some(i=>Number(i.sold)>Number(i.returned))){
 const form=el('form');form.className='commerce-panel';const refund=field(form,'Reconciled refund','select');for(const r of d.matched_refunds)refund.append(new Option(r.evidence_reference+' · '+money(r.amount_kobo),r.id));
 const sku=field(form,'Product variant','select');for(const i of d.items.filter(i=>Number(i.sold)>Number(i.returned)))sku.append(new Option(i.sku+' · remaining '+(Number(i.sold)-Number(i.returned)),i.sku));
 const qty=field(form,'Quantity received');Object.assign(qty,{type:'number',min:1,step:1,required:true});const limit=()=>{const i=d.items.find(x=>x.sku===sku.value);qty.max=Number(i.sold)-Number(i.returned);};sku.onchange=limit;limit();
 const condition=field(form,'Condition','select');condition.append(new Option('Resellable — restore stock','resellable'),new Option('Unsellable — record only','unsellable'));
 const evidence=field(form,'Inspection / handover evidence','textarea');evidence.required=true;evidence.minLength=3;evidence.maxLength=500;
 const save=el('button','Record physical return');save.type='submit';form.append(save);body.append(form);
 form.onsubmit=async e=>{e.preventDefault();if(busy||!isCurrent()||seq!==n)return;if(!pending&&!confirm('Confirm these goods were physically received and inspected?'))return;
 pending??={id:crypto.randomUUID(),refundId:refund.value,sku:sku.value,quantity:Number(qty.value),condition:condition.value,evidence:evidence.value.trim()};
 busy=true;save.disabled=true;[recent,ch,ref,load,refund,sku,qty,condition,evidence].forEach(x=>x.disabled=true);
 try{await api('stock-return',pending);pending=null;[recent,ch,ref,load].forEach(x=>x.disabled=false);if(isCurrent())await show();}catch(err){if(isCurrent()){status.textContent=err.message+' — retry this same request or reopen and verify history.';save.textContent='Retry same return';}}finally{busy=false;save.disabled=false;}};
 }else body.append(el('p','No eligible remaining goods with a reconciled refund.'));
 body.append(el('h3','Return history'));for(const r of d.returns){const card=el('article');card.className='commerce-panel';card.append(el('strong',r.sku+' · '+r.quantity+' · '+r.condition),el('p',r.evidence),el('p','Historical unit cost: '+(r.original_unit_cost_kobo==null?'Unknown':money(Number(r.original_unit_cost_kobo)))),el('p',new Date(r.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})));body.append(card);}if(!d.returns.length)body.append(el('p','No returns recorded.'));
 }catch(e){if(isCurrent()&&seq===n)status.textContent=e.message;}}
 picker.onsubmit=e=>{e.preventDefault();if(!busy&&!pending)show();};
}
