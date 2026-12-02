const form=document.getElementById('corporate-brief');
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!form.reportValidity()) return;
  const data=new FormData(form);
  const message=['Hello Ruono Farms, I would like a corporate hamper quotation.',
    'Organisation/event: '+data.get('organisation'),
    'Quantity: '+data.get('quantity'),
    'Budget per hamper: '+(data.get('budget') ? 'NGN '+data.get('budget') : 'To discuss'),
    'Preferred delivery: '+(data.get('date') || 'To discuss'),
    'Requirements: '+(data.get('requirements') || 'To discuss')].join('\n');
  let number='2348137216136';try{const res=await fetch('https://vfdhiovzzuaaqnsaithj.supabase.co/rest/v1/ruono_site_content?id=eq.1&select=whatsapp_number',{headers:{apikey:'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W'},signal:AbortSignal.timeout(3000)});if(res.ok){const [c]=await res.json();if(/^[1-9][0-9]{7,14}$/.test(c?.whatsapp_number))number=c.whatsapp_number;}}catch{}location.href='https://wa.me/'+number+'?text='+encodeURIComponent(message);
});
