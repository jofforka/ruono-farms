import {element as el,money,request} from './commerce-api.js';
export async function mountSettlement(target,token,isCurrent){
 const status=el('p','Choose a transaction to match its recorded payments against a statement or cash count.');status.setAttribute('role','status');target.append(status);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 const picker=el('form');picker.className='commerce-panel';
 const field=(form,label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
 const recent=field(picker,'Recent transactions','select');recent.append(new Option('Select or enter reference',''));
 const ch=field(picker,'Channel','select');ch.append(new Option('Physical sale','pos'),new Option('Online order','online'));
 const ref=field(picker,'Transaction reference');ref.required=true;const load=el('button','Review settlements');load.type='submit';picker.append(load);target.append(picker);
 const body=el('div');target.append(body);let busy=false,seq=0,pending=null;
 recent.onchange=()=>{if(recent.value){const [c,r]=recent.value.split(':');ch.value=c;ref.value=r;}};
 try{const d=await api('transactions');if(!isCurrent())return;for(const x of [...d.sales.map(x=>({...x,ch:'pos'})),...d.orders.map(x=>({...x,ch:'online'}))])recent.append(new Option(x.ch+' · '+money(x.total_kobo)+' · '+x.id,x.ch+':'+x.id));}catch{if(isCurrent())status.textContent='Recent transactions unavailable. Enter a reference manually.';}
 const fmt=v=>v==null?'Unavailable':money(v);const lock=b=>[recent,ch,ref,load].forEach(x=>x.disabled=b);
 async function show(){
 const n=++seq;body.replaceChildren();status.textContent='Loading settlement evidence…';
 try{const d=await api('settlement?channel='+encodeURIComponent(ch.value)+'&transaction='+encodeURIComponent(ref.value.trim()));if(!isCurrent()||seq!==n)return;
 status.textContent='Matched '+d.settlement_matched_count+' of '+d.settlement_event_count+' recorded payment events.';
 const grid=el('div');grid.className='inventory-summary';for(const [label,v] of [['Recorded receipts',d.received_kobo],['Recorded refunds',d.refunded_kobo],['Matched fees (all events)',d.settlement_fee_kobo],['Matched net cash (all events)',d.settled_net_kobo]]){const card=el('article');card.append(el('strong',fmt(v)),el('span',label));grid.append(card);}body.append(grid,el('p','Manual two-person reconciliation, not automatic bank verification. The reviewer must be a different authorized account from the payment recorder. Profit and payouts remain gated.'));
 const reversed=new Set(d.settlement_checks.filter(x=>x.reverses).map(x=>x.reverses));
 async function send(btn,payload){if(busy||!isCurrent()||n!==seq)return;busy=true;btn.disabled=true;lock(true);try{await api('confirm-settlement',payload);pending=null;lock(false);if(isCurrent())await show();}catch(e){if(isCurrent()){status.textContent=e.message+' — retry the same request or reopen and verify records.';btn.textContent='Retry same request';}}finally{busy=false;btn.disabled=false;}}
 for(const e of d.events){const card=el('article');card.className='commerce-panel';card.append(el('h3',e.kind+' · '+fmt(e.amount_kobo)),el('p',e.method+' · '+e.evidence_reference+' · Recorded fee: '+fmt(e.fee_kobo)),el('p','Payment ID: '+e.id));
 const checks=d.settlement_checks.filter(x=>x.payment_id===e.id),active=checks.find(x=>!x.reverses&&!reversed.has(x.id));
 if(active){card.append(el('p','Matched: '+fmt(active.settled_amount_kobo)+' · Fee '+fmt(active.confirmed_fee_kobo)),el('p',active.source+' · '+active.reference+' · '+active.note));const b=el('button','Reverse settlement check');b.type='button';b.onclick=()=>{if(pending&&pending.reverse!==active.id)return;if(!pending){const reason=prompt('Reason to reverse this evidence check:');if(!reason||reason.trim().length<3||reason.trim().length>500||!confirm('Reverse this settlement match?'))return;pending={id:crypto.randomUUID(),paymentId:e.id,source:active.source,reference:active.reference,amountKobo:Number(active.settled_amount_kobo),feeKobo:Number(active.confirmed_fee_kobo),settledAt:active.settled_at,note:reason.trim(),reverse:active.id};}send(b,pending);};card.append(b);
 }else{const form=el('form');const source=field(form,'Evidence source','select');for(const x of e.method==='cash'?['cash_count']:['bank_statement','provider_statement'])source.append(new Option(x.replaceAll('_',' '),x));
 const reference=field(form,'Unique statement entry / cash-count reference');reference.required=true;reference.minLength=3;reference.maxLength=200;
 const amount=field(form,e.kind==='receipt'?'Net amount received (₦)':'Total amount debited (₦)');Object.assign(amount,{type:'number',min:0,max:2000000000,step:'0.01',required:true});
 const fee=field(form,'Confirmed fee (₦)');Object.assign(fee,{type:'number',min:0,max:1000000000,step:'0.01',required:true});if(e.fee_kobo!=null)fee.value=String(e.fee_kobo/100);
 const date=field(form,'Settlement date and time (Nigeria)');date.type='datetime-local';date.step='1';date.required=true;date.value=new Date(Date.now()+3600000).toISOString().slice(0,19);
 const note=field(form,'Evidence reviewed and match explanation','textarea');note.required=true;note.minLength=3;note.maxLength=500;
 const b=el('button','Confirm matched settlement');b.type='submit';form.append(b);form.onsubmit=ev=>{ev.preventDefault();if(pending&&(pending.paymentId!==e.id||pending.reverse))return;if(!pending){if(!confirm('Confirm that you independently checked this actual statement or cash count?'))return;const t=new Date(date.value+'+01:00');if(!Number.isFinite(+t))return;pending={id:crypto.randomUUID(),paymentId:e.id,source:source.value,reference:reference.value.trim(),amountKobo:Math.round(Number(amount.value)*100),feeKobo:Math.round(Number(fee.value)*100),settledAt:t.toISOString(),note:note.value.trim()};}[source,reference,amount,fee,date,note].forEach(x=>x.disabled=true);send(b,pending);};card.append(form);}
 if(checks.length){const history=el('details');history.append(el('summary','Settlement audit history'));for(const x of checks)history.append(el('p',(x.reverses?'Reversal':reversed.has(x.id)?'Reversed check':'Match')+' · '+x.reference+' · '+fmt(x.settled_amount_kobo)+' · '+x.note));card.append(history);}body.append(card);}
 if(!d.events.length)body.append(el('p','No recorded payments. Use Payment reconciliation first.'));
 }catch(e){if(isCurrent()&&seq===n)status.textContent=e.message;}}
 picker.onsubmit=e=>{e.preventDefault();if(!busy&&!pending)show();};
}
