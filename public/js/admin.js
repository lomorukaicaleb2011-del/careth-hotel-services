import { api, esc, money, date, statusPill, toast } from './api.js';

const TABS = [
  ['overview', 'Overview', '/admin/overview'],
  ['businesses', 'Businesses', '/admin/businesses'],
  ['staff', 'Staff applications', '/admin/staff-applications'],
  ['users', 'Accounts', '/admin/users'],
  ['orders', 'Orders', '/admin/orders'],
  ['bookings', 'Bookings', '/admin/bookings'],
  ['payments', 'Payments', '/admin/payments'],
  ['products', 'Products', '/admin/products'],
  ['deliveries', 'Deliveries', '/admin/deliveries'],
  ['support', 'Support', '/admin/tickets'],
  ['analytics', 'Analytics', '/admin/analytics'],
  ['automation', 'Automation', '/admin/automation'],
  ['settings', 'Settings', '/admin/settings'],
  ['admins', 'Administrators', '/admin/admins'],
  ['audit', 'Audit trail', '/admin/audit'],
];

const panel = document.getElementById('panel');
const tabsHost = document.getElementById('tabs');
let active = 'overview';
let admin = null;

const label = (key) => key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^./, (character) => character.toUpperCase());

function value(key, raw) {
  if (raw === null || raw === undefined || raw === '') return '<span class="muted">—</span>';
  if (/cents$/i.test(key)) return money(raw);
  if (/At$/.test(key) && typeof raw === 'string') return esc(date(raw));
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  if (key === 'status') return statusPill(raw);
  if (typeof raw === 'object') return esc(JSON.stringify(raw).slice(0, 120));
  return esc(String(raw).slice(0, 160));
}

const HIDE = new Set(['id', 'passwordHash', 'codeHash', 'tokenHash', 'ownerUserId', 'customerUserId', 'businessId', 'productId', 'orderId']);

function table(rows, columns) {
  if (!rows || !rows.length) return '<p class="small muted">Nothing here yet.</p>';
  const keys = columns || Object.keys(rows[0]).filter((key) => !HIDE.has(key)).slice(0, 7);
  return `<div class="table-wrap"><table>
    <thead><tr>${keys.map((key) => `<th>${esc(label(key))}</th>`).join('')}</tr></thead>
    <tbody>${rows
      .map((row) => `<tr>${keys.map((key) => `<td>${value(key, row[key])}</td>`).join('')}</tr>`)
      .join('')}</tbody></table></div>`;
}

function stats(metrics) {
  if (!metrics || typeof metrics !== 'object') return '';
  const entries = Object.entries(metrics).filter(([, raw]) => typeof raw === 'number' || typeof raw === 'string');
  if (!entries.length) return '';
  return `<div class="grid grid-4" style="margin-bottom:1rem">${entries
    .slice(0, 12)
    .map(([key, raw]) => `<div class="stat"><span>${esc(label(key))}</span><strong>${/cents$/i.test(key) ? money(raw) : esc(String(raw))}</strong></div>`)
    .join('')}</div>`;
}

function renderPayload(payload, config = {}) {
  if (payload === null || payload === undefined) return '<p class="small muted">No data.</p>';
  if (Array.isArray(payload)) return table(payload, config.columns);
  const blocks = [];
  if (payload.metrics) blocks.push(stats(payload.metrics));
  for (const [key, raw] of Object.entries(payload)) {
    if (key === 'metrics' || key === 'currency') continue;
    if (Array.isArray(raw) && raw.length && typeof raw[0] === 'object') {
      blocks.push(`<section class="card" style="margin-bottom:1rem"><h3>${esc(label(key))}</h3>${table(raw, config.columnsFor ? config.columnsFor(key) : null)}</section>`);
    } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      blocks.push(
        `<section class="card" style="margin-bottom:1rem"><h3>${esc(label(key))}</h3><div class="stack">${Object.entries(raw)
          .map(([innerKey, innerValue]) => `<div class="btn-row" style="justify-content:space-between"><span class="small muted">${esc(label(innerKey))}</span><span class="small">${value(innerKey, innerValue)}</span></div>`)
          .join('')}</div></section>`,
      );
    }
  }
  if (!blocks.length) blocks.push(`<section class="card">${table([payload])}</section>`);
  return blocks.join('');
}

function actions(tab, rows) {
  if (!Array.isArray(rows) || !rows.length) return '';
  if (tab === 'businesses') {
    return rows
      .map(
        (row) => `<div class="btn-row" style="margin-bottom:.4rem">
          <span class="small" style="min-width:180px">${esc(row.name)} <span class="muted">(${esc(row.status)})</span></span>
          <button class="btn small" data-act="business" data-id="${row.id}" data-status="approved" type="button">Approve</button>
          <button class="btn small ghost" data-act="business" data-id="${row.id}" data-status="rejected" type="button">Reject</button>
          <button class="btn small danger" data-act="business" data-id="${row.id}" data-status="suspended" type="button">Suspend</button>
        </div>`,
      )
      .join('');
  }
  if (tab === 'staff') {
    return rows
      .map(
        (row) => `<div class="btn-row" style="margin-bottom:.4rem">
          <span class="small" style="min-width:180px">#${row.id} · ${esc(row.position || 'staff')} <span class="muted">(${esc(row.status)})</span></span>
          <button class="btn small" data-act="staff" data-id="${row.id}" data-status="approved" type="button">Approve</button>
          <button class="btn small ghost" data-act="staff" data-id="${row.id}" data-status="rejected" type="button">Reject</button>
        </div>`,
      )
      .join('');
  }
  if (tab === 'payments') {
    return rows
      .map(
        (row) => `<div class="btn-row" style="margin-bottom:.4rem">
          <span class="small" style="min-width:180px">${esc(row.reference || row.id)} · ${money(row.amountCents)} <span class="muted">(${esc(row.status)})</span></span>
          <button class="btn small" data-act="payment" data-id="${row.id}" data-status="confirmed" type="button">Confirm</button>
          <button class="btn small ghost" data-act="payment" data-id="${row.id}" data-status="refunded" type="button">Refund</button>
        </div>`,
      )
      .join('');
  }
  if (tab === 'deliveries') {
    return rows
      .map(
        (row) => `<div class="btn-row" style="margin-bottom:.4rem">
          <span class="small" style="min-width:180px">#${row.id} · ${esc(row.status)} → ${esc(row.destination || '')}</span>
          <select data-driver="${row.id}" class="small" style="max-width:200px"><option value="">Assign driver…</option></select>
          <button class="btn small" data-act="assign" data-id="${row.id}" type="button">Assign</button>
          <button class="btn small ghost" data-act="delivery" data-id="${row.id}" data-status="delivered" type="button">Mark delivered</button>
        </div>`,
      )
      .join('');
  }
  if (tab === 'orders') {
    return rows
      .map(
        (row) => `<div class="btn-row" style="margin-bottom:.4rem">
          <span class="small" style="min-width:180px">${esc(row.reference || row.id)} <span class="muted">(${esc(row.status)})</span></span>
          ${['confirmed', 'completed', 'cancelled']
            .map((status) => `<button class="btn small ${status === 'cancelled' ? 'ghost' : ''}" data-act="order" data-id="${row.id}" data-status="${status}" type="button">${label(status)}</button>`)
            .join('')}
        </div>`,
      )
      .join('');
  }
  return '';
}

async function load(tab = active) {
  active = tab;
  tabsHost.querySelectorAll('button').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  const entry = TABS.find(([id]) => id === tab);
  panel.innerHTML = '<div class="card">Loading…</div>';
  try {
    const payload = await api(entry[2]);
    const arrays = Object.values(payload || {}).filter(Array.isArray);
    const primary = Array.isArray(payload) ? payload : arrays.sort((a, b) => b.length - a.length)[0] || [];
    panel.innerHTML = `
      ${renderPayload(payload)}
      ${actions(tab, primary) ? `<section class="card"><h3>Actions</h3>${actions(tab, primary)}</section>` : ''}
      ${tab === 'settings' ? settingsForm(payload) : ''}
      ${tab === 'admins' ? adminsForm() : ''}
      ${tab === 'support' ? supportForm(arrays.find((rows) => rows.length && rows[0].status)) : ''}`;
    wire(tab);
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      window.location.href = '/admin/login';
      return;
    }
    panel.innerHTML = `<div class="notice error">${esc(error.message)}</div>`;
  }
}

function settingsForm(payload) {
  const settings = payload.settings || payload;
  return `<section class="card" style="margin-top:1rem"><h3>Platform settings</h3>
    <div class="form-grid">
      ${['platformName', 'tagline', 'motto', 'supportEmail', 'currency']
        .map((key) => `<div class="field"><label for="set-${key}">${esc(label(key))}</label><input id="set-${key}" value="${esc(settings[key] || '')}" /></div>`)
        .join('')}
    </div>
    <button class="btn" id="save-settings" type="button">Save settings</button></section>`;
}

function adminsForm() {
  return `<section class="card" style="margin-top:1rem"><h3>Add an approved administrator</h3>
    <p class="small muted">Only the platform owner can change the administrator allowlist. Adding an email here does not grant access by itself: the account must still pass one-time code verification.</p>
    <div class="form-grid">
      <div class="field"><label for="admin-email">Email</label><input id="admin-email" type="email" /></div>
      <div class="field"><label for="admin-name">Full name</label><input id="admin-name" /></div>
      <div class="field"><label for="admin-role">Role</label><select id="admin-role"><option value="administrator">Administrator</option><option value="platform_owner">Platform owner</option></select></div>
    </div>
    <button class="btn" id="add-admin" type="button">Add to allowlist</button></section>`;
}

function supportForm(rows) {
  if (!rows || !rows.length) return '';
  return `<section class="card" style="margin-top:1rem"><h3>Reply to a support request</h3>
    <div class="form-grid">
      <div class="field"><label for="ticket-id">Request ID</label><input id="ticket-id" value="${esc(rows[0].id)}" /></div>
      <div class="field"><label for="ticket-body">Reply</label><input id="ticket-body" /></div>
    </div>
    <button class="btn" id="send-reply" type="button">Send reply</button></section>`;
}

function wire(tab) {
  panel.querySelectorAll('[data-act]').forEach((button) => {
    button.addEventListener('click', async () => {
      const id = button.dataset.id;
      try {
        if (button.dataset.act === 'business') {
          const reason = button.dataset.status === 'rejected' ? prompt('Reason for rejection (shown to the business owner):') || 'Not approved' : undefined;
          await api(`/admin/businesses/${id}`, { method: 'PATCH', body: { status: button.dataset.status, reason } });
        } else if (button.dataset.act === 'staff') {
          await api(`/admin/staff-applications/${id}`, { method: 'PATCH', body: { status: button.dataset.status } });
        } else if (button.dataset.act === 'payment') {
          await api(`/admin/payments/${id}`, { method: 'PATCH', body: { status: button.dataset.status } });
        } else if (button.dataset.act === 'order') {
          await api(`/admin/orders/${id}`, { method: 'PATCH', body: { status: button.dataset.status } });
        } else if (button.dataset.act === 'delivery') {
          await api(`/admin/deliveries/${id}`, { method: 'PATCH', body: { status: button.dataset.status } });
        } else if (button.dataset.act === 'assign') {
          const select = panel.querySelector(`[data-driver="${id}"]`);
          const driverUserId = Number(select && select.value);
          if (!driverUserId) {
            toast('Choose a driver first.', 'error');
            return;
          }
          await api(`/admin/deliveries/${id}/assign`, { method: 'PATCH', body: { driverUserId } });
        }
        toast('Updated.', 'ok');
        await load(tab);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });

  const saveSettings = panel.querySelector('#save-settings');
  if (saveSettings) {
    saveSettings.addEventListener('click', async () => {
      const body = {};
      for (const key of ['platformName', 'tagline', 'motto', 'supportEmail', 'currency']) {
        body[key] = panel.querySelector(`#set-${key}`).value;
      }
      try {
        await api('/admin/settings', { method: 'PUT', body });
        toast('Settings saved.', 'ok');
        await load(tab);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  }

  const addAdmin = panel.querySelector('#add-admin');
  if (addAdmin) {
    addAdmin.addEventListener('click', async () => {
      try {
        await api('/admin/admins', {
          method: 'POST',
          body: {
            email: panel.querySelector('#admin-email').value.trim(),
            fullName: panel.querySelector('#admin-name').value.trim(),
            role: panel.querySelector('#admin-role').value,
          },
        });
        toast('Administrator allowlist updated.', 'ok');
        await load(tab);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  }

  const sendReply = panel.querySelector('#send-reply');
  if (sendReply) {
    sendReply.addEventListener('click', async () => {
      try {
        await api(`/admin/tickets/${panel.querySelector('#ticket-id').value.trim()}/reply`, {
          method: 'POST',
          body: { body: panel.querySelector('#ticket-body').value.trim() },
        });
        toast('Reply sent.', 'ok');
        await load(tab);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  }
}

tabsHost.innerHTML = TABS.map(([id, title]) => `<button type="button" role="tab" data-tab="${id}">${title}</button>`).join('');
tabsHost.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => load(button.dataset.tab)));
document.getElementById('refresh').addEventListener('click', () => load(active));
document.getElementById('logout').addEventListener('click', async () => {
  await api('/auth/admin/auth/logout', { method: 'POST' });
  window.location.href = '/admin/login';
});

try {
  const data = await api('/auth/admin/auth/session');
  admin = data.admin;
  document.getElementById('admin-identity').textContent = `${data.admin.fullName} · ${data.admin.email} · ${data.admin.role} · session expires ${date(data.sessionExpiresAt)}`;
} catch {
  window.location.href = '/admin/login';
}

await load('overview');
