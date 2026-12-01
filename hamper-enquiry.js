import {request,money,element as el} from './commerce-api.js';
const root=document.getElementById('hamper-enquiry');
try {
 const c=await request('catalogue');
 const items=c.products.flatMap(p=>p.variants.filter(v=>Number.isSafeInteger(v.priceKobo)&&v.priceKobo>0).map(v=>({...v,label:p.name+' — '+v.name,category:p.category,image:p.image})));
 if(!items.length) throw Error('No priced products');
 const selected=new Map();
 const preview=el('div');preview.className='gift-preview';preview.setAttribute('aria-label','Illustrative basket contents');
 const budget=el('input');Object.assign(budget,{type:'number',min:0,placeholder:'Optional budget (₦)'});budget.setAttribute('aria-label','Optional budget in naira');
 const budgetStatus=el('p');budgetStatus.setAttribute('role','status');
 const basket=el('select');basket.setAttribute('aria-label','Preferred basket size');
 for(const kg of [5,10,15]){const o=el('option',kg+' kg');o.value=kg;basket.append(o);}
 const search=el('input');search.type='search';search.placeholder='Search products';search.setAttribute('aria-label','Search hamper products');
 const category=el('select');category.setAttribute('aria-label','Product category');category.append(new Option('All categories',''));for(const g of c.categories)if(items.some(v=>v.category===g.id))category.append(new Option(g.name,g.id));
 const products=el('div');products.className='festive-grid';
 const summary=el('div');summary.setAttribute('aria-live','polite');
 const link=el('a','Request hamper on WhatsApp');link.className='runo-button';
 const note=el('p','Product subtotal is an estimate. Stock, basket price, packing capacity, packaging and delivery must be confirmed by our team. This is not a confirmed order.');
 function update(){
 summary.replaceChildren();preview.replaceChildren();let total=0;const lines=[];let grams=0;let unknown=false;
 for(const [id,q] of selected){const v=items.find(x=>x.id===id);total+=v.priceKobo*q;lines.push(q+' × '+v.label);if(Number.isSafeInteger(v.packingWeightGrams)&&v.packingWeightGrams>0)grams+=v.packingWeightGrams*q;else unknown=true;
 const row=el('div');row.className='commerce-component';const qty=el('input');Object.assign(qty,{type:'number',min:1,max:99,value:q});qty.setAttribute('aria-label','Quantity of '+v.label);qty.onchange=()=>{selected.set(id,Math.max(1,Math.min(99,Math.trunc(Number(qty.value))||1)));update();};const remove=el('button','Remove');remove.type='button';remove.onclick=()=>{selected.delete(id);update();};row.append(el('span',v.label+' · '+money(v.priceKobo*q)),qty,remove);summary.append(row);const tile=el('div',q+' × '+v.label);tile.className='gift-preview-tile';preview.append(tile);}
 summary.append(el('strong','Estimated products: '+money(total)));if(!selected.size)preview.append(el('p','Your basket starts here. Add something delicious.'));budgetStatus.textContent=Number(budget.value)>0?(total>Number(budget.value)*100?'Above your product budget by '+money(total-Number(budget.value)*100):'Remaining product budget: '+money(Number(budget.value)*100-total)):'';
 if(grams>Number(basket.value)*1000){const next=[5,10,15].find(k=>k*1000>=grams);summary.append(el('p',next?'Recommended basket: '+next+' kg. Select it above.':'Please request a larger basket or multiple baskets.'));}
 if(unknown)summary.append(el('p','Some packing weights are unverified; final basket fit will be confirmed.'));
 link.hidden=!selected.size;link.href='https://wa.me/2348137216136?text='+encodeURIComponent('Hello Ruono Farms, please quote my custom hamper. Preferred basket: '+basket.value+' kg.\n'+lines.join('\n')+'\nEstimated product subtotal: '+money(total)+'\nPlease confirm stock, basket fit, packaging and delivery.');
 }
 function render(){products.replaceChildren();const filtered=items.filter(v=>(!category.value||v.category===category.value)&&v.label.toLowerCase().includes(search.value.toLowerCase()));for(const v of filtered.slice(0,60)){const card=el('article');card.className='festive-card';const add=el('button','Add to hamper');add.type='button';add.className='runo-button';add.onclick=()=>{if(selected.size>=30&&!selected.has(v.id))return;selected.set(v.id,Math.min(99,(selected.get(v.id)||0)+1));update();};if(v.image){const img=el('img');Object.assign(img,{src:v.image,alt:'',loading:'lazy'});img.onerror=()=>img.remove();card.append(img);}card.append(el('h4',v.label),el('strong',money(v.priceKobo)),add);products.append(card);}if(filtered.length>60)products.append(el('p','Showing first 60 options. Search or choose a category to narrow results.'));}
 search.oninput=category.onchange=render;basket.onchange=budget.oninput=update;
 const controls=el('div');controls.className='commerce-fields';controls.append(basket,search,category);
 const browse=el('div');browse.className='gift-browse';browse.append(el('h3','01 / Curate your favourites'),controls,products);const aside=el('aside');aside.className='gift-summary';aside.append(el('h3','02 / Your gift basket'),preview,budget,budgetStatus,summary,link,note);const layout=el('div');layout.className='gift-studio-layout';layout.append(browse,aside);root.replaceChildren(el('h3','The Ruono Gifting Studio'),layout);render();update();
} catch {root.replaceChildren(el('p','Unable to load the catalogue. Please contact our team to build your hamper.'));const a=el('a','Contact on WhatsApp');a.href='https://wa.me/2348137216136';root.append(a);}
