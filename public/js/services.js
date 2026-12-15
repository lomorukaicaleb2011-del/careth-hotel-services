import {
  api, bootPage, esc, serviceCardHTML, emptyState, skeletonCards, initShop, rememberCurrency,
} from './api.js';

bootPage();
initShop();

const el = (id) => document.getElementById(id);
const params = () => new URLSearchParams(window.location.search);
const activeCategory = () => el('svc-categories').dataset.category || '';

async function loadCategories() {
  try {
    const data = await api('/market/services?limit=60');
    rememberCurrency(data.currency);
    const map = new Map();
    (data.items || []).forEach((item) => {
      const slug = item.categorySlug || item.category || 'other';
      if (!map.has(slug)) map.set(slug, item.categoryName || slug.replace(/-/g, ' '));
    });
    const current = params().get('category') || '';
    el('svc-categories').dataset.category = current;
    el('svc-categories').innerHTML = [
      `<a class="chip ${!current ? 'active' : ''}" href="/services">All services</a>`,
      ...Array.from(map.entries()).map(([slug, name]) => `
        <a class="chip ${current === slug ? 'active' : ''}" href="/services?category=${encodeURIComponent(slug)}">${esc(name)}</a>`),
    ].join('');
  } catch {
    el('svc-categories').innerHTML = '';
  }
}

async function loadServices(page = 1) {
  const query = new URLSearchParams();
  const q = el('s-q').value.trim();
  const location = el('s-location').value;
  const category = activeCategory();
  const sort = el('s-sort').value;
  if (q) query.set('q', q);
  if (location) query.set('location', location);
  if (category) query.set('category', category);
  if (sort) query.set('sort', sort);
  query.set('page', String(page));
  query.set('limit', '24');

  el('results').innerHTML = skeletonCards(6, 'scard');
  el('result-count').textContent = 'Loading services…';

  try {
    const data = await api(`/market/services?${query.toString()}`);
    rememberCurrency(data.currency);
    el('result-count').textContent = data.total === 0
      ? 'No services match yet'
      : `${data.total} service${data.total === 1 ? '' : 's'} available to book`;

    el('results').innerHTML = (data.items || []).length
      ? data.items.map(serviceCardHTML).join('')
      : emptyState('No services found', 'Try another category or location. Providers publish new services regularly.', 'Clear filters', '/services');

    const pager = el('pager');
    pager.innerHTML = data.pages > 1
      ? Array.from({ length: data.pages }, (_, index) => index + 1)
        .map((number) => `<button class="pager-btn ${number === data.page ? 'active' : ''}" data-page="${number}">${number}</button>`)
        .join('')
      : '';
  } catch (error) {
    el('result-count').textContent = 'Could not load services';
    el('results').innerHTML = emptyState('Services unavailable', error.message, 'Try again', '/services');
  }
}

async function loadLocations() {
  try {
    const locs = await api('/market/locations');
    (locs.items || []).forEach((place) => {
      const option = document.createElement('option');
      option.value = place;
      option.textContent = place;
      el('s-location').appendChild(option);
    });
  } catch { /* optional */ }
}

el('svc-search').addEventListener('submit', (event) => {
  event.preventDefault();
  loadServices(1);
});
el('s-sort').addEventListener('change', () => loadServices(1));
el('pager').addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]');
  if (button) loadServices(Number(button.dataset.page));
});

(async () => {
  await loadCategories();
  await loadLocations();
  await loadServices(Number(params().get('page')) || 1);
})();
