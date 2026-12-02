import {element} from './commerce-api.js';
const base='https://vfdhiovzzuaaqnsaithj.supabase.co/rest/v1/ruono_site_content';
const key='sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W';
export async function mountSiteContent(target,token,isCurrent){
const status=element('p','Loading homepage content…');status.setAttribute('role','status');target.append(status);
const headers={apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'};
try{const res=await fetch(base+'?id=eq.1',{headers,cache:'no-store'});if(!res.ok)throw Error('Content unavailable.');const [data]=await res.json();if(!isCurrent())return;
const form=element('form');const fields=[['hero_title','Homepage headline',160],['hero_description','Homepage introduction',500],['hero_image','Hero image URL (from media library) or existing asset path',1000],['hero_alt','Image description for accessibility',200],['story_title','Brand story heading',160],['story_body','Brand story',1000],['announcement','Announcement (blank to hide)',300]];
const inputs={};for(const [k,label,max] of fields){const l=element('label',label);const input=element(max>200&&k!=='hero_image'?'textarea':'input');input.maxLength=max;input.required=k!=='announcement';input.value=data[k];inputs[k]=input;l.append(input);form.append(l);}
const save=element('button','Publish homepage');save.type='submit';form.append(save);target.append(form);status.textContent='Changes appear on the homepage after publishing.';
form.onsubmit=async e=>{e.preventDefault();if(!isCurrent()||!confirm('Publish homepage changes?'))return;save.disabled=true;try{const body=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value.trim()]));body.revision=data.revision+1;const response=await fetch(base+'?id=eq.1&revision=eq.'+data.revision,{method:'PATCH',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify(body)});if(!response.ok)throw Error('Unable to publish. Check image path and field values.');const rows=await response.json();if(rows.length!==1)throw Error('Content changed elsewhere or access denied. Reopen this module.');data.revision=rows[0].revision;status.textContent='Homepage published.';}catch(e){status.textContent=e.message;}finally{save.disabled=false;}};
}catch(e){status.textContent=e.message;}}
