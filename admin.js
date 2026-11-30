import { element, money, request } from './commerce-api.js';

const byId = id => document.getElementById(id);
const status = byId('admin-status');
const dashboard = byId('dashboard');
let token;
let config;
const fields = {
  categories: [['id','ID'], ['name','Category name']],
  products: [['id','ID'], ['name','Product name'], ['category','Category ID'], ['description','Description','textarea'], ['image','HTTPS image URL or local file'], ['active','Published','checkbox'], ['featured','Show in popular picks','checkbox'], ['variants','Variants','rows']],
  variants: [['id','Unique variant / SKU ID'], ['name','Variant name'], ['packSize','Pack quantity and unit'], ['priceKobo','Exact price in kobo (blank for enquiries)','nullable'], ['priceNote','Enquiry note'], ['tierStart','Bulk minimum quantity','nullable'], ['tierPriceKobo','Bulk unit price in kobo','nullable'], ['tierLabel','Bulk offer label'], ['stock','Confirmed units in stock (blank if unknown)','nullable'], ['hamperUnits','Capacity units in hamper (blank if excluded)','nullable'], ['storageClass','Storage class ID'], ['active','Available to sell','checkbox']],
  baskets: [['id','ID'], ['name','Basket size'], ['priceKobo','Basket price in kobo','number'], ['capacity','Capacity units','number'], ['storageClasses','Allowed storage classes (comma-separated IDs)','list'], ['allowMixed','Allow multiple storage classes','checkbox'], ['active','Available','checkbox']],
  packaging: [['id','ID'], ['name','Packaging name'], ['priceKobo','Charge in kobo','number'], ['basketIds','Compatible basket IDs (comma-separated)','list'], ['active','Available','checkbox']],
  hampers: [['id','ID'], ['name','Hamper name'], ['collection','Collection','collection'], ['description','Description','textarea'], ['image','HTTPS image URL or local file'], ['priceKobo','Exact price in kobo','number'], ['active','Available','checkbox'], ['components','Components','rows']],
  components: [['sku','Variant / SKU ID'], ['quantity','Quantity per hamper','number']],
  delivery: [['id','ID'], ['name','Delivery zone'], ['priceKobo','Charge in kobo','number'], ['active','Available','checkbox']]
};
const labels = { categories:'Categories', products:'Products', baskets:'Basket sizes', packaging:'Packaging', hampers:'Ready-made hampers', delivery:'Delivery zones' };

function addButton(text, action) {
  const button = element('button', text);
  button.type = 'button';
  button.className = 'runo-button runo-button-secondary';
  button.onclick = action;
  return button;
}
function inputFor(row, key, kind) {
  let input;
  if (kind === 'collection') {
    input = element('select');
    input.append(new Option('Choose a collection',''), ...['family','festive','corporate','premium','seasonal'].map(name => new Option(name, name)));
  } else if (kind === 'textarea') input = element('textarea');
  else input = element('input');
  if (kind === 'checkbox') {
    input.type = 'checkbox';
    input.checked = row[key] === true;
    input.onchange = () => { row[key] = input.checked; };
    return input;
  }
  if (kind === 'number' || kind === 'nullable') {
    input.type = 'number';
    input.min = 0;
    input.step = 1;
  }
  input.value = kind === 'list' ? (row[key] ?? []).join(', ') : row[key] ?? '';
  input.oninput = () => {
    if (kind === 'number' || kind === 'nullable') row[key] = input.value === '' ? null : Number(input.value);
    else if (kind === 'list') row[key] = input.value.split(',').map(value => value.trim()).filter(Boolean);
    else row[key] = input.value;
  };
  return input;
}
function renderRows(group, rows, host) {
  const list = element('div');
  host.append(list);
  function draw() {
    list.replaceChildren();
    rows.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Each entry must be a JSON object.');
      const item = element('details');
      item.className = 'commerce-panel commerce-order';
      const summary = element('summary', row.name || row.sku || `Entry ${index + 1}`);
      item.open = !row.id && !row.sku;
      item.append(summary);
      for (const [key, label, kind] of fields[group]) {
        if (kind === 'rows') {
          const subgroup = element('div');
          subgroup.append(element('h3', label));
          row[key] ??= [];
          if (!Array.isArray(row[key])) throw new Error(`${label} must be a list.`);
          renderRows(key, row[key], subgroup);
          item.append(subgroup);
        } else {
          const container = element('label', label);
          container.append(inputFor(row, key, kind));
          item.append(container);
        }
      }
      if (row.id !== 'runo-specials') item.append(addButton('Remove entry', () => { rows.splice(index,1); draw(); }));
      list.append(item);
    });
  }
  draw();
  host.append(addButton('Add entry', () => { rows.push({}); draw(); }));
}
function renderCatalogue() {
  const editor = byId('catalogue-editor');
  editor.replaceChildren();
  for (const [key, label] of Object.entries(labels)) {
    const section = element('section');
    section.className = 'commerce-panel';
    section.append(element('h2', label));
    renderRows(key, config[key], section);
    editor.append(section);
  }
}

byId('admin-login').onsubmit = async event => {
  event.preventDefault();
  const password = byId('admin-token');
  token = password.value;
  try {
    config = await request('admin/catalogue', { token });
    renderCatalogue();
    dashboard.hidden = false;
    event.target.hidden = true;
    status.textContent = 'Dashboard opened.';
  } catch (error) {
    status.textContent = error.message;
    token = undefined;
  } finally { password.value = ''; }
};
byId('admin-logout').onclick = () => location.reload();
byId('catalogue-import').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 4000000) throw new Error('Import file is too large.');
    const data = JSON.parse(await file.text());
    if (!Object.keys(labels).every(key => Array.isArray(data[key]))) throw new Error('The import must include all six catalogue lists.');
    if (!data.categories.some(row => row?.id === 'runo-specials')) data.categories.push({ id:'runo-specials', name:'Runo Specials' });
    const prior = config;
    config = { ...data, revision:prior.revision };
    try { renderCatalogue(); } catch (error) { config = prior; renderCatalogue(); throw error; }
    status.textContent = 'Import loaded for review. Select Save catalogue to publish it.';
  } catch (error) { status.textContent = error.message; }
  event.target.value = '';
};
byId('catalogue-form').onsubmit = async event => {
  event.preventDefault();
  const submit = event.target.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    config = await request('admin/catalogue', { method:'PUT', token, data:config });
    status.textContent = 'Catalogue saved.';
    renderCatalogue();
  } catch (error) { status.textContent = error.message; }
  finally { submit.disabled = false; }
};

function renderPackingList(order) {
  const item = element('article');
  item.className = 'commerce-panel commerce-order';
  item.append(
    element('h3', `Order ${order.id}`),
    element('p', `${order.status.replaceAll('_',' ')} · ${money(order.totalKobo)} · ${order.fulfillment}`),
    element('p', [order.customer.name, order.customer.phone, order.deliveryZone, order.customer.address, order.customer.note].filter(Boolean).join(' · '))
  );
  const packing = element('ul');
  for (const line of order.lines) {
    const row = element('li', `${line.quantity} × ${line.name}`);
    if (line.basket) row.append(element('p', `${line.basket} · ${line.packaging}`));
    if (line.gift?.recipient || line.gift?.phone || line.gift?.message) row.append(element('p', [line.gift.recipient, line.gift.phone, line.gift.message].filter(Boolean).join(' · ')));
    const parts = element('ul');
    line.components.forEach(part => parts.append(element('li', `${line.quantity * part.quantity} × ${part.product} / ${part.variant}${part.packSize ? " / " + part.packSize : ""} (${part.sku})`)));
    row.append(parts);
    packing.append(row);
  }
  item.append(packing);
  const next = { pending_confirmation:['confirmed','cancelled'], confirmed:['packed','cancelled'], packed:['fulfilled','cancelled'] };
  for (const action of next[order.status] ?? []) {
    item.append(addButton({ confirmed:'Confirm', packed:'Mark packed', fulfilled:'Mark fulfilled', cancelled:'Cancel and return stock' }[action], async () => {
      try {
        await request(`admin/orders/${order.id}`, { method:'PATCH', token, data:{ status:action } });
        config = await request('admin/catalogue', { token });
        renderCatalogue();
        await loadOrders();
      } catch (error) { status.textContent = error.message; }
    }));
  }
  return item;
}
async function loadOrders() {
  const orders = await request('admin/orders', { token });
  byId('order-list').replaceChildren(...(orders.length ? orders.map(renderPackingList) : [element('p','No orders yet.')]));
}
byId('show-orders').onclick = async () => {
  try {
    await loadOrders();
    byId('admin-catalogue').hidden = true;
    byId('admin-orders').hidden = false;
  } catch (error) { status.textContent = error.message; }
};
byId('show-catalogue').onclick = () => {
  byId('admin-catalogue').hidden = false;
  byId('admin-orders').hidden = true;
};
