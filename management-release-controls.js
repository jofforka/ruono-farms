import {element as el,request,money} from './commerce-api.js';
export async function mountVariantControls(target,token,isCurrent){
 const status=el('p','Loading inventory settings…');status.setAttribute('role','status');target.append(status);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 try{
 const [inv,controls]=await Promise.all([api('inventory'),api('variant-controls')]);if(!isCurrent())return;
 const settings=new Map(controls.map(x=>[x.sku,x]));
 const rows=inv.products.flatMap(p=>p.variants.map(v=>({...v,product:p.name})));
 const search=el('input');search.type='search';search.placeholder='Search product, variant, SKU or barcode';search.setAttribute('aria-label','Filter variant settings');
 const filter=el('select');filter.setAttribute('aria-label','Inventory control filter');for(const [v,l] of [['all','All variants'],['unmapped','No barcode'],['low','At or below reorder level'],['uncounted','Awaiting count']])filter.append(new Option(l,v));
 const tools=el('div');tools.className='inventory-tools';tools.append(search,filter);target.append(tools);
 const out=el('div');target.append(out);let busy=false;
 function draw(){out.replaceChildren();let count=0;for(const v of rows){const c=settings.get(v.id);const level=c?.reorder_level??5;const code=c?.barcode??'';if(!(v.product+' '+v.name+' '+v.id+' '+code).toLowerCase().includes(search.value.toLowerCase())||filter.value==='unmapped'&&code||filter.value==='low'&&!(Number.isInteger(v.stock)&&v.stock<=level)||filter.value==='uncounted'&&v.stock!=null)continue;count++;
 const form=el('form');form.className='commerce-panel';form.append(el('h3',v.product+' · '+v.name),el('p','SKU: '+v.id+' · Stock: '+(v.stock??'Awaiting count')));
 const field=(label,value,type)=>{const l=el('label',label),input=el('input');input.type=type;input.value=value;l.append(input);form.append(l);return input;};
 const barcode=field('Barcode (optional)',code,'text');barcode.maxLength=32;barcode.pattern='[0-9A-Za-z-]{4,32}';barcode.autocomplete='off';
 const threshold=field('Reorder level',String(level),'number');Object.assign(threshold,{min:0,max:1000000000,step:1,required:true});
 const b=el('button','Save settings');b.type='submit';form.append(b);
 form.onsubmit=async e=>{e.preventDefault();if(busy||!isCurrent())return;busy=true;b.disabled=true;barcode.disabled=threshold.disabled=true;try{const updated=await api('variant-control',{sku:v.id,barcode:barcode.value.trim().toUpperCase()||null,reorderLevel:Number(threshold.value)});settings.set(v.id,updated);if(isCurrent()){status.textContent='Saved '+v.product+' · '+v.name;draw();}}catch(err){if(isCurrent())status.textContent=err.message;}finally{busy=false;b.disabled=barcode.disabled=threshold.disabled=false;}};out.append(form);}
 if(!count)out.append(el('p','No matching variants.'));}
 search.oninput=filter.onchange=draw;status.textContent='Assign existing product barcodes; do not invent manufacturer codes. A barcode can identify only one variant. Reorder levels default to five packs.';draw();
 }catch(e){if(isCurrent())status.textContent=e.message;}
}
export async function mountFinanceReadiness(target,token,isCurrent){
 const status=el('p','Checking financial records…');status.setAttribute('role','status');target.append(status);
 try{const d=await request('management/finance-readiness',{token});if(!isCurrent())return;
 status.textContent='Financial distribution is locked. These are record-completeness indicators, not an approved accounting close.';
 const grid=el('div');grid.className='inventory-summary';for(const [l,v] of [['Recorded POS sales',d.pos_sales],['Noncancelled orders',d.noncancelled_orders],['Payment events',d.payment_events],['Unmatched payment events',d.unmatched_events],['Sales missing cost snapshots',d.transactions_missing_cost_snapshots],['Unallocated approved expenses',money(Number(d.unallocated_approved_expenses_kobo))],['Uncounted variants',d.uncounted_variants],['Delivered market requests outside sales ledger',d.delivered_market_requests_outside_sales_ledger]]){const c=el('article');c.append(el('strong',String(v)),el('span',l));grid.append(c);}target.append(grid,el('h3','Release blockers'));
 const ul=el('ul');for(const b of d.blockers)ul.append(el('li',b));target.append(ul,el('p','No distributable profit or payouts can be calculated from these indicators.'));
 }catch(e){if(isCurrent())status.textContent=e.message;}
}
