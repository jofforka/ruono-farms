import { request, money, element } from './commerce-api.js';
import { addHamperToCart } from './store.js';
import { unitPriceKobo } from './variant-price.js';
import { catalogueCategoryLabel } from './catalogue-navigation.js';

const view = id => document.getElementById(id);
const selected = new Map();
const ready = view('ready');
const basket = view('basket');
const packing = view('packaging');
const choices = view('hamper-product');
const status = view('hamper-status');
const addHamper = view('add-hamper');
const addProduct = view('add-component');
const options = (select, rows, placeholder, label = row => row.name) => {
  const prior = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...rows.map(row => new Option(label(row), row.id)));
  if (rows.some(row => row.id === prior)) select.value = prior;
};
const readGift = () => ({ recipient:view('gift-recipient').value, phone:view('gift-phone').value, message:view('gift-message').value });
let catalogue;
try {
  catalogue = await request('catalogue');
} catch (error) {
  ready.textContent = 'Ready-made hamper availability is unavailable right now.';
  view('builder-availability').textContent = 'Contact Ruono Farms about a custom hamper.';
  const contact = element('a', 'Ask about hampers on WhatsApp');
  contact.href = 'https://wa.me/2348137216136?text=Hello%20Ruono%20Farms.%20I%20would%20like%20to%20ask%20about%20hampers.';
  contact.className = 'runo-button runo-button-secondary';
  view('builder-availability').after(contact);
  view('collection').disabled = true;
}
if (catalogue) start(catalogue);

function start({ products, hampers, categories, baskets, packaging }) {
  const variants = new Map(products.flatMap(product => product.variants.map(variant => [variant.id, { ...variant, product:product.name, category:product.category }])));
  const selectedRows = () => [...selected].map(([sku, quantity]) => ({ sku, quantity }));
  const currentBasket = () => baskets.find(item => item.id === basket.value);
  const currentPackaging = () => packaging.find(item => item.id === packing.value);
  const estimate = () => {
    const size = currentBasket();
    const wrap = currentPackaging();
    const lines = selectedRows();
    const used = lines.reduce((sum, row) => sum + row.quantity * (variants.get(row.sku)?.hamperUnits ?? 0), 0);
    const classes = new Set(lines.map(row => variants.get(row.sku).storageClass));
    const progress = view('capacity');
    progress.max = size?.capacity ?? 1;
    progress.value = used;
    view('capacity-label').textContent = size ? `${used} of ${size.capacity} capacity units` : 'Choose a basket to begin.';
    const total = (size?.priceKobo ?? 0) + (wrap?.priceKobo ?? 0) + lines.reduce((sum, row) => sum + row.quantity * unitPriceKobo(variants.get(row.sku), row.quantity), 0);
    view('hamper-total').textContent = size ? money(total) : '—';
    let error = '';
    if (size && used > size.capacity) error = 'This basket is too small for your selections.';
    else if (size && [...classes].some(type => !size.storageClasses.includes(type))) error = 'A selected product cannot be packed in this basket.';
    else if (size && !size.allowMixed && classes.size > 1) error = 'This basket does not support mixing those product types.';
    else if (lines.some(row => row.quantity > variants.get(row.sku).stock)) error = 'A selected quantity exceeds available stock.';
    status.textContent = error;
    addHamper.disabled = !size || !wrap || !lines.length || Boolean(error);
  };
  function renderChoices() {
    const keyword = view('hamper-search').value.toLowerCase().trim();
    const category = view('hamper-category').value;
    const available = [...variants.values()].filter(item => item.hamperUnits && item.stock > 0 && item.priceKobo !== null &&
      (!category || item.category === category) && `${item.product} ${item.name}`.toLowerCase().includes(keyword));
    options(choices, available, available.length ? 'Choose a product' : 'No products available', row => `${row.product} / ${row.name} · ${money(row.priceKobo)}`);
    updateAddProduct();
  }
  function updateAddProduct() {
    addProduct.disabled = !choices.value;
  }
  function renderComponents() {
    view('hamper-empty').hidden = selected.size > 0;
    const parent = view('components');
    parent.replaceChildren();
    for (const [sku, quantity] of selected) {
      const item = variants.get(sku);
      const row = element('div');
      row.className = 'commerce-component';
      const input = element('input');
      Object.assign(input, { type:'number', min:1, max:Math.min(999,item.stock), step:1, value:quantity });
      input.setAttribute('aria-label', `Quantity of ${item.product}`);
      input.addEventListener('change', () => {
        selected.set(sku, Math.max(1, Math.min(Number(input.max), Math.trunc(Number(input.value)) || 1)));
        input.value = selected.get(sku);
        estimate();
      });
      const remove = element('button', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${item.product}`);
      remove.onclick = () => { selected.delete(sku); renderComponents(); };
      row.append(element('span', `${item.product} / ${item.name}`), input, remove);
      parent.append(row);
    }
    estimate();
  }
  async function addLine(line, button, image) {
    button.disabled = true;
    try {
      const quote = await request('quote', { method:'POST', data:{ lines:[line] } });
      addHamperToCart(line, quote.lines[0], image);
      status.textContent = 'Hamper added to your cart.';
      return true;
    } catch (error) {
      status.textContent = error.message;
      return false;
    } finally {
      button.disabled = false;
    }
  }
  function renderReady() {
    ready.replaceChildren();
    const collection = view('collection').value.toLowerCase();
    const list = hampers.filter(item => !collection || item.collection === collection);
    if (!list.length) ready.append(element('p', collection ? 'No hampers in this collection right now.' : 'No ready-made hampers are available right now.'));
    for (const hamper of list) {
      const card = element('article');
      card.className = 'commerce-panel';
      if (hamper.image) {
        const photo = element('img');
        Object.assign(photo, { src:hamper.image, alt:'', loading:'lazy' });
        card.append(photo);
      }
      const button = element('button', 'Add hamper');
      button.className = 'runo-button';
      const result = element('p');
      result.setAttribute('role', 'status');
      button.onclick = async () => {
        const added = await addLine({ kind:'ready', id:hamper.id, quantity:1 }, button, hamper.image);
        result.textContent = added ? 'Added to cart.' : status.textContent;
      };
      card.append(element('h3', hamper.name), element('p', hamper.description ?? ''), element('strong', money(hamper.priceKobo)), element('br'), button, result);
      ready.append(card);
    }
  }
  const canBuild = baskets.some(size => packaging.some(item => item.basketIds.includes(size.id)));
  view('hamper-form').parentElement.hidden = !canBuild;
  view('builder-availability').textContent = canBuild ? '' : 'Custom hamper baskets and packaging are currently unavailable.';
  view('collection').disabled = !hampers.length;
  options(basket, baskets, 'Choose a basket', row => `${row.name} · ${money(row.priceKobo)}`);
  options(view('hamper-category'), categories.filter(category => category.id !== 'runo-specials'), 'All categories', catalogueCategoryLabel);
  basket.onchange = () => {
    options(packing, packaging.filter(item => item.basketIds.includes(basket.value)), 'Choose packaging', row => `${row.name} · ${money(row.priceKobo)}`);
    estimate();
  };
  packing.onchange = estimate;
  view('hamper-category').onchange = renderChoices;
  view('hamper-search').oninput = renderChoices;
  view('collection').onchange = renderReady;
  choices.onchange = updateAddProduct;
  addProduct.onclick = () => {
    const item = variants.get(choices.value);
    if (!item) return;
    selected.set(item.id, Math.min(item.stock, 999, (selected.get(item.id) ?? 0) + 1));
    renderComponents();
  };
  view('hamper-form').onsubmit = async event => {
    event.preventDefault();
    if (addHamper.disabled) return;
    if (await addLine({ kind:'custom', quantity:1, basketId:basket.value, packagingId:packing.value, components:selectedRows(), gift:readGift() }, addHamper)) {
      selected.clear();
      view('gift-recipient').value = view('gift-phone').value = view('gift-message').value = '';
      renderComponents();
      status.textContent = 'Hamper added to your cart.';
    }
  };
  basket.onchange();
  renderChoices();
  renderReady();
}
