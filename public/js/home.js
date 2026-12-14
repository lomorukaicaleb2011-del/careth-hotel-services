import {
  api, bootPage, esc, money, productCardHTML, serviceCardHTML, businessCardHTML,
  emptyState, iconFor, rememberCurrency, skeletonCards,
} from './api.js';

bootPage();

const el = (id) => document.getElementById(id);

function fill(node, html) {
  if (node) node.innerHTML = html;
}

function previewBanner(preview) {
  if (!preview || document.querySelector('.preview-banner')) return;
  const bar = document.createElement('div');
  bar.className = 'preview-banner shell';
  bar.innerHTML = `<p><strong>Preview listings.</strong> Sample businesses, products and services are shown so you can explore the marketplace layout. They are labelled <em>Preview</em> and are replaced as soon as real businesses publish. Administrators can remove all sample data in one click from the admin console.</p>`;
  bar.style.cssText = 'margin:1.4rem auto 0;padding:.9rem 1.1rem;border-radius:16px;background:#fff6e5;border:1px solid #f0d9ae;font-size:.85rem;color:#6b4a1c';
  const main = el('main');
  if (main) main.prepend(bar);
}

async function load() {
  ['popular-products', 'new-arrivals'].forEach((id) => fill(el(id), skeletonCards(4)));
  ['recommended-services'].forEach((id) => fill(el(id), skeletonCards(3, 'scard')));
  ['featured-businesses', 'verified-businesses'].forEach((id) => fill(el(id), skeletonCards(3, 'bcard')));

  let data;
  try {
    data = await api('/market/home');
  } catch (error) {
    fill(el('popular-products'), emptyState('The marketplace is starting up', error.message, 'Try again', '/'));
    return;
  }

  rememberCurrency(data.currency);
  previewBanner(data.preview);

  // ---- hero stats
  const stats = el('hero-stats');
  if (stats) {
    stats.innerHTML = [
      [data.stats.businesses, 'Businesses listed'],
      [data.stats.products, 'Products listed'],
      [data.stats.services, 'Bookable services'],
      [data.stats.categories, 'Categories'],
    ].map(([value, label]) => `<div class="hero-stat"><strong>${value}</strong><span>${esc(label)}</span></div>`).join('');
  }

  // ---- location select
  const locationSelect = el('hero-location');
  if (locationSelect && Array.isArray(data.destinations)) {
    data.destinations.forEach((place) => {
      const option = document.createElement('option');
      option.value = place;
      option.textContent = place;
      locationSelect.appendChild(option);
    });
  }

  // ---- categories
  fill(el('categories'), (data.categories || []).map((cat) => `
    <a class="cat-tile" href="/shop?category=${encodeURIComponent(cat.slug)}">
      <span class="cat-icon" aria-hidden="true">${iconFor(cat.slug)}</span>
      <strong>${esc(cat.name)}</strong>
      <small>${cat.productCount || 0} products</small>
    </a>`).join(''));

  // ---- featured businesses
  fill(el('featured-businesses'), (data.featuredBusinesses || []).length
    ? data.featuredBusinesses.map(businessCardHTML).join('')
    : emptyState('No businesses published yet', 'Business applications are reviewed by administrators before they appear here.', 'Apply to list yours', '/register'));

  // ---- products
  fill(el('popular-products'), (data.popularProducts || []).length
    ? data.popularProducts.map(productCardHTML).join('')
    : emptyState('No products listed yet', 'Approved businesses publish products from their workspace and they appear here immediately.', 'Open the shop', '/shop'));

  fill(el('new-arrivals'), (data.newArrivals || []).length
    ? data.newArrivals.map(productCardHTML).join('')
    : emptyState('Nothing new yet', 'New product listings will appear here as businesses add them.', null, null));

  // ---- services
  fill(el('recommended-services'), (data.recommendedServices || []).length
    ? data.recommendedServices.map(serviceCardHTML).join('')
    : emptyState('No services bookable yet', 'Providers publish services from the business workspace and customers book them here.', 'Browse services', '/services'));

  // ---- verified businesses
  fill(el('verified-businesses'), (data.verifiedBusinesses || []).length
    ? data.verifiedBusinesses.map(businessCardHTML).join('')
    : emptyState('No verified businesses yet', 'Administrators verify business profiles after reviewing their applications.', null, null));

  // ---- transport modes
  const modes = data.transport && Array.isArray(data.transport.categories) ? data.transport.categories : [];
  fill(el('transport-modes'), modes.slice(0, 4).map((item) => {
    const mode = typeof item === 'string' ? { name: item } : item;
    return `<div class="transport-mode"><strong>${esc(mode.name || mode.label || 'Transport')}</strong><small>${esc(mode.description || mode.blurb || 'Available on request')}</small></div>`;
  }).join('') || '<div class="transport-mode"><strong>Rides &amp; parcels</strong><small>Request in seconds</small></div>');

  // ---- destinations
  fill(el('destinations'), (data.destinations || []).map((place) => `
    <a class="cat-tile" href="/businesses?location=${encodeURIComponent(place)}">
      <span class="cat-icon" aria-hidden="true">📍</span>
      <strong>${esc(place)}</strong>
      <small>Businesses nearby</small>
    </a>`).join('') || '<p class="muted">Locations appear as businesses publish their addresses.</p>');
}

// hero search
const form = el('hero-search');
if (form) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const params = new URLSearchParams();
    const term = el('hero-q').value.trim();
    const place = el('hero-location').value;
    if (term) params.set('q', term);
    if (place) params.set('location', place);
    window.location.href = `/shop?${params.toString()}`;
  });
}

load();
