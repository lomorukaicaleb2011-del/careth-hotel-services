/* BrightPath frontend kit — shared by every page. */

const CART_KEY = 'bp.cart.v2';
const WISHLIST_KEY = 'bp.wishlist.v2';
const CURRENCY_KEY = 'bp.currency';

export const CATEGORY_ICONS = {
  electronics: '📱', fashion: '👗', home: '🛋️', food: '🥬', beauty: '💅',
  automotive: '🚗', transport: '🚚', property: '🏠', construction: '🧱',
  professional: '💼', education: '🎓', business: '📊', cleaning: '🧽',
  agriculture: '🌾', retail: '🏬',
};

/* --------------------------------- api --------------------------------- */

export async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || 'Something went wrong. Please try again.');
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return payload;
}

export async function session() {
  try {
    return await api('/session');
  } catch {
    return { authenticated: false };
  }
}

/* ------------------------------- formatting ------------------------------- */

export function currency() {
  return localStorage.getItem(CURRENCY_KEY) || 'UGX';
}

export function rememberCurrency(code) {
  if (code) localStorage.setItem(CURRENCY_KEY, code);
}

export function money(cents, code) {
  const value = (Number(cents) || 0) / 100;
  const iso = code || currency();
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: iso,
      maximumFractionDigits: iso === 'UGX' ? 0 : 2,
      minimumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${iso} ${value.toLocaleString()}`;
  }
}

export function date(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function day(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
}

export const queryParam = (name) => new URLSearchParams(window.location.search).get(name);

export const iconFor = (slug) => CATEGORY_ICONS[slug] || '🧭';

export const initials = (name) => String(name || 'BP')
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((word) => word[0].toUpperCase())
  .join('');

/* --------------------------------- toast --------------------------------- */

export function toast(message, kind = 'ok') {
  let host = document.querySelector('.toast-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toast-host';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const node = document.createElement('div');
  node.className = `toast toast-${kind}`;
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => node.classList.add('toast-out'), 3200);
  setTimeout(() => node.remove(), 3800);
}

export function statusPill(status) {
  const value = String(status || 'pending').toLowerCase();
  const tone = ['completed', 'delivered', 'confirmed', 'approved', 'active', 'paid'].includes(value) ? 'ok'
    : ['cancelled', 'rejected', 'failed', 'refunded', 'declined'].includes(value) ? 'bad'
      : ['pending', 'requested', 'awaiting', 'review', 'submitted'].includes(value) ? 'warn' : 'info';
  return `<span class="pill pill-${tone}">${esc(value.replace(/_/g, ' '))}</span>`;
}

/* --------------------------------- cart --------------------------------- */

export function getCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((row) => row && row.productId) : [];
  } catch {
    return [];
  }
}

function saveCart(rows) {
  localStorage.setItem(CART_KEY, JSON.stringify(rows));
  paintCartCount();
}

export function cartCount() {
  return getCart().reduce((total, row) => total + (Number(row.qty) || 0), 0);
}

export function cartTotal() {
  return getCart().reduce((total, row) => total + (Number(row.qty) || 0) * (Number(row.priceCents) || 0), 0);
}

export function addToCart(product, qty = 1) {
  const rows = getCart();
  const existing = rows.find((row) => row.productId === product.id);
  const amount = Math.max(1, Number(qty) || 1);
  if (existing) existing.qty = Math.min(999, existing.qty + amount);
  else {
    rows.push({
      productId: product.id,
      name: product.name,
      priceCents: product.priceCents,
      businessId: product.businessId,
      businessName: product.businessName,
      art: product.art,
      categorySlug: product.categorySlug,
      qty: amount,
      variation: product.variation || '',
    });
  }
  saveCart(rows);
  return rows;
}

export function setCartQty(productId, qty) {
  const rows = getCart().map((row) => (row.productId === productId ? { ...row, qty: Math.max(0, Math.min(999, Number(qty) || 0)) } : row));
  saveCart(rows.filter((row) => row.qty > 0));
}

export function removeFromCart(productId) {
  saveCart(getCart().filter((row) => row.productId !== productId));
}

export function clearCart() {
  saveCart([]);
}

export function paintCartCount() {
  const count = cartCount();
  document.querySelectorAll('[data-cart-count]').forEach((node) => {
    node.textContent = String(count);
    node.classList.toggle('is-empty', count === 0);
  });
}

/* -------------------------------- wishlist -------------------------------- */

export function localWishlist() {
  try {
    const parsed = JSON.parse(localStorage.getItem(WISHLIST_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function wishlistIds() {
  const local = localWishlist().map((row) => row.id || row.productId);
  const current = await session();
  if (!current.authenticated) return local;
  try {
    const data = await api('/account/wishlist');
    return data.items.map((row) => row.id);
  } catch {
    return local;
  }
}

export async function toggleWishlist(productId) {
  const current = await session();
  if (!current.authenticated) {
    const rows = localWishlist();
    const exists = rows.some((row) => (row.id || row.productId) === productId);
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(exists ? rows.filter((row) => (row.id || row.productId) !== productId) : [...rows, { id: productId }]));
    toast(exists ? 'Removed from your saved list' : 'Saved on this device — sign in to keep it everywhere', 'info');
    return !exists;
  }
  const ids = await wishlistIds();
  if (ids.includes(productId)) {
    await api(`/account/wishlist/${productId}`, { method: 'DELETE' });
    toast('Removed from your wishlist', 'info');
    return false;
  }
  await api('/account/wishlist', { method: 'POST', body: { productId } });
  toast('Saved to your wishlist');
  return true;
}

/* --------------------------------- cards --------------------------------- */

export function stars(average) {
  const value = Math.round((Number(average) || 0) * 2) / 2;
  const full = Math.floor(value);
  const half = value - full >= 0.5;
  return `${'★'.repeat(full)}${half ? '⯨' : ''}${'☆'.repeat(Math.max(0, 5 - full - (half ? 1 : 0)))}`;
}

export function productCardHTML(product) {
  const p = product;
  const discount = p.compareAtCents > p.priceCents && p.compareAtCents > 0
    ? Math.round(((p.compareAtCents - p.priceCents) / p.compareAtCents) * 100) : 0;
  const url = `/product?id=${encodeURIComponent(p.id)}`;
  return `
    <article class="pcard" data-product="${esc(p.id)}">
      <a class="pcard-media art art-${esc(p.art || p.categorySlug || 'retail')}" href="${url}" aria-label="${esc(p.name)}">
        <span class="art-glyph" aria-hidden="true">${iconFor(p.categorySlug)}</span>
        <span class="badge-stack">
          ${discount ? `<span class="badge badge-offer">−${discount}%</span>` : ''}
          ${p.preview ? '<span class="badge badge-preview">Preview</span>' : ''}
          ${p.stock === 0 ? '<span class="badge badge-out">Sold out</span>' : ''}
        </span>
      </a>
      <div class="pcard-body">
        <p class="pcard-cat">${esc(p.categoryName || 'Marketplace')}</p>
        <h3 class="pcard-title"><a href="${url}">${esc(p.name)}</a></h3>
        <p class="pcard-meta">${esc(p.businessName)}${p.location ? ` · ${esc(p.location)}` : ''}</p>
        <div class="pcard-price">
          <strong>${money(p.priceCents)}</strong>
          ${p.compareAtCents > p.priceCents ? `<s>${money(p.compareAtCents)}</s>` : ''}
        </div>
        <div class="pcard-foot">
          <button class="btn btn-primary btn-sm" data-add-cart="${esc(p.id)}" ${p.stock === 0 ? 'disabled' : ''}>${p.stock === 0 ? 'Sold out' : 'Add to cart'}</button>
          <button class="icon-btn wish" data-wishlist="${esc(p.id)}" aria-label="Save ${esc(p.name)} to wishlist" title="Save to wishlist">♡</button>
        </div>
      </div>
    </article>`;
}

export function serviceCardHTML(service) {
  const s = service;
  return `
    <article class="scard">
      <div class="scard-top">
        <span class="scard-icon" aria-hidden="true">${esc(s.icon || '✨')}</span>
        <div>
          <p class="pcard-cat">${esc(s.categoryName)}</p>
          <h3 class="scard-title">${esc(s.name)}</h3>
        </div>
      </div>
      <p class="scard-desc">${esc(s.description)}</p>
      <p class="scard-meta">${esc(s.businessName)}${s.location ? ` · ${esc(s.location)}` : ''}</p>
      <div class="scard-foot">
        <div class="scard-price">
          <strong>${money(s.priceCents)}</strong>
          <small>/${esc(s.priceUnit || 'visit')}</small>
        </div>
        <button class="btn btn-navy btn-sm" data-book-service="${esc(s.id)}">Book now</button>
      </div>
      ${s.preview ? '<p class="preview-note">Preview listing · sample provider</p>' : ''}
    </article>`;
}

export function businessCardHTML(business) {
  const b = business;
  const url = `/business?id=${encodeURIComponent(b.slug || b.id)}`;
  return `
    <article class="bcard">
      <a class="bcard-cover art art-${esc(b.art || b.categorySlug || 'retail')}" href="${url}" aria-label="${esc(b.name)}">
        <span class="bcard-logo">${esc(initials(b.name))}</span>
        ${b.verified ? '<span class="badge badge-verified">✔ Verified</span>' : ''}
        ${b.preview ? '<span class="badge badge-preview">Preview</span>' : ''}
      </a>
      <div class="bcard-body">
        <p class="pcard-cat">${esc(b.categoryName)}</p>
        <h3 class="bcard-title"><a href="${url}">${esc(b.name)}</a></h3>
        <p class="bcard-meta">${b.location ? `📍 ${esc(b.location)}` : 'Location not set'}</p>
        <p class="bcard-desc">${esc(b.description)}</p>
        <div class="bcard-foot">
          <span class="rating">${b.ratingCount ? `${stars(b.rating)} <b>${b.rating}</b> <small>(${b.ratingCount})</small>` : '<small>No reviews yet</small>'}</span>
          <span class="counts">${b.productCount} products · ${b.serviceCount} services</span>
        </div>
        <a class="btn btn-ghost btn-sm block" href="${url}">View business</a>
      </div>
    </article>`;
}

export function sectionHead(title, subtitle, link, linkLabel) {
  return `
    <div class="section-head">
      <div>
        <h2>${esc(title)}</h2>
        ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
      </div>
      ${link ? `<a class="section-link" href="${link}">${esc(linkLabel || 'See all')} <span aria-hidden="true">→</span></a>` : ''}
    </div>`;
}

export function emptyState(title, body, cta, ctaLink) {
  return `<div class="empty">
    <span class="empty-icon" aria-hidden="true">🌱</span>
    <h3>${esc(title)}</h3>
    <p>${esc(body)}</p>
    ${cta ? `<a class="btn btn-primary" href="${ctaLink}">${esc(cta)}</a>` : ''}
  </div>`;
}

export function skeletonCards(count = 4, kind = 'pcard') {
  return Array.from({ length: count }, () => `<div class="skeleton ${kind}"></div>`).join('');
}

/* --------------------------------- header --------------------------------- */

export async function mountTopbar(target = '#topbar') {
  const node = document.querySelector(target);
  if (!node) return { authenticated: false };
  const current = await session();
  const path = window.location.pathname;
  const links = [
    ['/shop', 'Shop'],
    ['/businesses', 'Businesses'],
    ['/services', 'Services'],
    ['/transport', 'Transport'],
  ];
  const accountLinks = current.authenticated
    ? `<a class="btn btn-ghost btn-sm" href="/account">My account</a>
       ${current.businessId ? '<a class="btn btn-ghost btn-sm" href="/workspace">Workspace</a>' : ''}
       ${current.isAdmin ? '<a class="btn btn-navy btn-sm" href="/admin">Admin</a>' : ''}
       <button class="btn btn-quiet btn-sm" type="button" data-logout>Sign out</button>`
    : `<a class="btn btn-ghost btn-sm" href="/login">Sign in</a>
       <a class="btn btn-primary btn-sm" href="/register">Join free</a>`;

  node.innerHTML = `
    <div class="head-inner shell">
      <a class="brand" href="/" aria-label="BrightPath home">
        <span class="brand-mark" aria-hidden="true">B</span>
        <span class="brand-word">BrightPath<small>A brighter path to every opportunity</small></span>
      </a>
      <form class="head-search" role="search" data-search-form>
        <label class="sr-only" for="head-q">Search BrightPath</label>
        <input id="head-q" name="q" type="search" placeholder="Search products, services and businesses" autocomplete="off" />
        <button class="btn btn-navy btn-sm" type="submit">Search</button>
      </form>
      <nav class="head-nav" aria-label="Marketplace">
        ${links.map(([href, label]) => `<a href="${href}" ${path === href ? 'aria-current="page"' : ''}>${label}</a>`).join('')}
      </nav>
      <div class="head-actions">
        <a class="cart-link" href="/cart" aria-label="Shopping cart">
          <span aria-hidden="true">🛒</span><span class="cart-count" data-cart-count>0</span>
        </a>
        <span class="head-account">${accountLinks}</span>
        <button class="menu-btn" type="button" data-menu aria-expanded="false" aria-label="Open menu">☰</button>
      </div>
    </div>
    <div class="mobile-menu" data-mobile-menu hidden>
      <form class="head-search" role="search" data-search-form>
        <label class="sr-only" for="mobile-q">Search BrightPath</label>
        <input id="mobile-q" name="q" type="search" placeholder="Search products, services and businesses" />
        <button class="btn btn-navy btn-sm" type="submit">Go</button>
      </form>
      <nav aria-label="Marketplace">
        ${links.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}
        <a href="/cart">Cart</a>
        ${current.authenticated ? '<a href="/account">My account</a>' : '<a href="/login">Sign in</a>'}
        ${current.isAdmin ? '<a href="/admin">Admin console</a>' : ''}
      </nav>
    </div>`;

  node.querySelectorAll('[data-search-form]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const term = new FormData(form).get('q');
      window.location.href = `/shop?q=${encodeURIComponent(String(term || ''))}`;
    });
  });

  const logout = node.querySelector('[data-logout]');
  if (logout) {
    logout.addEventListener('click', async () => {
      await api(current.isAdmin ? '/auth/admin/auth/logout' : '/auth/logout', { method: 'POST' }).catch(() => {});
      window.location.href = '/';
    });
  }

  const menuBtn = node.querySelector('[data-menu]');
  const menu = node.querySelector('[data-mobile-menu]');
  if (menuBtn && menu) {
    menuBtn.addEventListener('click', () => {
      const open = menu.hasAttribute('hidden');
      menu.toggleAttribute('hidden', !open);
      menuBtn.setAttribute('aria-expanded', String(open));
    });
  }

  paintCartCount();
  return current;
}

export function mountFooter(target = '#footer') {
  const node = document.querySelector(target);
  if (!node) return;
  node.innerHTML = `
    <footer class="site-foot">
      <div class="shell foot-grid">
        <div class="foot-brand">
          <a class="brand" href="/"><span class="brand-mark" aria-hidden="true">B</span><span class="brand-word">BrightPath<small>A brighter path to business, services and opportunities</small></span></a>
          <p>Discover verified businesses, shop real products, book trusted services and run your business — all in one connected ecosystem.</p>
        </div>
        <div>
          <h4>Marketplace</h4>
          <a href="/shop">Shop products</a>
          <a href="/services">Book services</a>
          <a href="/businesses">Business directory</a>
          <a href="/transport">Transport &amp; delivery</a>
        </div>
        <div>
          <h4>For business</h4>
          <a href="/login">Business workspace</a>
          <a href="/register">List your business</a>
          <a href="/services">Offer a service</a>
          <a href="/transport">Become a driver</a>
        </div>
        <div>
          <h4>Account</h4>
          <a href="/account">My dashboard</a>
          <a href="/cart">Cart &amp; wishlist</a>
          <a href="/login">Sign in</a>
          <a href="/register">Create account</a>
        </div>
      </div>
      <div class="shell foot-base">
        <span>© ${new Date().getFullYear()} BrightPath. All rights reserved.</span>
        <span>A brighter path to every opportunity.</span>
      </div>
    </footer>`;
}

/* ------------------------------ interactions ------------------------------ */

let interactionsBound = false;

export function initShop() {
  if (interactionsBound) return;
  interactionsBound = true;

  document.addEventListener('click', async (event) => {
    const addBtn = event.target.closest('[data-add-cart]');
    if (addBtn) {
      event.preventDefault();
      addBtn.disabled = true;
      try {
        const data = await api(`/market/products/${encodeURIComponent(addBtn.dataset.addCart)}`);
        addToCart(data.product, Number(addBtn.dataset.qty) || 1);
        toast(`${data.product.name} added to your cart`);
      } catch (error) {
        toast(error.message, 'bad');
      } finally {
        addBtn.disabled = false;
      }
      return;
    }

    const wishBtn = event.target.closest('[data-wishlist]');
    if (wishBtn) {
      event.preventDefault();
      try {
        const saved = await toggleWishlist(wishBtn.dataset.wishlist);
        wishBtn.classList.toggle('is-saved', saved);
        wishBtn.textContent = saved ? '♥' : '♡';
      } catch (error) {
        toast(error.message, 'bad');
      }
      return;
    }

    const bookBtn = event.target.closest('[data-book-service]');
    if (bookBtn) {
      event.preventDefault();
      openBooking(bookBtn.dataset.bookService);
    }
  });

  document.querySelectorAll('[data-cart-count]').forEach(() => {});
  paintCartCount();

  if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

/* ------------------------------ booking modal ------------------------------ */

function bookingDialog() {
  let dialog = document.getElementById('booking-dialog');
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.id = 'booking-dialog';
  dialog.className = 'modal';
  dialog.innerHTML = `
    <form method="dialog" class="modal-card" data-booking-form>
      <header class="modal-head">
        <div>
          <p class="pcard-cat" data-booking-provider></p>
          <h2 data-booking-title>Book this service</h2>
        </div>
        <button class="icon-btn" value="close" aria-label="Close">✕</button>
      </header>
      <div class="modal-body">
        <div class="booking-summary" data-booking-summary></div>
        <label class="field"><span>Date &amp; time</span><input type="datetime-local" name="scheduledFor" required /></label>
        <label class="field"><span>Where is the service needed?</span><input name="address" required maxlength="300" placeholder="Area, street, landmark" /></label>
        <label class="field"><span>Notes for the provider (optional)</span><textarea name="notes" rows="3" maxlength="500" placeholder="Access details, preferences, anything useful"></textarea></label>
        <p class="form-note">The provider confirms your booking. You will see the status in your account.</p>
        <p class="form-error" data-booking-error hidden></p>
      </div>
      <footer class="modal-foot">
        <button class="btn btn-quiet" value="close" type="submit">Cancel</button>
        <button class="btn btn-primary" value="submit" type="submit" data-booking-submit>Request booking</button>
      </footer>
    </form>`;
  document.body.appendChild(dialog);
  return dialog;
}

export async function openBooking(serviceId) {
  const dialog = bookingDialog();
  const form = dialog.querySelector('[data-booking-form]');
  const error = dialog.querySelector('[data-booking-error]');
  error.hidden = true;
  dialog.dataset.serviceId = serviceId;
  dialog.querySelector('[data-booking-title]').textContent = 'Loading service…';
  dialog.querySelector('[data-booking-summary]').innerHTML = '';
  dialog.showModal();

  try {
    const data = await api(`/market/services/${encodeURIComponent(serviceId)}`);
    const s = data.service;
    dialog.querySelector('[data-booking-title]').textContent = s.name;
    dialog.querySelector('[data-booking-provider]').textContent = `${s.businessName}${s.location ? ` · ${s.location}` : ''}`;
    dialog.querySelector('[data-booking-summary]').innerHTML = `
      <div><span>Price</span><strong>${money(s.priceCents)} / ${esc(s.priceUnit)}</strong></div>
      <div><span>Duration</span><strong>${s.durationMinutes} min</strong></div>
      <div><span>Available</span><strong>${esc((s.availability || []).join(', ') || 'Ask provider')}</strong></div>`;
    const tomorrow = new Date(Date.now() + 86400000);
    tomorrow.setMinutes(0, 0, 0);
    form.elements.scheduledFor.value = tomorrow.toISOString().slice(0, 16);
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  }

  form.onsubmit = async (event) => {
    const submitter = event.submitter;
    if (!submitter || submitter.value === 'close') return;
    event.preventDefault();
    error.hidden = true;
    submitter.disabled = true;
    try {
      const body = {
        serviceId: dialog.dataset.serviceId,
        scheduledFor: form.elements.scheduledFor.value,
        address: form.elements.address.value,
        notes: form.elements.notes.value,
      };
      const result = await api('/market/service-bookings', { method: 'POST', body });
      dialog.close();
      toast(`Booking requested · ${result.booking.reference}`);
      if (window.location.pathname === '/account') setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      if (err.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
      }
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      submitter.disabled = false;
    }
  };
}

export function bootPage(options = {}) {
  initShop();
  mountTopbar(options.topbar || '#topbar');
  mountFooter(options.footer || '#footer');
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* offline shell is optional */ });
    });
  }
}
