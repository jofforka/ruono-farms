import {element as el,request,money} from './commerce-api.js';
const fmt=v=>{if(v==null)return 'Unavailable';try{const n=BigInt(v),abs=n<0n?-n:n;return (n<0n?'−':'')+'₦'+(abs/100n).toLocaleString('en-NG')+'.'+String(abs%100n).padStart(2,'0');}catch{return 'Unavailable';}};
export async function mountContribution(target,token,isCurrent){
 const status=el('p','Loading transaction register…');status.setAttribute('role','status');target.append(status);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 const picker=el('form');picker.className='commerce-panel';const recent=el('select');recent.setAttribute('aria-label','Recent transactions');recent.append(new Option('Choose recent transaction',''));
 const channel=el('select');channel.setAttribute('aria-label','Sales channel');channel.append(new Option('Physical sale','pos'),new Option('Online order','online'));
 const id=el('input');id.required=true;id.placeholder='Transaction reference';id.setAttribute('aria-label','Transaction reference');
 const load=el('button','Review contribution');load.type='submit';picker.append(recent,channel,id,load);target.append(picker);
 const body=el('div');target.append(body);let seq=0,busy=false,pending=null;
 recent.onchange=()=>{if(recent.value){const [c,t]=recent.value.split(':');channel.value=c;id.value=t;}};
 try{const r=await api('transactions');if(!isCurrent())return;for(const x of [...r.sales.map(x=>({...x,ch:'pos'})),...r.orders.map(x=>({...x,ch:'online'}))].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)))recent.append(new Option(x.ch.toUpperCase()+' · '+money(x.total_kobo)+' · '+x.id,x.ch+':'+x.id));status.textContent='Select a transaction. Contribution is provisional, not net or distributable profit.';}catch(e){if(isCurrent())status.textContent='Recent transactions unavailable. Enter the reference manually.';}
 const field=(form,label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
 function lock(on){for(const x of [recent,channel,id,load])x.disabled=on;}
 async function show(){
 const n=++seq,ch=channel.value,ref=id.value.trim();body.replaceChildren();status.textContent='Loading contribution and approved expenses…';
 try{const [d,expenses]=await Promise.all([api('contribution?channel='+encodeURIComponent(ch)+'&transaction='+encodeURIComponent(ref)),api('expense-allocations')]);if(!isCurrent()||n!==seq)return;
 status.textContent='Transaction '+ref+' · '+d.status;const grid=el('div');grid.className='inventory-summary';
 for(const [label,value] of [['Transaction value',d.total_kobo],['Recorded receipts',d.received_kobo],['Refunds',d.refunded_kobo],['Known fees',d.known_fees_kobo],['Matched historical cost',d.matched_cost_kobo],['Allocated expenses',d.allocated_expenses_kobo],['Provisional contribution',d.provisional_contribution_kobo],['Distributable profit',null]]){const card=el('article');card.append(el('strong',fmt(value)),el('span',label));grid.append(card);}body.append(grid,el('p','Contribution excludes unallocated overhead, taxes and other unrecorded costs. Receipts are owner-attested, not independent bank verification. Never use this figure for payouts.'));
 if(d.blockers.length){const ul=el('ul');for(const b of d.blockers)ul.append(el('li',b));body.append(el('h3','Calculation blockers'),ul);}
 const form=el('form');form.className='commerce-panel';form.append(el('h3','Allocate approved expense'),el('p','Allocate actual direct costs only; this does not pay the expense again. The same expense cannot be allocated beyond its approved amount.'));
 const expense=field(form,'Approved expense','select');expense.required=true;expense.append(new Option('Select an expense',''));for(const e of expenses.filter(e=>Number(e.remaining_kobo)>0))expense.append(new Option(e.category+' · '+e.description+' · Remaining '+fmt(e.remaining_kobo),e.id));
 const amount=field(form,'Allocation amount (₦)');Object.assign(amount,{type:'number',min:'0.01',step:'0.01',required:true});expense.onchange=()=>{amount.max=Number(expenses.find(e=>e.id===expense.value)?.remaining_kobo??0)/100;};
 const note=field(form,'Allocation evidence / basis','textarea');note.required=true;note.minLength=3;note.maxLength=500;
 const save=el('button','Record allocation');save.type='submit';form.append(save);body.append(form);
 const run=async(btn,payload)=>{if(busy||!isCurrent()||n!==seq)return;busy=true;btn.disabled=true;lock(true);try{await api('allocate-expense',payload);pending=null;lock(false);if(isCurrent())await show();}catch(e){if(isCurrent()){status.textContent=e.message+' — retry the same request, or reopen and verify records.';btn.textContent='Retry same request';}}finally{busy=false;btn.disabled=false;}};
 form.onsubmit=e=>{e.preventDefault();if(pending&&pending.reverse)return;if(!pending&&!confirm('Record this allocation against the approved expense?'))return;pending??={id:crypto.randomUUID(),expenseId:expense.value,channel:ch,transaction:ref,amountKobo:Math.round(Number(amount.value)*100),note:note.value.trim()};[expense,amount,note].forEach(x=>x.disabled=true);run(save,pending);};
 body.append(el('h3','Allocation history'));const reversed=new Set(d.allocations.filter(a=>a.reverses).map(a=>a.reverses));
 for(const a of d.allocations){const card=el('article');card.className='commerce-panel';card.append(el('strong',(a.reverses?'Reversal · ':'Allocation · ')+fmt(a.amount_kobo)),el('p',a.note),el('small',a.expense_id));if(!a.reverses&&!reversed.has(a.id)){const b=el('button','Reverse allocation');b.type='button';b.onclick=()=>{if(pending&&pending.reverse!==a.id)return;if(!pending){const reason=prompt('Reason for reversing this allocation:');if(!reason||reason.trim().length<3||reason.trim().length>500||!confirm('Reverse this entire allocation?'))return;pending={id:crypto.randomUUID(),expenseId:a.expense_id,channel:ch,transaction:ref,amountKobo:Number(a.amount_kobo),note:reason.trim(),reverse:a.id};}run(b,pending);};card.append(b);}body.append(card);}
 if(!d.allocations.length)body.append(el('p','No allocations recorded.'));
 }catch(e){if(isCurrent()&&n===seq)status.textContent=e.message;}}
 picker.onsubmit=e=>{e.preventDefault();if(!busy&&!pending)show();};
}
