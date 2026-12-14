export async function api(path, { method = 'GET', body, headers } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = new Error((payload && payload.error) || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = payload && payload.code;
    throw error;
  }
  return payload;
}

export const money = (cents, currency = 'UGX') => {
  const amount = Number(cents || 0) / 100;
  try {
    return new Intl.NumberFormat('en-UG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
};

export const date = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function toast(message, kind = '') {
  let host = document.querySelector('.toast-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toast-host';
    document.body.appendChild(host);
  }
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => node.remove(), 5200);
}

export function statusPill(status) {
  const key = String(status || '').toLowerCase();
  return `<span class="pill ${esc(key)}">${esc(key.replace(/_/g, ' '))}</span>`;
}

export async function session() {
  try {
    return await api('/session');
  } catch {
    return { authenticated: false };
  }
}

export async function mountTopbar(target, options = {}) {
  const current = await session();
  const node = document.querySelector(target);
  if (!node) return current;
  const links = [`<a href="/">Marketplace</a>`];
  if (current.authenticated) {
    links.push(`<a href="/workspace">Workspace</a>`);
    if (current.isAdmin) links.push(`<a class="cta" href="/admin">Admin console</a>`);
    links.push(`<button type="button" data-logout>Sign out</button>`);
  } else {
    links.push(`<a href="/login">Sign in</a>`);
    links.push(`<a class="cta" href="/admin/login">Admin</a>`);
  }
  node.innerHTML = `
    <a class="brand" href="/">
      <span class="brand-mark">B</span>
      <span>BrightPath<small>A brighter path to every opportunity</small></span>
    </a>
    <nav>${links.join('')}</nav>`;
  const logout = node.querySelector('[data-logout]');
  if (logout) {
    logout.addEventListener('click', async () => {
      await api(current.isAdmin ? '/auth/admin/auth/logout' : '/auth/logout', { method: 'POST' });
      window.location.href = '/';
    });
  }
  return current;
}

export const queryParam = (name) => new URLSearchParams(window.location.search).get(name);
