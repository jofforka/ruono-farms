import {element as el,money} from './commerce-api.js';
export async function mountInvestors(target,token,isCurrent){
const status=el('p','Loading investor agreements…');status.setAttribute('role','status');target.append(status);
try{
const response=await fetch('https://vfdhiovzzuaaqnsaithj.supabase.co/rest/v1/ruono_investor_agreements?select=id,agreement_type,capital_kobo,share_bps,effective_from,effective_until,payout_cadence,reference,status&order=created_at.desc&limit=100',{headers:{apikey:'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W',Authorization:'Bearer '+token},cache:'no-store'});
if(!response.ok)throw Error('Investor register unavailable.');
const rows=await response.json();if(!isCurrent())return;
status.textContent='Draft agreements only. No earnings or payouts are activated. Showing up to 100 recent agreements.';
if(!rows.length){target.append(el('p','No investor agreements recorded.'));return;}
const wrap=el('div');wrap.className='management-table';const table=el('table');const head=table.createTHead().insertRow();for(const label of ['Reference','Type','Capital','Profit share','Starts','Ends','Payout schedule','Status']){const th=el('th',label);th.scope='col';head.append(th);}
const body=table.createTBody();for(const r of rows){const tr=body.insertRow();for(const value of [r.reference,r.agreement_type==='capital'?'Capital investor':'Strategic partner',money(r.capital_kobo),(r.share_bps/100)+'%',r.effective_from,r.effective_until||'Open-ended',r.payout_cadence,r.status])tr.insertCell().textContent=value;}
wrap.append(table);target.append(wrap);
}catch(e){if(isCurrent())status.textContent=e.message;}
}
