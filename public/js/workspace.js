import { api, mountTopbar, esc, toast, money, date, statusPill } from './api.js';

const panel = document.getElementById('panel');
const tabsHost = document.getElementById('tabs');
const titleEl = document.getElementById('workspace-title');
const subtitleEl = document.getElementById('workspace-subtitle');

await mountTopbar('#topbar');

const label = (key) => key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const HIDE = new Set(['id', 'passwordHash', 'ownerUserId', 'customerUserId', 'businessId', 'tokenHash', 'codeHash']);

function cell(key, raw) {
  if (raw === null || raw === undefined || raw === '') return '<span class="muted">—</span>';
  if (/cents$/i.test(key)) return money(raw);
  if (/At$/.test(key)) return esc(date(raw));
  if (key === 'status') return statusPill(raw);
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  if (typeof raw === 'object') return esc(JSON.stringify(raw).slice(0, 90));
  return esc(String(raw).slice(0, 120));
}

function table(rows, keys) {
  if (!Array.isArray(rows) || !rows.length) return '<p class="small muted">Nothing here yet.</p>';
  const columns = keys || Object.keys(rows[0]).filter((key) => !HIDE.has(key)).slice(0, 6);
  return `<div class="table-wrap"><table><thead><tr>${columns.map((key) => `<th>${esc(label(key))}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${columns.map((key) => `<td>${cell(key, row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function metrics(list) {
  if (!list || typeof list !== 'object') return '';
  return `<div class="grid grid-4" style="margin-bottom:1rem">${Object.entries(list)
    .filter(([, raw]) => typeof raw === 'number' || typeof raw === 'string')
    .slice(0, 12)
    .map(([key, raw]) => `<div class="stat"><span>${esc(label(key))}</span><strong>${/cents$/i.test(key) ? money(raw) : esc(String(raw))}</strong></div>`)
    .join('')}</div>`;
}

function card(title, inner) {
  return `<section class="card" style="margin-bottom:1rem"><h3>${esc(title)}</h3>${inner}</section>`;
}

function field(id, name, type = 'text', extra = '') {
  return `<div class="field"><label for="${id}">${esc(name)}</label><input id="${id}" type="${type}" ${extra} /></div>`;
}

/* ---------------- customer / applicant view ---------------- */
async function renderAccount() {
  const context = await api('/account/context');
  titleEl.textContent = `Welcome, ${context.user.fullName}`;
  subtitleEl.textContent = `${context.user.email} · ${context.user.role}${context.business ? ` · ${context.business.name} (${context.business.status})` : ''}`;

  const links = [
    ['overview', 'Overview'],
    ['applications', 'Applications'],
    ['support', 'Support'],
    ['notifications', 'Notifications'],
  ];
  tabsHost.innerHTML = links.map(([id, title]) => `<button type="button" data-tab="${id}">${title}</button>`).join('');
  tabsHost.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => open(button.dataset.tab)));
  open('overview');

  async function open(tab) {
    tabsHost.querySelectorAll('button').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    panel.innerHTML = '<div class="card">Loading…</div>';
    const data = await api('/account/context');

    if (tab === 'overview') {
      panel.innerHTML = [
        card('Your orders', table(data.orders || [])),
        card('Your bookings', table(data.bookings || [])),
        card('Your support requests', table(data.tickets || [])),
        data.business ? card('Business snapshot', metrics(data.businessMetrics)) : '',
        `<div class="card"><a class="btn" href="/workspace?tab=business">Open workspace</a></div>`,
      ].join('');
    } else if (tab === 'applications') {
      panel.innerHTML = [
        card(
          'Apply to list your business',
          `<div class="form-grid">${field('biz-name', 'Business name')}${field('biz-category', 'Category')}${field('biz-city', 'City')}${field('biz-phone', 'Phone')}</div>
           <div class="field"><label for="biz-about">About the business</label><textarea id="biz-about" rows="3"></textarea></div>
           <button class="btn" id="apply-business" type="button">Submit application</button>`,
        ),
        card(
          'Apply for a staff position',
          `<div class="form-grid">${field('staff-position', 'Position')}${field('staff-department', 'Department')}</div>
           <div class="field"><label for="staff-note">Why should we approve you?</label><textarea id="staff-note" rows="3"></textarea></div>
           <button class="btn" id="apply-staff" type="button">Submit staff application</button>`,
        ),
      ].join('');
      panel.querySelector('#apply-business').addEventListener('click', async () => {
        try {
          await api('/marketplace/business-applications', {
            method: 'POST',
            body: {
              name: panel.querySelector('#biz-name').value.trim(),
              category: panel.querySelector('#biz-category').value.trim(),
              city: panel.querySelector('#biz-city').value.trim(),
              phone: panel.querySelector('#biz-phone').value.trim(),
              about: panel.querySelector('#biz-about').value.trim(),
            },
          });
          toast('Application submitted for review.', 'ok');
          await open('applications');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
      panel.querySelector('#apply-staff').addEventListener('click', async () => {
        try {
          await api('/staff-applications', {
            method: 'POST',
            body: {
              position: panel.querySelector('#staff-position').value.trim(),
              department: panel.querySelector('#staff-department').value.trim(),
              note: panel.querySelector('#staff-note').value.trim(),
            },
          });
          toast('Staff application submitted.', 'ok');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    } else if (tab === 'support') {
      panel.innerHTML = [
        card(
          'Open a support request',
          `<div class="field"><label for="ticket-subject">Subject</label><input id="ticket-subject" /></div>
           <div class="field"><label for="ticket-message">Message</label><textarea id="ticket-message" rows="3"></textarea></div>
           <button class="btn" id="send-ticket" type="button">Send request</button>`,
        ),
        card('Your requests', table(data.tickets || [])),
      ].join('');
      panel.querySelector('#send-ticket').addEventListener('click', async () => {
        try {
          await api('/account/tickets', {
            method: 'POST',
            body: {
              subject: panel.querySelector('#ticket-subject').value.trim(),
              message: panel.querySelector('#ticket-message').value.trim(),
            },
          });
          toast('Support request sent.', 'ok');
          await open('support');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    } else {
      panel.innerHTML = card('Notifications', table(data.notifications || []));
    }
  }
}

/* ---------------- business workspace view ---------------- */
async function renderBusiness() {
  const tabs = [
    ['dashboard', 'Dashboard'],
    ['products', 'Products'],
    ['pos', 'Point of sale'],
    ['orders', 'Orders'],
    ['bookings', 'Bookings'],
    ['deliveries', 'Deliveries'],
    ['staff', 'Staff'],
    ['tasks', 'Tasks'],
    ['expenses', 'Expenses'],
    ['analytics', 'Analytics'],
  ];

  const context = await api('/business/context');
  titleEl.textContent = context.business.name;
  subtitleEl.textContent = `${context.business.status} · ${context.business.category || 'General'} · ${context.business.city || '—'}`;
  tabsHost.innerHTML = tabs.map(([id, title]) => `<button type="button" data-tab="${id}">${title}</button>`).join('');
  tabsHost.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => open(button.dataset.tab)));
  open('dashboard');

  async function open(tab) {
    tabsHost.querySelectorAll('button').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    panel.innerHTML = '<div class="card">Loading…</div>';
    const data = await api('/business/context');

    if (tab === 'dashboard') {
      panel.innerHTML = [
        metrics(data.metrics),
        card('Recent orders', table((data.orders || []).slice(0, 6))),
        card('Low stock', table(data.lowStock || [])),
      ].join('');
    } else if (tab === 'products') {
      panel.innerHTML = [
        card(
          'Add a product',
          `<div class="form-grid">${field('p-name', 'Name')}${field('p-price', 'Price', 'number', 'step="0.01"')}${field('p-stock', 'Stock', 'number')}${field('p-sku', 'SKU')}</div>
           <button class="btn" id="add-product" type="button">Save product</button>`,
        ),
        card('Catalogue', table(data.products || [])),
      ].join('');
      panel.querySelector('#add-product').addEventListener('click', async () => {
        try {
          await api('/business/products', {
            method: 'POST',
            body: {
              name: panel.querySelector('#p-name').value.trim(),
              price: Number(panel.querySelector('#p-price').value),
              stock: Number(panel.querySelector('#p-stock').value),
              sku: panel.querySelector('#p-sku').value.trim(),
            },
          });
          toast('Product saved.', 'ok');
          await open('products');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    } else if (tab === 'pos') {
      const products = data.products || [];
      panel.innerHTML = [
        card(
          'Record a sale',
          `<div class="field"><label for="pos-product">Product</label><select id="pos-product">${products
            .map((product) => `<option value="${product.id}">${esc(product.name)} — ${money(product.priceCents)}</option>`)
            .join('')}</select></div>
           <div class="form-grid">${field('pos-qty', 'Quantity', 'number', 'value="1" min="1"')}${field('pos-customer', 'Customer name (optional)')}</div>
           <button class="btn" id="pos-sell" type="button">Complete sale</button>`,
        ),
        card('Recent sales', table((data.orders || []).filter((order) => order.channel === 'pos'))),
      ].join('');
      panel.querySelector('#pos-sell').addEventListener('click', async () => {
        try {
          await api('/business/pos/sales', {
            method: 'POST',
            body: {
              productId: Number(panel.querySelector('#pos-product').value),
              quantity: Number(panel.querySelector('#pos-qty').value),
              customerName: panel.querySelector('#pos-customer').value.trim(),
            },
          });
          toast('Sale recorded and receipt generated.', 'ok');
          await open('pos');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    } else if (tab === 'orders') {
      const orders = data.orders || [];
      panel.innerHTML = card('Orders', table(orders)) + card(
        'Update an order',
        `<div class="field"><label for="order-id">Order ID</label><select id="order-id">${orders
          .map((order) => `<option value="${order.id}">${esc(order.reference || order.id)}</option>`)
          .join('')}</select></div>
         <div class="btn-row">${['confirmed', 'completed', 'cancelled']
           .map((status) => `<button class="btn small" data-order-status="${status}" type="button">${label(status)}</button>`)
           .join('')}</div>`,
      );
      panel.querySelectorAll('[data-order-status]').forEach((button) =>
        button.addEventListener('click', async () => {
          try {
            await api(`/business/orders/${panel.querySelector('#order-id').value}`, {
              method: 'PATCH',
              body: { status: button.dataset.orderStatus },
            });
            toast('Order updated.', 'ok');
            await open('orders');
          } catch (error) {
            toast(error.message, 'error');
          }
        }),
      );
    } else if (tab === 'bookings') {
      panel.innerHTML = card('Bookings', table(data.bookings || []));
    } else if (tab === 'deliveries') {
      panel.innerHTML = card('Deliveries', table(data.deliveries || []));
    } else if (tab === 'staff') {
      panel.innerHTML = [
        card(
          'Invite a staff member',
          `<div class="form-grid">${field('staff-email', 'Email', 'email')}${field('staff-position-new', 'Position')}</div>
           <button class="btn" id="add-staff" type="button">Create staff record</button>`,
        ),
        card('Team', table(data.staff || [])),
      ].join('');
      panel.querySelector('#add-staff').addEventListener('click', async () => {
        try {
          await api('/business/staff', {
            method: 'POST',
            body: {
              email: panel.querySelector('#staff-email').value.trim(),
              position: panel.querySelector('#staff-position-new').value.trim(),
            },
          });
          toast('Staff member added.', 'ok');
          await open('staff');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    } else if (tab === 'tasks') {
      panel.innerHTML = [
        card(
          'Assign a task',
          `<div class="form-grid">${field('task-title', 'Title')}${field('task-due', 'Due date', 'date')}</div>
           <div class="field"><label for="task-notes">Notes</label><textarea id="task-notes" rows="2"></textarea></div>
           <button class="btn" id="add-task" type="button">Create task</button>`,
        ),
        card('Tasks', table(data.tasks || [])),
      ].join('');
      panel.querySelector('#add-task').addEventListener('click', async () => {
        try {
          await api('/business/tasks', {
            method: 'POST',
            body: {
              title: panel.querySelector('#task-title').value.trim(),
              dueDate: panel.querySelector('#task-due').value,
              notes: panel.querySelector('#task-notes').value.trim(),
            },
          });
          toast('Task created.', 'ok');
          await open('tasks');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    } else if (tab === 'expenses') {
      panel.innerHTML = [
        card(
          'Record an expense',
          `<div class="form-grid">${field('exp-label', 'Description')}${field('exp-amount', 'Amount', 'number', 'step="0.01"')}</div>
           <button class="btn" id="add-expense" type="button">Save expense</button>`,
        ),
        card('Expenses', table(data.expenses || [])),
      ].join('');
      panel.querySelector('#add-expense').addEventListener('click', async () => {
        try {
          await api('/business/expenses', {
            method: 'POST',
            body: {
              label: panel.querySelector('#exp-label').value.trim(),
              amount: Number(panel.querySelector('#exp-amount').value),
            },
          });
          toast('Expense recorded.', 'ok');
          await open('expenses');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    } else {
      panel.innerHTML = metrics(data.metrics) + card('Performance report', table([data.metrics || {}]));
    }
  }
}

try {
  await api('/business/context');
  await renderBusiness();
} catch (error) {
  if (error.status === 401) {
    window.location.href = '/login?next=/workspace';
  } else {
    await renderAccount();
  }
}
