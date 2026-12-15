import {
  api, bootPage, esc, productCardHTML, emptyState, skeletonCards, rememberCurrency, initShop,
} from './api.js';

bootPage();
initShop();

const el = (id) => document.getElementById(id);
const state = { page: 1 };

function params() {
  return new URLSearchParams(window.location.search);
}

function readForm() {
  return {
    q: el('f-q').value.trim(),
    category: el('filters').dataset.category || '',
    location: el('f-location').value,
    min: el('f-min').value.trim(),
    max: el('f-max').value.trim(),
    offers: el('f-offers').checked,
    verified: el('f-verified').checked,
    sort: el('f-sort').value,
  };
}

async function loadFilters() {
  try {
    const [cats, locs] = await Promise.all([api('/market/categories'), api('/market/locations')]);
    const query = params();
    const active = query.get('category') || '';

    el('filters').dataset.category = active;
    el('filter-categories').innerHTML = [
      `<a class="chip ${!active ? 'active' : ''}" href="/shop">All categories</a>`,
      ...(cats.items || []).map((cat) => `
        <a class="chip ${active === cat.slug ? 'active' : ''}" href="/shop?category=${encodeURIComponent(cat.slug)}">
          ${esc(cat.name)} <span class="muted">${cat.productCount || 0}</span>
        </a>`),
    ].join('');

    const select = el('f-location');
    (locs.items || []).forEach((place) => {
      const option = document.createElement('option');
      option.value = place;
      option.textContent = place;
      select.appendChild(option);
    });
  } catch (error) {
    el('filter-categories').innerHTML = '<p class="muted small">Categories unavailable.</p>';
  }
}

function syncUrl(filters, page) {
  const query = new URLSearchParams();
  if (filters.q) query.set('q', filters.q);
  if (filters.category) query.set('category', filters.category);
  if (filters.location) query.set('location', filters.location);
  if (filters.min) query.set('min', filters.min);
  if (filters.max) query.set('max', filters.max);
  if (filters.offers) query.set('offers', '1');
  if (filters.verified) query.set('verified', '1');
  if (filters.sort && filters.sort !== 'featured') query.set('sort', filters.sort);
  if (page > 1) query.set('page', String(page));
  const next = query.toString();
  window.history.replaceState(null, '', `/shop${next ? `?${next}` : ''}`);
}

async function loadProducts(page = 1) {
  const filters = readForm();
  state.page = page;

  const query = new URLSearchParams();
  if (filters.q) query.set('q', filters.q);
  if (filters.category) query.set('category', filters.category);
  if (filters.location) query.set('location', filters.location);
  if (filters.min) query.set('min', filters.min);
  if (filters.max) query.set('max', filters.max);
  if (filters.offers) query.set('offers', 'true');
  if (filters.verified) query.set('verified', 'true');
  if (filters.sort) query.set('sort', filters.sort);
  query.set('page', String(page));
  query.set('limit', '24');

  el('results').innerHTML = skeletonCards(8);
  el('result-count').textContent = 'Loading products…';

  try {
    const data = await api(`/market/products?${query.toString()}`);
    rememberCurrency(data.currency);

    el('result-count').textContent = data.total === 0
      ? 'No products match those filters yet'
      : `${data.total} product${data.total === 1 ? '' : 's'} found`;

    el('results').innerHTML = (data.items || []).length
      ? data.items.map(productCardHTML).join('')
      : emptyState('Nothing matched', 'Try a different keyword, category or price range.', 'Reset filters', '/shop');

    // pager
    const pager = el('pager');
    if (data.pages > 1) {
      const buttons = [];
      for (let i = 1; i <= data.pages; i += 1) {
        buttons.push(`<button class="pager-btn ${i === data.page ? 'active' : ''}" data-page="${i}">${i}</button>`);
      }
      pager.innerHTML = buttons.join('');
    } else {
      pager.innerHTML = '';
    }

    syncUrl(filters, page);
    el('shop-lede').textContent = filters.category
      ? `Browsing ${filters.category.replace(/-/g, ' ')} from approved businesses.`
      : 'Products from approved BrightPath businesses.';
  } catch (error) {
    el('result-count').textContent = 'Could not load products';
    el('results').innerHTML = emptyState('Marketplace unavailable', error.message, 'Try again', '/shop');
  }
}

function applyQueryToForm() {
  const query = params();
  el('f-q').value = query.get('q') || '';
  el('f-min').value = query.get('min') || '';
  el('f-max').value = query.get('max') || '';
  el('f-offers').checked = query.get('offers') === '1';
  el('f-verified').checked = query.get('verified') === '1';
  el('f-sort').value = query.get('sort') || 'featured';
}

el('filter-form').addEventListener('submit', (event) => {
  event.preventDefault();
  loadProducts(1);
});

el('f-sort').addEventListener('change', () => loadProducts(1));

el('reset-filters').addEventListener('click', () => {
  window.location.href = '/shop';
});

el('pager').addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]');
  if (!button) return;
  loadProducts(Number(button.dataset.page));
});

(async () => {
  applyQueryToForm();
  await loadFilters();
  applyQueryToForm();
  loadProducts(Number(params().get('page')) || 1);
})();
