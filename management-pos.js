export async function mountPOS(target,token,isCurrent){
 const base='https://vfdhiovzzuaaqnsaithj.supabase.co/functions/v1/ruono-commerce/';
 const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const api=async(path,data)=>{const r=await fetch(base+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,cache:'no-store'});const j=await r.json();if(!r.ok)throw Error(j.error||'Request failed');return j;};
 const status=el('p','Loading available products…','pos-status');status.setAttribute('role','status');target.append(status);
 try{
 const data=await api('catalogue');if(!isCurrent())return;
 const products=data.products.flatMap(p=>p.variants.map(v=>({...v,product:p.name,category:p.category}))).filter(v=>Number.isInteger(v.stock)&&v.stock>0&&Number.isSafeInteger(v.priceKobo)&&v.priceKobo>0);
 const cart=new Map();let pending=null,busy=false,quoted=null;
 const layout=el('div',null,'pos-layout'),catalogue=el('section',null,'pos-catalogue'),checkout=el('section',null,'pos-checkout');layout.append(catalogue,checkout);target.append(layout);
 const search=el('input');search.type='search';search.placeholder='Search products or SKU';search.setAttribute('aria-label','Search POS products');
 const list=el('div',null,'pos-products');catalogue.append(search,list);
 const lines=el('div',null,'pos-lines'),total=el('strong','₦0.00','pos-total'),payment=el('select');payment.setAttribute('aria-label','Payment method');for(const m of ['cash','transfer','card']){const o=el('option',m[0].toUpperCase()+m.slice(1));o.value=m;payment.append(o);}
 const review=el('button','Review total'),complete=el('button','Record paid sale');complete.disabled=true;
 checkout.append(el('h3','Current sale'),lines,el('p','Total payable'),total,el('label','Payment method'),payment,review,complete);
 const payload=()=>({lines:[...cart].map(([sku,quantity])=>({kind:'product',sku,quantity}))});
 function draw(){list.replaceChildren();lines.replaceChildren();let sum=0;
 for(const v of products.filter(v=>(v.product+' '+v.name+' '+v.id).toLowerCase().includes(search.value.toLowerCase()))){const card=el('article',null,'pos-product');const add=el('button','Add');add.disabled=busy||!!pending||(cart.get(v.id)||0)>=Math.min(v.stock,99);add.onclick=()=>{cart.set(v.id,(cart.get(v.id)||0)+1);quoted=null;draw();};card.append(el('strong',v.product),el('span',v.name),el('span',money(v.priceKobo)+' · '+v.stock+' available'),add);list.append(card);}
 if(!list.childElementCount)list.append(el('p','No matching products with confirmed stock.'));
 for(const [sku,qty] of cart){const v=products.find(p=>p.id===sku);sum+=qty*v.priceKobo;const row=el('div',null,'pos-line');const minus=el('button','−'),plus=el('button','+');minus.setAttribute('aria-label','Decrease '+v.product);plus.setAttribute('aria-label','Increase '+v.product);minus.disabled=busy||!!pending;plus.disabled=busy||!!pending||qty>=Math.min(v.stock,99);minus.onclick=()=>{qty===1?cart.delete(sku):cart.set(sku,qty-1);quoted=null;draw();};plus.onclick=()=>{cart.set(sku,qty+1);quoted=null;draw();};row.append(el('span',v.product+' · '+v.name),minus,el('strong',String(qty)),plus);lines.append(row);}
 if(!cart.size)lines.append(el('p','No items selected.'));
 total.textContent=money(quoted?.totalKobo??sum);review.disabled=busy||!!pending||!cart.size;complete.disabled=busy||(!quoted&&!pending);payment.disabled=busy||!!pending;
 }
 search.oninput=draw;payment.onchange=()=>{quoted=null;draw();};
 review.onclick=async()=>{busy=true;draw();try{quoted=await api('quote',payload());status.textContent='Server total confirmed. Record only after payment is received.';}catch(e){quoted=null;status.textContent=e.message;}finally{busy=false;draw();}};
 complete.onclick=async()=>{if(busy||(!quoted&&!pending))return;if(!pending){if(!confirm('Confirm payment has been received and record this sale?'))return;pending={...payload(),requestId:crypto.randomUUID(),expectedKobo:quoted.totalKobo,paymentMethod:payment.value};}busy=true;draw();try{const receipt=await api('management/pos',pending);if(!isCurrent())return;layout.remove();status.textContent='Sale recorded successfully.';const box=el('section',null,'pos-receipt');box.append(el('h3','Ruono Farms · Sale receipt'),el('p','Reference: '+receipt.id),el('p',new Date(receipt.created_at).toLocaleString('en-NG')),el('p','Payment: '+receipt.payment_method));for(const l of receipt.lines)box.append(el('p',l.name+' × '+l.quantity+' — '+money(l.unitPriceKobo*l.quantity)));box.append(el('strong',money(receipt.total_kobo)));const print=el('button','Print receipt');print.onclick=()=>window.print();const next=el('button','New sale');next.onclick=()=>{target.replaceChildren();mountPOS(target,token,isCurrent);};box.append(print,next);target.append(box);pending=null;cart.clear();}catch(e){status.textContent='Sale not confirmed: '+e.message+' Retry the same transaction; do not start a duplicate.';}finally{busy=false;draw();}};
 status.textContent=products.length+' sellable variants. Untracked and out-of-stock products are excluded.';draw();
 }catch(e){if(isCurrent())status.textContent=e.message;}
}
