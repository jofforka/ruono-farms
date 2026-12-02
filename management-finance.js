import {element,money,request} from './commerce-api.js';
export async function mountFinance(target,token,isCurrent,role,initial='expenses'){
 const admin=['owner','super_admin'].includes(role);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 const status=element('p');status.setAttribute('role','status');
 const nav=element('nav');nav.className='cms-tabs';
 const body=element('div');target.append(nav,status,body);
 let seq=0,pending=null;
 const button=(label,fn)=>{const b=element('button',label);b.type='button';b.onclick=fn;return b;};
 const field=(label,type)=>{const wrap=element('label',label);const input=element('input');input.type=type;input.required=true;wrap.append(input);return [wrap,input];};
 async function show(tab){
 const n=++seq;body.replaceChildren();status.textContent='Loading…';
 for(const b of nav.children)b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
 try{
 if(tab==='transactions'){
 const data=await api('transactions');if(!isCurrent()||n!==seq)return;
 status.textContent='Latest 100 physical sales and 100 online orders. Online order value is not confirmed payment.';
 const rows=[...data.sales.map(x=>({...x,kind:'Physical sale',status:x.payment_method})),...data.orders.map(x=>({...x,kind:'Online order'}))].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 table(['Reference','Type','Status / method','Date','Value'],rows.map(x=>[x.id,x.kind,x.status,new Date(x.created_at).toLocaleString('en-NG'),money(x.total_kobo)]));return;
 }
 const rows=await api('expenses');if(!isCurrent()||n!==seq)return;
 status.textContent=admin?'Latest 100 expense records.':'Your latest 100 expense records.';
 if(tab==='expenses'){
 const form=element('form');form.className='commerce-panel';
 const [aw,amount]=field('Amount (₦)','number');amount.min='0.01';amount.max='1000000000';amount.step='0.01';
 const [cw,category]=field('Category','text');category.maxLength=80;
 const [dw,description]=field('Description','text');description.minLength=3;description.maxLength=500;
 const pw=element('label','Payment method');const payment=element('select');for(const v of ['cash','transfer','card'])payment.append(new Option(v,v));pw.append(payment);
 const submit=element('button','Submit expense');submit.type='submit';
 const controls=[amount,category,description,payment];
 if(pending){amount.value=pending.amountKobo/100;category.value=pending.category;description.value=pending.description;payment.value=pending.paymentMethod;controls.forEach(x=>x.disabled=true);submit.textContent='Retry same submission';}
 form.append(element('h3','Record expense'),aw,cw,dw,pw,submit);body.append(form);
 form.onsubmit=async e=>{e.preventDefault();if(submit.disabled||!isCurrent())return;submit.disabled=true;pending??={requestId:crypto.randomUUID(),amountKobo:Math.round(Number(amount.value)*100),category:category.value.trim(),description:description.value.trim(),paymentMethod:payment.value};controls.forEach(x=>x.disabled=true);try{await api('expenses',pending);pending=null;if(isCurrent()&&n===seq)await show('expenses');}catch(err){status.textContent=err.message+' — retry the same submission.';submit.textContent='Retry same submission';}finally{submit.disabled=false;}};
 }
 const visible=tab==='approvals'?rows.filter(x=>x.status==='pending'):rows;
 if(!visible.length)body.append(element('p','No expense records in this view.'));
 for(const x of visible){const card=element('article');card.className='commerce-panel';card.append(element('h3',money(x.amount_kobo)+' · '+x.category),element('p',x.description),element('p',x.status+' · '+x.payment_method+' · '+new Date(x.created_at).toLocaleString('en-NG')),element('p','Reference: '+x.id));if(x.review_note)card.append(element('p','Review: '+x.review_note));
 if(admin&&x.status==='pending'){const [wrap,note]=field('Review reason','text');note.minLength=3;note.maxLength=500;card.append(wrap);const actions=['approved','rejected'].map(state=>button(state==='approved'?'Approve':'Reject',async()=>{if(!note.reportValidity()||!isCurrent()||!confirm('Confirm '+state+' expense?'))return;actions.forEach(b=>b.disabled=true);try{await api('expense-review',{id:x.id,status:state,note:note.value.trim()});if(isCurrent()&&n===seq)await show(tab);}catch(e){status.textContent=e.message;}finally{actions.forEach(b=>b.disabled=false);}}));card.append(...actions);}body.append(card);}
 }catch(e){if(isCurrent()&&n===seq)status.textContent=e.message;}
 }
 function table(headers,rows){const wrap=element('div');wrap.className='management-table';const t=element('table');const head=t.createTHead().insertRow();for(const h of headers){const th=element('th',h);th.scope='col';head.append(th);}const tb=t.createTBody();for(const row of rows){const tr=tb.insertRow();for(const v of row)tr.insertCell().textContent=v;}wrap.append(t);body.append(wrap);if(!rows.length)body.append(element('p','No transactions recorded.'));}
 for(const [tab,label] of [['expenses','Expenses'],...(admin?[['approvals','Pending approvals']]:[]),['transactions','Transactions']]){const b=button(label,()=>show(tab));b.dataset.tab=tab;nav.append(b);}
 await show(initial==='approvals'&&!admin?'expenses':initial);
}
