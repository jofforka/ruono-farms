const form=document.getElementById('corporate-brief');
form.addEventListener('submit',event=>{
  event.preventDefault();
  if(!form.reportValidity()) return;
  const data=new FormData(form);
  const message=['Hello Ruono Farms, I would like a corporate hamper quotation.',
    'Organisation/event: '+data.get('organisation'),
    'Quantity: '+data.get('quantity'),
    'Budget per hamper: '+(data.get('budget') ? 'NGN '+data.get('budget') : 'To discuss'),
    'Preferred delivery: '+(data.get('date') || 'To discuss'),
    'Requirements: '+(data.get('requirements') || 'To discuss')].join('\n');
  location.href='https://wa.me/2348137216136?text='+encodeURIComponent(message);
});
