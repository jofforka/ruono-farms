import {element as el,request} from './commerce-api.js';
const fmt=v=>{if(v==null)return 'Unavailable';try{const n=BigInt(v),a=n<0n?-n:n;return(n<0n?'−':'')+'₦'+(a/100n).toLocaleString('en-NG')+'.'+String(a%100n).padStart(2,'0');}catch{return 'Unavailable';}};
export async function mountEarnings(target,token,isCurrent){
 const status=el('p','Loading financial reviews…');status.setAttribute('role','status');target.append(status);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 const field=(f,label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);f.append(l);return i;};
 const picker=el('form');picker.className='commerce-panel';picker.append(el('h3','Review transaction earnings'));
 const recent=field(picker,'Recent sale','select');recent.append(new Option('Choose or enter reference',''));
 const channel=field(picker,'Channel','select');channel.append(new Option('Physical sale','pos'),new Option('Online order','online'));
 const ref=field(picker,'Transaction reference');ref.required=true;const load=el('button','Calculate review');load.type='submit';picker.append(load);target.append(picker);
 const view=el('div'),ledger=el('div');target.append(view,ledger);let busy=false,seq=0,pending=null;
 const lock=b=>[recent,channel,ref,load].forEach(x=>x.disabled=b);
 recent.onchange=()=>{if(recent.value){const [c,r]=recent.value.split(':');channel.value=c;ref.value=r;}};
 try{const t=await api('transactions');if(!isCurrent())return;for(const x of [...t.sales.map(x=>({...x,ch:'pos'})),...t.orders.map(x=>({...x,ch:'online'}))])recent.append(new Option(x.ch+' · '+x.id,x.ch+':'+x.id));}catch{}
 async function register(){
 try{const [reviews,payouts]=await Promise.all([api('earnings'),api('payouts')]);if(!isCurrent())return;ledger.replaceChildren(el('h3','Reviewed transactions'),el('p','Recorded reviews remain provisional until a separate payout is approved. Changed records must be reviewed before further distribution.'));
 for(const r of reviews){const c=el('article');c.className='commerce-panel';c.append(el('strong',r.channel+' · '+r.transaction_id),el('p','Reviewed net profit: '+fmt(r.net_profit_kobo)+' · '+(r.current_basis?'Current basis':'Changed basis — hold distribution')),el('p',r.review_reference+' · '+r.note));for(const e of r.earnings)c.append(el('p',e.reference+' · '+e.share_bps/100+'% · '+fmt(e.amount_kobo)));ledger.append(c);}
 if(!reviews.length)ledger.append(el('p','No financial reviews recorded.'));
 ledger.append(el('h3','Payout register'),el('p','This records payments made externally; it does not send money. Monthly, quarterly and annual periods become due after the period ends. A second authorized account approves each payout.'));
 for(const r of payouts){const c=el('article');c.className='commerce-panel';c.append(el('strong',r.reference+' · '+fmt(r.amount_kobo)),el('p',r.status??'Not requested'),el('p',r.current_basis?'Current review basis':'Changed basis — hold payout'),el('p','Cadence: '+r.payout_cadence));if(r.paid_reference)c.append(el('p','External payment evidence: '+r.paid_reference));
 const actions=[];if(r.current_basis&&BigInt(r.amount_kobo)>0n){if(!r.status)actions.push(['request','Request payout']);if(r.status==='requested')actions.push(['approve','Approve payout']);if(r.status==='approved')actions.push(['record_paid','Record external payment']);}if(['requested','approved'].includes(r.status))actions.push(['cancel','Cancel payout']);
 for(const [action,label] of actions){const b=el('button',label);b.type='button';let payload;b.onclick=async()=>{if(busy||!isCurrent())return;if(!payload){const note=prompt('Evidence / reason for '+label.toLowerCase()+':');if(!note||note.trim().length<3||note.trim().length>500)return;payload={id:r.payout_id||crypto.randomUUID(),earningId:r.id,action,note:note.trim()};if(action==='record_paid'){const reference=prompt('Actual completed external payment reference:');if(!reference||reference.trim().length<3){payload=null;return;}if(!confirm('Confirm this exact payment was already completed externally. This does not transfer money.')){payload=null;return;}Object.assign(payload,{reference:reference.trim(),paidAt:new Date().toISOString(),attested:true});}else if(!confirm(label+' for '+fmt(r.amount_kobo)+'?')){payload=null;return;}}
 busy=true;b.disabled=true;try{await api('payout-action',payload);payload=null;await register();}catch(e){if(isCurrent())status.textContent=e.message+' — check records before retrying.';}finally{busy=false;b.disabled=false;}};c.append(b);}ledger.append(c);}
 if(!payouts.length)ledger.append(el('p','No earnings eligible for payout review yet.'));
 }catch(e){if(isCurrent())status.textContent=e.message;}}
 async function show(){const n=++seq;view.replaceChildren();status.textContent='Calculating from recorded settlements and historical costs…';
 try{const d=await api('profit-basis?channel='+encodeURIComponent(channel.value)+'&transaction='+encodeURIComponent(ref.value.trim()));if(!isCurrent()||seq!==n)return;const b=d.basis;
 status.textContent='Review '+b.transaction;const grid=el('div');grid.className='inventory-summary';for(const [l,v] of [['Settled net cash',b.settled_net_kobo],['Historical inventory cost',b.matched_cost_kobo],['Allocated expenses',b.allocated_expenses_kobo],['Net after recorded costs',b.net_after_recorded_costs_kobo]]){const c=el('article');c.append(el('strong',fmt(v)),el('span',l));grid.append(c);}view.append(grid,el('p','Only record the review when all relevant direct costs, hamper packaging, delivery, overhead, taxes and other applicable costs are included. Unknown or incomplete costs must not be treated as zero.'));
 for(const c of b.candidates)view.append(el('p',c.reference+' · '+c.share_bps/100+'% · '+fmt(c.amount_kobo)));
 if(b.blockers.length){for(const msg of b.blockers)view.append(el('p',msg));return;}
 const f=el('form');f.className='commerce-panel';const reference=field(f,'Accounting review reference');reference.required=true;reference.minLength=3;reference.maxLength=200;const note=field(f,'Cost completeness and allocation evidence','textarea');note.required=true;note.minLength=3;note.maxLength=500;
 const att=field(f,'I confirm all costs are accounted for, including packaging, delivery, overhead, tax and prior losses as applicable.');att.type='checkbox';att.required=true;
 const save=el('button','Record reviewed earnings');save.type='submit';f.append(save);view.append(f);
 f.onsubmit=async e=>{e.preventDefault();if(busy||!isCurrent()||n!==seq)return;if(!pending&&!confirm('Record this reviewed financial basis and provisional earnings? No money is transferred.'))return;pending??={id:crypto.randomUUID(),channel:b.channel,transaction:b.transaction,fingerprint:d.fingerprint,reference:reference.value.trim(),note:note.value.trim(),attested:true};busy=true;lock(true);save.disabled=true;[reference,note,att].forEach(x=>x.disabled=true);try{await api('profit-review',pending);pending=null;view.replaceChildren(el('p','Review and provisional earnings recorded.'));await register();lock(false);}catch(err){if(isCurrent())status.textContent=err.message+' — retry the same review or reopen and verify records.';}finally{busy=false;save.disabled=false;}};
 }catch(e){if(isCurrent()&&n===seq)status.textContent=e.message;}}
 picker.onsubmit=e=>{e.preventDefault();if(!busy&&!pending)show();};await register();
}
