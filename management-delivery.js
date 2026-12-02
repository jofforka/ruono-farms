import {element as el,request,money} from './commerce-api.js';
export async function mountDelivery(target,token,isCurrent,role){
 const note=el('p','Loading delivery assignments…');note.setAttribute('role','status');target.append(note);
 const out=el('div');target.append(out);const admin=['owner','super_admin'].includes(role);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 let busy=false;
 const act=async(btn,fn)=>{if(busy||!isCurrent())return;busy=true;btn.disabled=true;try{await fn();if(isCurrent())await load();}catch(e){if(isCurrent())note.textContent=e.message+' — check the current assignment before retrying.';}finally{busy=false;btn.disabled=false;}};
 const field=(f,label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);f.append(l);return i;};
 async function load(){try{
 const [rows,staff]=await Promise.all([api('delivery-workspace'),admin?api('staff'):Promise.resolve([])]);if(!isCurrent())return;
 note.textContent=admin?'Assign confirmed deliveries to active operations staff. Pack orders in Dispatch. Handover evidence and full recorded payment are required before fulfilment.':'Only your assigned active deliveries appear here. Use contact details only to deliver the order.';
 out.replaceChildren();for(const r of rows){const c=el('article');c.className='commerce-panel';c.append(el('h3',r.id),el('p',r.status.replaceAll('_',' ')+' · '+money(r.total_kobo)),el('p','Delivery: '+(r.delivery_state?.replaceAll('_',' ')??'Unassigned')+' · '+(r.staff_name??'No staff assigned')));
 if(r.customer){c.append(el('p','Recipient: '+(r.customer.name??'Not recorded')),el('p','Contact: '+(r.customer.phone??'Not recorded')),el('p','Address: '+(r.customer.address??'Not recorded')));}
 if(admin&&['confirmed','packed'].includes(r.status)&&(!r.delivery_state||r.delivery_state==='assigned')){const f=el('form');const select=field(f,'Assign active staff','select');select.required=true;select.append(new Option('Select staff',''));for(const s of staff.filter(s=>s.active&&s.role==='operations_staff'))select.append(new Option(s.display_name,s.user_id));select.value=r.staff_id??'';const b=el('button','Save assignment');b.type='submit';f.append(b);f.onsubmit=e=>{e.preventDefault();if(confirm('Assign this delivery to the selected staff member?'))act(b,()=>api('delivery-assign',{id:r.id,staffId:select.value}));};c.append(f);}
 if(r.status==='packed'&&r.delivery_state==='assigned'){const b=el('button','Mark in transit');b.type='button';b.onclick=()=>{if(confirm('Confirm the packed order has left for delivery?'))act(b,()=>api('delivery-progress',{id:r.id,state:'in_transit'}));};c.append(b);}
 if(r.status==='packed'&&r.delivery_state==='in_transit'){const f=el('form');const reference=field(f,'Handover evidence reference');reference.required=true;reference.minLength=3;reference.maxLength=200;const n=field(f,'Recipient confirmation / handover evidence','textarea');n.required=true;n.minLength=3;n.maxLength=500;const b=el('button','Record handover');b.type='submit';f.append(b);f.onsubmit=e=>{e.preventDefault();if(confirm('Confirm the goods were actually handed over?'))act(b,()=>api('delivery-progress',{id:r.id,state:'handover_recorded',reference:reference.value.trim(),note:n.value.trim()}));};c.append(f);}
 if(r.proof_at)c.append(el('p','Handover recorded: '+new Date(r.proof_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})),el('p',r.proof_reference+' · '+r.proof_note));
 if(admin&&r.status==='packed'&&r.delivery_state==='handover_recorded'){const b=el('button','Confirm fulfilment');b.type='button';b.onclick=()=>{if(confirm('Confirm delivery evidence and full recorded payment?'))act(b,()=>api('dispatch-status',{id:r.id,status:'fulfilled',note:'Handover reviewed: '+r.proof_reference}));};c.append(b);}
 out.append(c);}if(!rows.length)out.append(el('p','No delivery assignments to display.'));
 }catch(e){if(isCurrent())note.textContent=e.message;}}
 await load();
}
