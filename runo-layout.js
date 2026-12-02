// Shared Ruono navigation
const rawPage = location.pathname.split('/').pop() || 'index.html';
const currentPage = ({'checkout.html':'cart.html','track-order.html':'account.html','dispatch.html':'account.html'})[rawPage] || rawPage;
for (const nav of document.querySelectorAll('.runo-mobile-nav, .runo-desktop-nav')) {
 const mobile=nav.classList.contains('runo-mobile-nav');
 const links=[...nav.querySelectorAll('a')];
 const find=page=>links.find(a=>a.getAttribute('href')===page);
 const home=find('index.html'),shop=find('shop.html'),cart=find('cart.html'),orders=find('track-order.html'),account=find('account.html');
 if(!home||!shop||!cart||!account)continue;
 const label=(a,value)=>{const span=a.querySelector('span:not([data-runo-cart])');if(span)span.textContent=value;};
 label(home,'Home');label(shop,'Shop');label(account,'Account');
 const gift=find('specials.html') || document.createElement('a');gift.href='specials.html';gift.className='runo-nav-special';
 gift.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8H8a3 3 0 1 1 3-3zM12 8h4a3 3 0 1 0-3-3z"/></svg><span>Specials</span>';
 gift.setAttribute('aria-label','Ruono Specials');
 const market=find('farmers-market.html')||document.createElement('a');market.href='farmers-market.html';market.setAttribute('aria-label','Farmers Market');market.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21V9m0 4C5 13 3 9 3 4c5 0 9 3 9 9zm0 3c7 0 9-4 9-9-5 0-9 3-9 9z"/></svg><span>Market</span>';
 label(market,mobile?'Market':'Farmers Market');
 nav.classList.add('runo-nav-six');
 nav.replaceChildren(home,shop,market,gift,cart,...(!mobile&&orders?[orders]:[]),account);
 for(const a of nav.querySelectorAll('a')){a.removeAttribute('aria-current');if(a.getAttribute('href')===currentPage)a.setAttribute('aria-current','page');}
}
for(const footer of document.querySelectorAll('.runo-footer-grid')){const shop=footer.querySelector('a[href="shop.html"]');if(shop&&!footer.querySelector('a[href="specials.html"]')){const a=document.createElement('a');a.href='specials.html';a.textContent='Ruono Specials';shop.after(a);}}
const searchForm = document.querySelector('.runo-search');
const searchInput = searchForm.elements.q;
searchInput.value = new URLSearchParams(location.search).get('q') || '';
searchForm.addEventListener('submit', event => {
  event.preventDefault();
  if (document.getElementById('productGrid')) {
    searchInput.dispatchEvent(new Event('input'));
    document.getElementById('catalogueTitle')?.focus();
    return;
  }
  const destination = new URL(searchForm.action);
  const query = searchInput.value.trim();
  if (query) destination.searchParams.set('q', query);
  location.assign(destination);
});

function paintCartCount(count) {
  document.querySelectorAll('[data-runo-cart]').forEach(badge => {
    badge.textContent = String(count);
    badge.hidden = count === 0;
    badge.setAttribute('aria-label', count === 1 ? '1 item' : `${count} items`);
  });
}
try {
  const items = JSON.parse(localStorage.getItem('runoFarmsCart') || '[]');
  paintCartCount(items.reduce((total, item) => total + Number(item.quantity || 0), 0));
} catch {
  paintCartCount(0);
}
document.addEventListener('runo:cart', event => paintCartCount(event.detail));
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('service-worker.js').catch(() => {});
}
