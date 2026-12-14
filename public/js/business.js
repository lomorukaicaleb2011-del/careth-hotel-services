import { api, mountTopbar, esc, toast, money, date, statusPill, queryParam } from './api.js';

const page = document.getElementById('page');
const businessId = queryParam('id');
const current = await mountTopbar('#topbar');

if (!businessId) {
  page.innerHTML = '<div class="notice error">No business selected. <a href="/">Back to the marketplace</a>.</div>';
} else {
  await render();
}

async function render() {
  let data;
  try {
    data = await api(`/public/businesses/${encodeURIComponent(businessId)}`);
  } catch (error) {
    page.innerHTML = `<div class="notice error">${esc(error.message)} <a href="/">Back to the marketplace</a></div>`;
    return;
  }

  const business = data.business;
  const cart = JSON.parse(localStorage.getItem(`bp_cart_${business.id}`) || '[]');

  page.innerHTML = `
    <section class="card">
      <div class="btn-row" style="justify-content:space-between">
        <div>
          <h1 style="margin-bottom:.2rem">${esc(business.name)}</h1>
          <p class="small muted" style="margin:0">${esc(business.category)} · ${esc(business.location || 'BrightPath')}</p>
        </div>
        <span class="pill ${business.verified ? 'approved' : 'neutral'}">${business.verified ? 'Verified business' : 'Listed'}</span>
      </div>
      <p style="margin-top:.8rem">${esc(business.description || '')}</p>
      <p class="small muted">${business.phone ? `Phone ${esc(business.phone)} · ` : ''}${esc(business.email || '')}</p>
    </section>

    <section class="grid grid-2" style="margin-top:1rem">
      <div class="card">
        <h2>Products</h2>
        <div class="grid" id="products">
          ${
            data.products.length
              ? data.products
                  .map(
                    (product) => `
            <div class="card tight">
              <div class="btn-row" style="justify-content:space-between">
                <strong>${esc(product.name)}</strong>
                <span class="mono">${money(product.priceCents, product.currency)}</span>
              </div>
              <p class="small muted" style="margin:.3rem 0">${esc(product.description || '')}</p>
              <div class="btn-row" style="justify-content:space-between">
                <span class="small ${product.available ? 'muted' : ''}" style="color:${product.available ? '' : 'var(--danger)'}">
                  ${product.available ? `${product.stock} in stock` : 'Out of stock'}
                </span>
                <button class="btn small" data-add="${product.id}" ${product.available ? '' : 'disabled'}>Add to cart</button>
              </div>
            </div>`,
                  )
                  .join('')
              : '<p class="small muted">No products listed yet.</p>'
          }
        </div>
      </div>

      <div class="card">
        <h2>Your cart</h2>
        <div id="cart"></div>
        <div class="divider"></div>
        <div class="field">
          <label for="address">Delivery address (leave blank to collect)</label>
          <input id="address" placeholder="Street, area, city" />
        </div>
        <div class="field">
          <label for="payment">Payment method</label>
          <select id="payment">
            <option value="mobile_money">Mobile money</option>
            <option value="cash">Cash on delivery</option>
            <option value="card">Card</option>
            <option value="bank">Bank transfer</option>
          </select>
        </div>
        <button class="btn gold" id="checkout" type="button">Place order</button>

        <div class="divider"></div>
        <h3>Book a service</h3>
        <div class="field">
          <label for="service">Service</label>
          <input id="service" placeholder="e.g. Plumbing repair" />
        </div>
        <div class="field">
          <label for="when">Preferred date and time</label>
          <input id="when" type="datetime-local" />
        </div>
        <div class="field">
          <label for="notes">Notes</label>
          <textarea id="notes" placeholder="What do you need?"></textarea>
        </div>
        <button class="btn" id="book" type="button">Request booking</button>
      </div>
    </section>

    <section class="card" style="margin-top:1rem">
      <h2>Reviews</h2>
      <div id="reviews"></div>
      ${
        current.authenticated && !current.isAdmin
          ? `<div class="divider"></div>
             <h3>Leave a review</h3>
             <div class="form-grid">
               <div class="field"><label for="rating">Rating</label>
                 <select id="rating">${[5, 4, 3, 2, 1].map((value) => `<option value="${value}">${value} star${value > 1 ? 's' : ''}</option>`).join('')}</select>
               </div>
               <div class="field"><label for="comment">Comment</label><input id="comment" /></div>
             </div>
             <button class="btn small" id="review" type="button">Submit review</button>`
          : ''
      }
    </section>`;

  document.getElementById('reviews').innerHTML = data.reviews.length
    ? data.reviews
        .map(
          (review) => `<div class="card tight" style="margin-bottom:.5rem">
            <div class="btn-row" style="justify-content:space-between">
              <strong>${esc(review.customer)}</strong>
              <span class="small muted">${'★'.repeat(review.rating)} · ${date(review.createdAt)}</span>
            </div>
            <p class="small" style="margin:.3rem 0 0">${esc(review.comment || '')}</p>
          </div>`,
        )
        .join('')
    : '<p class="small muted">No reviews yet.</p>';

  const renderCart = () => {
    const host = document.getElementById('cart');
    if (!cart.length) {
      host.innerHTML = '<p class="small muted">Your cart is empty.</p>';
      return;
    }
    host.innerHTML = cart
      .map(
        (line, index) => `
        <div class="btn-row" style="justify-content:space-between;margin-bottom:.4rem">
          <span class="small">${esc(line.name)} × ${line.qty}</span>
          <span class="btn-row">
            <span class="mono small">${money(line.priceCents * line.qty)}</span>
            <button class="btn small ghost" data-remove="${index}" type="button">Remove</button>
          </span>
        </div>`,
      )
      .join('');
    host.querySelectorAll('[data-remove]').forEach((button) => {
      button.addEventListener('click', () => {
        cart.splice(Number(button.dataset.remove), 1);
        save();
        renderCart();
      });
    });
  };
  const save = () => localStorage.setItem(`bp_cart_${business.id}`, JSON.stringify(cart));
  renderCart();

  page.querySelectorAll('[data-add]').forEach((button) => {
    button.addEventListener('click', () => {
      const product = data.products.find((item) => String(item.id) === button.dataset.add);
      if (!product) return;
      const existing = cart.find((line) => String(line.productId) === String(product.id));
      if (existing) existing.qty = Math.min(existing.qty + 1, product.stock);
      else cart.push({ productId: product.id, name: product.name, priceCents: product.priceCents, qty: 1 });
      save();
      renderCart();
      toast('Added to cart.', 'ok');
    });
  });

  document.getElementById('checkout').addEventListener('click', async () => {
    if (!current.authenticated) {
      window.location.href = '/login';
      return;
    }
    if (!cart.length) {
      toast('Your cart is empty.', 'error');
      return;
    }
    try {
      const order = await api('/marketplace/orders', {
        method: 'POST',
        body: {
          businessId: business.id,
          items: cart.map((line) => ({ productId: line.productId, qty: line.qty })),
          deliveryAddress: document.getElementById('address').value.trim(),
          paymentMethod: document.getElementById('payment').value,
        },
      });
      cart.length = 0;
      save();
      renderCart();
      toast(`Order ${order.order.reference} placed.`, 'ok');
      setTimeout(() => (window.location.href = '/workspace'), 900);
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  document.getElementById('book').addEventListener('click', async () => {
    if (!current.authenticated) {
      window.location.href = '/login';
      return;
    }
    try {
      await api('/marketplace/bookings', {
        method: 'POST',
        body: {
          businessId: business.id,
          service: document.getElementById('service').value.trim(),
          scheduledFor: document.getElementById('when').value,
          notes: document.getElementById('notes').value.trim(),
        },
      });
      toast('Booking request sent.', 'ok');
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  const reviewButton = document.getElementById('review');
  if (reviewButton) {
    reviewButton.addEventListener('click', async () => {
      try {
        await api('/marketplace/reviews', {
          method: 'POST',
          body: {
            businessId: business.id,
            rating: Number(document.getElementById('rating').value),
            comment: document.getElementById('comment').value.trim(),
          },
        });
        toast('Review published.', 'ok');
        await render();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  }
}
