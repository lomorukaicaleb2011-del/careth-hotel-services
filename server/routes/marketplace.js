import express from 'express';
import { db, persist, nextId, nowIso, findById } from '../store.js';
import { wrap, need, text, number, money, reference } from './helpers.js';
import { HttpError, requireUser, audit } from '../auth.js';
import { notifyUser, notifyAdmins, emitEvent } from '../automation.js';
import { businessMetrics } from '../analytics.js';
import { CONFIG } from '../config.js';

const router = express.Router();

function businessCard(business) {
  const products = db.products.filter((product) => product.businessId === business.id && product.active);
  const reviews = db.reviews.filter((review) => review.businessId === business.id);
  const rating = reviews.length ? reviews.reduce((total, review) => total + Number(review.rating || 0), 0) / reviews.length : null;
  return {
    id: business.id,
    name: business.name,
    category: business.category,
    description: business.description,
    location: business.location,
    phone: business.phone,
    email: business.email,
    status: business.status,
    verified: Boolean(business.verified),
    createdAt: business.createdAt,
    rating: rating === null ? null : Math.round(rating * 10) / 10,
    reviewCount: reviews.length,
    productCount: products.length,
    products: products.slice(0, 3).map((product) => ({ id: product.id, name: product.name, priceCents: product.priceCents, currency: product.currency })),
  };
}

router.get(
  '/public/summary',
  wrap(async (req, res) => {
    const approved = db.businesses.filter((business) => business.status === 'approved');
    res.json({
      platform: {
        name: db.settings.platformName,
        tagline: db.settings.tagline,
        motto: db.settings.motto,
        supportEmail: db.settings.supportEmail,
        currency: db.settings.currency,
        marketplaceOpen: db.settings.marketplaceOpen !== 'false',
      },
      stats: {
        businesses: approved.length,
        products: db.products.filter((product) => product.active).length,
        customers: db.users.filter((user) => user.role === 'customer').length,
        categories: db.categories.length,
      },
      categories: db.categories,
    });
  }),
);

router.get(
  '/public/businesses',
  wrap(async (req, res) => {
    const query = text(req.query.q, 80).toLowerCase();
    const category = text(req.query.category, 80);
    const location = text(req.query.location, 80).toLowerCase();

    let businesses = db.businesses.filter((business) => business.status === 'approved');
    if (query) {
      businesses = businesses.filter((business) => {
        const productNames = db.products
          .filter((product) => product.businessId === business.id)
          .map((product) => product.name)
          .join(' ');
        return `${business.name} ${business.category} ${business.description} ${business.location} ${productNames}`.toLowerCase().includes(query);
      });
    }
    if (category) businesses = businesses.filter((business) => business.category === category);
    if (location) businesses = businesses.filter((business) => String(business.location || '').toLowerCase().includes(location));

    res.json({ businesses: businesses.map(businessCard), count: businesses.length });
  }),
);

router.get(
  '/public/businesses/:id',
  wrap(async (req, res) => {
    const business = findById('businesses', req.params.id);
    need(business && business.status === 'approved', 404, 'Business not found in the marketplace.', 'not_found');
    const reviews = db.reviews.filter((review) => review.businessId === business.id).slice(-20).reverse();
    res.json({
      business: businessCard(business),
      products: db.products
        .filter((product) => product.businessId === business.id && product.active)
        .map((product) => ({
          id: product.id,
          name: product.name,
          description: product.description,
          priceCents: product.priceCents,
          currency: product.currency,
          stock: product.stock,
          available: product.stock > 0,
        })),
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        customer: (findById('users', review.customerUserId) || {}).fullName || 'BrightPath customer',
      })),
      services: business.services || [],
      bookingEnabled: true,
    });
  }),
);

router.post(
  '/marketplace/business-applications',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    need(!db.businesses.some((business) => business.ownerUserId === user.id), 409, 'You already have a business record on BrightPath.', 'already_applied');
    const name = text(req.body.name, 120);
    const category = text(req.body.category, 80);
    const description = text(req.body.description, 2000);
    const location = text(req.body.location, 160);
    need(name.length >= 2, 400, 'Enter your business name.', 'invalid_name');
    need(category.length >= 2, 400, 'Choose a business category.', 'invalid_category');
    need(description.length >= 20, 400, 'Describe your business in at least 20 characters.', 'invalid_description');
    need(location.length >= 2, 400, 'Enter your business location.', 'invalid_location');

    const business = {
      id: nextId('businesses'),
      ownerUserId: user.id,
      name,
      category,
      description,
      location,
      phone: text(req.body.phone, 40),
      email: text(req.body.email || user.email, 120),
      services: [],
      status: 'pending',
      verified: false,
      rejectionReason: null,
      createdAt: nowIso(),
      reviewedBy: null,
      reviewedAt: null,
    };
    db.businesses.push(business);
    if (user.role === 'customer') user.role = 'business_owner';
    persist();

    audit({ actor: user, action: 'business.applied', targetType: 'business', targetId: business.id, detail: name, ip: req.ip });
    emitEvent('business.application', {
      businessId: business.id,
      title: 'New business application',
      body: `${name} (${category}) is awaiting review.`,
      link: '/admin',
    });
    res.status(201).json({ business });
  }),
);

router.post(
  '/marketplace/orders',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const business = findById('businesses', req.body.businessId);
    need(business && business.status === 'approved', 404, 'This business is not available for ordering.', 'business_unavailable');
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    need(items.length > 0, 400, 'Your cart is empty.', 'empty_cart');

    const lines = [];
    for (const item of items) {
      const product = findById('products', item.productId);
      need(product && product.businessId === business.id && product.active, 400, 'A product in your cart is no longer available.', 'invalid_product');
      const qty = Math.max(1, Math.min(999, number(item.qty, 1)));
      need(product.stock >= qty, 409, `${product.name} only has ${product.stock} unit(s) available.`, 'insufficient_stock');
      lines.push({ product, qty, unitPriceCents: product.priceCents });
    }

    const subtotal = lines.reduce((total, line) => total + line.qty * line.unitPriceCents, 0);
    const deliveryFee = money(req.body.deliveryFeeCents);
    const order = {
      id: nextId('orders'),
      reference: reference('BP'),
      customerUserId: user.id,
      businessId: business.id,
      channel: 'online',
      status: 'pending',
      subtotalCents: subtotal,
      deliveryFeeCents: deliveryFee,
      totalCents: subtotal + deliveryFee,
      currency: business.currency || db.settings.currency,
      deliveryAddress: text(req.body.deliveryAddress, 300),
      note: text(req.body.note, 500),
      paymentMethod: ['cash', 'mobile_money', 'card', 'bank'].includes(req.body.paymentMethod) ? req.body.paymentMethod : 'mobile_money',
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
      businessId: business.id,
      customerUserId: user.id,
      amountCents: order.totalCents,
      currency: order.currency,
      method: order.paymentMethod,
      status: 'pending',
      reference: reference('PAY'),
      recordedBy: user.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    db.payments.push(payment);

    let delivery = null;
    if (order.deliveryAddress) {
      delivery = {
        id: nextId('deliveries'),
        orderId: order.id,
        businessId: business.id,
        customerUserId: user.id,
        driverUserId: null,
        status: 'unassigned',
        pickup: business.location,
        destination: order.deliveryAddress,
        feeCents: deliveryFee,
        assignedAt: null,
        deliveredAt: null,
        createdAt: nowIso(),
      };
      db.deliveries.push(delivery);
    }

    persist();

    audit({ actor: user, action: 'order.created', targetType: 'order', targetId: order.id, detail: `${order.reference} · ${order.totalCents} ${order.currency}`, ip: req.ip });
    notifyUser(user.id, 'Order received', `${order.reference} was sent to ${business.name}. You will be notified as it progresses.`, '/workspace');
    emitEvent('order.created', {
      businessId: business.id,
      customerUserId: user.id,
      title: 'New order received',
      body: `${order.reference} · ${(order.totalCents / 100).toFixed(2)} ${order.currency}`,
      link: '/workspace',
    });
    for (const line of lines) {
      if (line.product.stock <= Number(line.product.lowStockThreshold ?? 5)) {
        emitEvent('inventory.low', {
          businessId: business.id,
          title: 'Low stock alert',
          body: `${line.product.name} is down to ${line.product.stock} unit(s).`,
          link: '/workspace',
        });
      }
    }

    res.status(201).json({ order, items: db.orderItems.filter((item) => item.orderId === order.id), payment, delivery });
  }),
);

router.post(
  '/marketplace/bookings',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const business = findById('businesses', req.body.businessId);
    need(business && business.status === 'approved', 404, 'This business is not available for bookings.', 'business_unavailable');
    const service = text(req.body.service, 160);
    const scheduledFor = text(req.body.scheduledFor, 40);
    need(service.length >= 2, 400, 'Describe the service you need.', 'invalid_service');
    need(scheduledFor && !Number.isNaN(new Date(scheduledFor).getTime()), 400, 'Choose a valid date and time.', 'invalid_schedule');

    const booking = {
      id: nextId('bookings'),
      reference: reference('BK'),
      customerUserId: user.id,
      businessId: business.id,
      service,
      scheduledFor: new Date(scheduledFor).toISOString(),
      status: 'pending',
      notes: text(req.body.notes, 500),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    db.bookings.push(booking);
    persist();

    audit({ actor: user, action: 'booking.created', targetType: 'booking', targetId: booking.id, detail: booking.reference, ip: req.ip });
    notifyUser(user.id, 'Booking request sent', `${business.name} will confirm your ${service} booking.`, '/workspace');
    emitEvent('booking.created', {
      businessId: business.id,
      customerUserId: user.id,
      title: 'New booking request',
      body: `${booking.reference} · ${service}`,
      link: '/workspace',
    });
    res.status(201).json({ booking });
  }),
);

router.post(
  '/marketplace/reviews',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const business = findById('businesses', req.body.businessId);
    need(business && business.status === 'approved', 404, 'Business not found.', 'not_found');
    const rating = Math.max(1, Math.min(5, number(req.body.rating, 0)));
    need(rating >= 1, 400, 'Choose a rating between 1 and 5.', 'invalid_rating');
    const hasOrder = db.orders.some((order) => order.customerUserId === user.id && order.businessId === business.id && order.status !== 'cancelled');
    need(hasOrder, 403, 'Only customers with an order from this business can review it.', 'review_not_allowed');
    need(!db.reviews.some((review) => review.customerUserId === user.id && review.businessId === business.id), 409, 'You have already reviewed this business.', 'already_reviewed');

    const review = {
      id: nextId('reviews'),
      businessId: business.id,
      customerUserId: user.id,
      rating,
      comment: text(req.body.comment, 1000),
      createdAt: nowIso(),
    };
    db.reviews.push(review);
    persist();
    audit({ actor: user, action: 'review.created', targetType: 'business', targetId: business.id, detail: `Rating ${rating}`, ip: req.ip });
    res.status(201).json({ review });
  }),
);

router.get(
  '/account/context',
  requireUser,
  wrap(async (req, res) => {
    const { user, role } = req.auth;
    const orders = db.orders.filter((order) => order.customerUserId === user.id);
    const bookings = db.bookings.filter((booking) => booking.customerUserId === user.id);
    const tickets = db.tickets.filter((ticket) => ticket.userId === user.id);
    const business = db.businesses.find((row) => row.ownerUserId === user.id) || null;
    res.json({
      user: { id: user.id, email: user.email, fullName: user.fullName, phone: user.phone || '', role, emailVerified: Boolean(user.emailVerified), createdAt: user.createdAt },
      business: business ? { id: business.id, name: business.name, status: business.status, rejectionReason: business.rejectionReason } : null,
      stats: {
        orders: orders.length,
        openOrders: orders.filter((order) => !['completed', 'cancelled', 'refunded'].includes(order.status)).length,
        bookings: bookings.length,
        openTickets: tickets.filter((ticket) => ticket.status !== 'closed').length,
        unreadNotifications: db.notifications.filter((notification) => notification.userId === user.id && !notification.readAt).length,
      },
      categories: db.categories,
    });
  }),
);

router.put(
  '/account/profile',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const fullName = text(req.body.fullName, 120);
    need(fullName.length >= 2, 400, 'Enter your full name.', 'invalid_name');
    user.fullName = fullName;
    user.phone = text(req.body.phone, 40);
    persist();
    audit({ actor: user, action: 'account.profile_updated', targetType: 'user', targetId: user.id, ip: req.ip });
    res.json({ user: { id: user.id, email: user.email, fullName: user.fullName, phone: user.phone } });
  }),
);

router.get(
  '/account/orders',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const orders = db.orders
      .filter((order) => order.customerUserId === user.id)
      .sort((a, b) => b.id - a.id)
      .map((order) => {
        const business = findById('businesses', order.businessId);
        const payment = db.payments.find((row) => row.orderId === order.id) || null;
        const delivery = db.deliveries.find((row) => row.orderId === order.id) || null;
        return {
          ...order,
          businessName: business ? business.name : 'BrightPath business',
          items: db.orderItems.filter((item) => item.orderId === order.id),
          payment: payment ? { status: payment.status, method: payment.method, reference: payment.reference } : null,
          delivery: delivery ? { status: delivery.status, destination: delivery.destination } : null,
        };
      });
    res.json({ orders });
  }),
);

router.get(
  '/account/bookings',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const bookings = db.bookings
      .filter((booking) => booking.customerUserId === user.id)
      .sort((a, b) => b.id - a.id)
      .map((booking) => ({ ...booking, businessName: (findById('businesses', booking.businessId) || {}).name || 'BrightPath business' }));
    res.json({ bookings });
  }),
);

router.get(
  '/account/notifications',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const notifications = db.notifications
      .filter((notification) => notification.userId === user.id)
      .sort((a, b) => b.id - a.id)
      .slice(0, 50);
    res.json({ notifications });
  }),
);

router.post(
  '/account/notifications/read',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number) : null;
    for (const notification of db.notifications) {
      if (notification.userId !== user.id || notification.readAt) continue;
      if (!ids || ids.includes(notification.id)) notification.readAt = nowIso();
    }
    persist();
    res.json({ ok: true });
  }),
);

router.get(
  '/account/tickets',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const tickets = db.tickets
      .filter((ticket) => ticket.userId === user.id)
      .sort((a, b) => b.id - a.id)
      .map((ticket) => ({ ...ticket, replies: db.ticketReplies.filter((reply) => reply.ticketId === ticket.id) }));
    res.json({ tickets });
  }),
);

router.post(
  '/account/tickets',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const subject = text(req.body.subject, 160);
    const message = text(req.body.message, 4000);
    need(subject.length >= 3, 400, 'Enter a subject.', 'invalid_subject');
    need(message.length >= 10, 400, 'Describe your request in at least 10 characters.', 'invalid_message');
    const ticket = {
      id: nextId('tickets'),
      reference: reference('SUP'),
      userId: user.id,
      subject,
      message,
      status: 'open',
      priority: ['low', 'normal', 'high'].includes(req.body.priority) ? req.body.priority : 'normal',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    db.tickets.push(ticket);
    persist();
    audit({ actor: user, action: 'ticket.created', targetType: 'ticket', targetId: ticket.id, detail: subject, ip: req.ip });
    emitEvent('ticket.created', { title: 'New support request', body: `${ticket.reference} · ${subject}`, link: '/admin' });
    res.status(201).json({ ticket });
  }),
);

router.post(
  '/account/tickets/:id/replies',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const ticket = findById('tickets', req.params.id);
    need(ticket && ticket.userId === user.id, 404, 'Support request not found.', 'not_found');
    const body = text(req.body.body, 4000);
    need(body.length >= 2, 400, 'Enter a message.', 'invalid_message');
    const reply = { id: nextId('ticketReplies'), ticketId: ticket.id, authorUserId: user.id, authorRole: 'customer', body, createdAt: nowIso() };
    db.ticketReplies.push(reply);
    ticket.status = 'open';
    ticket.updatedAt = nowIso();
    persist();
    res.status(201).json({ reply });
  }),
);

router.get(
  '/account/business-metrics',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const business = db.businesses.find((row) => row.ownerUserId === user.id);
    need(business, 404, 'No business record found.', 'not_found');
    res.json({ metrics: businessMetrics(business.id), currency: business.currency || CONFIG.currency });
  }),
);

export default router;
