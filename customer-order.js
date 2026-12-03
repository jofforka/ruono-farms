import {getCustomerProfile,getSession} from './customer-session.js';
import { money, request, element } from './commerce-api.js';
import { clearCartAfterOrder, orderLines } from './store.js?v=20261002-sources-v1';

const byId = id => document.getElementById(id);
const checkout = byId('checkoutForm');
const tracking = byId('trackOrderForm');
const statusText = value => value.replaceAll('_', ' ');

if (tracking) {
  const status = byId('trackOrderEmpty');
  byId('trackOrderId').value = sessionStorage.getItem('runo-last-order') ?? '';
  tracking.onsubmit = async event => {
    event.preventDefault();
    try {
      const order = await request('track', { method:'POST', data:{ id:byId('trackOrderId').value.trim() } });
      status.textContent = `Order status: ${statusText(order.status)}. Total: ${money(order.totalKobo)}.`;
    } catch (error) { status.textContent = error.message; }
  };
}
if (checkout) {
  const status = byId('order-status');
  const zone = byId('deliveryZone');
  const fulfillment = byId('fulfillment');
  const address = byId('deliveryAddress');
  const submit = checkout.querySelector('button[type=submit]');
  let reviewed;
  let pending;
  let pendingToken;
  let booked = false;
  let enabled = false;
  let busy = false;
  const fields = [...checkout.querySelectorAll('input,select,textarea')];
  const syncSubmit = () => { submit.disabled = !enabled || busy || booked || (!pending && !orderLines().length); fields.forEach(field=>{field.disabled=busy || !!pending || booked;}); };
  const resetReview = () => {
    reviewed = undefined;
    byId('checkoutDiscount').textContent='Not applied';
    byId('checkoutTotal').textContent='Calculated at review';
    if (!pending && !booked) submit.textContent = 'Review order';
    syncSubmit();
  };
  const updateDelivery = () => {
    const delivering = fulfillment.value === 'Delivery';
    zone.hidden = address.hidden = !delivering;
    zone.required = address.required = delivering;
    byId('checkoutDeliveryFee').textContent = delivering ? 'Calculated at review' : money(0);
    resetReview();
  };
  getCustomerProfile().then(p=>{if(!p||busy||pending||booked)return;for(const [id,value] of [['customerName',p.full_name],['customerPhone',p.phone],['deliveryAddress',p.delivery_address]]){const field=byId(id);if(field&&!field.value&&value)field.value=value;}}).catch(()=>{});
  fulfillment.value = 'Pickup';
  updateDelivery();
  fulfillment.addEventListener('change', updateDelivery);
  zone.addEventListener('change', resetReview);
  byId('promotionCode').addEventListener('input',resetReview);
  document.addEventListener('runo:cart', resetReview);
  submit.disabled = true;
  request('catalogue').then(data => {
    zone.append(...data.delivery.map(item => new Option(item.name, item.id)));
    enabled = data.checkoutEnabled === true;
    syncSubmit();
    if (!enabled) {status.textContent = 'Online ordering is currently closed. You can still enquire about products or request a market quotation.';byId('checkout-enquiry').hidden=false;}
  }).catch(error => { status.textContent = error.message; });

  checkout.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || booked) return;
    busy = true;
    syncSubmit();
    const code=byId('promotionCode').value.trim().toUpperCase();
    const input = { lines: orderLines(), fulfillment:fulfillment.value, zone:zone.value, ...(code?{promotionCode:code}:{}) };
    try {
      if (!reviewed && !pending) {
        const quote = await request('quote', { method:'POST', data:input,token:code?getSession()?.access_token:undefined });
        reviewed = { input, quote };
        byId('checkoutProductTotal').textContent = money(quote.subtotalKobo);
        byId('checkoutDeliveryFee').textContent = money(quote.deliveryKobo);
        byId('checkoutTotal').textContent = money(quote.totalKobo);
        byId('checkoutDiscount').textContent = quote.discountKobo? '−'+money(quote.discountKobo):money(0);
        byId('checkoutPreview').replaceChildren(...quote.lines.map(line => element('p', `${line.quantity} × ${line.name}: ${money(line.unitPriceKobo * line.quantity)}`)));
        status.textContent = 'Check your total and place your order when ready.';
        submit.textContent = 'Place order';
        return;
      }
      if (!pending) {
        if (JSON.stringify(reviewed.input) !== JSON.stringify(input)) {
          resetReview();
          status.textContent = 'Your cart changed. Review the updated total.';
          return;
        }
        pendingToken=getSession()?.access_token;
        pending = {
          ...reviewed.input, requestId:crypto.randomUUID(), expectedKobo:reviewed.quote.totalKobo,
          customer:{ name:byId('customerName').value, phone:byId('customerPhone').value, address:address.value, note:byId('orderNote').value }
        };
      }
      const order = await request('orders', { method:'POST', data:pending,token:pendingToken });
      booked = true;
      clearCartAfterOrder();
      sessionStorage.setItem('runo-last-order', order.id);
      status.textContent = `Order received. Reference: ${order.id}. Ruono Farms will confirm your order.`;
      byId('order-track-link').hidden = false;
      submit.textContent = 'Order received';
    } catch (error) {
      status.textContent = error.message;
      if (pending && error.status && error.status < 500 && error.status !== 429) {
        pending = undefined;
        pendingToken=undefined;
        resetReview();
      } else if (pending) submit.textContent = 'Retry the same order';
    } finally {
      busy = false;
      syncSubmit();
    }
  };
}
