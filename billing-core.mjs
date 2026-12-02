export function decimal(value, places, max) {
 const s=String(value).trim();
 if(!new RegExp('^\\d+(?:\\.\\d{1,'+places+'})?$').test(s))throw Error('Enter a valid number with up to '+places+' decimal places.');
 const [whole,fraction='']=s.split('.');
 const v=BigInt(whole)*10n**BigInt(places)+BigInt(fraction.padEnd(places,'0'));
 if(v>BigInt(max))throw Error('Value exceeds the permitted limit.');
 return Number(v);
}
export function phoneNumber(value){
 const s=String(value).trim().replace(/[\s()+-]/g,'');
 const p=/^0\d{10}$/.test(s)?'234'+s.slice(1):s;
 if(!/^[1-9]\d{7,14}$/.test(p))throw Error('Enter a valid WhatsApp number, including country code for non-Nigerian numbers.');
 return p;
}
export function calculate(items,delivery,discount){
 if(!items.length||items.length>50)throw Error('Enter 1–50 items.');
 let subtotal=0n;
 for(const x of items){
  if(!x.name.trim()||x.name.length>180||/[\x00-\x1f\x7f]/.test(x.name))throw Error('Enter a valid item description.');
  const q=decimal(x.quantity,3,10000000);
  if(!q||!Number.isSafeInteger(x.unitKobo)||x.unitKobo<0||x.unitKobo>100000000000)throw Error('Invalid quantity or price.');
  subtotal+=(BigInt(q)*BigInt(x.unitKobo)+500n)/1000n;
 }
 if(![delivery,discount].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000000))throw Error('Invalid delivery or discount.');
 const total=subtotal+BigInt(delivery)-BigInt(discount);
 if(BigInt(discount)>subtotal||total<1n||total>100000000000n)throw Error('Check the discount and invoice total.');
 return {subtotal:Number(subtotal),total:Number(total)};
}
export const money=k=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(k/100);
export const lineTotal=x=>Number((BigInt(decimal(x.quantity,3,10000000))*BigInt(x.unitKobo)+500n)/1000n);
export function message(b){
 const paid=!!b.paid_at, bank=b.bank_snapshot;
 const t=calculate(b.items,b.delivery_kobo,b.discount_kobo);
 if(t.total!==b.total_kobo)throw Error('Invoice total mismatch.');
 return ['*RUONO FARMS*',paid?'PAYMENT RECEIPT':'CUSTOMER INVOICE','Reference: RF-'+b.id,'Customer: '+b.customer_name,'',...b.items.map((x,i)=>(i+1)+'. '+x.name+' × '+x.quantity+' @ '+money(x.unitKobo)+' = '+money(lineTotal(x))),'','Subtotal: '+money(t.subtotal),'Delivery: '+money(b.delivery_kobo),'Discount: '+money(b.discount_kobo),paid?'*Amount received: '+money(t.total)+'*':'*Total payable: '+money(t.total)+'*',...(paid?['Payment confirmed. Thank you.']:['','*Bank transfer details*','Bank: '+bank.bank_name,'Account number: '+bank.account_number,'Account name: '+bank.account_name,'Kindly send proof of payment after transfer.']),'','Thank you for choosing Ruono Farms.'].join('\n');
}
