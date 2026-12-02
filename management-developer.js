import {element as el,request} from './commerce-api.js';
export async function mountDeveloper(target,token,isCurrent,mode){
 const note=el('p','Loading verified records…');note.setAttribute('role','status');target.append(note);
 const out=el('div');target.append(out);
 if(mode==='status'){
  try{const d=await request('management/system-status',{token});if(!isCurrent())return;note.textContent='Read-only live backend diagnostics. Secret values are never displayed.';
   const g=el('div');g.className='inventory-summary';for(const [label,value] of [['Catalogue revision',d.catalogueRevision],['Product records',d.products],['Variant records',d.variants],['Online checkout',d.checkoutEnabled?'Enabled':'Gated'],['Legacy admin configured',d.legacyAdminConfigured?'Yes':'No'],['Verified role',d.role]]){const c=el('article');c.append(el('strong',String(value)),el('span',label));g.append(c);}out.append(g,el('p','Checkout activation and secret rotation remain deployment-level controls; this screen does not change them.'));
  }catch(e){if(isCurrent())note.textContent=e.message;}return;
 }
 const search=el('input');search.type='search';search.placeholder='Filter loaded audit records';search.setAttribute('aria-label','Filter audit records');target.insertBefore(search,out);
 const more=el('button','Load older records');more.type='button';more.hidden=true;target.append(more);
 let rows=[],cursor=null,busy=false;
 function draw(){out.replaceChildren();const q=search.value.trim().toLowerCase();const filtered=rows.filter(r=>[r.action,r.entity_type,r.entity_id,r.actor_name].join(' ').toLowerCase().includes(q));
  const wrap=el('div');wrap.className='management-table';const table=el('table');const head=table.createTHead().insertRow();for(const label of ['Time (Nigeria)','Actor','Action','Entity','Reference']){const th=el('th',label);th.scope='col';head.append(th);}
  const body=table.createTBody();for(const r of filtered){const tr=body.insertRow();for(const value of [new Date(r.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'}),r.actor_name,r.action,r.entity_type,r.entity_id])tr.insertCell().textContent=value??'—';}wrap.append(table);out.append(wrap);if(!filtered.length)out.append(el('p','No matching audit entries.'));note.textContent=rows.length+' records loaded. Historical audit entries are read-only; sensitive detail payloads are not shown.';}
 async function load(){if(busy||!isCurrent())return;busy=true;more.disabled=true;try{const page=await request('management/audit'+(cursor?'?before='+encodeURIComponent(cursor):''),{token});if(!isCurrent())return;rows.push(...page);if(page.length)cursor=page.at(-1).id;more.hidden=page.length<50;draw();}catch(e){if(isCurrent())note.textContent=e.message;}finally{busy=false;more.disabled=false;}}
 search.oninput=draw;more.onclick=load;await load();
}
