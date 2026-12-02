import {element as el,request,money} from './commerce-api.js';
export async function mountPromotions(target,token,isCurrent){
 const note=el('p','Loading promotions…');note.setAttribute('role','status');target.append(note);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 const form=el('form');form.className='commerce-panel';form.append(el('h3','Prepare a promotion'),el('p','One code per order. Customers must sign in. Codes are inactive until explicitly enabled.'));
 const field=(label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
 const code=field('Promotion code');code.required=true;code.maxLength=32;code.pattern='[A-Za-z0-9-]{3,32}';
 const kind=field('Discount type','select');for(const [v,l] of [['fixed','Fixed amount (₦)'],['percentage','Percentage (%)'],['free_delivery','Free delivery']])kind.append(new Option(l,v));
 const value=field('Discount amount or percentage');Object.assign(value,{type:'number',min:'0.01',step:'0.01',required:true});
 const minimum=field('Minimum goods subtotal (₦)');Object.assign(minimum,{type:'number',min:0,step:'0.01',required:true,value:0});
 const start=field('Starts (Nigeria time)'),end=field('Ends (Nigeria time)');start.type=end.type='datetime-local';start.required=end.required=true;start.value=new Date(Date.now()+3600000).toISOString().slice(0,16);
 const max=field('Total redemption limit'),per=field('Limit per account');for(const input of [max,per])Object.assign(input,{type:'number',min:1,step:1,required:true});max.max=1000000;per.max=1000;per.value=1;
 kind.onchange=()=>{value.disabled=kind.value==='free_delivery';value.max=kind.value==='percentage'?100:1000000000;};kind.onchange();
 const save=el('button','Save inactive promotion');save.type='submit';form.append(save);target.append(form);
 const out=el('div');target.append(out);let pending=null,busy=false;
 async function load(){try{const rows=await api('promotions');if(!isCurrent())return;out.replaceChildren();note.textContent='Published promotion rules. Expired, disabled or exhausted codes cannot be redeemed.';
 for(const r of rows){const card=el('article');card.className='commerce-panel';const detail=r.kind==='fixed'?money(r.value):r.kind==='percentage'?r.value/100+'%':'Free delivery';card.append(el('h3',r.code+' · '+detail),el('p',(r.active?'Enabled':'Inactive')+' · Minimum '+money(r.minimum_kobo)+' · '+r.max_uses+' total / '+r.per_customer+' per account'),el('p',new Date(r.starts_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})+' — '+new Date(r.ends_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})));
 const b=el('button',r.active?'Disable promotion':'Enable promotion');b.type='button';b.disabled=!r.active&&Date.parse(r.ends_at)<=Date.now();b.onclick=async()=>{if(busy||!isCurrent()||!confirm((r.active?'Disable':'Enable')+' this promotion?'))return;busy=true;b.disabled=true;try{await api('promotion-active',{id:r.id,active:!r.active});await load();}catch(e){if(isCurrent())note.textContent=e.message;}finally{busy=false;b.disabled=false;}};card.append(b);out.append(card);}if(!rows.length)out.append(el('p','No promotion codes created.'));
 }catch(e){if(isCurrent())note.textContent=e.message;}}
 form.onsubmit=async e=>{e.preventDefault();if(busy||!isCurrent())return;
 const s=new Date(start.value+'+01:00'),t=new Date(end.value+'+01:00');if(!Number.isFinite(+s)||!Number.isFinite(+t)||t<=s||Number(per.value)>Number(max.value)){note.textContent='Check dates and redemption limits.';return;}
 pending??={id:crypto.randomUUID(),code:code.value.trim().toUpperCase(),kind:kind.value,value:kind.value==='free_delivery'?0:Math.round(Number(value.value)*100),minimumKobo:Math.round(Number(minimum.value)*100),start:s.toISOString(),end:t.toISOString(),maxUses:Number(max.value),perCustomer:Number(per.value)};
 const controls=[code,kind,value,minimum,start,end,max,per];controls.forEach(x=>x.disabled=true);busy=true;save.disabled=true;try{await api('promotion-draft',pending);pending=null;controls.forEach(x=>x.disabled=false);form.reset();kind.onchange();save.textContent='Save inactive promotion';await load();}catch(e){if(isCurrent()){note.textContent=e.message+' — retry same draft or reopen to revise.';save.textContent='Retry same draft';}}finally{busy=false;save.disabled=false;}};
 await load();
}
