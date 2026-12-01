import { request } from './commerce-api.js';
const root=document.getElementById('festive-offers');
const make=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;};
const titles={'pantry':'Christmas Pantry','protein':'Christmas Protein','fried-dried':'Fried & Dried Protein','cow-mas':'Cow-Mas Bonus Deals'};
const money=new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0});
try {
 const catalogue=await request('catalogue');
 let offers=catalogue.festiveOffers;
 if(offers===undefined){const response=await fetch('festive-hampers-2026.json',{cache:'no-cache'});if(!response.ok)throw Error('Catalogue unavailable');offers=await response.json();}
 for(const offer of offers) if(!Object.hasOwn(titles,offer.collection))Object.defineProperty(titles,offer.collection,{value:offer.collection,enumerable:true});
 root.replaceChildren();
 for(const [key,title] of Object.entries(titles)){
  const section=make('section');section.append(make('h3',title));
  const grid=make('div');grid.className='festive-grid';
  for(const offer of offers.filter(x=>x.collection===key)){
   const card=make('article');card.className='festive-card';
   if(offer.image){const img=make('img');img.src=offer.image;img.alt=offer.name;img.loading='lazy';card.append(img);}
   card.append(make('h4',offer.name),make('strong',money.format(offer.priceKobo/100)));
   if(offer.freeAbujaDelivery)card.append(make('p','Free delivery within Abuja'));
   if(offer.bonus)card.append(make('p','Complimentary gift included'));
   const details=make('details');details.append(make('summary','View package contents'));
   const list=make('ul');for(const item of offer.contents)list.append(make('li',item));details.append(list);card.append(details);
   const link=make('a','Enquire on WhatsApp');link.className='runo-button';link.href='https://wa.me/2348137216136?text='+encodeURIComponent('Hello Ruono Farms, I would like to order '+offer.name+' ('+money.format(offer.priceKobo/100)+'). Please confirm availability, my product choices and delivery.');
   card.append(link);grid.append(card);
  }
  section.append(grid);root.append(section);
 }
}catch{root.replaceChildren(make('p','Unable to load festive packages. Please contact Ruono Farms on WhatsApp.'));const a=make('a','Contact our team');a.href='https://wa.me/2348137216136';root.append(a);}
