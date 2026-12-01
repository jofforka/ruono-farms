import { request } from './commerce-api.js';
const root=document.getElementById('festive-offers');
const make=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e;};
const titles={'pantry':'Christmas Pantry','protein':'Christmas Protein','fried-dried':'Fried & Dried Protein','cow-mas':'Cow-Mas Bonus Deals'};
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
 const sort=make('select');sort.setAttribute('aria-label','Sort packages');
 for(const [key,label] of [['default','Recommended'],['low','Price: low to high'],['high','Price: high to low']]){const option=make('option',label);option.value=key;sort.append(option);}
 filters.append(search,category,sort);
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
 body.append(make('h3','What is included'));
 const list=make('ul');for(const item of offer.contents)list.append(make('li',item));body.append(list);
 const link=make('a','Request on WhatsApp','runo-button');link.href='https://wa.me/2348137216136?text='+encodeURIComponent('Hello Ruono Farms, I would like '+offer.name+' ('+money.format(offer.priceKobo/100)+'). Please confirm availability, product choices and delivery.');
 body.append(make('p','Product alternatives and delivery will be confirmed by our team.'),link);dialog.showModal();close.focus();
 }
 function render(){
 const q=search.value.trim().toLowerCase();let visible=offers.filter(o=>(!category.value||o.collection===category.value)&&[o.name,titles[o.collection]||o.collection,...o.contents].join(' ').toLowerCase().includes(q));
 if(sort.value!=='default')visible.sort((a,b)=>sort.value==='low'?a.priceKobo-b.priceKobo:b.priceKobo-a.priceKobo);
 status.textContent=visible.length+' package'+(visible.length===1?'':'s');grid.replaceChildren();
 for(const offer of visible){
 const card=make('article',undefined,'festive-market-card');
 const visual=make('div',undefined,'festive-market-art');visual.dataset.collection=offer.collection;
 if(offer.image){const img=make('img');img.src=offer.image;img.alt='';img.loading='lazy';img.addEventListener('error',()=>img.remove(),{once:true});visual.append(img);}
 visual.append(make('span',titles[offer.collection]||offer.collection,'festive-art-label'));card.append(visual,make('h3',offer.name),make('strong',money.format(offer.priceKobo/100),'festive-price'),make('p',offer.contents.length+' package contents','festive-meta'));
 if(offer.freeAbujaDelivery)card.append(make('p','Free Abuja delivery','festive-perk'));
 if(offer.bonus)card.append(make('p','Gift included','festive-perk'));
 const button=make('button','View package','festive-view');button.type='button';button.setAttribute('aria-label','View '+offer.name);button.addEventListener('click',()=>detail(offer,button));card.append(button);grid.append(card);
 }
 if(!visible.length)grid.append(make('p','No matching packages. Try another search or collection.'));
 }
 search.addEventListener('input',render);category.addEventListener('change',render);sort.addEventListener('change',render);root.replaceChildren(filters,status,grid,dialog);render();
 }catch{const retry=make('button','Try again','festive-view');retry.type='button';retry.addEventListener('click',load);const a=make('a','Contact our team');a.href='https://wa.me/2348137216136';root.replaceChildren(make('p','Unable to load festive packages.'),retry,a);}
}
load();
