const base = 'https://vfdhiovzzuaaqnsaithj.supabase.co';
const key = 'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W';
const form = document.getElementById('management-login');
const status = document.getElementById('management-status');
const panel = document.getElementById('management-profile');
const logout = document.getElementById('management-logout');
const modules = {
 super_admin:['Storefront configuration','Backend configuration','Staff permissions','Security and audit','Sales','Inventory','Finance','Dispatch'],
 owner:['Business reports','Staff management','Approvals','Sales','Inventory','Finance','Dispatch'],
 operations_staff:['Sales','Inventory','Finance','Dispatch']
};
function renderWorkspace(role) {
 const grid=document.getElementById('management-modules');
 grid.replaceChildren();
 for(const name of modules[role]) {
   const card=document.createElement('article');
   const heading=document.createElement('h3');
   heading.textContent=name;
   const note=document.createElement('p');
   note.textContent='Integration pending';
   card.append(heading,note);
   grid.append(card);
 }
}
let session;
let timer;
async function signOut() {
  const token = session?.access_token;
  session = undefined;
  clearTimeout(timer);
  panel.hidden = true;
  document.getElementById('management-modules').replaceChildren();
  document.getElementById('management-role').textContent = '';
  form.hidden = false;
  form.reset();
  status.textContent = 'Signed out locally.';
  if (token) {
    try { await fetch(base+'/auth/v1/logout',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token}}); } catch {}
  }
}
logout.addEventListener('click',signOut);
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button');
  if(button.disabled)return;
  button.disabled=true;
  status.textContent='Verifying account…';
  try {
    const response=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email:form.elements.email.value.trim(),password:form.elements.password.value})});
    if(!response.ok)throw Error('Unable to sign in. Check your credentials or try again later.');
    session=await response.json();
    if(!session.access_token)throw Error('Authentication unavailable.');
    const identity=await fetch(base+'/functions/v1/ruono-commerce/management/me',{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'});
    if(!identity.ok)throw Error('Management access could not be verified.');
    const member=await identity.json();
    const roles={super_admin:'Developer Super Admin',owner:'Business Owner',operations_staff:'Operations Staff'};
    if(!Object.hasOwn(roles,member.role))throw Error('Management access denied.');
    document.getElementById('management-role').textContent=roles[member.role];
    renderWorkspace(member.role);
    form.reset();
    form.hidden=true;
    panel.hidden=false;
    status.textContent='Identity verified. Operational controls are not yet enabled.';
    timer=setTimeout(signOut,Math.max(0,Math.min(900,Number(session.expires_in)||0))*1000);
  }catch(error){
    await signOut();
    status.textContent=error.message;
  }finally{form.elements.password.value='';button.disabled=false;}
});
