import { element, money, request } from './commerce-api.js';

export async function mountCatalogue(target,token,isCurrent,groups){
const status=element('p','Loading catalogue…');status.setAttribute('role','status');target.append(status);
let uploads=0;let config;let fieldNumber=0;let selected=groups[0];
const editor=element('div');const byId=id=>editor;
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
function imageControl(row,field){
 const box=element('div');box.className='catalogue-image-control';
 const preview=element('img');preview.alt='Current product photograph';preview.loading='lazy';
 const refresh=()=>{preview.hidden=!row.image; if(row.image)preview.src=row.image;else preview.removeAttribute('src');};
 refresh();field.addEventListener('input',()=>{refresh();box.dispatchEvent(new Event('catalogue-image-change',{bubbles:true}));});
 const picker=element('input');picker.type='file';picker.accept='image/jpeg,image/png,image/webp,image/heic,image/heif';picker.setAttribute('aria-label','Choose product photograph from device');
 const message=element('p');message.setAttribute('role','status');
 picker.onchange=async()=>{const file=picker.files[0];if(!file||!isCurrent())return;picker.disabled=true;uploads++;message.textContent='Preparing image…';try{
 if(file.size>25*1024*1024)throw Error('Choose an image smaller than 25 MB.');
 const bitmap=await createImageBitmap(file);const canvas=element('canvas');const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));if(!blob||blob.size>2097152)throw Error('Image could not be compressed below 2 MB.');
 const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));if(!/^[a-f0-9-]{36}$/i.test(claims.sub))throw Error('Invalid session.');
 const root='https://vfdhiovzzuaaqnsaithj.supabase.co/storage/v1/object/';const path='ruono-product-images/'+claims.sub+'/'+crypto.randomUUID()+'.jpg';
 if(!isCurrent())return;
 const res=await fetch(root+path,{method:'POST',headers:{Authorization:'Bearer '+token,apikey:'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W','Content-Type':'image/jpeg','x-upsert':'false'},body:blob});if(!res.ok)throw Error('Upload failed ('+res.status+').');
 row.image=root+'public/'+path;field.value=row.image;refresh();box.dispatchEvent(new Event('catalogue-image-change',{bubbles:true}));message.textContent='Uploaded. Publish changes to display on the storefront.';
 }catch(e){message.textContent=e.message+' If your phone uses HEIC, try a JPEG photo.';}finally{uploads--;picker.disabled=false;picker.value='';}};
 const library=element('div');library.hidden=true;library.className='media-library';
 const browse=addButton('Choose from media library',async()=>{if(!library.hidden){library.hidden=true;return;}library.hidden=false;library.replaceChildren(element('p','Loading media…'));browse.disabled=true;try{
 const root='https://vfdhiovzzuaaqnsaithj.supabase.co/storage/v1/object/';
 const headers={Authorization:'Bearer '+token,apikey:'sb_publishable__0ojGJBRXwH3LQIvRxKKgQ_NFc1ys1W','Content-Type':'application/json'};
 async function list(prefix,offset){const res=await fetch(root+'list/ruono-product-images',{method:'POST',headers,body:JSON.stringify({prefix,limit:100,offset,sortBy:{column:'name',order:'asc'}})});if(!res.ok)throw Error('Media library unavailable ('+res.status+').');return await res.json();}
 const folders=[];for(let offset=0;;offset+=100){const page=await list('',offset);folders.push(...page.filter(f=>!f.id&&/^[a-f0-9-]{36}$/i.test(f.name)));if(page.length<100)break;}
 if(!isCurrent())return;library.replaceChildren();const grid=element('div');grid.className='media-library-grid';const folder=element('select');folder.setAttribute('aria-label','Media collection');folders.forEach((f,i)=>folder.append(new Option('Upload collection '+(i+1),f.name)));let offset=0;let generation=0;
 const more=addButton('Load more photographs',()=>load(false));
 async function load(reset){const run=++generation;if(reset){offset=0;grid.replaceChildren();}more.disabled=true;try{const prefix=folder.value;const page=await list(prefix,offset);if(run!==generation||!isCurrent())return;for(const f of page){if(!f.id||!/^[a-f0-9-]{36}\.jpg$/i.test(f.name))continue;const url=root+'public/ruono-product-images/'+prefix+'/'+f.name;const b=addButton('Use image',()=>{row.image=url;field.value=url;refresh();box.dispatchEvent(new Event('catalogue-image-change',{bubbles:true}));library.hidden=true;message.textContent='Image selected. Publish changes to apply.';});const img=element('img');img.src=url;img.alt='Uploaded catalogue photograph';img.loading='lazy';b.prepend(img);grid.append(b);}offset+=page.length;more.hidden=page.length<100;if(!grid.children.length)grid.append(element('p','No photographs in this collection.'));}catch(e){message.textContent=e.message;}finally{if(run===generation)more.disabled=false;}}
 if(!folders.length){library.append(element('p','No uploaded photographs yet.'));return;}folder.onchange=()=>load(true);library.append(folder,grid,more);await load(true);
 }catch(e){library.replaceChildren(element('p',e.message));}finally{browse.disabled=false;}});
 box.append(preview,picker,message,browse,library,addButton('Remove image from draft',()=>{if(uploads){message.textContent='Wait for uploads to finish.';return;}if(confirm('Remove the current image from this entry?')){row.image='';field.value='';refresh();box.dispatchEvent(new Event('catalogue-image-change',{bubbles:true}));}}));return box;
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
  const search=element('input');search.type='search';search.placeholder='Search entries';search.setAttribute('aria-label','Search '+group);if(!['variants','components'].includes(group))host.append(search);
  const imageGroup=['products','hampers','festiveOffers'].includes(group);
  const filter=element('select');filter.setAttribute('aria-label','Filter by image status');
  for(const [v,l] of [['all','All entries'],['missing','Missing image'],['present','Has image']])filter.append(new Option(l,v));
  const count=element('p');count.setAttribute('role','status');
  if(imageGroup)host.append(filter,count);
  host.append(list);
  function applyFilters(){let shown=0,missing=0;Array.from(list.children).forEach((item,i)=>{const has=Boolean(String(rows[i]?.image??'').trim());if(!has)missing++;item.hidden=!item.dataset.search.includes(search.value.toLowerCase())||(imageGroup&&((filter.value==='missing'&&has)||(filter.value==='present'&&!has)));if(!item.hidden)shown++;});if(imageGroup)count.textContent=shown+' of '+rows.length+' entries · '+missing+' without an assigned image';}
  search.addEventListener('input',applyFilters);filter.addEventListener('change',applyFilters);host.addEventListener('catalogue-image-change',applyFilters);
  function draw() {
    list.replaceChildren();
    rows.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Each entry must be a JSON object.');
      const item = element('details');
      item.className = 'commerce-panel commerce-order';item.dataset.search=[row.name,row.id,row.sku,row.collection].filter(Boolean).join(' ').toLowerCase();item.hidden=!!search.value&&!item.dataset.search.includes(search.value.toLowerCase());
      const summary = element('summary', row.name || row.sku || `Entry ${index + 1}`);
      item.open = !row.id && !row.sku;
      if(imageGroup){const thumb=element('img');thumb.className='catalogue-thumb';thumb.alt='';thumb.loading='lazy';if(row.image)thumb.src=row.image;else thumb.hidden=true;summary.prepend(thumb);item.addEventListener('catalogue-image-change',()=>{thumb.hidden=!row.image;if(row.image)thumb.src=row.image;else thumb.removeAttribute('src');});}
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
            if(key==='image')item.append(imageControl(row,field));
          }
        }
      }
      if (group === 'hampers') {
        const parts = row.components ?? [];
        const count = parts.reduce((sum,part)=>sum+(Number(part.quantity)||0),0);
        item.append(element('p', count + ' total product packs · ' + (row.active ? 'Published' : 'Draft')));
        item.append(addButton('Duplicate as draft', () => {
          if(uploads){status.textContent='Wait for image uploads to finish.';return;}const copy = structuredClone(row);
          copy.id = '';
          copy.name = (row.name || 'Hamper') + ' — copy';
          copy.active = false;
          rows.splice(index+1,0,copy);
          draw();
        }));
      }
      if (row.id !== 'runo-specials') item.append(addButton('Remove entry', () => { if(uploads){status.textContent='Wait for image uploads to finish.';return;}if(confirm('Remove this entry from the draft? Changes take effect only after publishing.')){rows.splice(index,1); draw();} }));
      list.append(item);
    });applyFilters();
  }
  draw();
  const entryNames = { hampers:'ready-made hamper', components:'product', baskets:'basket size', packaging:'packaging option' };
  host.append(addButton(`Add ${entryNames[group] ?? 'entry'}`, () => { if(uploads){status.textContent='Wait for image uploads to finish.';return;}rows.push({});search.value='';filter.value='all';draw(); }));
}
function renderCatalogue() {
  const editor = byId('catalogue-editor');
  editor.replaceChildren();
  fieldNumber = 0;
  const tabs=element('nav');tabs.className='cms-tabs';tabs.setAttribute('aria-label','Catalogue sections');
  for(const key of groups){const b=addButton((key==='festiveOffers'?'Festive packages':labels[key])+' · '+(config[key]?.length??0),()=>{if(uploads){status.textContent='Wait for image uploads to finish.';return;}selected=key;renderCatalogue();});b.setAttribute('aria-pressed',String(selected===key));tabs.append(b);}editor.append(tabs);
  const guidance = {
    hampers:'Choose the products and pack sizes that go into each hamper. Add a photo, price and collection, then mark it available to publish. Stock is checked from its contents.',
    baskets:'Set a price, capacity and allowed storage classes. For products you want customers to add, set confirmed stock, capacity units and a matching storage class under Products.',
    packaging:'Set the charge and choose which basket sizes support this packaging.'
  };
  const offers = element('section'); offers.className='commerce-panel'; offers.append(element('h2','Seasonal enquiry packages'));
  if (config.festiveOffers === undefined) offers.append(addButton('Import initial 13 festive packages', async()=>{try{const response=await fetch('festive-hampers-2026.json');if(!response.ok)throw Error('Import unavailable');const rows=await response.json();config.festiveOffers=rows.map(o=>({...o,active:true}));renderCatalogue();status.textContent='Review imported packages and save catalogue.';}catch(e){status.textContent=e.message;}}));
  else if(selected==='festiveOffers')renderRows('festiveOffers',config.festiveOffers,offers);
  if(selected==='festiveOffers') editor.append(offers);
  for (const key of groups.filter(k=>k===selected&&k!=='festiveOffers')) {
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


try{config=await request('admin/catalogue',{token});if(!isCurrent())return;target.append(editor);const save=addButton('Publish changes',async()=>{if(uploads){status.textContent='Wait for image uploads to finish.';return;}if(save.disabled||!isCurrent()||!confirm('Publish these catalogue changes to the storefront?'))return;save.disabled=true;try{config=await request('admin/catalogue',{method:'PUT',token,data:config});if(isCurrent()){renderCatalogue();status.textContent='Changes published.';}}catch(e){status.textContent=e.message;}finally{save.disabled=false;}});target.append(save);renderCatalogue();status.textContent='Edit entries below. Changes remain local until published.';}catch(e){status.textContent=e.message;}
}
