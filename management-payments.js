import {element,money,request} from './commerce-api.js';
export async function mountPayments(target,token,isCurrent){
 const status=element('p','Loading recent transactions…');status.setAttribute('role','status');target.append(status);
 const picker=element('form');picker.className='commerce-panel';
 const channel=element('select');channel.append(new Option('Physical sale','pos'),new Option('Online order','online'));
 const id=element('input');id.required=true;id.placeholder='Sale or order reference';id.setAttribute('aria-label','Transaction reference');
 const load=element('button','Reconcile transaction');load.type='submit';
 const recent=element('select');recent.setAttribute('aria-label','Recent transactions');recent.append(new Option('Choose a recent transaction',''));
 picker.append(element('p','Select a recent sale or enter an older transaction reference.'),recent,channel,id,load);target.append(picker);
 const body=element('div');target.append(body);let seq=0,pending=null;
 recent.onchange=()=>{if(recent.value){const [ch,ref]=recent.value.split(':');channel.value=ch;id.value=ref;}};
 try{const d=await request('management/transactions',{token});if(!isCurrent())return;for(const x of [...d.sales.map(x=>({...x,ch:'pos'})),...d.orders.map(x=>({...x,ch:'online'}))].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)))recent.append(new Option(x.ch.toUpperCase()+' · '+money(x.total_kobo)+' · '+x.id,x.ch+':'+x.id));status.textContent='Choose a transaction to review its recorded payments.';}catch(e){if(isCurrent())status.textContent='Recent list unavailable. Enter a transaction reference.';}
 const metric=(label,value)=>{const card=element('article');card.append(element('strong',value),element('span',label));return card;};
 const fmt=v=>v==null?'Unknown':money(v);
 async function show(){
 if(!isCurrent())return;const n=++seq;const ch=channel.value,ref=id.value.trim();body.replaceChildren();status.textContent='Loading reconciliation…';
 try{
 const d=await request('management/reconciliation?channel='+encodeURIComponent(ch)+'&transaction='+encodeURIComponent(ref),{token});if(!isCurrent()||n!==seq)return;
 status.textContent='Transaction '+ref+' · '+d.status;
 const grid=element('div');grid.className='inventory-summary';for(const [label,val] of [['Order / sale value',d.total_kobo],['Recorded receipts',d.received_kobo],['Recorded refunds',d.refunded_kobo],['Known fees',d.known_fees_kobo],['Net recorded cash',d.net_cash_kobo],['Uncollected original value',d.uncollected_kobo],['Recorded inventory cost',d.recorded_cost_kobo]])grid.append(metric(label,fmt(val)));body.append(grid,element('p','Missing fee records: '+d.fee_unknown_count+'. Inventory cost is not profit. Uncollected value excludes subsequent refunds; refund records do not restore stock.'));
 const wrap=element('div');wrap.className='management-table';const table=element('table');const h=table.createTHead().insertRow();for(const title of ['Event','Amount','Fee','Method','Evidence','Occurred']){const th=element('th',title);th.scope='col';h.append(th);}const tb=table.createTBody();for(const e of d.events){const tr=tb.insertRow();for(const value of [e.kind,fmt(e.amount_kobo),fmt(e.fee_kobo),e.method,e.evidence_reference,new Date(e.occurred_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})])tr.insertCell().textContent=value;}wrap.append(table);body.append(wrap);
 const form=element('form');form.className='commerce-panel';form.append(element('h3','Record verified evidence'),element('p','Only record money actually received or refunded. This action does not send money. Use a unique receipt or settlement reference. Leave fee blank when unknown.'));
 const field=(label,input)=>{const l=element('label',label);l.append(input);form.append(l);return input;};
 const kind=field('Event',element('select'));kind.append(new Option('Receipt','receipt'),new Option('Refund already paid','refund'));
 const amount=field('Amount (₦)',element('input'));amount.type='number';amount.min='0.01';amount.max='1000000000';amount.step='0.01';amount.required=true;
 const fee=field('Fee (₦), blank if unknown',element('input'));fee.type='number';fee.min='0';fee.max='1000000000';fee.step='0.01';
 const method=field('Payment method',element('select'));for(const v of ['cash','transfer','card'])method.append(new Option(v,v));
 const evidence=field('Unique evidence reference',element('input'));evidence.required=true;evidence.minLength=3;evidence.maxLength=200;
 const note=field('Evidence reviewed / reason',element('textarea'));note.required=true;note.minLength=3;note.maxLength=500;
 const date=field('Actual event time (Nigeria)',element('input'));date.type='datetime-local';date.step='1';date.required=true;date.value=new Date(Date.now()+3600000).toISOString().slice(0,19);
 const att=element('input');att.type='checkbox';att.required=true;field('I have checked the original evidence and confirm this event occurred.',att);
 const save=element('button','Record evidence');save.type='submit';form.append(save);body.append(form);
 const controls=[kind,amount,fee,method,evidence,note,date,att];
 form.onsubmit=async e=>{e.preventDefault();if(!isCurrent()||n!==seq||save.disabled)return;if(!pending&&!confirm('Record this confirmed financial event permanently?'))return;
 const timestamp=new Date(date.value+'+01:00');if(!Number.isFinite(+timestamp)){status.textContent='Invalid event time.';return;}
 pending??={id:crypto.randomUUID(),channel:ch,transaction:ref,kind:kind.value,amountKobo:Math.round(Number(amount.value)*100),feeKobo:fee.value===''?null:Math.round(Number(fee.value)*100),method:method.value,reference:evidence.value.trim(),note:note.value.trim(),occurredAt:timestamp.toISOString()};controls.forEach(x=>x.disabled=true);save.disabled=true;load.disabled=true;recent.disabled=true;channel.disabled=true;id.disabled=true;
 try{await request('management/payment-event',{method:'POST',token,data:pending});pending=null;if(isCurrent()&&n===seq)await show();}catch(err){if(isCurrent()&&n===seq){status.textContent=err.message+' — review before retrying. Same request retained.';save.textContent='Retry same record';}}finally{save.disabled=false;if(!pending){load.disabled=false;recent.disabled=false;channel.disabled=false;id.disabled=false;}}};
 }catch(e){if(isCurrent()&&n===seq)status.textContent=e.message;}
 }
 picker.onsubmit=e=>{e.preventDefault();if(!pending)show();};
}
