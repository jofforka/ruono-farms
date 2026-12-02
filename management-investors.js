import {element as el,money,request} from './commerce-api.js';
export async function mountInvestors(target,token,isCurrent){
const status=el('p','Loading investor agreements…');status.setAttribute('role','status');target.append(status);
const form=el('form');form.className='commerce-panel';form.append(el('h3','Prepare draft agreement'),el('p','Draft only. The beneficiary must already have a confirmed account. No earnings, equity or payout rights are activated by recording a draft.'));
const field=(label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
const email=field('Verified beneficiary email');email.type='email';email.required=true;email.maxLength=254;
const type=field('Agreement type','select');type.append(new Option('Capital investor','capital'),new Option('Strategic service partner','strategic_partner'));
const capital=field('Documented capital amount (₦)');capital.type='number';capital.min='0';capital.max='1000000000000';capital.step='0.01';capital.required=true;capital.value='0';
const share=field('Proposed share of eligible profit (%)');share.type='number';share.min='0.01';share.max='100';share.step='0.01';share.required=true;
const start=field('Proposed effective date');start.type='date';start.required=true;const end=field('Proposed end date (optional)');end.type='date';
const cadence=field('Proposed payout schedule','select');for(const s of ['monthly','quarterly','annual','manual'])cadence.append(new Option(s,s));
const ref=field('Unique agreement reference');ref.required=true;ref.minLength=3;ref.maxLength=200;
const save=el('button','Save draft');save.type='submit';form.append(save);target.append(form);const output=el('div');target.append(output);
let pending=null;
const controls=[email,type,capital,share,start,end,cadence,ref];
async function load(){
try{
const response=await fetch('https://vfdhiovzzuaaqnsaithj.supabase.co/rest/v1/ruono_investor_agreements?select=id,agreement_type,capital_kobo,share_bps,effective_from,effective_until,payout_cadence,reference,status&order=created_at.desc&limit=100',{headers:{apikey:'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W',Authorization:'Bearer '+token},cache:'no-store'});
if(!response.ok)throw Error('Investor register unavailable.');
const rows=await response.json();if(!isCurrent())return;output.replaceChildren();
status.textContent='Draft and approved agreements. Active agreements apply prospectively; earnings require a separately reviewed sale.';
if(!rows.length){output.append(el('p','No investor agreements recorded.'));return;}
const wrap=el('div');wrap.className='management-table';const table=el('table');const head=table.createTHead().insertRow();for(const label of ['Reference','Type','Capital','Proposed profit share','Starts','Ends','Payout schedule','Status','Action']){const th=el('th',label);th.scope='col';head.append(th);}
const body=table.createTBody();for(const r of rows){const tr=body.insertRow();for(const value of [r.reference,r.agreement_type==='capital'?'Capital investor':'Strategic partner',money(r.capital_kobo),(r.share_bps/100)+'%',r.effective_from,r.effective_until||'Open-ended',r.payout_cadence,r.status])tr.insertCell().textContent=value;
const cell=tr.insertCell();if(r.status==='draft'){const b=el('button','Withdraw draft');b.type='button';cell.append(b);const activate=el('button','Activate approved terms');activate.type='button';cell.append(activate);activate.onclick=async()=>{if(!isCurrent())return;const reference=prompt('Enter the signed or formally approved agreement reference.');if(!reference||reference.trim().length<3||reference.trim().length>200||!confirm('Confirm these exact terms are approved: '+r.share_bps/100+'% of eligible net profit after all costs, starting '+r.effective_from+'. This does not initiate any payment.'))return;activate.disabled=true;try{await request('management/agreement-activate',{method:'POST',token,data:{id:r.id,reference:reference.trim(),attested:true}});if(isCurrent())await load();}catch(e){if(isCurrent())status.textContent=e.message;}finally{activate.disabled=false;}};b.onclick=async()=>{if(!isCurrent())return;const reason=prompt('Reason for withdrawing this unactivated draft:');if(!reason||reason.trim().length<3||reason.trim().length>500||!confirm('Withdraw this draft permanently?'))return;b.disabled=true;try{await request('management/agreement-withdraw',{method:'POST',token,data:{id:r.id,reason:reason.trim()}});if(isCurrent())await load();}catch(e){if(isCurrent())status.textContent=e.message;}finally{b.disabled=false;}};}else cell.textContent='—';}
wrap.append(table);output.append(wrap);
}catch(e){if(isCurrent())status.textContent=e.message;}
}
form.onsubmit=async e=>{e.preventDefault();if(!isCurrent()||save.disabled)return;if(!pending){if(type.value==='capital'&&Number(capital.value)<=0){status.textContent='Capital investor requires a documented positive amount.';return;}if(end.value&&end.value<start.value){status.textContent='End date precedes start.';return;}if(!confirm('Save proposed terms only, without activating any agreement?'))return;pending={id:crypto.randomUUID(),email:email.value.trim(),type:type.value,capitalKobo:Math.round(Number(capital.value)*100),shareBps:Math.round(Number(share.value)*100),start:start.value,end:end.value||null,cadence:cadence.value,reference:ref.value.trim()};}controls.forEach(i=>i.disabled=true);save.disabled=true;try{await request('management/agreement-draft',{method:'POST',token,data:pending});pending=null;controls.forEach(i=>i.disabled=false);form.reset();save.textContent='Save draft';if(isCurrent())await load();}catch(e){if(isCurrent()){status.textContent=e.message+' — same request retained for retry.';save.textContent='Retry same draft';}}finally{save.disabled=false;}};
await load();
}
