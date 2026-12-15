import {
  bootPage, initShop, money, esc, toast, getCart, clearCart, cartCount, cartTotal, rememberCurrency,
  emptyState, statusPill, date, api, paintCartCount,
} from './api.js';

bootPage();
initShop();

const el = (id) => document.getElementById(id);

function groupByBusiness(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    const key = row.businessId || 'unknown';
    if (!groups.has(key)) groups.set(key, { businessId: row.businessId, businessName: row.businessName || 'BrightPath seller', items: [] });
    groups.get(key).items.push(row);
  });
  return Array.from(groups.values());
}

function renderGroups() {
  const rows = getCart();
  const groups = groupByBusiness(rows);

  el('co-count').textContent = String(cartCount());
  el('co-total').textContent = money(cartTotal());
  el('co-sellers').textContent = String(groups.length);

  if (!rows.length) {
    el('checkout-groups').innerHTML = emptyState('Nothing to check out', 'Add products to your cart before placing an order.', 'Go to shop', '/shop');
    el('place-order').disabled = true;
    return;
  }

  el('checkout-groups').innerHTML = `
    <h2>Items in this order</h2>
    ${groups.map((group) => `
      <div class="co-group">
        <h3>${esc(group.businessName)}</h3>
        <ul class="co-lines">
          ${group.items.map((item) => `
            <li>
              <span>${esc(item.name)} <span class="muted">× ${Number(item.qty) || 1}</span></span>
              <strong>${money((Number(item.qty) || 0) * (Number(item.priceCents) || 0))}</strong>
            </li>`).join('')}
        </ul>
      </div>`).join('')}`;
}

el('checkout-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const rows = getCart();
  const note = el('checkout-result');
  if (!rows.length) {
    note.textContent = 'Your cart is empty.';
    note.className = 'form-note err';
    return;
  }

  const groups = groupByBusiness(rows);
  const deliveryAddress = el('co-address').value.trim();
  const orderNote = el('co-note').value.trim();
  const paymentMethod = el('co-payment').value;
  const button = el('place-order');

  button.disabled = true;
  button.textContent = 'Placing order…';
  note.textContent = 'Confirming stock with each seller…';
  note.className = 'form-note';

  const placed = [];
  try {
    for (const group of groups) {
      const data = await api('/marketplace/orders', {
        method: 'POST',
        body: {
          businessId: group.businessId,
          items: group.items.map((item) => ({ productId: item.productId, qty: Number(item.qty) || 1 })),
          deliveryAddress,
          deliveryFeeCents: 0,
          note: orderNote,
          paymentMethod,
        },
      });
      placed.push({ reference: data.order && data.order.reference, businessName: group.businessName });
    }

    clearCart();
    paintCartCount();
    el('checkout-form').reset();

    note.innerHTML = `
      <strong>Order placed.</strong> ${placed.length} seller order${placed.length === 1 ? '' : 's'} created:
      <ul class="co-refs">${placed.map((entry) => `<li>${esc(entry.businessName)} — <strong>${esc(entry.reference || 'reference pending')}</strong></li>`).join('')}</ul>
      Track fulfilment and payment status in <a href="/account">your account</a>.`;
    note.className = 'form-note ok';
    el('checkout-groups').innerHTML = emptyState('Order confirmed', 'Your cart is now empty. Follow each seller order from your dashboard.', 'View my orders', '/account');
    toast('Order placed successfully', 'success');
  } catch (error) {
    note.textContent = placed.length
      ? `Part of your order was placed (${placed.map((entry) => entry.reference).join(', ')}), but a seller could not confirm the next group: ${error.message}`
      : (error.message || 'Could not place your order.');
    note.className = 'form-note err';
    if (placed.length) renderGroups();
  } finally {
    button.disabled = false;
    button.textContent = 'Place order';
  }
});

(async () => {
  try {
    const session = await api('/auth/session');
    rememberCurrency(session && session.currency);
  } catch { /* currency defaults */ }
  renderGroups();
})();
