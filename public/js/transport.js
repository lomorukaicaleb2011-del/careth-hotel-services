import {
  api, bootPage, initShop, money, esc, toast, businessCardHTML, emptyState, rememberCurrency,
} from './api.js';

bootPage();
initShop();

const el = (id) => document.getElementById(id);
let currency = 'UGX';

function requireSignIn() {
  toast('Please sign in to continue.', 'info');
  window.location.href = '/login?next=/transport';
}

function renderCategories(data) {
  currency = data.currency || currency;
  const select = el('r-category');
  const categories = Array.isArray(data.categories) ? data.categories : [];
  el('transport-categories').innerHTML = categories.length
    ? categories.map((cat) => `
      <article class="card tcat-card">
        <div class="tcat-icon" aria-hidden="true">${esc(cat.icon || '🚐')}</div>
        <h3>${esc(cat.name || cat.slug)}</h3>
        <p class="muted">${esc(cat.description || cat.desc || 'Book this transport option and get matched with an approved provider.')}</p>
        <div class="tcat-foot">
          <span class="muted small">From <strong>${money(cat.baseCents || 0, currency)}</strong></span>
          <button class="btn btn-light btn-sm" type="button" data-pick-category="${esc(cat.slug)}">Request</button>
        </div>
      </article>`).join('')
    : emptyState('Transport options coming soon', 'Administrators have not published transport categories yet.', 'Browse services', '/services');

  if (select && categories.length) {
    select.innerHTML = categories.map((cat) => `<option value="${esc(cat.slug)}">${esc(cat.name || cat.slug)}</option>`).join('');
  }

  el('transport-categories').addEventListener('click', (event) => {
    const button = event.target.closest('[data-pick-category]');
    if (!button) return;
    select.value = button.dataset.pickCategory;
    document.getElementById('request').scrollIntoView({ behavior: 'smooth' });
    el('r-pickup').focus();
  });
}

function renderProviders(data) {
  const providers = Array.isArray(data.providers) ? data.providers : [];
  el('provider-count').textContent = providers.length
    ? `${providers.length} approved provider${providers.length === 1 ? '' : 's'} available`
    : 'No transport providers approved yet';
  el('providers').innerHTML = providers.length
    ? providers.map(businessCardHTML).join('')
    : emptyState('No providers yet', 'Approved drivers and couriers will appear here once onboarded.', 'Apply to drive', '#driver-form');
}

async function load() {
  try {
    const data = await api('/market/transport');
    rememberCurrency(data.currency);
    currency = data.currency || currency;
    renderCategories(data);
    renderProviders(data);
  } catch (error) {
    el('provider-count').textContent = 'Could not load transport options';
    el('transport-categories').innerHTML = emptyState('Transport unavailable', error.message, 'Try again', '/transport');
  }
}

el('request-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const note = el('request-result');
  const form = event.currentTarget;
  const payload = {
    category: form.category.value,
    pickup: form.pickup.value.trim(),
    destination: form.destination.value.trim(),
    when: form.when.value || undefined,
    passengers: Number(form.passengers.value) || 1,
    notes: form.notes.value.trim(),
  };
  if (!payload.pickup || !payload.destination) {
    note.textContent = 'Add both a pickup point and a destination.';
    note.className = 'form-note err';
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  note.textContent = 'Submitting your request…';
  note.className = 'form-note';
  try {
    const data = await api('/market/transport/requests', { method: 'POST', body: payload });
    const ref = data.request && data.request.reference;
    note.innerHTML = `Request received${ref ? ` · <strong>${esc(ref)}</strong>` : ''}. We will match a provider and update <a href="/account">your account</a>.`;
    note.className = 'form-note ok';
    form.reset();
    toast('Transport request submitted', 'success');
  } catch (error) {
    if (error.status === 401) return requireSignIn();
    note.textContent = error.message || 'Could not submit your request.';
    note.className = 'form-note err';
  } finally {
    button.disabled = false;
  }
});

el('driver-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const note = el('driver-result');
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  note.textContent = 'Submitting application…';
  note.className = 'form-note';
  try {
    await api('/market/transport/driver-applications', {
      method: 'POST',
      body: {
        fullName: form.fullName.value.trim(),
        phone: form.phone.value.trim(),
        vehicle: form.vehicle.value.trim(),
        plate: form.plate.value.trim(),
        category: form.category.value,
        licence: form.licence.value.trim(),
      },
    });
    note.textContent = 'Application received. Administrators review driver applications before activation.';
    note.className = 'form-note ok';
    form.reset();
    toast('Driver application submitted', 'success');
  } catch (error) {
    if (error.status === 401) return requireSignIn();
    note.textContent = error.message || 'Could not submit your application.';
    note.className = 'form-note err';
  } finally {
    button.disabled = false;
  }
});

load();
