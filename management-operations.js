import {element as el,request,money} from './commerce-api.js';
export async function mountOperations(target,token,isCurrent,mode){
 const note=el('p','Loading…');note.setAttribute('role','status');target.append(note);
 const api=(path,data)=>request('management/'+path,{token,...(data?{method:'POST',data}:{})});
 const output=el('div');target.append(output);let busy=false;
 const execute=async(btn,fn)=>{if(!isCurrent()||busy)return;busy=true;btn.disabled=true;try{await fn();if(isCurrent())await load();}catch(e){if(isCurrent())note.textContent=e.message+' — refresh records before retrying.';}finally{busy=false;btn.disabled=false;}};
 const field=(form,label,tag='input')=>{const l=el('label',label),i=el(tag);l.append(i);form.append(l);return i;};
 async function load(){try{
 const rows=await api(mode==='staff'?'staff':'orders');if(!isCurrent())return;output.replaceChildren();
 if(mode==='staff'){
 note.textContent='Manage operations staff with confirmed existing accounts. Owner and developer administrator roles cannot be changed here.';
 const form=el('form');form.className='commerce-panel';form.append(el('h3','Grant or update staff access'));
 const email=field(form,'Confirmed account email');email.type='email';email.required=true;email.maxLength=254;
 const name=field(form,'Display name');name.required=true;name.maxLength=120;
 const btn=el('button','Grant operations access');btn.type='submit';form.append(btn);form.onsubmit=e=>{e.preventDefault();if(confirm('Grant or reactivate operations staff access for this verified account?'))execute(btn,()=>api('staff-access',{email:email.value.trim(),name:name.value.trim(),active:true}));};output.append(form);
 for(const r of rows){const card=el('article');card.className='commerce-panel';card.append(el('h3',r.display_name),el('p',r.role+' · '+(r.active?'Active':'Inactive')));if(r.role==='operations_staff'){const b=el('button',r.active?'Suspend access':'Restore access');b.type='button';b.onclick=()=>{if(confirm((r.active?'Suspend':'Restore')+' this staff account?'))execute(b,()=>api('staff-active',{id:r.user_id,active:!r.active}));};card.append(b);}output.append(card);}
 }else{
 note.textContent='Manage latest 100 online orders. Fulfilment requires full recorded payment, including cash on delivery recorded before marking fulfilled. Cancellation restores reserved stock; it does not send a refund.';
 const allowed={pending_confirmation:['confirmed','cancelled'],confirmed:['packed','cancelled'],packed:['fulfilled','cancelled']};
 for(const r of rows){const card=el('article');card.className='commerce-panel';card.append(el('h3',r.id),el('p',r.status.replaceAll('_',' ')+' · '+money(r.totalKobo)),el('p',new Date(r.createdAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})));if(allowed[r.status]){const form=el('form'),next=field(form,'Next status','select');for(const s of allowed[r.status])next.append(new Option(s.replaceAll('_',' '),s));const reason=field(form,'Evidence / handover note','textarea');reason.required=true;reason.minLength=3;reason.maxLength=500;const btn=el('button','Record status');btn.type='submit';form.append(btn);form.onsubmit=e=>{e.preventDefault();if(confirm('Confirm this order status change?'))execute(btn,()=>api('dispatch-status',{id:r.id,status:next.value,note:reason.value.trim()}));};card.append(form);}output.append(card);}
 if(!rows.length)output.append(el('p','No online orders yet.'));
 }
 }catch(e){if(isCurrent())note.textContent=e.message;}}
 await load();
}
