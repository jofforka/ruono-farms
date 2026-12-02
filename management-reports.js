import {element,money,request} from './commerce-api.js';
export function mountReports(target,token,isCurrent){
const form=element('form');form.className='commerce-panel';const status=element('p');status.setAttribute('role','status');const output=element('div');const date=new Date(Date.now()+3600000).toISOString().slice(0,10);
const start=element('input'),end=element('input');for(const x of [start,end]){x.type='date';x.required=true;x.max=date;}start.value=date.slice(0,8)+'01';end.value=date;
for(const [label,input] of [['From (Nigeria time)',start],['Through (inclusive)',end]]){const l=element('label',label);l.append(input);form.append(l);}
const run=element('button','Generate report');run.type='submit';form.append(run);target.append(form,status,output);
form.onsubmit=async e=>{e.preventDefault();if(run.disabled||!isCurrent())return;run.disabled=true;output.replaceChildren();status.textContent='Loading report…';try{
const from=start.value,to=end.value;
const a=new Date(from+'T00:00:00+01:00'),b=new Date(Date.parse(to+'T00:00:00+01:00')+86400000);
if(!Number.isFinite(+a)||!Number.isFinite(+b)||b<=a||b-a>366*86400000)throw Error('Choose a valid period of up to 366 days.');
const d=await request('management/financial-summary',{method:'POST',token,data:{start:a.toISOString(),end:b.toISOString()}});if(!isCurrent())return;
const rows=[['Recorded physical sales',money(d.physical_sales_kobo)],['Physical sales count',String(d.physical_sales_count)],['Approved expenses',money(d.approved_expenses_kobo)],['Pending expenses',money(d.pending_expenses_kobo)],['Non-cancelled online orders',String(d.online_order_count)],['Online order value (not receipts)',money(d.online_order_value_kobo)],['Verified online receipts','Not available'],['Profit','Not available']];
const grid=element('div');grid.className='inventory-summary';for(const [label,value] of rows){const card=element('article');card.append(element('strong',value),element('span',label));grid.append(card);}output.append(grid,element('p','Expenses are grouped by submission date and current approval status. Recorded physical sales are not bank-reconciled. Inventory costs and verified online receipts are not yet tracked.'));
const download=element('button','Download summary CSV');download.type='button';download.onclick=()=>{const csv=[['Period start',from],['Period end',to],['Metric','Value'],...rows].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));const link=element('a');link.href=url;link.download='ruono-financial-summary-'+from+'-'+to+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};output.append(download);status.textContent='Report: '+from+' to '+to+' (Nigeria time).';
}catch(err){status.textContent=err.message;}finally{run.disabled=false;}};
form.requestSubmit();
}
