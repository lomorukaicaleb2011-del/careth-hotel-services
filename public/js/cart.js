import {
  bootPage, initShop, money, esc, toast, getCart, setCartQty, removeFromCart, clearCart, cartTotal, cartCount,
  rememberCurrency, emptyState, paintCartCount,
} from './api.js';

bootPage();
initShop();

const el = (id) => document.getElementById(id);

function render() {
  const rows = getCart();
  const items = el('cart-items');

  if (!rows.length) {
    items.innerHTML = emptyState('Your cart is empty', 'Browse the marketplace and add products from approved sellers.', 'Explore the shop', '/shop');
  } else {
    items.innerHTML = `
      <div class="cart-list">
        ${rows.map((row) => `
          <article class="cart-row" data-product="${esc(row.productId)}">
            <div class="cart-art art-${esc(row.art || 'retail')}" aria-hidden="true">${esc(row.art || '🛍️')}</div>
            <div class="cart-info">
              <a class="cart-name" href="/product?id=${encodeURIComponent(row.productId)}">${esc(row.name)}</a>
              <p class="muted small">${esc(row.businessName || 'BrightPath seller')}${row.variation ? ` · ${esc(row.variation)}` : ''}</p>
              <p class="cart-unit">${money(row.priceCents)} each</p>
            </div>
            <div class="cart-qty">
              <button class="qty-btn" type="button" data-qty="${esc(row.productId)}" data-delta="-1" aria-label="Decrease quantity">−</button>
              <span aria-live="polite">${Number(row.qty) || 1}</span>
              <button class="qty-btn" type="button" data-qty="${esc(row.productId)}" data-delta="1" aria-label="Increase quantity">+</button>
            </div>
            <strong class="cart-line-total">${money((Number(row.qty) || 0) * (Number(row.priceCents) || 0))}</strong>
            <button class="link-btn" type="button" data-remove="${esc(row.productId)}">Remove</button>
          </article>`).join('')}
      </div>`;
  }

  el('sum-count').textContent = String(cartCount());
  el('sum-total').textContent = money(cartTotal());
  el('go-checkout').classList.toggle('is-disabled', !rows.length);
  el('go-checkout').setAttribute('aria-disabled', String(!rows.length));
  el('clear-cart').hidden = !rows.length;
  paintCartCount();
}

el('cart-items').addEventListener('click', (event) => {
  const qtyBtn = event.target.closest('[data-qty]');
  if (qtyBtn) {
    const row = getCart().find((item) => item.productId === qtyBtn.dataset.qty);
    if (!row) return;
    const next = (Number(row.qty) || 1) + Number(qtyBtn.dataset.delta);
    if (next <= 0) removeFromCart(row.productId);
    else setCartQty(row.productId, next);
    render();
    return;
  }
  const removeBtn = event.target.closest('[data-remove]');
  if (removeBtn) {
    removeFromCart(removeBtn.dataset.remove);
    toast('Item removed from cart', 'info');
    render();
  }
});

el('clear-cart').addEventListener('click', () => {
  clearCart();
  toast('Cart cleared', 'info');
  render();
});

el('go-checkout').addEventListener('click', (event) => {
  if (!getCart().length) {
    event.preventDefault();
    toast('Add something to your cart first', 'info');
  }
});

render();
