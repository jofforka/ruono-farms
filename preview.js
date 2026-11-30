import { getCartSubtotalForCheckout } from './store.js?v=20261002-sources-v1';

const byId = id => document.getElementById(id);
const message = 'This screen is ready for the Runo Farms backend. Nothing was submitted.';
const money = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 0
});
const zones = ['Lugbe', 'Abuja city centre', 'Gwarinpa', 'Kubwa', 'Other Abuja area'];

function showStatus(parent, text) {
  let status = parent.querySelector('[data-preview-status]');
  if (!status) {
    status = document.createElement('p');
    status.dataset.previewStatus = '';
    status.className = 'formNote';
    status.setAttribute('role', 'status');
    parent.append(status);
  }
  status.textContent = text;
}

document.querySelectorAll('form').forEach(form => {
  form.addEventListener('submit', event => {
    event.preventDefault();
    const emptyCart = form.id === 'checkoutForm' && !getCartSubtotalForCheckout();
    showStatus(form, emptyCart ? 'Add a product to your cart before checking out.' : message);
  });
});

const login = byId('customerLoginForm');
const register = byId('customerRegisterForm');
function showAccountForm(registering) {
  login.classList.toggle('hidden', registering);
  register.classList.toggle('hidden', !registering);
  byId('showAccountLogin').setAttribute('aria-pressed', String(!registering));
  byId('showAccountRegister').setAttribute('aria-pressed', String(registering));
}
if (login && register) {
  byId('showAccountLogin').onclick = () => showAccountForm(false);
  byId('showAccountRegister').onclick = () => showAccountForm(true);
  byId('customerPasswordResetBtn').onclick = () => showStatus(login, message);
  showAccountForm(false);
}

const zone = byId('deliveryZone');
if (zone) {
  zones.forEach(name => zone.append(new Option(name, name)));
  const fulfillment = byId('fulfillment');
  if (fulfillment) {
    const address = byId('deliveryAddress');
    const refresh = () => {
      const delivery = fulfillment.value === 'Delivery';
      zone.hidden = address.hidden = !delivery;
      byId('checkoutDeliveryFee').textContent = delivery ? 'To be confirmed' : money.format(0);
      byId('checkoutProductTotal').textContent = money.format(getCartSubtotalForCheckout());
    };
    fulfillment.addEventListener('change', refresh);
    refresh();
  }
}

const bookingTabs = [...document.querySelectorAll('.bookingTab')];
bookingTabs.forEach(tab => {
  tab.onclick = () => {
    bookingTabs.forEach(item => {
      item.classList.toggle('active', item === tab);
      item.setAttribute('aria-pressed', String(item === tab));
    });
    byId('orderMode').classList.toggle('active', tab.dataset.mode === 'order');
    byId('packageMode').classList.toggle('active', tab.dataset.mode === 'package');
  };
});

for (const [id, text] of Object.entries({
  dispatchOrderState: 'Order lookup will be available when the backend is connected.',
  dispatchStatus: 'Dispatch availability will be provided by Runo Farms.',
  paymentBankDetails: 'Payment will be available after the Runo Farms backend is connected.',
  paymentStatusPill: 'Preview',
  trackMessage: 'Dispatch tracking will be available after booking is connected.',
  orderReleaseNote: 'This is a preview. No order was created.',
  orderNumberText: 'No order reference'
})) {
  const item = byId(id);
  if (item) item.textContent = text;
}
