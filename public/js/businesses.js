import {
  api, bootPage, esc, businessCardHTML, emptyState, skeletonCards, initShop,
} from './api.js';

bootPage();
initShop();

const el = (id) => document.getElementById(id);
const params = () => new URLSearchParams(window.location.search);

async function fillFilterOptions() {
  const query = params();
  try {
    const [cats, locs] = await Promise.all([api('/market/categories'), api('/market/locations')]);
    const catSelect = el('d-category');
    (cats.items || []).forEach((cat) => {
      const option = document.createElement('option');
      option.value = cat.slug;
      option.textContent = `${cat.icon ? `${cat.icon} ` : ''}${cat.name}`;
      catSelect.appendChild(option);
    });
    const locSelect = el('d-location');
    (locs.items || []).forEach((place) => {
      const option = document.createElement('option');
      option.value = place;
      option.textContent = place;
      locSelect.appendChild(option);
    });
  } catch { /* options stay at defaults */ }

  el('d-q').value = query.get('q') || '';
  el('d-category').value = query.get('category') || '';
  el('d-location').value = query.get('location') || '';
  el('d-verified').checked = query.get('verified') === '1';
  el('d-sort').value = query.get('sort') || 'featured';
}

async function load(page = 1) {
  const query = new URLSearchParams();
  const q = el('d-q').value.trim();
  const category = el('d-category').value;
  const location = el('d-location').value;
  const verified = el('d-verified').checked;
  const sort = el('d-sort').value;

  if (q) query.set('q', q);
  if (category) query.set('category', category);
  if (location) query.set('location', location);
  if (verified) query.set('verified', 'true');
  if (sort) query.set('sort', sort);
  query.set('page', String(page));
  query.set('limit', '24');

  el('results').innerHTML = skeletonCards(6, 'bcard');
  el('result-count').textContent = 'Loading businesses…';

  try {
    const data = await api(`/market/businesses?${query.toString()}`);
    el('result-count').textContent = data.total === 0
      ? 'No businesses match those filters yet'
      : `${data.total} business${data.total === 1 ? '' : 'es'} found`;

    el('results').innerHTML = (data.items || []).length
      ? data.items.map(businessCardHTML).join('')
      : emptyState('No businesses found', 'Try another category or location, or list your own business.', 'Apply to list', '/register');

    const pager = el('pager');
    if (data.pages > 1) {
      pager.innerHTML = Array.from({ length: data.pages }, (_, index) => index + 1)
        .map((number) => `<button class="pager-btn ${number === data.page ? 'active' : ''}" data-page="${number}">${number}</button>`)
        .join('');
    } else {
      pager.innerHTML = '';
    }

    // keep shareable URL in sync
    const share = new URLSearchParams();
    if (q) share.set('q', q);
    if (category) share.set('category', category);
    if (location) share.set('location', location);
    if (verified) share.set('verified', '1');
    if (sort && sort !== 'featured') share.set('sort', sort);
    window.history.replaceState(null, '', `/businesses${share.toString() ? `?${share}` : ''}`);
  } catch (error) {
    el('result-count').textContent = 'Could not load businesses';
    el('results').innerHTML = emptyState('Directory unavailable', error.message, 'Try again', '/businesses');
  }
}

el('dir-form').addEventListener('submit', (event) => {
  event.preventDefault();
  load(1);
});

el('d-sort').addEventListener('change', () => load(1));
el('d-category').addEventListener('change', () => load(1));
el('d-location').addEventListener('change', () => load(1));
el('d-verified').addEventListener('change', () => load(1));
el('pager').addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]');
  if (button) load(Number(button.dataset.page));
});

(async () => {
  await fillFilterOptions();
  load(Number(params().get('page')) || 1);
})();
