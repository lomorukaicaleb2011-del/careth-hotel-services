import express from 'express';
import { db, persist, nextId, nowIso, findById } from '../store.js';
import { wrap, need, text, number } from './helpers.js';
import { requireAdmin, audit } from '../auth.js';
import { notifyAdmins } from '../automation.js';
import { CATEGORY_SEEDS, SERVICE_CATEGORIES, slugify, purgePreviewMarketplace, categories, categoryView, productCard, serviceCard, businessCard, ensureCategories } from '../catalog.js';

const router = express.Router();

const adminOnly = [requireAdmin];

const priceToCents = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.round(parsed));
};

/* ------------------------------ categories ------------------------------ */

router.get('/market/categories', ...adminOnly, wrap(async (req, res) => {
  ensureCategories();
  res.json({
    items: db.categories
      .slice()
      .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999))
      .map((row) => ({ ...categoryView(row), active: row.active !== false, sample: row.sample === true })),
    suggested: CATEGORY_SEEDS.map((row) => row.name),
  });
}));

router.post('/market/categories', ...adminOnly, wrap(async (req, res) => {
  const name = text(req.body.name, 80);
  need(name, 400, 'Give the category a name.', 'name_required');
  const slug = slugify(req.body.slug || name);
  need(slug, 400, 'That name cannot be used as a category.', 'invalid_slug');
  need(!db.categories.some((row) => row.slug === slug), 409, 'A category with that name already exists.', 'category_exists');
  const row = {
    id: nextId('categories'),
    slug,
    name,
    icon: text(req.body.icon, 8) || '🧭',
    blurb: text(req.body.blurb, 200),
    sortOrder: number(req.body.sortOrder, db.categories.length + 1),
    active: req.body.active !== false,
    sample: false,
    createdAt: nowIso(),
  };
  db.categories.push(row);
  persist();
  audit({ actor: req.auth.user, action: 'category.create', targetType: 'category', targetId: row.id, ip: req.ip });
  res.status(201).json({ category: categoryView(row) });
}));

router.patch('/market/categories/:id', ...adminOnly, wrap(async (req, res) => {
  const row = findById('categories', req.params.id);
  need(row, 404, 'Category not found.', 'category_not_found');
  if (req.body.name != null) row.name = text(req.body.name, 80) || row.name;
  if (req.body.icon != null) row.icon = text(req.body.icon, 8) || row.icon;
  if (req.body.blurb != null) row.blurb = text(req.body.blurb, 200);
  if (req.body.sortOrder != null) row.sortOrder = number(req.body.sortOrder, row.sortOrder);
  if (req.body.active != null) row.active = req.body.active !== false;
  persist();
  audit({ actor: req.auth.user, action: 'category.update', targetType: 'category', targetId: row.id, ip: req.ip });
  res.json({ category: { ...categoryView(row), active: row.active !== false } });
}));

router.delete('/market/categories/:id', ...adminOnly, wrap(async (req, res) => {
  const row = findById('categories', req.params.id);
  need(row, 404, 'Category not found.', 'category_not_found');
  const inUse = db.products.some((p) => p.categorySlug === row.slug)
    || db.services.some((s) => s.categorySlug === row.slug)
    || db.businesses.some((b) => b.categorySlug === row.slug);
  if (inUse) {
    row.active = false;
    persist();
    return res.json({ removed: false, deactivated: true, message: 'Category is in use, so it was hidden from the marketplace instead of deleted.' });
  }
  db.categories = db.categories.filter((c) => c.id !== row.id);
  persist();
  audit({ actor: req.auth.user, action: 'category.delete', targetType: 'category', targetId: row.id, ip: req.ip });
  res.json({ removed: true });
}));

/* ------------------------------ products ------------------------------ */

router.post('/market/products', ...adminOnly, wrap(async (req, res) => {
  const business = findById('businesses', req.body.businessId);
  need(business, 404, 'Choose the business that sells this product.', 'business_required');
  const name = text(req.body.name, 120);
  need(name, 400, 'Give the product a name.', 'name_required');
  const priceCents = priceToCents(req.body.priceCents ?? (req.body.price != null ? Number(req.body.price) * 100 : 0));
  need(priceCents > 0, 400, 'Set a price greater than zero.', 'price_required');
  const product = {
    id: nextId('products'),
    businessId: business.id,
    name,
    description: text(req.body.description, 600),
    priceCents,
    compareAtCents: priceToCents(req.body.compareAtCents),
    categorySlug: text(req.body.categorySlug, 40) || business.categorySlug || '',
    stock: Math.max(0, number(req.body.stock, 0)),
    badge: text(req.body.badge, 20),
    variations: Array.isArray(req.body.variations) ? req.body.variations.slice(0, 5) : [],
    art: text(req.body.art, 24) || business.categorySlug || 'retail',
    active: req.body.active !== false,
    sample: false,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.products.push(product);
  persist();
  audit({ actor: req.auth.user, action: 'product.create', targetType: 'product', targetId: product.id, ip: req.ip });
  res.status(201).json({ product: productCard(product) });
}));

router.patch('/market/products/:id', ...adminOnly, wrap(async (req, res) => {
  const product = findById('products', req.params.id);
  need(product, 404, 'Product not found.', 'product_not_found');
  if (req.body.name != null) product.name = text(req.body.name, 120) || product.name;
  if (req.body.description != null) product.description = text(req.body.description, 600);
  if (req.body.priceCents != null) product.priceCents = priceToCents(req.body.priceCents);
  if (req.body.compareAtCents != null) product.compareAtCents = priceToCents(req.body.compareAtCents);
  if (req.body.stock != null) product.stock = Math.max(0, number(req.body.stock, product.stock));
  if (req.body.categorySlug != null) product.categorySlug = text(req.body.categorySlug, 40);
  if (req.body.active != null) product.active = req.body.active !== false;
  if (req.body.badge != null) product.badge = text(req.body.badge, 20);
  if (req.body.sample === false) product.sample = false;
  product.updatedAt = nowIso();
  persist();
  audit({ actor: req.auth.user, action: 'product.update', targetType: 'product', targetId: product.id, ip: req.ip });
  res.json({ product: productCard(product) });
}));

router.delete('/market/products/:id', ...adminOnly, wrap(async (req, res) => {
  const product = findById('products', req.params.id);
  need(product, 404, 'Product not found.', 'product_not_found');
  product.active = false;
  product.updatedAt = nowIso();
  persist();
  audit({ actor: req.auth.user, action: 'product.archive', targetType: 'product', targetId: product.id, ip: req.ip });
  res.json({ ok: true, archived: true });
}));

/* ------------------------------ services ------------------------------ */

router.get('/market/services', ...adminOnly, wrap(async (req, res) => {
  res.json({
    items: db.services.map((row) => ({ ...serviceCard(row), status: row.status || 'active', sample: row.sample === true })),
    categories: SERVICE_CATEGORIES,
  });
}));

router.post('/market/services', ...adminOnly, wrap(async (req, res) => {
  const business = findById('businesses', req.body.businessId);
  need(business, 404, 'Choose the business that provides this service.', 'business_required');
  const name = text(req.body.name, 120);
  need(name, 400, 'Give the service a name.', 'name_required');
  const priceCents = priceToCents(req.body.priceCents ?? (req.body.price != null ? Number(req.body.price) * 100 : 0));
  need(priceCents > 0, 400, 'Set a price greater than zero.', 'price_required');
  const service = {
    id: nextId('services'),
    businessId: business.id,
    name,
    description: text(req.body.description, 600),
    categorySlug: text(req.body.categorySlug, 40) || 'other',
    priceCents,
    priceUnit: text(req.body.priceUnit, 20) || 'visit',
    durationMinutes: Math.max(15, number(req.body.durationMinutes, 60)),
    availability: Array.isArray(req.body.availability) && req.body.availability.length ? req.body.availability.slice(0, 7) : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    location: text(req.body.location, 120) || business.location || '',
    status: 'active',
    sample: false,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.services.push(service);
  persist();
  audit({ actor: req.auth.user, action: 'service.create', targetType: 'service', targetId: service.id, ip: req.ip });
  res.status(201).json({ service: serviceCard(service) });
}));

router.patch('/market/services/:id', ...adminOnly, wrap(async (req, res) => {
  const service = findById('services', req.params.id);
  need(service, 404, 'Service not found.', 'service_not_found');
  if (req.body.name != null) service.name = text(req.body.name, 120) || service.name;
  if (req.body.description != null) service.description = text(req.body.description, 600);
  if (req.body.priceCents != null) service.priceCents = priceToCents(req.body.priceCents);
  if (req.body.priceUnit != null) service.priceUnit = text(req.body.priceUnit, 20) || service.priceUnit;
  if (req.body.categorySlug != null) service.categorySlug = text(req.body.categorySlug, 40);
  if (req.body.durationMinutes != null) service.durationMinutes = Math.max(15, number(req.body.durationMinutes, service.durationMinutes));
  if (req.body.status != null) service.status = ['active', 'inactive'].includes(req.body.status) ? req.body.status : service.status;
  service.updatedAt = nowIso();
  persist();
  audit({ actor: req.auth.user, action: 'service.update', targetType: 'service', targetId: service.id, ip: req.ip });
  res.json({ service: serviceCard(service) });
}));

router.delete('/market/services/:id', ...adminOnly, wrap(async (req, res) => {
  const service = findById('services', req.params.id);
  need(service, 404, 'Service not found.', 'service_not_found');
  service.status = 'inactive';
  service.updatedAt = nowIso();
  persist();
  audit({ actor: req.auth.user, action: 'service.deactivate', targetType: 'service', targetId: service.id, ip: req.ip });
  res.json({ ok: true });
}));

/* ------------------------------ businesses ------------------------------ */

router.post('/market/businesses', ...adminOnly, wrap(async (req, res) => {
  const name = text(req.body.name, 120);
  need(name, 400, 'Give the business a name.', 'name_required');
  const ownerEmail = text(req.body.ownerEmail, 160).toLowerCase();
  let owner = null;
  if (ownerEmail) {
    owner = db.users.find((row) => row.email && row.email.toLowerCase() === ownerEmail) || null;
    need(owner, 404, 'No BrightPath account uses that email yet. Ask the owner to register first, then link the business.', 'owner_not_found');
  }
  const categorySlug = text(req.body.categorySlug, 40);
  const business = {
    id: nextId('businesses'),
    slug: slugify(req.body.slug || name),
    name,
    description: text(req.body.description, 600),
    categorySlug,
    category: categorySlug,
    location: text(req.body.location, 120),
    phone: text(req.body.phone, 40),
    email: text(req.body.email, 160),
    hours: text(req.body.hours, 120),
    verified: req.body.verified === true,
    featured: req.body.featured === true,
    status: 'approved',
    ownerUserId: owner ? owner.id : null,
    ratingCount: 0,
    ratingSum: 0,
    art: categorySlug || 'retail',
    currency: db.settings.currency,
    sample: false,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.businesses.push(business);
  if (owner) {
    owner.businessId = business.id;
    owner.businessRole = owner.businessRole || 'owner';
  }
  persist();
  audit({ actor: req.auth.user, action: 'business.create', targetType: 'business', targetId: business.id, ip: req.ip });
  if (owner) notifyAdmins('Business linked to owner', `${business.name} is now managed by ${ownerEmail}`, '/admin');
  res.status(201).json({ business: businessCard(business) });
}));

/* ------------------------------ preview data ------------------------------ */

router.get('/market/sample-data', ...adminOnly, wrap(async (req, res) => {
  const businessIds = new Set(db.businesses.filter((row) => row.sample === true).map((row) => row.id));
  res.json({
    present: businessIds.size > 0,
    businesses: businessIds.size,
    products: db.products.filter((row) => row.sample === true || businessIds.has(row.businessId)).length,
    services: db.services.filter((row) => row.sample === true || businessIds.has(row.businessId)).length,
    note: 'Preview listings are labelled in the marketplace and never counted as real revenue. Purge them once your own businesses are published.',
  });
}));

router.delete('/market/sample-data', ...adminOnly, wrap(async (req, res) => {
  const removed = purgePreviewMarketplace();
  db.settings.marketplaceSeeded = 'purged';
  persist();
  audit({ actor: req.auth.user, action: 'marketplace.preview.purge', targetType: 'platform', targetId: null, detail: removed, ip: req.ip });
  res.json({ ok: true, removed });
}));

export default router;
