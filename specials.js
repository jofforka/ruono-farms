import { request, money, element } from './commerce-api.js';
import { addHamperToCart } from './store.js';
import { unitPriceKobo } from './variant-price.js';
import { catalogueCategoryLabel } from './catalogue-navigation.js';

const view = id => document.getElementById(id);
const ready = view('ready');
const collection = view('collection');
const availability = view('builder-availability');
const basket = view('basket');
const packaging = view('packaging');
const status = view('hamper-status');
const addHamper = view('add-hamper');

function setOptions(select, rows, placeholder, label = row => row.name) {
  const prior = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...rows.map(row => new Option(label(row), row.id)));
  if (rows.some(row => row.id === prior)) select.value = prior;
}

function button(label, primary = false) {
  const control = element('button', label);
  control.type = 'button';
  control.className = primary ? 'runo-button' : 'runo-button runo-button-secondary';
  return control;
}

function variantName(item) {
  return [item.name, item.packSize].filter(Boolean).join(' · ');
}

function pricedInStock(item) {
  return item?.active !== false && Number.isSafeInteger(item?.priceKobo) && item.priceKobo > 0 && item.stock > 0;
}

async function addLine(line, image) {
  const quote = await request('quote', { method:'POST', data:{ lines:[line] } });
  addHamperToCart(line, quote.lines[0], image);
}

function renderReady(hampers, variants) {
  ready.replaceChildren();
  const lists = hampers.filter(item => item.active !== false && (!collection.value || item.collection === collection.value.toLowerCase()));
  if (!lists.length) ready.append(element('p', collection.value ? 'No hampers in this collection right now.' : 'No ready-made hampers are available right now.'));
  for (const hamper of lists) {
    const card = element('article');
    card.className = 'commerce-panel hamper-ready-card';
    if (hamper.image) {
      const photo = element('img');
      Object.assign(photo, { src:hamper.image, alt:'', loading:'lazy' });
      photo.addEventListener('error', () => photo.remove(), { once:true });
      card.append(photo);
    }
    const tag = element('p', hamper.collection);
    tag.className = 'hamper-collection';
    card.append(tag, element('h3', hamper.name));
    if (hamper.description) card.append(element('p', hamper.description));
    const counts = new Map();
    for (const row of hamper.components) counts.set(row.sku, (counts.get(row.sku) ?? 0) + row.quantity);
    const available = counts.size > 0 && [...counts].every(([id, qty]) => {
      const variant = variants.get(id);
      return pricedInStock(variant) && variant.stock >= qty;
    });
    if (available) {
      const details = element('details');
      const list = element('ul');
      for (const [id, qty] of counts) {
        const item = variants.get(id);
        list.append(element('li', `${qty} × ${item.product} · ${variantName(item)}`));
      }
      details.append(element('summary', 'What’s inside'), list);
      card.append(details);
    }

    const add = button('Add hamper to cart', true);
    const feedback = element('p', available ? '' : 'Currently unavailable');
    feedback.setAttribute('role', 'status');
    add.disabled = !available;
    add.onclick = async () => {
      add.disabled = true;
      feedback.textContent = '';
      try {
        await addLine({ kind:'ready', id:hamper.id, quantity:1 }, hamper.image);
        feedback.textContent = 'Hamper added to your cart.';
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        add.disabled = false;
      }
    };
    card.append(element('strong', money(hamper.priceKobo)), add, feedback);
    ready.append(card);
  }
}

function start({ products, hampers, categories, baskets, packaging: wraps }) {
  const variants = new Map(products.filter(product => product.active !== false).flatMap(product =>
    product.variants.map(variant => [variant.id, { ...variant, product:product.name, category:product.category, image:product.image }])
  ));
  const activeHampers = hampers.filter(item => item.active !== false);
  view("ready-section").hidden = view("ready-nav").hidden = activeHampers.length === 0;
  collection.disabled = !activeHampers.length;
  collection.onchange = () => renderReady(hampers, variants);
  renderReady(hampers, variants);

  const eligible = [...variants.values()].filter(item => pricedInStock(item) && item.hamperUnits > 0);
  const compatible = (size, item) => size.storageClasses.includes(item.storageClass) && item.hamperUnits <= size.capacity && (size.maxWeightGrams == null || (Number.isSafeInteger(item.packingWeightGrams) && item.packingWeightGrams > 0 && item.packingWeightGrams <= size.maxWeightGrams));
  const sizes = baskets.filter(size => wraps.some(wrap => wrap.basketIds.includes(size.id)) && eligible.some(item => compatible(size, item)));
  if (!sizes.length) {
    availability.textContent = 'Build a custom hamper below and request a personalised quotation.';
    return;
  }

  view('hamper-enquiry').hidden = true;
  const selected = new Map();
  const search = view('hamper-search');
  const category = view('hamper-category');
  const form = view('hamper-form');
  let pending = false;
  const currentSize = () => sizes.find(size => size.id === basket.value);
  const currentWrap = () => wraps.find(wrap => wrap.id === packaging.value);
  const usedSpace = () => [...selected].reduce((total, [id, qty]) => total + variants.get(id).hamperUnits * qty, 0);

  const weightOf = contents => [...contents].reduce((sum,[id,qty]) => sum + (variants.get(id).packingWeightGrams ?? 0)*qty,0);
  function quantityLimit(item) {
    const size = currentSize();
    if (!size || !compatible(size, item)) return 0;
    if (!size.allowMixed && [...selected.keys()].some(id => variants.get(id).storageClass !== item.storageClass)) return 0;
    const space = size.capacity - usedSpace() + (selected.get(item.id) ?? 0) * item.hamperUnits;
    const weightLimit = size.maxWeightGrams == null ? Infinity : Math.floor((size.maxWeightGrams - weightOf(selected) + (selected.get(item.id) ?? 0)*item.packingWeightGrams)/item.packingWeightGrams);
    return Math.max(0,Math.min(item.stock, 999, Math.floor(space / item.hamperUnits),weightLimit));
  }

  function fits(size, contents) {
    const items = [...contents].map(([id, qty]) => ({ item:variants.get(id), qty }));
    return items.every(({item,qty}) => compatible(size,item) && qty <= item.stock)
      && items.reduce((sum,{item,qty}) => sum + item.hamperUnits * qty,0) <= size.capacity
      && (size.maxWeightGrams == null || weightOf(contents) <= size.maxWeightGrams)
      && (size.allowMixed || new Set(items.map(({item}) => item.storageClass)).size <= 1);
  }
  function proposal(item, qty) {
    const contents = new Map(selected);
    contents.set(item.id,qty);
    if (qty > Math.min(item.stock,999) || contents.size > 100) return null;
    return sizes.filter(size => (size.capacity > currentSize().capacity || (size.maxWeightGrams != null && currentSize().maxWeightGrams != null && size.maxWeightGrams > currentSize().maxWeightGrams)) && (currentSize().maxWeightGrams == null || size.maxWeightGrams != null) && fits(size,contents))
      .sort((a,b) => (a.maxWeightGrams ?? Infinity)-(b.maxWeightGrams ?? Infinity) || a.capacity-b.capacity || a.priceKobo-b.priceKobo)[0];
  }
  function recommend(item, qty) {
    const next = proposal(item,qty);
    if (!next) return;
    const panel = view('hamper-upgrade');
    panel.replaceChildren();
    const old = currentSize();
    const options = wraps.filter(w => w.basketIds.includes(next.id));
    const wrap = options.find(w => w.id === packaging.value) || [...options].sort((a,b)=>a.priceKobo-b.priceKobo)[0];
    panel.append(element('strong', 'More room for your hamper'), element('p', next.name + ' · ' + money(next.priceKobo) + ' basket; ' + wrap.name + ' · ' + money(wrap.priceKobo) + ' packaging.'));
    const accept = button('Use this basket and add product',true);
    accept.onclick = () => {
      if (pending || panel.hidden || currentSize() !== old || proposal(item,qty)?.id !== next.id) return;
      basket.value = next.id;
      lastBasket = next.id;
      setOptions(packaging,options,'Choose packaging',row => row.name + ' · ' + money(row.priceKobo));
      packaging.value = wrap.id;
      selected.set(item.id,qty);
      render();
      status.textContent = 'Basket upgraded with your approval.';
    };
    panel.append(accept);
    panel.hidden = false;
    accept.focus();
  }
  const budget = view('hamper-budget');
  const quick = element('a'); quick.className='hamper-quick-review'; quick.href='#hamper-selection'; quick.setAttribute('aria-label','Review selected basket products'); form.append(quick);
  let step=1;
  const showStep = (next, focus=true) => { step=next; form.querySelectorAll('[data-hamper-step]').forEach(p=>{p.hidden=Number(p.dataset.hamperStep)!==step});form.querySelectorAll('[data-step]').forEach(p=>{if(Number(p.dataset.step)===step)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current')});quick.hidden=step===3||!currentSize()||!currentWrap()||!selected.size;if(focus){const heading=form.querySelector('[data-hamper-step="'+step+'"] h3, [data-hamper-step="'+step+'"] h4');if(heading){heading.tabIndex=-1;heading.focus();heading.scrollIntoView({block:'start'});}}};
  view('hamper-next').onclick=()=>{if(currentSize()&&currentWrap())showStep(2);else form.reportValidity()};
  view('hamper-back').onclick=()=>showStep(1);
  view('hamper-review').onclick=()=>showStep(3);
  view('hamper-edit').onclick=()=>showStep(2);
  quick.onclick=e=>{e.preventDefault();if(!pending&&currentSize()&&currentWrap()&&selected.size)showStep(3)};
  budget.oninput = () => { updateSummary(); };
  function photoFor(item) {
    const photo = element('img');
    photo.className = 'hamper-thumb';
    photo.alt = '';
    photo.loading = 'lazy';
    if (!item.image) return null;
    photo.src = item.image;
    photo.addEventListener('error', () => photo.remove(), { once:true });
    return photo;
  }
  function updateSummary() {
    const showroom = view('basket-showroom');
    showroom.replaceChildren();
    for (const option of sizes) {
      const card = button(option.name + ' · ' + money(option.priceKobo));
      card.setAttribute('aria-pressed',String(basket.value === option.id));
      card.disabled = pending;
      card.append(element('small',option.maxWeightGrams ? ' · ' + option.maxWeightGrams/1000 + ' kg' : ' · ' + option.capacity + ' packing units'));
      card.onclick = () => { basket.value=option.id; basket.onchange(); };
      showroom.append(card);
    }
    const size = currentSize();
    const wrap = currentWrap();
    const productsTotal = [...selected].reduce((total, [id, qty]) => total + qty * unitPriceKobo(variants.get(id), qty), 0);
    const capacity = view('capacity');
    capacity.max = size?.maxWeightGrams ?? size?.capacity ?? 1;
    capacity.value = size?.maxWeightGrams != null ? weightOf(selected) : usedSpace();
    view('capacity-label').textContent = size ? (size.maxWeightGrams != null ? `${weightOf(selected)/1000} of ${size.maxWeightGrams/1000} kg · ${usedSpace()} of ${size.capacity} packing units` : `${usedSpace()} of ${size.capacity} capacity units`) : 'Choose a basket to begin.';
    view('hamper-items-total').textContent = money(productsTotal);
    view('hamper-basket-total').textContent = size ? money(size.priceKobo) : '—';
    view('hamper-wrap-total').textContent = wrap ? money(wrap.priceKobo) : '—';
    view('hamper-total').textContent = size && wrap ? money(productsTotal + size.priceKobo + wrap.priceKobo) : '—';
    const preview = view('hamper-preview');
    preview.replaceChildren();
    const stage = element('div');
    stage.className = 'hamper-stage';
    const handle = element('div');
    handle.className = 'hamper-stage-handle';
    handle.setAttribute('aria-hidden','true');
    const contents = element('div');
    contents.className = 'hamper-stage-contents';
    const base = element('div');
    base.className = 'hamper-stage-base';
    base.setAttribute('aria-hidden','true');
    stage.append(handle,contents,base);
    preview.append(stage);
    for (const [id, qty] of selected) {
      const item = variants.get(id);
      const tile = element('div');
      const photo = photoFor(item);
      if (photo) tile.append(photo);
      tile.append(element('span', qty + ' × ' + item.product + ' · ' + variantName(item)));
      tile.className='hamper-stage-tile';
      contents.append(tile);
    }
    if (!selected.size) contents.append(element('p', 'Your selected products will appear here.'));
    preview.append(element('p', [...selected.values()].reduce((sum,qty)=>sum+qty,0) + ' product packs · Illustrative basket preview'));
    const target = Number(budget.value);
    const total = productsTotal + (size?.priceKobo ?? 0) + (wrap?.priceKobo ?? 0);
    view('hamper-budget-status').textContent = target > 0 && Number.isSafeInteger(Math.round(target * 100)) && size && wrap
      ? (total <= target * 100 ? money(Math.round(target * 100) - total) + ' remaining in your budget' : money(total - Math.round(target * 100)) + ' above your budget')
      : '';
    quick.textContent = [...selected.values()].reduce((sum,qty)=>sum+qty,0)+' packs · '+money(total)+' · Review basket';
    quick.hidden = step===3 || !size || !wrap || !selected.size;
    view('hamper-next').disabled = pending || !size || !wrap;
    view('hamper-review').disabled = pending || !selected.size;
    view('hamper-back').disabled = view('hamper-edit').disabled = pending;
    addHamper.disabled = pending || !size || !wrap || selected.size === 0;
  }

  function renderProducts() {
    const host = view('hamper-products');
    const message = view('hamper-product-status');
    const size = currentSize();
    const query = search.value.trim().toLowerCase();
    host.replaceChildren();
    search.disabled = category.disabled = !size || pending;
    if (!size) {
      message.textContent = 'Choose a basket size to see products that fit.';
      return;
    }
    const matches = eligible.filter(item => sizes.some(candidate => compatible(candidate, item)) && (!category.value || item.category === category.value) &&
      `${item.product} ${variantName(item)}`.toLowerCase().includes(query));
    message.textContent = matches.length ? `${matches.length} available option${matches.length === 1 ? '' : 's'}` : 'No products fit those filters.';
    for (const item of matches) {
      const row = element('article');
      row.className = 'hamper-product';
      const name = element('h4', item.product);
      const add = button('Add');
      add.setAttribute('aria-label', `Add ${item.product} · ${variantName(item)}`);
      const room = quantityLimit(item) > (selected.get(item.id) ?? 0);
      const upgrade = !room && proposal(item,(selected.get(item.id) ?? 0)+1);
      add.disabled = pending || (!room && !upgrade);
      if (!room) add.textContent = upgrade ? 'Upgrade basket to add' : 'Can’t add more';
      add.onclick = () => {
        if (pending || (selected.size >= 100 && !selected.has(item.id))) return;
        if (quantityLimit(item) <= (selected.get(item.id) ?? 0)) {
          recommend(item,(selected.get(item.id) ?? 0)+1);
          return;
        }
        selected.set(item.id, (selected.get(item.id) ?? 0) + 1);
        if (selected.size === 100) status.textContent = 'A hamper can contain up to 100 different products.';
        else status.textContent = `${item.product} added to your basket.`;
        render();
        const replacement = [...host.querySelectorAll('button')].find(control => control.getAttribute('aria-label') === add.getAttribute('aria-label'));
        if (replacement && !replacement.disabled) replacement.focus();
        else view('hamper-selection').focus();
      };
      if (selected.size >= 100 && !selected.has(item.id)) add.disabled = true;
      const photo = photoFor(item);
      if (photo) row.append(photo);
      row.append(name, element('p', variantName(item)), element('strong', money(item.priceKobo)));
      if (selected.has(item.id)) row.append(element('small', selected.get(item.id) + ' in your basket'));
      if (item.tierStart) row.append(element('small', `${item.tierStart}+ · ${money(item.tierPriceKobo)} each`));
      const controls=element('div'); controls.className='hamper-quantity-controls';
      if(selected.has(item.id)){const minus=button('−');minus.setAttribute('aria-label','Remove one '+item.product+' · '+variantName(item));minus.disabled=pending;minus.onclick=()=>{const qty=selected.get(item.id)||0;if(qty<=1)selected.delete(item.id);else selected.set(item.id,qty-1);render();const next=[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===add.getAttribute('aria-label'));next?.focus();};controls.append(minus,element('strong',String(selected.get(item.id))));}
      controls.append(add);row.append(controls);
      host.append(row);
    }
  }

  function renderSelection() {
    view('hamper-empty').hidden = selected.size > 0;
    const host = view('components');
    host.replaceChildren();
    for (const [id, qty] of selected) {
      const item = variants.get(id);
      const row = element('div');
      row.className = 'commerce-component';
      const input = element('input');
      Object.assign(input, { type:'number', min:1, max:Math.min(item.stock,999), step:1, value:qty, disabled:pending });
      input.dataset.variant = id;
      input.setAttribute('aria-label', `Quantity of ${item.product} · ${variantName(item)}`);
      input.addEventListener('change', () => {
        if (pending) return;
        const requested = Math.max(1, Math.min(item.stock,999,Math.trunc(Number(input.value)) || 1));
        if (requested > quantityLimit(item)) {
          input.value = selected.get(id);
          if (proposal(item,requested)) recommend(item,requested);
          else status.textContent = 'No available basket can hold that quantity.';
          return;
        }
        view('hamper-upgrade').hidden = true;
        selected.set(id, requested);
        input.value = selected.get(id);
        host.querySelectorAll('input').forEach(field => { field.max = Math.min(variants.get(field.dataset.variant).stock,999); });
        row.querySelector('strong').textContent = money(unitPriceKobo(item, selected.get(id)) * selected.get(id));
        renderProducts();
        updateSummary();
      });
      const remove = button('Remove');
      remove.disabled = pending;
      remove.setAttribute('aria-label', `Remove ${item.product} · ${variantName(item)}`);
      remove.onclick = () => { selected.delete(id); render(); view('hamper-selection').focus(); };
      const name = element('span', `${item.product} · ${variantName(item)}`);
      name.append(element('strong', money(unitPriceKobo(item, qty) * qty)));
      row.append(name, input, remove);
      host.append(row);
    }
  }

  function render() {
    view('hamper-upgrade').hidden = true;
    renderProducts();
    renderSelection();
    updateSummary();
  }

  setOptions(basket, sizes, 'Choose a basket', row => `${row.name} · ${money(row.priceKobo)}`);
  setOptions(category, categories.filter(group => eligible.some(item => item.category === group.id)), 'All categories', catalogueCategoryLabel);
  setOptions(packaging, [], 'Choose a basket first');
  packaging.disabled = true;
  let lastBasket = basket.value;
  basket.onchange = () => {
    if (selected.size && (!currentSize() || !fits(currentSize(),selected))) {
      basket.value = lastBasket;
      status.textContent = 'Your current selection does not fit that basket. Remove products first.';
      return;
    }
    lastBasket = basket.value;
    setOptions(packaging, wraps.filter(item => item.basketIds.includes(basket.value)), 'Choose packaging', row => `${row.name} · ${money(row.priceKobo)}`);
    packaging.disabled = !basket.value;
    const previous = [...selected];
    selected.clear();
    for (const [id, qty] of previous) {
      const allowed = Math.min(qty, quantityLimit(variants.get(id)));
      if (allowed) selected.set(id, allowed);
    }
    status.textContent = previous.some(([id, qty]) => selected.get(id) !== qty) ? 'Some quantities changed to fit this basket.' : '';
    render();
  };
  packaging.onchange = updateSummary;
  category.onchange = renderProducts;
  search.oninput = renderProducts;
  form.onsubmit = async event => {
    event.preventDefault();
    if (addHamper.disabled) return;
    if(step!==3){showStep(3);return;}
    const gift = { recipient:view('gift-recipient').value, phone:view('gift-phone').value, message:view('gift-message').value };
    const components = [...selected].map(([sku, quantity]) => ({ sku, quantity }));
    pending = true;
    const controls = [basket, packaging, ...form.querySelectorAll('#gift-recipient, #gift-phone, #gift-message')];
    controls.forEach(control => { control.disabled = true; });
    render();
    status.textContent = 'Checking availability and price…';
    try {
      await addLine({ kind:'custom', quantity:1, basketId:basket.value, packagingId:packaging.value, components, gift });
      selected.clear();
      view('gift-recipient').value = view('gift-phone').value = view('gift-message').value = '';
      status.textContent = 'Hamper added to your cart.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      pending = false;
      controls.forEach(control => { control.disabled = false; });
      render();
    }
  };
  const draftKey = 'ruono-hamper-draft-v1';
  const draftPanel = element('div');
  const draftStatus = element('p');
  draftStatus.setAttribute('role','status');
  const save = button('Save hamper for later');
  const resume = button('Resume saved hamper');
  const clear = button('Delete saved hamper');
  save.onclick = () => {
    try {
      if (!currentSize() || !selected.size) { draftStatus.textContent='Choose a basket and products first.'; return; }
      localStorage.setItem(draftKey,JSON.stringify({savedAt:Date.now(),basketId:basket.value,packagingId:packaging.value,components:[...selected]}));
      draftStatus.textContent='Saved on this device. Gift details are not stored.';
    } catch { draftStatus.textContent='Unable to save on this device.'; }
  };
  resume.onclick = () => {
    if (pending) return;
    try {
      const draft=JSON.parse(localStorage.getItem(draftKey)||'null');
      if (!draft || Date.now()-draft.savedAt>7*86400000) { draftStatus.textContent='No current saved hamper.'; return; }
      const size=sizes.find(s=>s.id===draft.basketId);
      if (!size || !Array.isArray(draft.components) || draft.components.length>100) throw Error('Basket no longer available.');
      const contents=new Map(draft.components);
      if (!contents.size || [...contents].some(([id,qty])=>!eligible.some(v=>v.id===id)||!Number.isSafeInteger(qty)||qty<1||qty>999) || !fits(size,contents)) throw Error('Saved selection no longer fits or is unavailable. Please rebuild it.');
      if (selected.size && !confirm('Replace your current selection with the saved hamper?')) return;
      selected.clear();
      basket.value=size.id;
      basket.onchange();
      for (const [id,qty] of contents) selected.set(id,qty);
      if ([...packaging.options].some(o=>o.value===draft.packagingId)) packaging.value=draft.packagingId;
      render();
      draftStatus.textContent='Hamper restored using current prices and stock. Review packaging before checkout.';
    } catch(error) { draftStatus.textContent=error.message || 'Unable to restore hamper.'; }
  };
  clear.onclick=()=>{try{localStorage.removeItem(draftKey);draftStatus.textContent='Saved hamper deleted.';}catch{draftStatus.textContent='Unable to delete saved hamper.';}};
  draftPanel.append(save,resume,clear,draftStatus);
  draftPanel.className='hamper-draft-panel';
  const optional=element('details');optional.append(element('summary','Saved hamper options'),draftPanel);form.append(optional);
  form.parentElement.hidden = false;
  showStep(1,false);
  render();
}

try {
  start(await request('catalogue'));
} catch {
  ready.textContent = 'Ready-made hamper availability is unavailable right now.';
  availability.textContent = 'Contact Ruono Farms about a custom hamper.';
  const contact = element('a', 'Ask about hampers on WhatsApp');
  contact.href = 'https://wa.me/2348137216136?text=Hello%20Ruono%20Farms.%20I%20would%20like%20to%20ask%20about%20hampers.';
  contact.className = 'runo-button runo-button-secondary';
  availability.after(contact);
  collection.disabled = true;
}
