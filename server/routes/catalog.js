import express from 'express';
import { db, persist, nextId, nowIso, findById } from '../store.js';
import { wrap, need, text, number, money, reference } from './helpers.js';
import { HttpError, requireUser, audit } from '../auth.js';
import { notifyUser, notifyAdmins, emitEvent } from '../automation.js';
import {
  CURRENCY, CATEGORY_SEEDS, SERVICE_CATEGORIES, TRANSPORT_CATEGORIES,
  categories, categoryView, categoryBySlug, searchProducts, searchServices,
  searchBusinesses, locations, storefront, productCard, serviceCard,
  businessCard, normalizeBusiness, normalizeProduct, normalizeService, ratingFor,
} from '../catalog.js';

const router = express.Router();

/* ------------------------------- public ------------------------------- */

router.get('/market/home', wrap(async (req, res) => {
  res.json(storefront());
}));

router.get('/market/categories', wrap(async (req, res) => {
  res.json({ items: categories().map(categoryView) });
}));

router.get('/market/locations', wrap(async (req, res) => {
  res.json({ items: locations() });
}));

router.get('/market/products', wrap(async (req, res) => {
  res.json(searchProducts({
    q: req.query.q,
    category: req.query.category,
    businessId: req.query.businessId,
    sort: req.query.sort,
    min: req.query.min,
    max: req.query.max,
    offers: req.query.offers === 'true',
    verified: req.query.verified === 'true',
    limit: req.query.limit,
    page: req.query.page,
  }));
}));

router.get('/market/products/:id', wrap(async (req, res) => {
  const product = findById('products', req.params.id)
    || db.products.find((row) => row.slug && row.slug === req.params.id);
  need(product && product.active !== false, 404, 'This product is no longer available.', 'product_not_found');
  const business = findById('businesses', product.businessId);
  need(business && business.status === 'approved', 404, 'This product is no longer available.', 'product_not_found');
  const view = normalizeProduct(product);
  const related = db.products
    .filter((row) => row.id !== product.id && row.active !== false && (row.categorySlug === view.categorySlug || row.businessId === product.businessId))
    .slice(0, 4)
    .map(productCard);
  const reviews = db.reviews
    .filter((row) => row.businessId === business.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 5)
    .map((row) => ({ id: row.id, rating: Number(row.rating) || 0, comment: row.comment || '', createdAt: row.createdAt }));
  res.json({
    product: productCard(product),
    description: product.description || '',
    variations: Array.isArray(product.variations) ? product.variations : [],
    business: businessCard(business),
    rating: ratingFor(business.id),
    reviews,
    related,
    currency: CURRENCY(),
  });
}));

router.get('/market/services', wrap(async (req, res) => {
  res.json(searchServices({
    q: req.query.q,
    category: req.query.category,
    location: req.query.location,
    sort: req.query.sort,
    limit: req.query.limit,
    page: req.query.page,
  }));
}));

router.get('/market/services/:id', wrap(async (req, res) => {
  const service = findById('services', req.params.id);
  need(service && service.status !== 'inactive', 404, 'This service is no longer available.', 'service_not_found');
  const business = findById('businesses', service.businessId);
  need(business && business.status === 'approved', 404, 'This service is no longer available.', 'service_not_found');
  const related = db.services
    .filter((row) => row.id !== service.id && row.status !== 'inactive' && row.categorySlug === service.categorySlug)
    .slice(0, 3)
    .map(serviceCard);
  res.json({
    service: serviceCard(service),
    business: businessCard(business),
    rating: ratingFor(business.id),
    related,
    currency: CURRENCY(),
  });
}));

router.get('/market/businesses', wrap(async (req, res) => {
  res.json(searchBusinesses({
    q: req.query.q,
    category: req.query.category,
    location: req.query.location,
    verified: req.query.verified === 'true',
    sort: req.query.sort,
    limit: req.query.limit,
    page: req.query.page,
  }));
}));

router.get('/market/businesses/:id', wrap(async (req, res) => {
  const business = findById('businesses', req.params.id)
    || db.businesses.find((row) => row.slug && row.slug === req.params.id);
  need(business && business.status === 'approved', 404, 'This business is not published.', 'business_not_found');
  const products = db.products.filter((row) => row.businessId === business.id && row.active !== false).map(productCard);
  const services = db.services.filter((row) => row.businessId === business.id && row.status !== 'inactive').map(serviceCard);
  const reviews = db.reviews
    .filter((row) => row.businessId === business.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 8)
    .map((row) => ({ id: row.id, rating: Number(row.rating) || 0, comment: row.comment || '', createdAt: row.createdAt }));
  res.json({
    business: { ...businessCard(business), description: business.description || '', hours: business.hours || null, phone: business.phone || '', email: business.email || '' },
    products,
    services,
    reviews,
    rating: ratingFor(business.id),
    currency: CURRENCY(),
  });
}));

router.get('/market/search', wrap(async (req, res) => {
  const q = text(req.query.q, 80);
  const products = searchProducts({ q, limit: 8 });
  const services = searchServices({ q, limit: 6 });
  const businesses = searchBusinesses({ q, limit: 6 });
  res.json({
    query: q,
    products: products.items,
    services: services.items,
    businesses: businesses.items,
    categories: categories()
      .filter((row) => q && row.name.toLowerCase().includes(q.toLowerCase()))
      .map(categoryView)
      .slice(0, 4),
    totals: { products: products.total, services: services.total, businesses: businesses.total },
  });
}));

router.get('/market/transport', wrap(async (req, res) => {
  const feed = storefront();
  res.json({
    categories: TRANSPORT_CATEGORIES,
    providers: feed.transport.providers,
    activeRequests: feed.transport.rideCount,
    approvedDrivers: feed.transport.drivers,
    serviceCategories: SERVICE_CATEGORIES,
    currency: CURRENCY(),
  });
}));

/* ------------------------------- customer ------------------------------- */

const wishlistView = (userId) => db.wishlists
  .filter((row) => row.userId === userId)
  .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  .map((row) => {
    const product = findById('products', row.productId);
    return product && product.active !== false ? { ...productCard(product), wishlistId: row.id } : null;
  })
  .filter(Boolean);

router.get('/account/wishlist', requireUser, wrap(async (req, res) => {
  res.json({ items: wishlistView(req.auth.user.id), currency: CURRENCY() });
}));

router.post('/account/wishlist', requireUser, wrap(async (req, res) => {
  const product = findById('products', req.body.productId);
  need(product && product.active !== false, 404, 'That product is not available.', 'product_not_found');
  const existing = db.wishlists.find((row) => row.userId === req.auth.user.id && row.productId === product.id);
  if (!existing) {
    db.wishlists.push({ id: nextId('wishlists'), userId: req.auth.user.id, productId: product.id, createdAt: nowIso() });
    persist();
  }
  res.status(201).json({ ok: true, items: wishlistView(req.auth.user.id) });
}));

router.delete('/account/wishlist/:productId', requireUser, wrap(async (req, res) => {
  const before = db.wishlists.length;
  db.wishlists = db.wishlists.filter((row) => !(row.userId === req.auth.user.id && row.productId === req.params.productId));
  if (db.wishlists.length !== before) persist();
  res.json({ ok: true, items: wishlistView(req.auth.user.id) });
}));

router.get('/account/dashboard', requireUser, wrap(async (req, res) => {
  const { user } = req.auth;
  const orders = db.orders
    .filter((row) => row.customerUserId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((order) => {
      const business = findById('businesses', order.businessId);
      const items = db.orderItems.filter((row) => row.orderId === order.id);
      const payment = db.payments.find((row) => row.orderId === order.id) || null;
      const delivery = db.deliveries.find((row) => row.orderId === order.id) || null;
      return {
        ...order,
        businessName: business ? business.name : 'BrightPath business',
        items,
        payment: payment ? { status: payment.status, method: payment.method, amountCents: payment.amountCents } : null,
        delivery: delivery ? { status: delivery.status, address: delivery.address } : null,
      };
    });
  const bookings = db.bookings
    .filter((row) => row.customerUserId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((booking) => {
      const business = findById('businesses', booking.businessId);
      return { ...booking, businessName: business ? business.name : 'BrightPath provider' };
    });
  const payments = db.payments
    .filter((row) => row.customerUserId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id));
  const deliveries = db.deliveries
    .filter((row) => row.customerUserId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id));
  const reviews = db.reviews
    .filter((row) => row.userId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id));
  const notifications = db.notifications
    .filter((row) => row.userId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id))
    .slice(0, 20);
  const tickets = db.tickets
    .filter((row) => row.customerUserId === user.id || row.userId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id));
  const transportRequests = db.transportRequests
    .filter((row) => row.customerUserId === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id));

  res.json({
    currency: CURRENCY(),
    summary: {
      orders: orders.length,
      openOrders: orders.filter((o) => !['completed', 'cancelled', 'refunded'].includes(o.status)).length,
      bookings: bookings.length,
      wishlist: wishlistView(user.id).length,
      reviews: reviews.length,
      notifications: notifications.filter((n) => !n.readAt).length,
    },
    orders,
    bookings,
    payments,
    deliveries,
    reviews,
    notifications,
    tickets,
    transportRequests,
    wishlist: wishlistView(user.id),
  });
}));

router.post('/market/service-bookings', requireUser, wrap(async (req, res) => {
  const service = findById('services', req.body.serviceId);
  need(service && service.status !== 'inactive', 404, 'That service is not available.', 'service_unavailable');
  const business = findById('businesses', service.businessId);
  need(business && business.status === 'approved', 404, 'That provider is not available.', 'service_unavailable');
  const scheduledFor = text(req.body.scheduledFor, 40);
  need(scheduledFor, 400, 'Choose a date and time for your booking.', 'schedule_required');
  const address = text(req.body.address, 300);
  need(address, 400, 'Add the location where the service is needed.', 'address_required');

  const booking = {
    id: nextId('bookings'),
    reference: reference('BP-BK'),
    customerUserId: req.auth.user.id,
    businessId: business.id,
    serviceId: service.id,
    service: service.name,
    priceCents: service.priceCents,
    priceUnit: service.priceUnit || 'visit',
    currency: business.currency || CURRENCY(),
    scheduledFor,
    address,
    notes: text(req.body.notes, 500),
    status: 'pending',
    preview: business.sample === true,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.bookings.push(booking);
  persist();
  notifyUser(req.auth.user.id, 'Booking request sent', `${business.name} will confirm your ${service.name} booking (${booking.reference}).`, '/account');
  notifyAdmins('New service booking', `${booking.reference} · ${service.name} · ${business.name}`, '/admin');
  emitEvent('booking.created', { title: 'Service booking requested', body: `${service.name} with ${business.name}`, link: '/admin' });
  audit({ actor: req.auth.user, action: 'booking.service.create', targetType: 'booking', targetId: booking.id, ip: req.ip });
  res.status(201).json({ booking, businessName: business.name, serviceName: service.name });
}));

router.get('/market/orders/:reference', requireUser, wrap(async (req, res) => {
  const order = db.orders.find((row) => row.reference === req.params.reference || String(row.id) === req.params.reference);
  need(order, 404, 'Order not found.', 'order_not_found');
  const isOwner = order.customerUserId === req.auth.user.id;
  const business = findById('businesses', order.businessId);
  const isBusiness = business && business.ownerUserId === req.auth.user.id;
  const admin = ['administrator', 'platform_owner'].includes(req.auth.role);
  need(isOwner || isBusiness || admin, 403, 'You cannot view this order.', 'forbidden');
  const items = db.orderItems.filter((row) => row.orderId === order.id);
  const payment = db.payments.find((row) => row.orderId === order.id) || null;
  const delivery = db.deliveries.find((row) => row.orderId === order.id) || null;
  res.json({
    order,
    items,
    payment,
    delivery,
    businessName: business ? business.name : 'BrightPath business',
    timeline: [
      { label: 'Order placed', at: order.createdAt, done: true },
      { label: 'Payment recorded', at: payment ? payment.createdAt : null, done: Boolean(payment) },
      { label: 'Preparing', at: order.status !== 'pending' ? order.updatedAt : null, done: ['confirmed', 'processing', 'ready', 'dispatched', 'delivered', 'completed'].includes(order.status) },
      { label: 'Out for delivery', at: delivery && ['dispatched', 'in_transit'].includes(delivery.status) ? delivery.updatedAt : null, done: Boolean(delivery && ['dispatched', 'in_transit', 'delivered'].includes(delivery.status)) },
      { label: 'Delivered', at: delivery && delivery.status === 'delivered' ? delivery.updatedAt : null, done: Boolean(delivery && delivery.status === 'delivered') || order.status === 'completed' },
    ],
    currency: order.currency || CURRENCY(),
  });
}));

router.post('/market/transport/requests', requireUser, wrap(async (req, res) => {
  const category = TRANSPORT_CATEGORIES.find((entry) => entry.slug === req.body.category);
  need(category, 400, 'Choose the kind of transport you need.', 'category_required');
  const pickup = text(req.body.pickup, 200);
  const destination = text(req.body.destination, 200);
  need(pickup, 400, 'Add a pickup location.', 'pickup_required');
  need(destination, 400, 'Add a destination.', 'destination_required');
  const request = {
    id: nextId('transportRequests'),
    reference: reference('BP-TR'),
    customerUserId: req.auth.user.id,
    category: category.slug,
    categoryName: category.name,
    pickup,
    destination,
    when: text(req.body.when, 40) || nowIso(),
    notes: text(req.body.notes, 400),
    passengers: Math.max(1, Math.min(60, number(req.body.passengers, 1))),
    status: 'requested',
    estimateCents: category.baseCents,
    currency: CURRENCY(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.transportRequests.push(request);
  persist();
  notifyAdmins('New transport request', `${request.reference} · ${category.name} · ${pickup} → ${destination}`, '/admin');
  notifyUser(req.auth.user.id, 'Transport request received', `We are matching a provider for ${pickup} → ${destination} (${request.reference}).`, '/account');
  emitEvent('transport.requested', { title: 'Transport request', body: `${category.name}: ${pickup} → ${destination}`, link: '/admin' });
  res.status(201).json({ request });
}));

router.post('/market/transport/driver-applications', requireUser, wrap(async (req, res) => {
  const fullName = text(req.body.fullName, 120);
  const phone = text(req.body.phone, 40);
  const vehicle = text(req.body.vehicle, 80);
  need(fullName, 400, 'Add your full name.', 'name_required');
  need(phone, 400, 'Add a phone number we can reach you on.', 'phone_required');
  need(vehicle, 400, 'Tell us the vehicle you will use.', 'vehicle_required');
  const application = {
    id: nextId('driverApplications'),
    userId: req.auth.user.id,
    fullName,
    phone,
    vehicle,
    plate: text(req.body.plate, 20),
    category: text(req.body.category, 40) || 'ride',
    licence: text(req.body.licence, 60),
    status: 'pending',
    createdAt: nowIso(),
  };
  db.driverApplications.push(application);
  persist();
  notifyAdmins('Driver application', `${fullName} · ${vehicle} · ${phone}`, '/admin');
  res.status(201).json({ application });
}));

router.get('/market/categories/:slug', wrap(async (req, res) => {
  const category = categoryBySlug(req.params.slug);
  need(category, 404, 'Category not found.', 'category_not_found');
  res.json({
    category: categoryView(category),
    products: searchProducts({ category: category.slug, limit: 24 }),
    services: searchServices({ category: category.slug, limit: 12 }),
    businesses: searchBusinesses({ category: category.slug, limit: 12 }),
  });
}));

export default router;
