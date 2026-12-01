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
