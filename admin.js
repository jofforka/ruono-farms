import { element, money, request } from './commerce-api.js';

const byId = id => document.getElementById(id);
const status = byId('admin-status');
const dashboard = byId('dashboard');
let token;
let config;
let fieldNumber = 0;
const fields = {
  festiveOffers: [['id','Unique offer ID'],['name','Package name'],['collection','Collection name or ID'],['priceKobo','Price in kobo','number'],['image','HTTPS image URL or local file'],['contents','Contents (one item per line)','lines'],['freeAbujaDelivery','Free Abuja delivery','checkbox'],['bonus','Complimentary gift','checkbox'],['active','Published','checkbox']],
  categories: [['id','ID'], ['name','Category name']],
  products: [['id','ID'], ['name','Product name'], ['category','Category ID'], ['description','Description','textarea'], ['image','HTTPS image URL or local file'], ['active','Published','checkbox'], ['featured','Show in popular picks','checkbox'], ['variants','Variants','rows']],
  variants: [['id','Unique variant / SKU ID'], ['name','Variant name'], ['packSize','Pack quantity and unit'], ['priceKobo','Exact price in kobo (blank for enquiries)','nullable'], ['priceNote','Enquiry note'], ['tierStart','Bulk minimum quantity','nullable'], ['tierPriceKobo','Bulk unit price in kobo','nullable'], ['tierLabel','Bulk offer label'], ['stock','Confirmed units in stock (blank if unknown)','nullable'], ['hamperUnits','Physical packing units (blank if excluded)','nullable'], ['packingWeightGrams','Verified packed weight (grams; blank if unknown)','nullable'], ['storageClass','Storage class ID'], ['active','Available to sell','checkbox']],
  baskets: [['id','ID'], ['name','Basket size'], ['priceKobo','Basket price in kobo','number'], ['capacity','Physical packing capacity units','number'], ['maxWeightGrams','Maximum product weight (grams; e.g. 5000 for 5 kg)','nullable'], ['storageClasses','Allowed storage classes (comma-separated IDs)','list'], ['allowMixed','Allow multiple storage classes','checkbox'], ['active','Available','checkbox']],
  packaging: [['id','ID'], ['name','Packaging name'], ['priceKobo','Charge in kobo','number'], ['basketIds','Compatible baskets','basket-list'], ['active','Available','checkbox']],
  hampers: [['id','ID'], ['name','Hamper name'], ['collection','Collection','collection'], ['description','Description','textarea'], ['image','HTTPS image URL or local file'], ['priceKobo','Exact price in kobo','number'], ['active','Available','checkbox'], ['components','Components','rows']],
  components: [['sku','Catalogue product and pack size','sku'], ['quantity','Quantity per hamper','number']],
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
  if (kind === 'sku') {
    input = element('select');
    input.append(new Option('Choose a product and pack size', ''));
    for (const product of [...config.products].sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')))) {
      const group = element('optgroup');
      group.label = product.name || 'New product';
      for (const variant of product.variants ?? []) {
        if (!variant.id) continue;
        const name = [variant.name, variant.packSize].filter(Boolean).join(' · ');
        const state = product.active !== true || variant.active !== true ? 'unpublished'
          : variant.priceKobo == null ? 'price on request'
          : variant.stock == null ? 'stock unknown'
          : `${variant.stock} in stock`;
        group.append(new Option(`${name || variant.id} (${state})`, variant.id));
      }
      if (group.children.length) input.append(group);
    }
    if (row[key] && ![...input.options].some(option => option.value === row[key])) {
      input.append(new Option(`Missing SKU (${row[key]})`, row[key]));
    }
  } else if (kind === 'collection') {
    input = element('select');
    input.append(new Option('Choose a collection',''), ...['family','festive','corporate','premium','seasonal'].map(name => new Option(name, name)));
  } else if (kind === 'textarea' || kind === 'lines') input = element('textarea');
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
  input.value = kind === 'lines' ? (row[key] ?? []).join('\n') : kind === 'list' ? (row[key] ?? []).join(', ') : row[key] ?? '';
  input.oninput = () => {
    if (kind === 'number' || kind === 'nullable') row[key] = input.value === '' ? null : Number(input.value);
    else if (kind === 'lines') row[key] = input.value.split('\n').map(v=>v.trim()).filter(Boolean);
    else if (kind === 'list') row[key] = input.value.split(',').map(value => value.trim()).filter(Boolean);
    else row[key] = input.value;
  };
  return input;
}
function basketChoices(row) {
  const group = element('fieldset');
  group.className = 'admin-basket-choices';
  group.append(element('legend', 'Compatible baskets'));
  if (!config.baskets.some(size => size.id)) group.append(element('p', 'Create a basket size before assigning packaging.'));
  for (const size of config.baskets.filter(item => item.id)) {
    const label = element('label', size.name || size.id);
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.checked = (row.basketIds ?? []).includes(size.id);
    checkbox.onchange = () => {
      const current = new Set(row.basketIds ?? []);
      if (checkbox.checked) current.add(size.id);
      else current.delete(size.id);
      row.basketIds = [...current];
    };
    label.prepend(checkbox);
    group.append(label);
  }
  return group;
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
        } else if (kind === 'basket-list') {
          item.append(basketChoices(row));
        } else {
          const field = inputFor(row, key, kind);
          field.id = `admin-field-${++fieldNumber}`;
          const container = element('label');
          const caption = element('span', label);
          container.htmlFor = field.id;
          container.append(caption);
          if (field.matches('select')) {
            const control = element('div');
            control.append(container, field);
            item.append(control);
          } else {
            container.append(field);
            item.append(container);
          }
        }
      }
      if (group === 'hampers') {
        const parts = row.components ?? [];
        const count = parts.reduce((sum,part)=>sum+(Number(part.quantity)||0),0);
        item.append(element('p', count + ' total product packs · ' + (row.active ? 'Published' : 'Draft')));
        item.append(addButton('Duplicate as draft', () => {
          const copy = structuredClone(row);
          copy.id = '';
          copy.name = (row.name || 'Hamper') + ' — copy';
          copy.active = false;
          rows.splice(index+1,0,copy);
          draw();
        }));
      }
      if (row.id !== 'runo-specials') item.append(addButton('Remove entry', () => { if(confirm('Remove this entry from the draft? Changes take effect only after saving.')){rows.splice(index,1); draw();} }));
      list.append(item);
    });
  }
  draw();
  const entryNames = { hampers:'ready-made hamper', components:'product', baskets:'basket size', packaging:'packaging option' };
  host.append(addButton(`Add ${entryNames[group] ?? 'entry'}`, () => { rows.push({}); draw(); }));
}
function renderCatalogue() {
  const editor = byId('catalogue-editor');
  editor.replaceChildren();
  fieldNumber = 0;
  const guidance = {
    hampers:'Choose the products and pack sizes that go into each hamper. Add a photo, price and collection, then mark it available to publish. Stock is checked from its contents.',
    baskets:'Set a price, capacity and allowed storage classes. For products you want customers to add, set confirmed stock, capacity units and a matching storage class under Products.',
    packaging:'Set the charge and choose which basket sizes support this packaging.'
  };
  const offers = element('section'); offers.className='commerce-panel'; offers.append(element('h2','Seasonal enquiry packages'));
  if (config.festiveOffers === undefined) offers.append(addButton('Import initial 13 festive packages', async()=>{try{const response=await fetch('festive-hampers-2026.json');if(!response.ok)throw Error('Import unavailable');const rows=await response.json();config.festiveOffers=rows.map(o=>({...o,active:true}));renderCatalogue();status.textContent='Review imported packages and save catalogue.';}catch(e){status.textContent=e.message;}}));
  else renderRows('festiveOffers',config.festiveOffers,offers);
  editor.append(offers);
  for (const key of ['hampers', 'baskets', 'packaging', 'products', 'categories', 'delivery']) {
    const label = labels[key];
    const section = element('section');
    section.className = 'commerce-panel';
    section.id = `admin-edit-${key}`;
    section.append(element('h2', label));
    if (guidance[key]) section.append(element('p', guidance[key]));
    renderRows(key, config[key], section);
    editor.append(section);
  }
}

byId('admin-login').onsubmit = async event => {
  event.preventDefault();
  const password = byId('admin-token');
  try {
    const response=await fetch('https://vfdhiovzzuaaqnsaithj.supabase.co/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W','Content-Type':'application/json'},body:JSON.stringify({email:byId('admin-email').value.trim(),password:password.value})});
    if(!response.ok)throw Error('Sign in failed.');
    const session=await response.json();
    token=session.access_token;
    if(!token)throw Error('Authentication unavailable.');
    setTimeout(()=>location.reload(),Math.min(900,Number(session.expires_in)||0)*1000);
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
byId('admin-logout').onclick = async () => {const prior=token;token=undefined;dashboard.hidden=true;try{await fetch('https://vfdhiovzzuaaqnsaithj.supabase.co/auth/v1/logout',{method:'POST',headers:{apikey:'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W',Authorization:'Bearer '+prior}});}finally{location.reload();}};
byId('catalogue-import').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 4000000) throw new Error('Import file is too large.');
    const data = JSON.parse(await file.text());
    if (!Object.keys(labels).every(key => Array.isArray(data[key]))) throw new Error('The import must include all six catalogue lists.');
    if (!data.categories.some(row => row?.id === 'runo-specials')) data.categories.push({ id:'runo-specials', name:'Runo Specials' });
    const prior = config;
    config = { ...data, ...(data.festiveOffers===undefined && prior.festiveOffers!==undefined?{festiveOffers:prior.festiveOffers}:{}), revision:prior.revision };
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
