import {element,request} from './commerce-api.js';
const statuses={uncounted:'Awaiting stock count',unknown:'Cost unknown',valued:'Valued',empty:'Out of stock'};
function amount(k){if(k==null)return 'Unknown';const n=BigInt(k);return '₦'+(n/100n).toLocaleString('en-NG')+'.'+String(n%100n).padStart(2,'0');}
export async function mountValuation(target,token,isCurrent){
 const note=element('p','Loading live inventory valuation…');note.setAttribute('role','status');target.append(note);
 try{
 const d=await request('management/valuation',{token});if(!isCurrent())return;
 note.textContent='Available stock only. Reserved stock and historical sale costs are recorded separately. Known value excludes missing counts and costs.';
 const grid=element('div');grid.className='inventory-summary';for(const [label,value] of [['Known inventory value',amount(d.known_value_kobo)],['Complete inventory value',d.complete_value_kobo==null?'Incomplete':amount(d.complete_value_kobo)],['Valued variants',d.valued_variants],['Cost missing',d.unknown_cost_variants],['Awaiting count',d.uncounted_variants],['Out of stock',d.empty_variants]]){const card=element('article');card.append(element('strong',String(value)),element('span',label));grid.append(card);}target.append(grid);
 const filter=element('select');filter.setAttribute('aria-label','Valuation status');for(const [value,label] of [['all','All variants'],...Object.entries(statuses)]){const o=element('option',label);o.value=value;filter.append(o);}
 const search=element('input');search.type='search';search.placeholder='Search product, variant or SKU';search.setAttribute('aria-label','Search valuation records');
 const controls=element('div');controls.className='inventory-tools';controls.append(search,filter);target.append(controls);
 const wrap=element('div');wrap.className='management-table';target.append(wrap);
 function draw(){if(!isCurrent())return;wrap.replaceChildren();const table=element('table');const header=table.createTHead().insertRow();for(const title of ['Product','Variant','Quantity','Unit cost (kobo)','Stock value','Status']){const th=element('th',title);th.scope='col';header.append(th);}const body=table.createTBody();const rows=d.rows.filter(r=>(filter.value==='all'||r.status===filter.value)&&[r.product,r.variant,r.sku].join(' ').toLowerCase().includes(search.value.toLowerCase()));for(const r of rows){const tr=body.insertRow();for(const value of [r.product,r.variant,r.quantity??'Uncounted',r.unit_cost_kobo??'—',amount(r.value_kobo),statuses[r.status]??'Unknown'])tr.insertCell().textContent=String(value??'—');}if(!rows.length){const cell=body.insertRow().insertCell();cell.colSpan=6;cell.textContent='No matching records.';}wrap.append(table);}
 search.addEventListener('input',draw);filter.addEventListener('change',draw);draw();
 target.append(element('p','Snapshot: '+new Date(d.as_of).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})+' (Nigeria time). Unit costs are displayed to four decimal places in kobo; values rounded to kobo.'));
 }catch(e){if(isCurrent())note.textContent='Valuation unavailable. '+e.message;}
}
