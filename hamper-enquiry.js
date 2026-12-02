import {request,money,element as el} from './commerce-api.js';
import {unitPriceKobo} from './variant-price.js';
const root=document.getElementById('hamper-enquiry');
try{
 const c=await request('catalogue');
 const items=c.products.flatMap(p=>p.variants.filter(v=>Number.isSafeInteger(v.priceKobo)&&v.priceKobo>0).map(v=>({...v,label:p.name+' — '+v.name,product:p.name,category:p.category,image:p.image})));
 if(!items.length)throw Error('No priced products');
 const selected=new Map();
 const intro=el('p','Create your own selection. We will confirm stock, basket fit, packaging and delivery before you place an order.');
 const header=el('div');header.className='gift-studio-heading';header.append(el('p','THE GIFTING STUDIO'),el('h3','Make it personal.'),intro);
 const preview=el('div');preview.className='gift-preview';preview.setAttribute('aria-label','Illustrative selected products');
 const budget=el('input');Object.assign(budget,{type:'number',min:0,max:1000000000,step:1,placeholder:'Optional budget (₦)'});budget.setAttribute('aria-label','Optional product budget in naira');
 const budgetStatus=el('p');budgetStatus.setAttribute('role','status');
 const basket=el('select');basket.setAttribute('aria-label','Preferred basket');basket.append(new Option('Recommend a suitable basket',''));for(const b of c.baskets??[])if(b.active!==false)basket.append(new Option(b.name,b.id));
 const packaging=el('select');packaging.setAttribute('aria-label','Preferred packaging');
 function wraps(){packaging.replaceChildren(new Option('Recommend packaging',''));for(const w of c.packaging??[])if(w.active!==false&&basket.value&&w.basketIds.includes(basket.value))packaging.append(new Option(w.name,w.id));}
 wraps();
 const search=el('input');search.type='search';search.placeholder='Find a product…';search.setAttribute('aria-label','Search hamper products');
 const category=el('select');category.setAttribute('aria-label','Product category');category.append(new Option('All categories',''));for(const g of c.categories)if(items.some(v=>v.category===g.id))category.append(new Option(g.name,g.id));
 const products=el('div');products.className='festive-grid gift-product-grid';
 const count=el('p');count.setAttribute('role','status');const summary=el('div');summary.className='gift-selection';
 const live=el('p');live.className='gift-live';live.setAttribute('role','status');
 const link=el('a','Request quotation on WhatsApp');link.className='runo-button';link.target='_blank';link.rel='noopener noreferrer';
 const note=el('p','Product subtotal is an estimate. Basket, packaging and delivery prices are confirmed by our team. This is not a confirmed order.');
 const quick=el('a');quick.href='#gift-review';quick.className='gift-quick-review';quick.hidden=true;let builderVisible=false,reviewVisible=false;const syncQuick=()=>quick.classList.toggle('is-visible',builderVisible&&!reviewVisible&&!root.hidden);
 const gift=el('textarea');gift.rows=2;gift.maxLength=320;gift.placeholder='Optional gift message or special preference';gift.setAttribute('aria-label','Gift message or preferences');
 const subtotal=el('strong');subtotal.className='gift-subtotal';
 const cards=new Map();
 function update(){
  summary.replaceChildren();preview.replaceChildren();let total=0,packs=0;const lines=[];
  for(const [id,q] of selected){const v=items.find(x=>x.id===id);const price=unitPriceKobo(v,q);total+=price*q;packs+=q;lines.push(q+' × '+v.label+' — '+money(price*q));
   const row=el('div');row.className='gift-selected-row';const label=el('div');label.append(el('strong',v.label),el('small',money(price*q)));const qty=el('input');Object.assign(qty,{type:'number',min:1,max:99,value:q});qty.setAttribute('aria-label','Quantity of '+v.label);qty.onchange=()=>{selected.set(id,Math.max(1,Math.min(99,Math.trunc(Number(qty.value))||1)));update();};const remove=el('button','Remove');remove.type='button';remove.setAttribute('aria-label','Remove '+v.label);remove.onclick=()=>{selected.delete(id);update();};row.append(label,qty,remove);summary.append(row);
   const tile=el('div');tile.className='gift-preview-tile';if(v.image){const img=el('img');Object.assign(img,{src:v.image,alt:'',loading:'lazy'});img.onerror=()=>img.remove();tile.append(img);}tile.append(el('span',q+' × '+v.product));preview.append(tile);}
  for(const [id,controls] of cards){const q=selected.get(id)||0;controls.qty.textContent=q?String(q):'0';controls.minus.disabled=q===0;controls.plus.disabled=q>=99||(selected.size>=30&&!q);controls.plus.setAttribute('aria-label','Add one '+controls.label);}
  if(!selected.size){preview.append(el('p','Your basket is waiting to be filled.'));summary.append(el('p','Select products to begin.'));}
  subtotal.textContent=money(total);budgetStatus.textContent=Number(budget.value)>0?(total>Number(budget.value)*100?'Above your product budget by '+money(total-Number(budget.value)*100):'Remaining product budget: '+money(Number(budget.value)*100-total)):'';
  quick.textContent=packs+' packs · '+money(total)+' · Review';quick.hidden=link.hidden=!selected.size;syncQuick();
  link.href='https://wa.me/2348137216136?text='+encodeURIComponent('Hello Ruono Farms, please quote my custom hamper.\nBasket: '+basket.selectedOptions[0].textContent+'\nPackaging: '+packaging.selectedOptions[0].textContent+'\n'+lines.join('\n')+'\nEstimated products: '+money(total)+(gift.value.trim()?'\nPreferences: '+gift.value.trim():'')+'\nPlease confirm availability, fit, packaging and delivery.');
 }
 function render(){
  products.replaceChildren();cards.clear();const filtered=items.filter(v=>(!category.value||v.category===category.value)&&v.label.toLowerCase().includes(search.value.trim().toLowerCase()));count.textContent=filtered.length+' product options'+(filtered.length>60?' · showing first 60; refine your search':'');
  for(const v of filtered.slice(0,60)){const card=el('article');card.className='festive-card gift-product-card';const imgWrap=el('div');imgWrap.className='gift-product-art';if(v.image){const img=el('img');Object.assign(img,{src:v.image,alt:'',loading:'lazy'});img.onerror=()=>img.remove();imgWrap.append(img);}card.append(imgWrap,el('h4',v.product),el('small',v.name),el('strong',money(v.priceKobo)),el('small',v.stock>0?'Listed stock; confirm with team':'Availability to be confirmed'));
   const controls=el('div');controls.className='gift-qty';const minus=el('button','−'),qty=el('strong','0'),plus=el('button','+');minus.type=plus.type='button';minus.setAttribute('aria-label','Remove one '+v.label);minus.onclick=()=>{const q=selected.get(v.id)||0;if(q<=1)selected.delete(v.id);else selected.set(v.id,q-1);update();};plus.onclick=()=>{if(selected.size>=30&&!selected.has(v.id))return;selected.set(v.id,Math.min(99,(selected.get(v.id)||0)+1));live.textContent=v.product+' added to basket.';update();};controls.append(minus,qty,plus);card.append(controls);cards.set(v.id,{minus,qty,plus,label:v.label});products.append(card);}
  if(!filtered.length)products.append(el('p','No matching products. Try a different search or category.'));update();
 }
 search.oninput=category.onchange=render;basket.onchange=()=>{wraps();update();};packaging.onchange=budget.oninput=gift.oninput=update;
 const controls=el('div');controls.className='gift-search-controls';controls.append(search,category);
 const browse=el('div');browse.className='gift-browse';browse.append(el('h3','1. Choose products'),controls,count,live,products);
 const aside=el('aside');aside.className='gift-summary';aside.id='gift-review';aside.append(el('h3','2. Review your gift'),preview,summary,el('p','Preferred basket and packaging'),basket,packaging,budget,budgetStatus,gift,el('p','Estimated product subtotal'),subtotal,link,note);
 const layout=el('div');layout.className='gift-studio-layout';layout.append(browse,aside);root.replaceChildren(header,layout,quick);aside.tabIndex=-1;quick.addEventListener('click',()=>{aside.focus({preventScroll:true});});if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{for(const e of entries){if(e.target===root)builderVisible=e.isIntersecting;else if(e.target===aside)reviewVisible=e.isIntersecting;}syncQuick();},{threshold:0,rootMargin:'0px 0px -120px 0px'});observer.observe(root);observer.observe(aside);}else{builderVisible=true;syncQuick();}render();
}catch{root.replaceChildren(el('p','Unable to load products right now. Please contact our team for a custom hamper quotation.'));const a=el('a','Contact on WhatsApp');a.href='https://wa.me/2348137216136';root.append(a);}
