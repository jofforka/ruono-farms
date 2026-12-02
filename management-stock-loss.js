import {element as el,money,request} from './commerce-api.js';
export async function mountStockLoss(target,token,isCurrent){
 const status=el('p','Loading counted inventory…');status.setAttribute('role','status');target.append(status);
 try{
 const [inv,history]=await Promise.all([request('management/inventory',{token}),request('management/stock-losses',{token})]);if(!isCurrent())return;
 const rows=inv.products.flatMap(p=>p.variants.map(v=>({...v,product:p.name})));
 status.textContent='Record a verified loss of available stock. This does not issue a refund or alter historical sale costs.';
 const form=el('form');form.className='commerce-panel';const field=(label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
 const sku=field('Counted product variant','select');sku.append(new Option('Select variant',''));sku.required=true;for(const r of rows.filter(r=>r.stock>0))sku.append(new Option(r.product+' — '+r.name+' · '+r.stock+' available',r.id));
 const qty=field('Units lost');Object.assign(qty,{type:'number',min:1,step:1,required:true});
 const reason=field('Reason','select');for(const [v,l] of [['spoilage','Spoilage / expiry'],['damage','Damage'],['theft','Theft / missing stock'],['count_correction','Verified downward count correction'],['other','Other']])reason.append(new Option(l,v));
 const evidence=field('Count or incident evidence','textarea');evidence.required=true;evidence.minLength=3;evidence.maxLength=500;
 sku.onchange=()=>{qty.max=rows.find(r=>r.id===sku.value)?.stock||0;};const save=el('button','Record stock loss');save.type='submit';form.append(save);target.append(form);
 let pending=null;const controls=[sku,qty,reason,evidence];form.onsubmit=async e=>{e.preventDefault();if(save.disabled||!isCurrent())return;if(!pending&&!confirm('Permanently record this stock deduction?'))return;pending??={id:crypto.randomUUID(),sku:sku.value,quantity:Number(qty.value),revision:inv.revision,reason:reason.value,evidence:evidence.value.trim()};controls.forEach(x=>x.disabled=true);save.disabled=true;
 try{await request('management/stock-loss',{method:'POST',token,data:pending});if(isCurrent()){target.replaceChildren(el('h2','Stock losses'));await mountStockLoss(target,token,isCurrent);}}catch(err){if(isCurrent()){status.textContent=err.message+' — retry the same request or reopen and check history before submitting again.';save.textContent='Retry same loss';}}finally{save.disabled=false;}};
 const wrap=el('div');wrap.className='management-table';const table=el('table');const header=table.createTHead().insertRow();for(const name of ['Product / SKU','Units','Reason','Evidence','Known loss cost','Date']){const th=el('th',name);th.scope='col';header.append(th);}const body=table.createTBody();for(const r of history){const tr=body.insertRow(),v=rows.find(x=>x.id===r.sku);for(const value of [v?v.product+' — '+v.name:r.sku,r.quantity,r.reason,r.evidence,r.loss_cost_kobo==null?'Unknown':money(Math.round(Number(r.loss_cost_kobo))),new Date(r.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})])tr.insertCell().textContent=String(value);}if(!history.length){const cell=body.insertRow().insertCell();cell.colSpan=6;cell.textContent='No recorded losses.';}wrap.append(table);target.append(el('h3','Recent stock losses'),wrap);
 }catch(e){if(isCurrent())status.textContent=e.message;}
}
