import {
  api, bootPage, money, esc, date, statusPill, toast, productCardHTML, emptyState, rememberCurrency, wishlistIds,
} from './api.js';

bootPage();

const el = (id) => document.getElementById(id);
const state = { data: null, tab: 'orders' };

function statCard(label, value, icon = '') {
  return `<div class="stat"><span class="stat-icon" aria-hidden="true">${icon}</span><strong>${esc(String(value))}</strong><span class="muted small">${esc(label)}</span></div>`;
}

function listOrEmpty(rows, render, title, note, ctaText, ctaHref) {
  if (!Array.isArray(rows) || !rows.length) return emptyState(title, note, ctaText, ctaHref);
  return `<div class="acct-list">${rows.map(render).join('')}</div>`;
}

function renderOrders(rows) {
  return listOrEmpty(rows, (order) => `
    <article class="acct-row">
      <div>
        <strong>${esc(order.reference || order.id)}</strong>
        <p class="muted small">${esc(order.businessName || 'BrightPath seller')} · ${esc(date(order.createdAt))}</p>
      </div>
      <div class="acct-meta">
        <strong>${money(order.totalCents || 0)}</strong>
        ${statusPill(order.status || 'pending')}
      </div>
    </article>`, 'No orders yet', 'Orders you place in the marketplace appear here with status updates.', 'Browse the shop', '/shop');
}

function renderBookings(rows) {
  return listOrEmpty(rows, (booking) => `
    <article class="acct-row">
      <div>
        <strong>${esc(booking.serviceName || booking.service || 'Service booking')}</strong>
        <p class="muted small">${esc(booking.providerName || booking.businessName || 'Service provider')}${booking.scheduledFor || booking.when ? ` · ${esc(date(booking.scheduledFor || booking.when))}` : ''}${booking.reference ? ` · ${esc(booking.reference)}` : ''}</p>
      </div>
      <div class="acct-meta">${statusPill(booking.status || 'requested')}</div>
    </article>`, 'No bookings yet', 'Book cleaning, repairs, transport, professional services and more from the service marketplace.', 'Browse services', '/services');
}

function renderTransport(rows) {
  return listOrEmpty(rows, (request) => `
    <article class="acct-row">
      <div>
        <strong>${esc(request.reference || request.id)} · ${esc(request.categoryName || request.category || 'Transport')}</strong>
        <p class="muted small">${esc(request.pickup || '')} → ${esc(request.destination || '')} · ${esc(date(request.createdAt))}</p>
      </div>
      <div class="acct-meta">
        <strong>${money(request.estimateCents || 0)}</strong>
        ${statusPill(request.status || 'requested')}
      </div>
    </article>`, 'No transport requests', 'Request a ride or parcel delivery and track matching here.', 'Request transport', '/transport');
}

function renderWishlist(items) {
  if (!Array.isArray(items) || !items.length) {
    return emptyState('Wishlist is empty', 'Tap the heart on any product to save it for later.', 'Discover products', '/shop');
  }
  return `<div class="grid-products">${items.map((row) => productCardHTML(row.product || row)).join('')}</div>`;
}

function renderPayments(rows) {
  return listOrEmpty(rows, (payment) => `
    <article class="acct-row">
      <div>
        <strong>${esc(payment.reference || payment.id)}</strong>
        <p class="muted small">${esc(payment.method || payment.provider || 'Payment')} · ${esc(date(payment.createdAt))}</p>
      </div>
      <div class="acct-meta">
        <strong>${money(payment.amountCents || 0)}</strong>
        ${statusPill(payment.status || 'pending')}
      </div>
    </article>`, 'No payments recorded', 'Payment records appear here once you place an order or book a service.', 'Start shopping', '/shop');
}

function renderNotifications(rows) {
  return listOrEmpty(rows, (item) => `
    <article class="acct-row">
      <div>
        <strong>${esc(item.title || 'Notification')}</strong>
        <p class="muted small">${esc(item.body || '')}</p>
      </div>
      <span class="muted small">${esc(date(item.createdAt))}</span>
    </article>`, 'Nothing new', 'Order, booking and account updates are delivered here.', 'Explore marketplace', '/');
}

function renderSupport(rows) {
  return listOrEmpty(rows, (ticket) => `
    <article class="acct-row">
      <div>
        <strong>${esc(ticket.subject || ticket.reference || 'Support request')}</strong>
        <p class="muted small">${esc(ticket.message || ticket.body || '')}</p>
      </div>
      <div class="acct-meta">${statusPill(ticket.status || 'open')}</div>
    </article>`, 'No support requests', 'Need help with an order or booking? Our support team responds from the administrator console.', 'Contact support', '/account?tab=support');
}

function paint(tab) {
  state.tab = tab;
  document.querySelectorAll('#acct-tabs .tab').forEach((button) => {
    button.classList.toggle('active', button.dataset.tab === tab);
    button.setAttribute('aria-selected', String(button.dataset.tab === tab));
  });
  const data = state.data || {};
  const views = {
    orders: () => renderOrders(data.orders),
    bookings: () => renderBookings(data.bookings),
    transport: () => renderTransport(data.transportRequests),
    wishlist: () => renderWishlist(data.wishlist),
    payments: () => renderPayments(data.payments),
    notifications: () => renderNotifications(data.notifications),
    support: () => renderSupport(data.tickets),
  };
  el('acct-panel').innerHTML = (views[tab] || views.orders)();
}

el('acct-tabs').addEventListener('click', (event) => {
  const button = event.target.closest('[data-tab]');
  if (button) paint(button.dataset.tab);
});

async function load() {
  el('acct-panel').innerHTML = '<p class="muted">Loading your dashboard…</p>';
  try {
    const data = await api('/account/dashboard');
    state.data = data;
    rememberCurrency(data.currency);
    if (data.user) el('acct-hello').textContent = `Welcome back, ${data.user.fullName || 'there'}`;
    const summary = data.summary || {};
    el('acct-stats').innerHTML = [
      statCard('Orders', summary.orders || 0, '🛒'),
      statCard('Open orders', summary.openOrders || 0, '📦'),
      statCard('Bookings', summary.bookings || 0, '🗓️'),
      statCard('Wishlist', summary.wishlist || 0, '♡'),
      statCard('Reviews', summary.reviews || 0, '⭐'),
    ].join('');
    paint(new URLSearchParams(window.location.search).get('tab') || 'orders');
  } catch (error) {
    el('acct-panel').innerHTML = emptyState('Could not load your dashboard', error.message, 'Sign in again', '/login?next=/account');
    toast('Dashboard unavailable', 'error');
  }
}

load();
