import { api, mountTopbar, esc, toast, statusPill } from './api.js';

const businessHost = document.getElementById('businesses');
const statsHost = document.getElementById('stats');
const categorySelect = document.getElementById('category');

await mountTopbar('#topbar');

function card(business) {
  const rating = business.rating ? `★ ${Number(business.rating).toFixed(1)}` : 'New';
  return `
    <article class="card">
      <div class="btn-row" style="justify-content:space-between">
        <h3 style="margin:0">${esc(business.name)}</h3>
        <span class="pill ${business.verified ? 'approved' : 'neutral'}">${business.verified ? 'Verified' : 'Listed'}</span>
      </div>
      <p class="small muted" style="margin:.35rem 0">${esc(business.category)} · ${esc(business.location || 'BrightPath')}</p>
      <p class="small">${esc((business.description || '').slice(0, 130))}${(business.description || '').length > 130 ? '…' : ''}</p>
      <div class="btn-row" style="justify-content:space-between;margin-top:.6rem">
        <span class="small muted">${esc(rating)} · ${business.productCount || 0} product(s)</span>
        <a class="btn small" href="/business?id=${encodeURIComponent(business.id)}">View</a>
      </div>
    </article>`;
}

async function loadBusinesses() {
  const params = new URLSearchParams();
  const q = document.getElementById('q').value.trim();
  const category = categorySelect.value;
  const location = document.getElementById('location').value.trim();
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  if (location) params.set('location', location);
  businessHost.innerHTML = '<div class="card">Loading businesses…</div>';
  try {
    const data = await api(`/public/businesses?${params.toString()}`);
    businessHost.innerHTML = data.businesses.length
      ? data.businesses.map(card).join('')
      : '<div class="card"><h3>No businesses match that search yet</h3><p class="small muted">Try a different category or location.</p></div>';
  } catch (error) {
    businessHost.innerHTML = `<div class="notice error">${esc(error.message)}</div>`;
  }
}

async function loadSummary() {
  try {
    const data = await api('/public/summary');
    statsHost.innerHTML = [
      ['Verified businesses', data.stats.businesses],
      ['Products listed', data.stats.products],
      ['Customers', data.stats.customers],
      ['Categories', data.stats.categories],
    ]
      .map(([label, value]) => `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`)
      .join('');
    categorySelect.innerHTML =
      '<option value="">All categories</option>' +
      data.categories.map((category) => `<option value="${esc(category.name)}">${esc(category.name)}</option>`).join('');
  } catch (error) {
    toast(error.message, 'error');
  }
}

document.getElementById('search-btn').addEventListener('click', loadBusinesses);
document.getElementById('q').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') loadBusinesses();
});

document.getElementById('ai-ask').addEventListener('click', async () => {
  const question = document.getElementById('ai-question').value.trim();
  const host = document.getElementById('ai-answer');
  if (!question) {
    toast('Type a question first.', 'error');
    return;
  }
  host.classList.remove('hidden');
  host.className = 'notice info';
  host.textContent = 'Thinking…';
  try {
    const data = await api('/ai/ask', { method: 'POST', body: { question } });
    host.className = 'notice info';
    host.textContent = data.answer;
  } catch (error) {
    host.className = 'notice error';
    host.textContent = error.status === 401 ? 'Sign in to ask about your own records.' : error.message;
  }
});

await loadSummary();
await loadBusinesses();
