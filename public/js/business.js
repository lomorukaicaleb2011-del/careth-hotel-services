import {
  api, bootPage, initShop, esc, toast, money, date, stars, productCardHTML, serviceCardHTML,
  emptyState, rememberCurrency, queryParam,
} from './api.js';

bootPage();
initShop();

const page = document.getElementById('page');
const businessId = queryParam('id');

function reviewList(reviews) {
  if (!Array.isArray(reviews) || !reviews.length) {
    return '<p class="muted">No customer reviews yet. Reviews can be posted by customers after an order or booking.</p>';
  }
  return reviews.map((review) => `
    <article class="review">
      <div class="review-head">${stars(Number(review.rating) || 0)} <span class="muted small">${esc(date(review.createdAt))}</span></div>
      <p>${esc(review.comment || 'Rated by a BrightPath customer.')}</p>
    </article>`).join('');
}

function hoursList(hours) {
  if (!hours) return '<p class="muted">Operating hours not published yet.</p>';
  if (typeof hours === 'string') return `<p>${esc(hours)}</p>`;
  return `<ul class="hours-list">${Object.entries(hours).map(([day, value]) => `<li><span>${esc(day)}</span><strong>${esc(value)}</strong></li>`).join('')}</ul>`;
}

async function render() {
  if (!businessId) {
    page.innerHTML = emptyState('No business selected', 'Choose a business from the directory to view its profile.', 'Browse businesses', '/businesses');
    return;
  }

  let data;
  try {
    data = await api(`/market/businesses/${encodeURIComponent(businessId)}`);
  } catch (error) {
    page.innerHTML = emptyState('Business unavailable', error.message, 'Browse the directory', '/businesses');
    return;
  }

  rememberCurrency(data.currency);
  const business = data.business || {};
  const rating = data.rating || {};
  document.title = `${business.name || 'Business'} — BrightPath`;
  document.getElementById('crumb-name').textContent = business.name || 'Business';

  page.innerHTML = `
    <section class="card profile-card">
      <div class="profile-cover art-${esc(business.art || 'retail')}">
        ${business.coverImage ? `<img src="${esc(business.coverImage)}" alt="" loading="lazy" />` : ''}
      </div>
      <div class="profile-body">
        <div class="profile-logo" aria-hidden="true">${esc(business.initials || (business.name || 'BP').slice(0, 2).toUpperCase())}</div>
        <div class="profile-main">
          <div class="row" style="gap:.5rem;flex-wrap:wrap">
            <span class="pill">${esc(business.categoryName || business.category || 'Marketplace')}</span>
            ${business.verified ? '<span class="pill pill-verified">✓ Verified</span>' : ''}
            ${business.preview ? '<span class="pill pill-preview">Preview listing</span>' : ''}
          </div>
          <h1>${esc(business.name || 'Business')}</h1>
          <p class="muted">📍 ${esc(business.location || 'BrightPath')} · ${stars(Number(rating.average) || 0)} ${rating.count ? `(${rating.count} reviews)` : '(new seller)'}</p>
          <p class="profile-desc">${esc(business.description || 'No description provided by the business yet.')}</p>
          <div class="btn-row">
            ${business.phone ? `<a class="btn btn-navy btn-sm" href="tel:${esc(business.phone)}">Call ${esc(business.phone)}</a>` : ''}
            ${business.email ? `<a class="btn btn-light btn-sm" href="mailto:${esc(business.email)}">Email</a>` : ''}
          </div>
        </div>
      </div>
    </section>

    <section class="section-tight">
      <div class="two-col">
        <div class="card">
          <h2>Operating hours</h2>
          ${hoursList(business.hours)}
        </div>
        <div class="card">
          <h2>Customer reviews</h2>
          ${reviewList(data.reviews)}
        </div>
      </div>
    </section>

    <section class="section-tight">
      <div class="section-head">
        <div><h2>Products</h2><p>${(data.products || []).length} product${(data.products || []).length === 1 ? '' : 's'} available from this seller.</p></div>
        <a class="section-link" href="/shop?business=${encodeURIComponent(business.id)}">View in shop <span aria-hidden="true">→</span></a>
      </div>
      ${(data.products || []).length
        ? `<div class="grid-products">${data.products.map(productCardHTML).join('')}</div>`
        : emptyState('No products listed', 'This business has not published products yet.', 'Browse other sellers', '/shop')}
    </section>

    <section class="section-tight">
      <div class="section-head">
        <div><h2>Services to book</h2><p>${(data.services || []).length} service${(data.services || []).length === 1 ? '' : 's'} available to book.</p></div>
        <a class="section-link" href="/services">All services <span aria-hidden="true">→</span></a>
      </div>
      ${(data.services || []).length
        ? `<div class="grid-services">${data.services.map(serviceCardHTML).join('')}</div>`
        : emptyState('No services listed', 'This business has not published bookable services yet.', 'Browse services', '/services')}
    </section>`;

  const canonical = `https://y6lh10daei.dev.onappjet.com/business?id=${encodeURIComponent(business.id || businessId)}`;
  let link = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  link.href = canonical;

  const jsonLd = document.createElement('script');
  jsonLd.type = 'application/ld+json';
  jsonLd.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: business.name || 'BrightPath business',
    description: business.description || '',
    address: business.location || '',
    url: canonical,
    telephone: business.phone || undefined,
    email: business.email || undefined,
    aggregateRating: rating.count
      ? { '@type': 'AggregateRating', ratingValue: Number(rating.average) || 0, reviewCount: rating.count }
      : undefined,
  });
  document.head.appendChild(jsonLd);
}

render();
