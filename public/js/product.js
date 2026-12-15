import {
  api, bootPage, initShop, money, esc, stars, date, productCardHTML, emptyState, rememberCurrency,
} from './api.js';

bootPage();
initShop();

const el = (id) => document.getElementById(id);
const id = new URLSearchParams(window.location.search).get('id');

function variationList(variations, currency) {
  if (!Array.isArray(variations) || !variations.length) return '';
  return `
    <div class="variations">
      <h3>Options</h3>
      <div class="chip-row">
        ${variations.map((item) => {
          const label = typeof item === 'string' ? item : (item.name || item.label || item.value || 'Option');
          const extra = item && typeof item === 'object' && item.priceCents != null ? ` · ${money(item.priceCents, currency)}` : '';
          return `<span class="chip">${esc(label)}${esc(extra)}</span>`;
        }).join('')}
      </div>
    </div>`;
}

function reviewList(reviews) {
  if (!Array.isArray(reviews) || !reviews.length) {
    return '<p class="muted">No reviews yet for this seller. Reviews can be left by customers after an order.</p>';
  }
  return reviews.map((review) => `
    <article class="review">
      <div class="review-head">${stars(Number(review.rating) || 0)} <span class="muted small">${esc(date(review.createdAt))}</span></div>
      <p>${esc(review.comment || 'Rated by a BrightPath customer.')}</p>
    </article>`).join('');
}

async function load() {
  if (!id) {
    el('product-view').innerHTML = emptyState('Product not specified', 'Open a product from the shop to see its details.', 'Go to shop', '/shop');
    return;
  }
  el('product-view').innerHTML = '<p class="muted">Loading product…</p>';

  let data;
  try {
    data = await api(`/market/products/${encodeURIComponent(id)}`);
  } catch (error) {
    el('product-view').innerHTML = emptyState('Product not available', error.message, 'Browse the shop', '/shop');
    return;
  }

  rememberCurrency(data.currency);
  const p = data.product || {};
  document.title = `${p.name || 'Product'} — BrightPath Marketplace`;
  el('crumb-name').textContent = p.name || 'Product';

  const onSale = p.compareAtCents > p.priceCents;
  const outOfStock = Number(p.stock) === 0;

  el('product-view').innerHTML = `
    <div class="product-detail">
      <div class="pd-media art art-${esc(p.art || 'retail')}">
        ${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" />` : `<span class="pd-art" aria-hidden="true">${esc(p.art || '🛍️')}</span>`}
        <div class="pd-badges">
          ${p.preview ? '<span class="pill pill-preview">Preview</span>' : ''}
          ${onSale ? '<span class="pill pill-sale">Offer</span>' : ''}
        </div>
      </div>

      <div class="pd-info">
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <span class="pill">${esc(p.categoryName || 'Marketplace')}</span>
          ${p.location ? `<span class="pill pill-quiet">📍 ${esc(p.location)}</span>` : ''}
        </div>
        <h1>${esc(p.name || 'Product')}</h1>
        <p class="muted">Sold by <a href="/business?id=${encodeURIComponent(p.businessSlug || '')}">${esc(p.businessName || 'BrightPath seller')}</a></p>

        <div class="pd-price">
          <strong>${money(p.priceCents, data.currency)}</strong>
          ${onSale ? `<span class="was">${money(p.compareAtCents, data.currency)}</span>` : ''}
        </div>

        <p class="stock ${outOfStock ? 'out' : 'in'}">
          ${outOfStock ? 'Out of stock' : `In stock · ${Number(p.stock)} available`}
        </p>

        <p class="pd-desc">${esc(data.description || 'No description provided by the seller yet.')}</p>

        ${variationList(data.variations, data.currency)}

        <div class="pd-actions">
          <button class="btn btn-primary btn-lg" data-add-cart="${esc(p.id)}" ${outOfStock ? 'disabled' : ''}>${outOfStock ? 'Sold out' : 'Add to cart'}</button>
          <button class="icon-btn wish" data-wishlist="${esc(p.id)}" aria-label="Save to wishlist" title="Save to wishlist">♡</button>
          <a class="btn btn-light btn-lg" href="/business?id=${encodeURIComponent(p.businessSlug || '')}">Visit seller</a>
        </div>

        <div class="pd-trust">
          <div><strong>Admin-approved seller</strong><small>Profiles are reviewed before publishing.</small></div>
          <div><strong>Order tracking</strong><small>Follow your order in your account.</small></div>
          <div><strong>Support</strong><small>Open a support request any time.</small></div>
        </div>
      </div>
    </div>

    <section class="section-tight">
      <div class="two-col">
        <div class="card">
          <h2>Seller</h2>
          <p><strong>${esc(p.businessName || 'BrightPath seller')}</strong></p>
          ${p.location ? `<p class="muted">📍 ${esc(p.location)}</p>` : ''}
          <p class="muted">Seller rating: ${stars(Number(data.rating && data.rating.average) || 0)} ${data.rating && data.rating.count ? `(${data.rating.count} reviews)` : ''}</p>
          <a class="btn btn-navy btn-sm" href="/business?id=${encodeURIComponent(p.businessSlug || '')}">View business profile</a>
        </div>
        <div class="card">
          <h2>Reviews</h2>
          ${reviewList(data.reviews)}
        </div>
      </div>
    </section>`;

  if (Array.isArray(data.related) && data.related.length) {
    el('related').innerHTML = data.related.map(productCardHTML).join('');
    el('related-section').hidden = false;
  }
}

load();
