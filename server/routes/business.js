import express from 'express';
import { db, persist, nextId, nowIso, findById } from '../store.js';
import { wrap, need, text, number, money, reference } from './helpers.js';
import { HttpError, requireUser, audit } from '../auth.js';
import { notifyUser, notifyAdmins, emitEvent } from '../automation.js';
import { businessMetrics, businessForUser } from '../analytics.js';
import { CONFIG } from '../config.js';

const router = express.Router();

const STAFF_PERMISSIONS = ['orders', 'products', 'pos', 'bookings', 'deliveries', 'tasks', 'staff', 'analytics', 'expenses'];

function loadBusiness(req, res, next) {
  const context = businessForUser(req.auth.user);
  if (!context) return next(new HttpError(403, 'Your account is not linked to a BrightPath business.', 'no_business'));
  req.business = context.business;
  req.membership = context.membership;
  next();
}

function perm(name) {
  return (req, res, next) => {
    if (!req.membership) return next();
    const granted = req.membership.permissions || [];
    if (granted.includes('*') || granted.includes(name)) return next();
    next(new HttpError(403, `Your staff permissions do not include "${name}".`, 'permission_denied'));
  };
}

function orderView(order) {
  const customer = findById('users', order.customerUserId);
  const payment = db.payments.find((row) => row.orderId === order.id) || null;
  const delivery = db.deliveries.find((row) => row.orderId === order.id) || null;
  return {
    ...order,
    customerName: customer ? customer.fullName : 'Walk-in customer',
    customerEmail: customer ? customer.email : '',
    items: db.orderItems.filter((item) => item.orderId === order.id),
    payment: payment ? { id: payment.id, status: payment.status, method: payment.method, reference: payment.reference } : null,
    delivery: delivery ? { id: delivery.id, status: delivery.status, destination: delivery.destination, driverUserId: delivery.driverUserId } : null,
  };
}

router.get(
  '/business/context',
  requireUser,
  loadBusiness,
  wrap(async (req, res) => {
    const business = req.business;
    const metrics = businessMetrics(business.id);
    const orders = db.orders.filter((order) => order.businessId === business.id);
    const bookings = db.bookings.filter((booking) => booking.businessId === business.id);
    const tickets = db.tickets.filter((ticket) => ticket.userId === business.ownerUserId);
    res.json({
      business,
      membership: req.membership ? { id: req.membership.id, position: req.membership.position, department: req.membership.department, permissions: req.membership.permissions } : { owner: true, permissions: ['*'] },
      metrics,
      currency: business.currency || db.settings.currency,
      permissions: STAFF_PERMISSIONS,
      staff: db.staffMembers.filter((member) => member.businessId === business.id),
      staffApplications: db.staffApplications.filter((application) => application.businessId === business.id).slice(-10).reverse(),
      tasks: db.tasks.filter((task) => task.businessId === business.id).sort((a, b) => b.id - a.id),
      expenses: db.expenses.filter((expense) => expense.businessId === business.id).sort((a, b) => b.id - a.id),
      orders: orders.sort((a, b) => b.id - a.id).slice(0, 50).map(orderView),
      bookings: bookings.sort((a, b) => b.id - a.id).slice(0, 50).map((booking) => ({
        ...booking,
        customerName: (findById('users', booking.customerUserId) || {}).fullName || 'BrightPath customer',
      })),
      deliveries: db.deliveries.filter((delivery) => delivery.businessId === business.id).sort((a, b) => b.id - a.id),
      products: db.products.filter((product) => product.businessId === business.id).sort((a, b) => b.id - a.id),
      supportOpen: tickets.filter((ticket) => ticket.status !== 'closed').length,
      platform: { name: db.settings.platformName, supportEmail: db.settings.supportEmail },
    });
  }),
);

router.put(
  '/business/profile',
  requireUser,
  loadBusiness,
  wrap(async (req, res) => {
    need(!req.membership, 403, 'Only the business owner can edit the business profile.', 'owner_only');
    const business = req.business;
    const name = text(req.body.name, 120);
    need(name.length >= 2, 400, 'Enter your business name.', 'invalid_name');
    business.name = name;
    business.category = text(req.body.category || business.category, 80);
    business.description = text(req.body.description, 2000);
    business.location = text(req.body.location, 160);
    business.phone = text(req.body.phone, 40);
    business.email = text(req.body.email, 120);
    business.services = Array.isArray(req.body.services) ? req.body.services.map((service) => text(service, 120)).filter(Boolean).slice(0, 20) : business.services;
    persist();
    audit({ actor: req.auth.user, action: 'business.profile_updated', targetType: 'business', targetId: business.id, ip: req.ip });
    res.json({ business });
  }),
);

router.get(
  '/business/products',
  requireUser,
  loadBusiness,
  perm('products'),
  wrap(async (req, res) => {
    res.json({ products: db.products.filter((product) => product.businessId === req.business.id).sort((a, b) => b.id - a.id) });
  }),
);

router.post(
  '/business/products',
  requireUser,
  loadBusiness,
  perm('products'),
  wrap(async (req, res) => {
    const name = text(req.body.name, 160);
    need(name.length >= 2, 400, 'Enter a product name.', 'invalid_name');
    const priceCents = money(req.body.priceCents);
    need(priceCents > 0, 400, 'Enter a price greater than zero.', 'invalid_price');
    const product = {
      id: nextId('products'),
      businessId: req.business.id,
      name,
      description: text(req.body.description, 1000),
      priceCents,
      currency: req.business.currency || db.settings.currency,
      stock: Math.max(0, number(req.body.stock, 0)),
      lowStockThreshold: Math.max(0, number(req.body.lowStockThreshold, 5)),
      active: true,
      createdAt: nowIso(),
    };
    db.products.push(product);
    persist();
    audit({ actor: req.auth.user, action: 'product.created', targetType: 'product', targetId: product.id, detail: name, ip: req.ip });
    res.status(201).json({ product });
  }),
);

router.put(
  '/business/products/:id',
  requireUser,
  loadBusiness,
  perm('products'),
  wrap(async (req, res) => {
    const product = findById('products', req.params.id);
    need(product && product.businessId === req.business.id, 404, 'Product not found.', 'not_found');
    if (req.body.name !== undefined) product.name = text(req.body.name, 160) || product.name;
    if (req.body.description !== undefined) product.description = text(req.body.description, 1000);
    if (req.body.priceCents !== undefined) product.priceCents = money(req.body.priceCents);
    if (req.body.stock !== undefined) product.stock = Math.max(0, number(req.body.stock, product.stock));
    if (req.body.lowStockThreshold !== undefined) product.lowStockThreshold = Math.max(0, number(req.body.lowStockThreshold, 5));
    if (req.body.active !== undefined) product.active = Boolean(req.body.active);
    persist();
    audit({ actor: req.auth.user, action: 'product.updated', targetType: 'product', targetId: product.id, ip: req.ip });
    res.json({ product });
  }),
);

router.delete(
  '/business/products/:id',
  requireUser,
  loadBusiness,
  perm('products'),
  wrap(async (req, res) => {
    const product = findById('products', req.params.id);
    need(product && product.businessId === req.business.id, 404, 'Product not found.', 'not_found');
    product.active = false;
    persist();
    audit({ actor: req.auth.user, action: 'product.archived', targetType: 'product', targetId: product.id, ip: req.ip });
    res.json({ ok: true });
  }),
);

router.post(
  '/business/pos/sales',
  requireUser,
  loadBusiness,
  perm('pos'),
  wrap(async (req, res) => {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    need(items.length > 0, 400, 'Add at least one item to the sale.', 'empty_sale');
    const lines = [];
    for (const item of items) {
      const product = findById('products', item.productId);
      need(product && product.businessId === req.business.id && product.active, 400, 'A selected product is not available.', 'invalid_product');
      const qty = Math.max(1, Math.min(999, number(item.qty, 1)));
      need(product.stock >= qty, 409, `${product.name} only has ${product.stock} unit(s) in stock.`, 'insufficient_stock');
      lines.push({ product, qty, unitPriceCents: product.priceCents });
    }
    const subtotal = lines.reduce((total, line) => total + line.qty * line.unitPriceCents, 0);
    const method = ['cash', 'mobile_money', 'card', 'bank'].includes(req.body.paymentMethod) ? req.body.paymentMethod : 'cash';
    const order = {
      id: nextId('orders'),
      reference: reference('POS'),
      customerUserId: null,
      customerName: text(req.body.customerName, 120) || 'Walk-in customer',
      businessId: req.business.id,
      channel: 'pos',
      status: 'completed',
      subtotalCents: subtotal,
      deliveryFeeCents: 0,
      totalCents: subtotal,
      currency: req.business.currency || db.settings.currency,
      deliveryAddress: '',
      note: text(req.body.note, 300),
      paymentMethod: method,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    db.orders.push(order);
    for (const line of lines) {
      db.orderItems.push({
        id: nextId('orderItems'),
        orderId: order.id,
        productId: line.product.id,
        name: line.product.name,
        qty: line.qty,
        unitPriceCents: line.unitPriceCents,
      });
      line.product.stock -= line.qty;
    }
    const payment = {
      id: nextId('payments'),
      orderId: order.id,
      businessId: req.business.id,
      customerUserId: null,
      amountCents: order.totalCents,
      currency: order.currency,
      method,
      status: 'confirmed',
      reference: reference('PAY'),
      recordedBy: req.auth.user.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    db.payments.push(payment);
    persist();
    audit({ actor: req.auth.user, action: 'pos.sale_recorded', targetType: 'order', targetId: order.id, detail: `${order.reference} · ${order.totalCents} ${order.currency}`, ip: req.ip });
    for (const line of lines) {
      if (line.product.stock <= Number(line.product.lowStockThreshold ?? 5)) {
        emitEvent('inventory.low', { businessId: req.business.id, title: 'Low stock alert', body: `${line.product.name} is down to ${line.product.stock} unit(s).`, link: '/workspace' });
      }
    }
    res.status(201).json({
      order,
      receipt: {
        business: req.business.name,
        reference: order.reference,
        issuedAt: order.createdAt,
        currency: order.currency,
        lines: db.orderItems.filter((item) => item.orderId === order.id),
        totalCents: order.totalCents,
        method,
        servedBy: req.auth.user.fullName,
      },
    });
  }),
);

router.get(
  '/business/orders',
  requireUser,
  loadBusiness,
  perm('orders'),
  wrap(async (req, res) => {
    const orders = db.orders.filter((order) => order.businessId === req.business.id).sort((a, b) => b.id - a.id).map(orderView);
    res.json({ orders });
  }),
);

router.patch(
  '/business/orders/:id',
  requireUser,
  loadBusiness,
  perm('orders'),
  wrap(async (req, res) => {
    const order = findById('orders', req.params.id);
    need(order && order.businessId === req.business.id, 404, 'Order not found.', 'not_found');
    const statuses = ['pending', 'confirmed', 'preparing', 'ready', 'delivering', 'completed', 'cancelled', 'refunded'];
    if (req.body.status !== undefined) {
      need(statuses.includes(req.body.status), 400, 'Unknown order status.', 'invalid_status');
      order.status = req.body.status;
    }
    if (req.body.paymentStatus !== undefined) {
      const payment = db.payments.find((row) => row.orderId === order.id);
      need(payment, 404, 'No payment record for this order.', 'no_payment');
      need(['pending', 'confirmed', 'failed', 'refunded'].includes(req.body.paymentStatus), 400, 'Unknown payment status.', 'invalid_payment_status');
      payment.status = req.body.paymentStatus;
      payment.updatedAt = nowIso();
    }
    order.updatedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'order.updated', targetType: 'order', targetId: order.id, detail: order.status, ip: req.ip });
    if (order.customerUserId) {
      notifyUser(order.customerUserId, 'Order updated', `${order.reference} is now ${order.status}.`, '/workspace');
    }
    res.json({ order: orderView(order) });
  }),
);

router.get(
  '/business/bookings',
  requireUser,
  loadBusiness,
  perm('bookings'),
  wrap(async (req, res) => {
    res.json({
      bookings: db.bookings
        .filter((booking) => booking.businessId === req.business.id)
        .sort((a, b) => b.id - a.id)
        .map((booking) => ({ ...booking, customerName: (findById('users', booking.customerUserId) || {}).fullName || 'BrightPath customer' })),
    });
  }),
);

router.patch(
  '/business/bookings/:id',
  requireUser,
  loadBusiness,
  perm('bookings'),
  wrap(async (req, res) => {
    const booking = findById('bookings', req.params.id);
    need(booking && booking.businessId === req.business.id, 404, 'Booking not found.', 'not_found');
    need(['pending', 'confirmed', 'declined', 'completed', 'cancelled'].includes(req.body.status), 400, 'Unknown booking status.', 'invalid_status');
    booking.status = req.body.status;
    booking.updatedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'booking.updated', targetType: 'booking', targetId: booking.id, detail: booking.status, ip: req.ip });
    if (booking.status === 'confirmed') {
      notifyUser(booking.customerUserId, 'Booking confirmed', `${req.business.name} confirmed your ${booking.service} booking.`, '/workspace');
      emitEvent('booking.confirmed', { businessId: req.business.id, customerUserId: booking.customerUserId, title: 'Booking confirmed', body: `${booking.reference} confirmed.`, link: '/workspace' });
    } else {
      notifyUser(booking.customerUserId, 'Booking updated', `Your booking ${booking.reference} is now ${booking.status}.`, '/workspace');
    }
    res.json({ booking });
  }),
);

router.get(
  '/business/deliveries',
  requireUser,
  loadBusiness,
  perm('deliveries'),
  wrap(async (req, res) => {
    res.json({ deliveries: db.deliveries.filter((delivery) => delivery.businessId === req.business.id).sort((a, b) => b.id - a.id) });
  }),
);

router.patch(
  '/business/deliveries/:id',
  requireUser,
  loadBusiness,
  perm('deliveries'),
  wrap(async (req, res) => {
    const delivery = findById('deliveries', req.params.id);
    need(delivery && delivery.businessId === req.business.id, 404, 'Delivery not found.', 'not_found');
    need(['unassigned', 'assigned', 'picked_up', 'in_transit', 'delivered', 'failed'].includes(req.body.status), 400, 'Unknown delivery status.', 'invalid_status');
    delivery.status = req.body.status;
    if (delivery.status === 'delivered') delivery.deliveredAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'delivery.updated', targetType: 'delivery', targetId: delivery.id, detail: delivery.status, ip: req.ip });
    if (delivery.customerUserId) notifyUser(delivery.customerUserId, 'Delivery update', `Delivery ${delivery.status.replace('_', ' ')} for your order.`, '/workspace');
    res.json({ delivery });
  }),
);

router.get(
  '/business/staff',
  requireUser,
  loadBusiness,
  perm('staff'),
  wrap(async (req, res) => {
    res.json({
      staff: db.staffMembers.filter((member) => member.businessId === req.business.id),
      permissions: STAFF_PERMISSIONS,
    });
  }),
);

router.patch(
  '/business/staff/:id',
  requireUser,
  loadBusiness,
  perm('staff'),
  wrap(async (req, res) => {
    const member = findById('staffMembers', req.params.id);
    need(member && member.businessId === req.business.id, 404, 'Staff member not found.', 'not_found');
    if (req.body.permissions !== undefined) {
      const requested = Array.isArray(req.body.permissions) ? req.body.permissions : [];
      member.permissions = requested.filter((permission) => STAFF_PERMISSIONS.includes(permission));
    }
    if (req.body.status !== undefined) {
      need(['active', 'suspended'].includes(req.body.status), 400, 'Unknown staff status.', 'invalid_status');
      member.status = req.body.status;
      const staffUser = findById('users', member.userId);
      if (staffUser) staffUser.status = member.status === 'active' ? 'active' : 'suspended';
    }
    persist();
    audit({ actor: req.auth.user, action: 'staff.permissions_updated', targetType: 'staff', targetId: member.id, detail: JSON.stringify(member.permissions), ip: req.ip });
    res.json({ staff: member });
  }),
);

router.post(
  '/staff-applications',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const business = findById('businesses', req.body.businessId);
    need(business, 404, 'Business not found.', 'not_found');
    need(!db.staffApplications.some((application) => application.userId === user.id && application.businessId === business.id && application.status === 'pending'), 409, 'You already have a pending application for this business.', 'already_applied');
    const position = text(req.body.position, 120);
    need(position.length >= 2, 400, 'Enter the position you are applying for.', 'invalid_position');
    const application = {
      id: nextId('staffApplications'),
      userId: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: text(req.body.phone, 40),
      businessId: business.id,
      businessName: business.name,
      position,
      department: text(req.body.department, 80) || 'Operations',
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: nowIso(),
    };
    db.staffApplications.push(application);
    persist();
    audit({ actor: user, action: 'staff.applied', targetType: 'staffApplication', targetId: application.id, detail: position, ip: req.ip });
    notifyAdmins('New staff application', `${user.fullName} applied as ${position} at ${business.name}.`, '/admin');
    res.status(201).json({ application });
  }),
);

router.get(
  '/business/tasks',
  requireUser,
  loadBusiness,
  perm('tasks'),
  wrap(async (req, res) => {
    res.json({ tasks: db.tasks.filter((task) => task.businessId === req.business.id).sort((a, b) => b.id - a.id) });
  }),
);

router.post(
  '/business/tasks',
  requireUser,
  loadBusiness,
  perm('tasks'),
  wrap(async (req, res) => {
    const title = text(req.body.title, 160);
    need(title.length >= 3, 400, 'Enter a task title.', 'invalid_title');
    const task = {
      id: nextId('tasks'),
      businessId: req.business.id,
      title,
      detail: text(req.body.detail, 1000),
      assignedTo: req.body.assignedTo ? number(req.body.assignedTo) : null,
      status: 'open',
      dueAt: req.body.dueAt ? text(req.body.dueAt, 40) : null,
      createdAt: nowIso(),
    };
    db.tasks.push(task);
    persist();
    audit({ actor: req.auth.user, action: 'task.created', targetType: 'task', targetId: task.id, detail: title, ip: req.ip });
    if (task.assignedTo) notifyUser(task.assignedTo, 'New task assigned', title, '/workspace');
    res.status(201).json({ task });
  }),
);

router.patch(
  '/business/tasks/:id',
  requireUser,
  loadBusiness,
  perm('tasks'),
  wrap(async (req, res) => {
    const task = findById('tasks', req.params.id);
    need(task && task.businessId === req.business.id, 404, 'Task not found.', 'not_found');
    if (req.body.status !== undefined) {
      need(['open', 'in_progress', 'done', 'cancelled'].includes(req.body.status), 400, 'Unknown task status.', 'invalid_status');
      task.status = req.body.status;
    }
    if (req.body.assignedTo !== undefined) task.assignedTo = req.body.assignedTo ? number(req.body.assignedTo) : null;
    persist();
    audit({ actor: req.auth.user, action: 'task.updated', targetType: 'task', targetId: task.id, detail: task.status, ip: req.ip });
    res.json({ task });
  }),
);

router.post(
  '/business/expenses',
  requireUser,
  loadBusiness,
  perm('expenses'),
  wrap(async (req, res) => {
    const title = text(req.body.title, 160);
    const amountCents = money(req.body.amountCents);
    need(title.length >= 2, 400, 'Enter an expense description.', 'invalid_title');
    need(amountCents > 0, 400, 'Enter an amount greater than zero.', 'invalid_amount');
    const expense = {
      id: nextId('expenses'),
      businessId: req.business.id,
      title,
      category: text(req.body.category, 80) || 'General',
      amountCents,
      currency: req.business.currency || db.settings.currency,
      incurredOn: text(req.body.incurredOn, 40) || nowIso().slice(0, 10),
      createdAt: nowIso(),
    };
    db.expenses.push(expense);
    persist();
    audit({ actor: req.auth.user, action: 'expense.recorded', targetType: 'expense', targetId: expense.id, detail: title, ip: req.ip });
    res.status(201).json({ expense });
  }),
);

router.get(
  '/business/analytics',
  requireUser,
  loadBusiness,
  perm('analytics'),
  wrap(async (req, res) => {
    res.json({ metrics: businessMetrics(req.business.id), currency: req.business.currency || db.settings.currency });
  }),
);

export default router;
export { STAFF_PERMISSIONS };
