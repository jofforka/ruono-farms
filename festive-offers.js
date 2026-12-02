import { request } from './commerce-api.js';
import { optionsFor } from './festive-choices.mjs';
const root=document.getElementById('festive-offers');
const make=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e;};
const titles={'pantry':'Christmas Pantry','protein':'Christmas Protein','fried-dried':'Fried & Dried Protein','cow-mas':'Cow-Mas Bonus Deals'};
const photos={pantry:'pantry-hamper',protein:'hero-protein','fried-dried':'seafood','cow-mas':'hero-protein'};
const photoFor=o=>'assets/food/'+(photos[o.collection]||'pantry-hamper')+'.webp';
function offerPhoto(o){const img=make('img');img.src=o.image||photoFor(o);img.alt='Illustrative collection photograph';img.loading='lazy';img.addEventListener('error',()=>{if(img.getAttribute('src')!==photoFor(o))img.src=photoFor(o);},{once:true});return img;}
const money=new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0});
async function load(){
 root.replaceChildren(make('p','Loading festive packages…'));
 try{
 const catalogue=await request('catalogue');let offers=catalogue.festiveOffers;
 if(offers===undefined){const response=await fetch('festive-hampers-2026.json',{cache:'no-cache'});if(!response.ok)throw Error('Catalogue unavailable');offers=await response.json();}
 offers=offers.filter(o=>o.active!==false);
 const groups=[...new Set(offers.map(o=>o.collection))];
 const filters=make('div',undefined,'festive-filters');
 const search=make('input');search.type='search';search.placeholder='Find a package or ingredient';search.setAttribute('aria-label','Search festive packages');
 const category=make('select');category.setAttribute('aria-label','Filter package collection');
 for(const key of ['',...groups]){const option=make('option',key?(titles[key]||key):'All collections');option.value=key;category.append(option);}
 const chooser=make('div',undefined,'festive-category-grid');chooser.setAttribute('role','group');chooser.setAttribute('aria-label','Choose a package collection');
 for(const key of groups){const b=make('button',undefined,'festive-category-card');b.type='button';b.dataset.key=key;b.setAttribute('aria-pressed','false');const img=offerPhoto({collection:key});img.alt='';b.append(img,make('strong',titles[key]||key),make('small',offers.filter(o=>o.collection===key).length+' packages'));b.onclick=()=>{category.value=key;render();};chooser.append(b);}
 category.value=groups[0]||'';
 const sort=make('select');sort.setAttribute('aria-label','Sort packages');
 for(const [key,label] of [['default','Recommended'],['low','Price: low to high'],['high','Price: high to low']]){const option=make('option',label);option.value=key;sort.append(option);}
 const budget=make('input');budget.type='number';budget.min='0';budget.step='1';budget.placeholder='Max budget (₦)';budget.setAttribute('aria-label','Maximum package budget in naira');filters.append(search,category,sort,budget);
 const status=make('p',undefined,'festive-count');status.setAttribute('role','status');
 const grid=make('div',undefined,'festive-market-grid');
 const dialog=make('dialog',undefined,'festive-dialog');dialog.setAttribute('aria-labelledby','festive-dialog-title');
 const close=make('button','Close');close.type='button';close.className='festive-close';close.addEventListener('click',()=>dialog.close());
 const body=make('div',undefined,'festive-dialog-body');dialog.append(close,body);
 let trigger;
 dialog.addEventListener('close',()=>trigger?.focus());
 function detail(offer,button){
 trigger=button;const heading=make('h2',offer.name);heading.id='festive-dialog-title';
 body.replaceChildren(make('p',titles[offer.collection]||offer.collection,'gifting-kicker'),heading,make('strong',money.format(offer.priceKobo/100),'festive-price'));
 if(offer.freeAbujaDelivery)body.append(make('p','Free delivery within Abuja'));
 if(offer.bonus)body.append(make('p','Complimentary gift included'));
 const picture=offerPhoto(offer);picture.className='festive-detail-photo';body.append(picture,make('small','Illustrative photo; see exact contents below.'),make('h3','What is included'));
 const list=make('ul');const form=make('form',undefined,'festive-choice-form');const selections=[];
 for(const [i,item] of offer.contents.entries()){
 const options=optionsFor(item);
 if(!options){list.append(make('li',item));continue;}
 const label=make('label','Choose: '+item);const select=make('select');select.required=true;select.name='choice-'+i;
 const empty=make('option','Select your preference');empty.value='';select.append(empty);
 for(const value of options){const option=make('option',value);option.value=value;select.append(option);}
 label.append(select);form.append(label);selections.push([i,select]);
 }
 body.append(list);
 if(selections.length)body.append(make('h3','Personalise your package'));
 const note=make('label','Other preferences (optional)');const input=make('textarea');input.maxLength=300;input.rows=2;note.append(input);form.append(note);
 const link=make('button','Request on WhatsApp','runo-button');link.type='submit';form.append(make('p','Package price remains '+money.format(offer.priceKobo/100)+'. Availability and delivery require confirmation.'),link);
 form.addEventListener('submit',event=>{event.preventDefault();if(!form.reportValidity())return;const chosen=new Map(selections.map(([i,s])=>[i,s.value]));const contents=offer.contents.map((item,i)=>chosen.get(i)||item);location.href='https://wa.me/2348137216136?text='+encodeURIComponent('Hello Ruono Farms, I would like '+offer.name+' ('+money.format(offer.priceKobo/100)+').\n'+contents.join('\n')+(input.value.trim()?'\nOther preferences: '+input.value.trim():'')+'\nPlease confirm availability and delivery.');});
 body.append(form);dialog.showModal();close.focus();
 }
 function render(){
 for(const b of chooser.children)b.setAttribute('aria-pressed',String(b.dataset.key===category.value));
 const q=search.value.trim().toLowerCase();let visible=offers.filter(o=>(!category.value||o.collection===category.value)&&(!budget.value||o.priceKobo<=Number(budget.value)*100)&&[o.name,titles[o.collection]||o.collection,...o.contents].join(' ').toLowerCase().includes(q));
 if(sort.value!=='default')visible.sort((a,b)=>sort.value==='low'?a.priceKobo-b.priceKobo:b.priceKobo-a.priceKobo);
 status.textContent=visible.length+' package'+(visible.length===1?'':'s');grid.replaceChildren();
 for(const offer of visible){
 const card=make('article',undefined,'festive-market-card');
 const visual=make('div',undefined,'festive-market-art');visual.dataset.collection=offer.collection;
 visual.append(offerPhoto(offer));
 visual.append(make('span',titles[offer.collection]||offer.collection,'festive-art-label'));card.append(visual,make('h3',offer.name),make('strong',money.format(offer.priceKobo/100),'festive-price'),make('p',offer.contents.length+' package contents','festive-meta'));
 if(offer.freeAbujaDelivery)card.append(make('p','Free Abuja delivery','festive-perk'));
 if(offer.bonus)card.append(make('p','Gift included','festive-perk'));
 const button=make('button','View package','festive-view');button.type='button';button.setAttribute('aria-label','View '+offer.name);button.addEventListener('click',()=>detail(offer,button));card.append(button);grid.append(card);
 }
 if(!visible.length)grid.append(make('p','No matching packages. Try another search or collection.'));
 }
 budget.addEventListener('input',render);search.addEventListener('input',render);category.addEventListener('change',render);sort.addEventListener('change',render);root.replaceChildren(chooser,make('p','Photos illustrate collections; exact contents are listed in each package.'),filters,status,grid,dialog);render();
 }catch{const retry=make('button','Try again','festive-view');retry.type='button';retry.addEventListener('click',load);const a=make('a','Contact our team');a.href='https://wa.me/2348137216136';root.replaceChildren(make('p','Unable to load festive packages.'),retry,a);}
}
load();
