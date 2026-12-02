import { element, money, request } from './commerce-api.js';

export async function mountSuppliers(target, token, isCurrent) {
  const status = element('p', 'Loading supplier records…');
  status.setAttribute('role', 'status');
  target.append(status);

  try {
    const suppliers = await request('management/suppliers', { token });
    if (!isCurrent()) return;

    const form = element('form');
    form.className = 'commerce-panel';
    const name = element('input');
    name.required = true;
    name.maxLength = 160;
    const nameLabel = element('label', 'Supplier name');
    nameLabel.append(name);
    const active = element('select');
    for (const [value, label] of [['true', 'Active'], ['false', 'Inactive']]) {
      const option = element('option', label);
      option.value = value;
      active.append(option);
    }
    const activeLabel = element('label', 'Supplier status');
    activeLabel.append(active);
    const save = element('button', 'Add supplier');
    const reset = element('button', 'Clear form');
    reset.type = 'button';
    form.append(nameLabel, activeLabel, save, reset);

    const list = element('div');
    const filter = element('select');
    filter.setAttribute('aria-label', 'Filter acquisition history by supplier');
    const history = element('div');
    history.className = 'management-table';
    target.append(form, list, element('h3', 'Latest 100 stock acquisitions'), filter, history);

    let selected = null;
    let creationId = crypto.randomUUID();
    let historySequence = 0;
    function resetForm() {
      selected = null;
      creationId = crypto.randomUUID();
      form.reset();
      save.textContent = 'Add supplier';
    }
    reset.addEventListener('click', resetForm);

    function renderSuppliers() {
      const currentFilter = filter.value;
      list.replaceChildren();
      const all = element('option', 'All suppliers and unlinked stock');
      all.value = '';
      filter.replaceChildren(all);
      for (const supplier of suppliers) {
        const option = element('option', supplier.name);
        option.value = supplier.id;
        filter.append(option);
        const row = element('p');
        const edit = element('button', 'Edit ' + supplier.name);
        edit.type = 'button';
        edit.addEventListener('click', () => {
          if (save.disabled) return;
          selected = supplier.id;
          name.value = supplier.name;
          active.value = String(supplier.active);
          save.textContent = 'Save supplier';
          name.focus();
        });
        row.append(document.createTextNode(supplier.name + (supplier.active ? ' · Active ' : ' · Inactive ')), edit);
        list.append(row);
      }
      if (!suppliers.length) list.append(element('p', 'No suppliers recorded.'));
      if (suppliers.some(supplier => supplier.id === currentFilter)) filter.value = currentFilter;
    }

    async function loadHistory() {
      const sequence = ++historySequence;
      const query = filter.value ? '?supplier=' + encodeURIComponent(filter.value) : '';
      history.replaceChildren(element('p', 'Loading acquisition history…'));
      try {
        const rows = await request('management/acquisitions' + query, { token });
        if (!isCurrent() || sequence !== historySequence) return;
        if (!rows.length) {
          history.replaceChildren(element('p', 'No acquisitions recorded for this selection.'));
          return;
        }
        const table = element('table');
        const header = table.createTHead().insertRow();
        for (const label of ['Date', 'Supplier', 'Variant', 'Quantity', 'Unit cost', 'Reference']) {
          const cell = element('th', label);
          cell.scope = 'col';
          header.append(cell);
        }
        const names = new Map(suppliers.map(supplier => [supplier.id, supplier.name]));
        const body = table.createTBody();
        for (const row of rows) {
          const values = [
            new Date(row.created_at).toLocaleDateString('en-NG', { timeZone: 'Africa/Lagos' }),
            names.get(row.supplier_id) ?? 'Unlinked', row.sku, row.quantity,
            row.unit_cost_kobo == null ? 'Unknown' : money(row.unit_cost_kobo), row.reference
          ];
          const tr = body.insertRow();
          for (const value of values) tr.insertCell().textContent = value;
        }
        history.replaceChildren(table);
      } catch (error) {
        if (isCurrent() && sequence === historySequence) history.replaceChildren(element('p', error.message));
      }
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (save.disabled || !isCurrent()) return;
      for (const control of [name, active, save, reset]) control.disabled = true;
      status.textContent = 'Saving supplier…';
      try {
        const saved = await request('management/suppliers', {
          method: 'POST', token,
          data: { id: selected ?? creationId, name: name.value, active: active.value === 'true', create: selected === null }
        });
        if (!isCurrent()) return;
        const index = suppliers.findIndex(supplier => supplier.id === saved.id);
        if (index === -1) suppliers.push(saved);
        else suppliers[index] = saved;
        suppliers.sort((left, right) => left.name.localeCompare(right.name));
        resetForm();
        renderSuppliers();
        status.textContent = 'Supplier saved.';
        await loadHistory();
      } catch (error) {
        if (isCurrent()) status.textContent = error.message;
      } finally {
        for (const control of [name, active, save, reset]) control.disabled = false;
      }
    });

    renderSuppliers();
    status.textContent = '';
    filter.addEventListener('change', loadHistory);
    await loadHistory();
  } catch (error) {
    if (isCurrent()) status.textContent = error.message;
  }
}
