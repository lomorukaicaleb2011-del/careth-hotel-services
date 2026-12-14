import { db, persist, nextId, nowIso } from './store.js';

/* ------------------------------------------------------------------ *
 * BrightPath marketplace catalogue
 * ------------------------------------------------------------------ */

export const CURRENCY = () => db.settings.currency || 'UGX';

export const CATEGORY_SEEDS = [
  { slug: 'electronics', name: 'Electronics & Technology', icon: '📱', art: 'electronics', blurb: 'Phones, laptops, audio and smart devices from trusted sellers.' },
  { slug: 'fashion', name: 'Fashion & Clothing', icon: '👗', art: 'fashion', blurb: 'Tailors, boutiques, shoes and accessories for every occasion.' },
  { slug: 'home', name: 'Home & Furniture', icon: '🛋️', art: 'home', blurb: 'Furniture, decor and appliances to make a house a home.' },
  { slug: 'food', name: 'Food & Groceries', icon: '🥬', art: 'food', blurb: 'Fresh produce, pantry staples and restaurant favourites.' },
  { slug: 'beauty', name: 'Beauty & Personal Care', icon: '💅', art: 'beauty', blurb: 'Salons, skincare, barbers and wellness specialists.' },
  { slug: 'automotive', name: 'Automotive Services', icon: '🚗', art: 'automotive', blurb: 'Car wash, mechanics, spare parts and vehicle care.' },
  { slug: 'transport', name: 'Transport & Delivery', icon: '🚚', art: 'transport', blurb: 'Rides, courier runs and freight across the region.' },
  { slug: 'property', name: 'Property Management', icon: '🏠', art: 'property', blurb: 'Rentals, caretaking, valuation and facility support.' },
  { slug: 'construction', name: 'Construction & Repairs', icon: '🧱', art: 'construction', blurb: 'Builders, plumbers, electricians and hardware suppliers.' },
  { slug: 'professional', name: 'Professional Services', icon: '💼', art: 'professional', blurb: 'Legal, accounting, insurance and consulting expertise.' },
  { slug: 'education', name: 'Education & Training', icon: '🎓', art: 'education', blurb: 'Schools, tutors, skills academies and certification.' },
  { slug: 'business', name: 'Business Solutions', icon: '📊', art: 'business', blurb: 'Printing, marketing, software and back-office support.' },
  { slug: 'cleaning', name: 'Cleaning Services', icon: '🧽', art: 'cleaning', blurb: 'Homes, offices, carpets and post-construction cleaning.' },
  { slug: 'agriculture', name: 'Agriculture & Supplies', icon: '🌾', art: 'agriculture', blurb: 'Seeds, inputs, equipment and agronomy advice.' },
  { slug: 'retail', name: 'Retail & Wholesale', icon: '🏬', art: 'retail', blurb: 'Distributors, wholesalers and general merchandise.' },
];

export const SERVICE_CATEGORIES = [
  { slug: 'car-wash', name: 'Car Washing & Detailing', icon: '🧼' },
  { slug: 'cleaning', name: 'Cleaning', icon: '🧽' },
  { slug: 'repairs', name: 'Repairs & Maintenance', icon: '🔧' },
  { slug: 'property', name: 'Property Management', icon: '🏠' },
  { slug: 'transport', name: 'Transport', icon: '🚕' },
  { slug: 'delivery', name: 'Delivery', icon: '📦' },
  { slug: 'professional', name: 'Professional Services', icon: '💼' },
  { slug: 'business-support', name: 'Business Support', icon: '📊' },
  { slug: 'maintenance', name: 'Facility Maintenance', icon: '🛠️' },
  { slug: 'other', name: 'Other Approved Services', icon: '✨' },
];

export const TRANSPORT_CATEGORIES = [
  { slug: 'ride', name: 'Ride hailing', icon: '🚕', blurb: 'City trips with vetted drivers.', baseCents: 800000 },
  { slug: 'airport', name: 'Airport transfer', icon: '✈️', blurb: 'Scheduled pickups and drop-offs.', baseCents: 1500000 },
  { slug: 'courier', name: 'Courier & parcel', icon: '📦', blurb: 'Same-day documents and parcels.', baseCents: 500000 },
  { slug: 'cargo', name: 'Cargo & freight', icon: '🚛', blurb: 'Bulk goods across districts.', baseCents: 4500000 },
  { slug: 'moving', name: 'Home & office moving', icon: '🏠', blurb: 'Packing, loading and transport.', baseCents: 6000000 },
  { slug: 'bus', name: 'Upcountry travel', icon: '🚌', blurb: 'Intercity seats and shuttles.', baseCents: 3500000 },
];

export const slugify = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const cents = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
};

const label = (value, fallback = '') => (typeof value === 'string' && value.trim() ? value.trim() : fallback);

/* ------------------------------ categories ------------------------------ */

export function categories() {
  return db.categories
    .filter((row) => row.active !== false)
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
}

export function categoryBySlug(slug) {
  const wanted = String(slug || '').toLowerCase();
  return db.categories.find((row) => row.slug === wanted || row.id === wanted) || null;
}

export function categoryView(row) {
  const seed = CATEGORY_SEEDS.find((entry) => entry.slug === row.slug) || {};
  const products = db.products.filter((p) => p.active !== false && p.categorySlug === row.slug);
  const services = db.services.filter((s) => s.status !== 'inactive' && s.categorySlug === row.slug);
  const businesses = db.businesses.filter((b) => b.status === 'approved' && b.categorySlug === row.slug);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    icon: row.icon || seed.icon || '🧭',
    art: row.art || seed.art || row.slug,
    blurb: row.blurb || seed.blurb || '',
    productCount: products.length,
    serviceCount: services.length,
    businessCount: businesses.length,
  };
}

export function ensureCategories() {
  let changed = false;
  CATEGORY_SEEDS.forEach((seed, index) => {
    const existing = db.categories.find((row) => row.slug === seed.slug || slugify(row.name) === seed.slug);
    if (!existing) {
      db.categories.push({
        id: nextId('categories'),
        slug: seed.slug,
        name: seed.name,
        icon: seed.icon,
        art: seed.art,
        blurb: seed.blurb,
        sortOrder: index + 1,
        active: true,
        sample: false,
        createdAt: nowIso(),
      });
      changed = true;
      return;
    }
    if (!existing.slug) { existing.slug = seed.slug; changed = true; }
    if (!existing.icon) { existing.icon = seed.icon; changed = true; }
    if (!existing.blurb) { existing.blurb = seed.blurb; changed = true; }
    if (existing.sortOrder == null) { existing.sortOrder = index + 1; changed = true; }
    if (existing.active == null) { existing.active = true; changed = true; }
  });
  return changed;
}

/* ------------------------------ normalisers ------------------------------ */

export function normalizeBusiness(row) {
  const category = categoryBySlug(row.categorySlug || row.category);
  return {
    ...row,
    name: label(row.name, 'BrightPath business'),
    categorySlug: category ? category.slug : label(row.categorySlug, ''),
    categoryName: category ? category.name : label(row.category, 'General'),
    verified: row.verified === true || row.verified === 'true',
    preview: row.sample === true,
  };
}

export function normalizeProduct(row) {
  const business = db.businesses.find((b) => b.id === row.businessId) || null;
  const category = categoryBySlug(row.categorySlug);
  return {
    ...row,
    name: label(row.name || row.title, 'Product'),
    priceCents: cents(row.priceCents ?? (row.price != null ? Number(row.price) * 100 : 0)),
    compareAtCents: cents(row.compareAtCents),
    stock: Number.isFinite(Number(row.stock)) ? Number(row.stock) : 0,
    categorySlug: category ? category.slug : label(row.categorySlug, ''),
    categoryName: category ? category.name : '',
    art: row.art || (category ? category.art : 'retail'),
    businessName: business ? business.name : 'BrightPath seller',
    businessSlug: business ? business.slug || business.id : '',
    location: row.location || (business ? business.location : ''),
    preview: row.sample === true || (business ? business.sample === true : false),
  };
}

export function normalizeService(row) {
  const business = db.businesses.find((b) => b.id === row.businessId) || null;
  const category = SERVICE_CATEGORIES.find((entry) => entry.slug === row.categorySlug) || null;
  return {
    ...row,
    name: label(row.name, 'Service'),
    priceCents: cents(row.priceCents),
    categorySlug: category ? category.slug : label(row.categorySlug, 'other'),
    categoryName: category ? category.name : 'Service',
    icon: category ? category.icon : '✨',
    businessName: business ? business.name : 'BrightPath provider',
    businessId: row.businessId || (business ? business.id : null),
    location: row.location || (business ? business.location : ''),
    preview: row.sample === true || (business ? business.sample === true : false),
  };
}

/* ------------------------------ ratings ------------------------------ */

export function ratingFor(businessId) {
  const rows = db.reviews.filter((row) => row.businessId === businessId);
  const business = db.businesses.find((b) => b.id === businessId);
  const seededCount = Number(business && business.ratingCount) || 0;
  const seededSum = Number(business && business.ratingSum) || 0;
  const liveSum = rows.reduce((total, row) => total + (Number(row.rating) || 0), 0);
  const count = rows.length + seededCount;
  if (!count) return { average: 0, count: 0 };
  return { average: Math.round(((liveSum + seededSum) / count) * 10) / 10, count };
}

/* ------------------------------ cards ------------------------------ */

export function productCard(row) {
  const product = normalizeProduct(row);
  const discount = product.compareAtCents > product.priceCents && product.compareAtCents > 0
    ? Math.round(((product.compareAtCents - product.priceCents) / product.compareAtCents) * 100)
    : 0;
  return {
    id: product.id,
    name: product.name,
    description: product.description || '',
    priceCents: product.priceCents,
    compareAtCents: product.compareAtCents || 0,
    discount,
    currency: CURRENCY(),
    stock: product.stock,
    inStock: product.stock > 0,
    art: product.art,
    categorySlug: product.categorySlug,
    categoryName: product.categoryName,
    businessId: product.businessId,
    businessName: product.businessName,
    location: product.location,
    badge: product.badge || '',
    variations: Array.isArray(product.variations) ? product.variations : [],
    createdAt: product.createdAt || '',
    preview: product.preview === true,
  };
}

export function serviceCard(row) {
  const service = normalizeService(row);
  const rating = service.businessId ? ratingFor(service.businessId) : { average: 0, count: 0 };
  return {
    id: service.id,
    name: service.name,
    description: service.description || '',
    priceCents: service.priceCents,
    priceUnit: service.priceUnit || 'visit',
    currency: CURRENCY(),
    durationMinutes: Number(service.durationMinutes) || 60,
    categorySlug: service.categorySlug,
    categoryName: service.categoryName,
    icon: service.icon,
    businessId: service.businessId,
    businessName: service.businessName,
    location: service.location,
    availability: Array.isArray(service.availability) ? service.availability : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    rating: rating.average,
    ratingCount: rating.count,
    preview: service.preview === true,
  };
}

export function businessCard(row) {
  const business = normalizeBusiness(row);
  const rating = ratingFor(business.id);
  const products = db.products.filter((p) => p.businessId === business.id && p.active !== false);
  const services = db.services.filter((s) => s.businessId === business.id && s.status !== 'inactive');
  return {
    id: business.id,
    slug: business.slug || business.id,
    name: business.name,
    description: business.description || '',
    categorySlug: business.categorySlug,
    categoryName: business.categoryName,
    location: business.location || '',
    phone: business.phone || '',
    email: business.email || '',
    verified: business.verified,
    rating: rating.average,
    ratingCount: rating.count,
    productCount: products.length,
    serviceCount: services.length,
    hours: business.hours || null,
    art: business.art || business.categorySlug || 'retail',
    preview: business.preview === true,
  };
}

export const approvedBusinesses = () => db.businesses.filter((row) => row.status === 'approved');
export const liveProducts = () => db.products.filter((row) => row.active !== false);
export const liveServices = () => db.services.filter((row) => row.status !== 'inactive');

/* ------------------------------ search ------------------------------ */

const matches = (haystack, needle) => String(haystack || '').toLowerCase().includes(needle);

export function searchProducts({ q = '', category = '', businessId = '', sort = 'featured', min = 0, max = 0, offers = false, verified = false, limit = 24, page = 1 } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  let rows = liveProducts().filter((product) => {
    const view = normalizeProduct(product);
    const business = db.businesses.find((b) => b.id === view.businessId);
    if (!business || business.status !== 'approved') return false;
    if (category && view.categorySlug !== category) return false;
    if (businessId && view.businessId !== businessId) return false;
    if (min && view.priceCents < cents(min)) return false;
    if (max && view.priceCents > cents(max)) return false;
    if (offers && !(view.compareAtCents > view.priceCents)) return false;
    if (verified && !(business.verified === true)) return false;
    if (!needle) return true;
    return matches(view.name, needle) || matches(view.description, needle) || matches(view.categoryName, needle) || matches(view.businessName, needle) || matches(view.location, needle);
  });
  rows = rows.map(normalizeProduct);
  const order = {
    'price-asc': (a, b) => a.priceCents - b.priceCents,
    'price-desc': (a, b) => b.priceCents - a.priceCents,
    newest: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
    name: (a, b) => a.name.localeCompare(b.name),
    featured: (a, b) => (Number(b.badge === 'featured') - Number(a.badge === 'featured')) || String(b.createdAt).localeCompare(String(a.createdAt)),
  };
  rows.sort(order[sort] || order.featured);
  const total = rows.length;
  const perPage = Math.min(60, Math.max(1, Number(limit) || 24));
  const current = Math.max(1, Number(page) || 1);
  const slice = rows.slice((current - 1) * perPage, current * perPage);
  return { items: slice.map(productCard), total, page: current, pages: Math.max(1, Math.ceil(total / perPage)), currency: CURRENCY() };
}

export function searchServices({ q = '', category = '', location = '', sort = 'featured', limit = 24, page = 1 } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  let rows = liveServices().filter((service) => {
    const view = normalizeService(service);
    const business = db.businesses.find((b) => b.id === view.businessId);
    if (!business || business.status !== 'approved') return false;
    if (category && view.categorySlug !== category) return false;
    if (location && !matches(view.location, String(location).toLowerCase())) return false;
    if (!needle) return true;
    return matches(view.name, needle) || matches(view.description, needle) || matches(view.categoryName, needle) || matches(view.businessName, needle);
  });
  rows = rows.map(normalizeService);
  rows.sort(sort === 'price-asc' ? (a, b) => a.priceCents - b.priceCents
    : sort === 'price-desc' ? (a, b) => b.priceCents - a.priceCents
      : (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const total = rows.length;
  const perPage = Math.min(60, Math.max(1, Number(limit) || 24));
  const current = Math.max(1, Number(page) || 1);
  return { items: rows.slice((current - 1) * perPage, current * perPage).map(serviceCard), total, page: current, pages: Math.max(1, Math.ceil(total / perPage)), currency: CURRENCY() };
}

export function searchBusinesses({ q = '', category = '', location = '', verified = false, sort = 'featured', limit = 24, page = 1 } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  let rows = approvedBusinesses().filter((business) => {
    const view = normalizeBusiness(business);
    if (category && view.categorySlug !== category) return false;
    if (location && !matches(view.location, String(location).toLowerCase())) return false;
    if (verified && view.verified !== true) return false;
    if (!needle) return true;
    return matches(view.name, needle) || matches(view.description, needle) || matches(view.categoryName, needle) || matches(view.location, needle);
  });
  rows = rows.map(normalizeBusiness);
  rows.sort(sort === 'name'
    ? (a, b) => a.name.localeCompare(b.name)
    : sort === 'rating'
      ? (a, b) => ratingFor(b.id).average - ratingFor(a.id).average
      : (a, b) => (Number(b.verified === true) - Number(a.verified === true)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const total = rows.length;
  const perPage = Math.min(60, Math.max(1, Number(limit) || 24));
  const current = Math.max(1, Number(page) || 1);
  return { items: rows.slice((current - 1) * perPage, current * perPage).map(businessCard), total, page: current, pages: Math.max(1, Math.ceil(total / perPage)) };
}

export function locations() {
  const seen = new Map();
  for (const business of approvedBusinesses()) {
    const place = label(business.location);
    if (!place) continue;
    seen.set(place, (seen.get(place) || 0) + 1);
  }
  return [...seen.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/* ------------------------------ storefront feed ------------------------------ */

export function storefront() {
  const products = liveProducts().filter((p) => {
    const business = db.businesses.find((b) => b.id === p.businessId);
    return business && business.status === 'approved';
  });
  const services = liveServices().filter((s) => {
    const business = db.businesses.find((b) => b.id === s.businessId);
    return business && business.status === 'approved';
  });
  const businesses = approvedBusinesses();
  const offers = products
    .filter((p) => cents(p.compareAtCents) > cents(p.priceCents) && cents(p.compareAtCents) > 0)
    .sort((a, b) => (cents(b.compareAtCents) - cents(b.priceCents)) - (cents(a.compareAtCents) - cents(a.priceCents)));

  const featured = businesses.filter((b) => b.featured === true);
  const verified = businesses.filter((b) => b.verified === true);
  const newestProducts = [...products].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const newestServices = [...services].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const byCategory = (slug) => businesses.find((b) => b.categorySlug === slug);

  return {
    currency: CURRENCY(),
    preview: products.some((p) => p.sample === true) || businesses.some((b) => b.sample === true),
    stats: {
      businesses: businesses.length,
      verifiedBusinesses: verified.length,
      products: products.length,
      services: services.length,
      categories: categories().length,
      locations: locations().length,
      orders: db.orders.filter((o) => o.preview !== true).length,
      deliveries: db.deliveries.length,
    },
    categories: categories().map(categoryView),
    featuredBusinesses: (featured.length ? featured : businesses).slice(0, 8).map(businessCard),
    verifiedBusinesses: (verified.length ? verified : businesses).slice(0, 6).map(businessCard),
    popularProducts: products.slice(0, 8).map(productCard),
    newArrivals: newestProducts.slice(0, 8).map(productCard),
    offers: offers.slice(0, 4).map(productCard),
    recommendedServices: services.slice(0, 8).map(serviceCard),
    nearbyServices: [...services]
      .sort((a, b) => String(a.location || '').localeCompare(String(b.location || '')))
      .slice(0, 6)
      .map(serviceCard),
    destinations: locations().slice(0, 8),
    transport: {
      categories: TRANSPORT_CATEGORIES,
      providers: businesses
        .filter((b) => b.categorySlug === 'transport')
        .slice(0, 4)
        .map(businessCard),
      rideCount: db.transportRequests.filter((r) => r.status !== 'cancelled').length,
      drivers: db.driverApplications.filter((r) => r.status === 'approved').length,
    },
    highlightBusiness: (byCategory('food') || businesses[0]) ? businessCard(byCategory('food') || businesses[0]) : null,
  };
}

/* ------------------------------ preview catalogue ------------------------------ */

/**
 * Development preview catalogue. Every row is stored with sample: true so the UI can
 * label it and administrators can purge it in one action once real listings exist.
 */
const PREVIEW_BUSINESSES = [
  { name: 'Nakawa Tech Hub', categorySlug: 'electronics', location: 'Kampala', description: 'Verified electronics retailer for phones, laptops and accessories with a two-year warranty on selected devices.', phone: '+256 700 111 222', verified: true, featured: true, rating: 4.7, ratingCount: 128, hours: 'Mon–Sat 8:00–19:00' },
  { name: 'Kigali Threads Tailoring', categorySlug: 'fashion', location: 'Kigali', description: 'Bespoke tailoring, bridal wear and ready-to-wear collections made by a team of twelve artisans.', phone: '+250 788 222 333', verified: true, featured: true, rating: 4.8, ratingCount: 96, hours: 'Mon–Fri 9:00–18:00' },
  { name: 'Entebbe Home & Living', categorySlug: 'home', location: 'Entebbe', description: 'Furniture, bedding and kitchenware with delivery across the greater Kampala area.', phone: '+256 701 333 444', verified: true, featured: false, rating: 4.4, ratingCount: 64, hours: 'Mon–Sat 9:00–18:00' },
  { name: 'Ssemakula Fresh Market', categorySlug: 'food', location: 'Kampala', description: 'Farm-direct produce, pantry staples and same-day grocery baskets for households and offices.', phone: '+256 702 444 555', verified: true, featured: true, rating: 4.6, ratingCount: 210, hours: 'Daily 7:00–20:00' },
  { name: 'Glow Beauty Studio', categorySlug: 'beauty', location: 'Jinja', description: 'Salon and skincare studio offering braiding, facials, nails and bridal beauty packages.', phone: '+256 703 555 666', verified: true, featured: false, rating: 4.9, ratingCount: 88, hours: 'Tue–Sun 9:00–19:00' },
  { name: 'AutoCare Garage & Wash', categorySlug: 'automotive', location: 'Kampala', description: 'Full-service garage: diagnostics, servicing, body work and a professional car wash bay.', phone: '+256 704 666 777', verified: true, featured: true, rating: 4.5, ratingCount: 142, hours: 'Mon–Sat 7:30–18:30' },
  { name: 'SwiftPath Logistics', categorySlug: 'transport', location: 'Kampala', description: 'Courier, cargo and moving services with tracked deliveries and vetted drivers.', phone: '+256 705 777 888', verified: true, featured: true, rating: 4.3, ratingCount: 173, hours: 'Daily 6:00–21:00' },
  { name: 'Mbarara Property Partners', categorySlug: 'property', location: 'Mbarara', description: 'Rental management, caretaking and valuation for residential and commercial property.', phone: '+256 706 888 999', verified: false, featured: false, rating: 4.2, ratingCount: 37, hours: 'Mon–Fri 8:30–17:30' },
  { name: 'SolidBuild Contractors', categorySlug: 'construction', location: 'Gulu', description: 'Renovations, roofing, plumbing and electrical installation by certified tradespeople.', phone: '+256 707 999 000', verified: true, featured: false, rating: 4.4, ratingCount: 51, hours: 'Mon–Sat 8:00–18:00' },
  { name: 'BrightBooks Advisory', categorySlug: 'professional', location: 'Kampala', description: 'Accounting, tax filing and compliance support for small and growing businesses.', phone: '+256 708 123 456', verified: true, featured: false, rating: 4.8, ratingCount: 74, hours: 'Mon–Fri 8:00–17:00' },
  { name: 'SkillBridge Academy', categorySlug: 'education', location: 'Kampala', description: 'Practical training in digital skills, bookkeeping and business management with certificates.', phone: '+256 709 234 567', verified: false, featured: false, rating: 4.6, ratingCount: 29, hours: 'Mon–Sat 8:00–20:00' },
  { name: 'Sparkle Cleaning Crew', categorySlug: 'cleaning', location: 'Entebbe', description: 'Home, office and post-construction cleaning with trained, uniformed teams.', phone: '+256 710 345 678', verified: true, featured: false, rating: 4.7, ratingCount: 63, hours: 'Mon–Sat 7:00–19:00' },
];

const PREVIEW_PRODUCTS = [
  { business: 'Nakawa Tech Hub', name: 'Tecno Spark 20 — 256GB', description: '6.6" display, 50MP camera, 5,000mAh battery with a two-year local warranty.', price: 699000, compareAt: 849000, categorySlug: 'electronics', stock: 14, badge: 'offer' },
  { business: 'Nakawa Tech Hub', name: 'HP EliteBook 840 (Refurbished)', description: 'Core i5, 16GB RAM, 512GB SSD. Professionally tested with a 6-month warranty.', price: 1850000, categorySlug: 'electronics', stock: 6 },
  { business: 'Nakawa Tech Hub', name: 'Anker 20,000mAh Power Bank', description: 'Fast-charge power bank with dual USB output and USB-C input.', price: 189000, compareAt: 235000, categorySlug: 'electronics', stock: 32, badge: 'offer' },
  { business: 'Nakawa Tech Hub', name: 'Wireless Noise-Cancelling Headphones', description: 'Over-ear Bluetooth headphones with 30-hour battery life and travel case.', price: 320000, categorySlug: 'electronics', stock: 11 },
  { business: 'Kigali Threads Tailoring', name: 'Custom Ankara Two-Piece Set', description: 'Tailored to your measurements in 5 working days. Fabric sourced locally.', price: 260000, categorySlug: 'fashion', stock: 8, variations: [{ name: 'Size', options: ['S', 'M', 'L', 'XL'] }] },
  { business: 'Kigali Threads Tailoring', name: 'Bridal Gown Consultation & Fitting', description: 'Two fittings with a dedicated stylist plus alterations before the wedding day.', price: 450000, categorySlug: 'fashion', stock: 4 },
  { business: 'Kigali Threads Tailoring', name: 'Handcrafted Leather Sandals', description: 'Full-grain leather sandals, hand-stitched, sizes 36–45.', price: 145000, categorySlug: 'fashion', stock: 20, variations: [{ name: 'Size', options: ['36', '38', '40', '42', '44'] }] },
  { business: 'Entebbe Home & Living', name: '3-Seater Fabric Sofa', description: 'Hardwood frame, removable covers, delivered and assembled in Kampala or Entebbe.', price: 1450000, compareAt: 1720000, categorySlug: 'home', stock: 5, badge: 'offer' },
  { business: 'Entebbe Home & Living', name: 'Queen Bed Frame with Headboard', description: 'Solid wood frame with upholstered headboard. Mattress sold separately.', price: 980000, categorySlug: 'home', stock: 7 },
  { business: 'Entebbe Home & Living', name: 'Cookware Starter Set (8 pieces)', description: 'Non-stick pots and pans with lids, suitable for gas and electric hobs.', price: 315000, categorySlug: 'home', stock: 16 },
  { business: 'Ssemakula Fresh Market', name: 'Weekly Family Grocery Basket', description: 'Fresh produce, staples and cooking oil for a household of four, delivered chilled.', price: 135000, compareAt: 160000, categorySlug: 'food', stock: 40, badge: 'offer' },
  { business: 'Ssemakula Fresh Market', name: 'Matooke Bunch (Large)', description: 'Farm-direct matooke harvested to order, delivered within 24 hours.', price: 38000, categorySlug: 'food', stock: 60 },
  { business: 'Ssemakula Fresh Market', name: 'Office Coffee & Snack Pack', description: 'Ground coffee, tea, sugar and biscuits for a team of ten for one week.', price: 92000, categorySlug: 'food', stock: 25 },
  { business: 'Glow Beauty Studio', name: 'Bridal Beauty Package', description: 'Trial session, make-up, hair styling and nails for the bride and two attendants.', price: 520000, categorySlug: 'beauty', stock: 6 },
  { business: 'Glow Beauty Studio', name: 'Deep Cleansing Facial', description: '60-minute facial with steam, extraction and a hydrating mask.', price: 95000, categorySlug: 'beauty', stock: 18 },
  { business: 'AutoCare Garage & Wash', name: 'Full Service & Diagnostics', description: 'Oil and filter change, brake inspection and a full electronic diagnostic report.', price: 210000, categorySlug: 'automotive', stock: 12 },
  { business: 'AutoCare Garage & Wash', name: 'Premium Wash & Interior Detail', description: 'Exterior hand wash, wax, engine bay clean and full interior vacuum.', price: 65000, compareAt: 80000, categorySlug: 'automotive', stock: 30, badge: 'offer' },
  { business: 'SwiftPath Logistics', name: 'Same-Day Parcel Delivery (City)', description: 'Door-to-door parcel delivery within Kampala, tracked from pickup to drop-off.', price: 15000, categorySlug: 'transport', stock: 100 },
  { business: 'Mbarara Property Partners', name: 'Tenant Vetting & Lease Pack', description: 'Reference checks, tenancy agreement and inventory report for one unit.', price: 180000, categorySlug: 'property', stock: 10 },
  { business: 'SolidBuild Contractors', name: 'Bathroom Renovation Package', description: 'Tiling, plumbing and fittings labour for a standard bathroom, materials quoted separately.', price: 2400000, categorySlug: 'construction', stock: 4 },
  { business: 'SolidBuild Contractors', name: 'Cement (50kg bag)', description: 'Locally manufactured 32.5N cement delivered to site.', price: 34000, categorySlug: 'construction', stock: 200 },
  { business: 'BrightBooks Advisory', name: 'Monthly Bookkeeping Retainer', description: 'Bookkeeping, bank reconciliation and a monthly management report.', price: 350000, categorySlug: 'professional', stock: 15 },
  { business: 'SkillBridge Academy', name: 'Digital Marketing Short Course', description: 'Six evening sessions covering social media, ads and analytics with a certificate.', price: 280000, compareAt: 340000, categorySlug: 'education', stock: 20, badge: 'offer' },
  { business: 'Sparkle Cleaning Crew', name: 'Deep Clean — 3 Bedroom Home', description: 'Team of three for four hours: kitchen, bathrooms, floors, windows and balconies.', price: 160000, categorySlug: 'cleaning', stock: 12 },
  { business: 'Sparkle Cleaning Crew', name: 'Office Cleaning Contract (Monthly)', description: 'Daily cleaning for offices up to 200 square metres, supplies included.', price: 750000, categorySlug: 'cleaning', stock: 8 },
  { business: 'Entebbe Home & Living', name: 'Wholesale Bedding Bundle (10 sets)', description: 'Ten cotton bed sets for guest houses and small hotels, mixed sizes.', price: 1250000, categorySlug: 'retail', stock: 9 },
];

const PREVIEW_SERVICES = [
  { business: 'AutoCare Garage & Wash', name: 'Express Car Wash', categorySlug: 'car-wash', price: 25000, priceUnit: 'visit', durationMinutes: 45, description: 'Exterior wash, tyre shine and interior vacuum while you wait.' },
  { business: 'AutoCare Garage & Wash', name: 'Full Vehicle Detailing', categorySlug: 'car-wash', price: 120000, priceUnit: 'visit', durationMinutes: 180, description: 'Interior shampoo, paint decontamination, wax and engine bay cleaning.' },
  { business: 'Sparkle Cleaning Crew', name: 'Home Deep Cleaning', categorySlug: 'cleaning', price: 160000, priceUnit: 'visit', durationMinutes: 240, description: 'Whole-home deep clean by a trained team of three, supplies included.' },
  { business: 'Sparkle Cleaning Crew', name: 'Post-Construction Cleaning', categorySlug: 'cleaning', price: 420000, priceUnit: 'job', durationMinutes: 480, description: 'Debris removal, dust control and final finish clean before handover.' },
  { business: 'SolidBuild Contractors', name: 'Emergency Plumbing Repair', categorySlug: 'repairs', price: 85000, priceUnit: 'visit', durationMinutes: 90, description: 'Leak diagnosis and repair for burst pipes, taps and cisterns.' },
  { business: 'SolidBuild Contractors', name: 'Electrical Fault Finding', categorySlug: 'repairs', price: 95000, priceUnit: 'visit', durationMinutes: 120, description: 'Certified electrician to trace faults and issue a safety report.' },
  { business: 'Mbarara Property Partners', name: 'Property Management Retainer', categorySlug: 'property', price: 300000, priceUnit: 'month', durationMinutes: 60, description: 'Rent collection, tenant communication and monthly property inspections.' },
  { business: 'SwiftPath Logistics', name: 'Airport Transfer (One Way)', categorySlug: 'transport', price: 140000, priceUnit: 'trip', durationMinutes: 90, description: 'Meet-and-greet airport pickup with flight tracking and luggage assistance.' },
  { business: 'SwiftPath Logistics', name: 'Bulk Cargo Move', categorySlug: 'delivery', price: 650000, priceUnit: 'job', durationMinutes: 300, description: 'Truck and two loaders for bulky goods across the city.' },
  { business: 'BrightBooks Advisory', name: 'Tax Filing Consultation', categorySlug: 'professional', price: 200000, priceUnit: 'session', durationMinutes: 60, description: 'Review of your position and preparation of the quarterly filing.' },
  { business: 'BrightBooks Advisory', name: 'Business Plan Review', categorySlug: 'business-support', price: 250000, priceUnit: 'session', durationMinutes: 90, description: 'Structured feedback on your plan with a written improvement list.' },
  { business: 'Glow Beauty Studio', name: 'Bridal Make-Up & Hair', categorySlug: 'other', price: 350000, priceUnit: 'session', durationMinutes: 150, description: 'On-location bridal make-up and styling with a pre-wedding trial.' },
];

export function seedPreviewMarketplace() {
  if (db.settings.marketplaceSeeded) return false;
  const now = nowIso();
  const businessIds = new Map();

  for (const entry of PREVIEW_BUSINESSES) {
    const existing = db.businesses.find((row) => row.name === entry.name);
    if (existing) { businessIds.set(entry.name, existing.id); continue; }
    const id = nextId('businesses');
    db.businesses.push({
      id,
      slug: slugify(entry.name),
      name: entry.name,
      description: entry.description,
      categorySlug: entry.categorySlug,
      category: entry.categorySlug,
      location: entry.location,
      phone: entry.phone,
      email: '',
      hours: entry.hours,
      verified: entry.verified,
      featured: entry.featured,
      status: 'approved',
      rating: entry.rating,
      ratingSum: Math.round(entry.rating * entry.ratingCount),
      ratingCount: entry.ratingCount,
      art: entry.categorySlug,
      currency: CURRENCY(),
      sample: true,
      createdAt: now,
      updatedAt: now,
    });
    businessIds.set(entry.name, id);
  }

  for (const entry of PREVIEW_PRODUCTS) {
    const businessId = businessIds.get(entry.business);
    if (!businessId) continue;
    db.products.push({
      id: nextId('products'),
      businessId,
      name: entry.name,
      description: entry.description,
      priceCents: cents(entry.price * 100),
      compareAtCents: entry.compareAt ? cents(entry.compareAt * 100) : 0,
      categorySlug: entry.categorySlug,
      stock: entry.stock,
      badge: entry.badge || '',
      variations: entry.variations || [],
      art: entry.categorySlug,
      active: true,
      sample: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const entry of PREVIEW_SERVICES) {
    const businessId = businessIds.get(entry.business);
    if (!businessId) continue;
    db.services.push({
      id: nextId('services'),
      businessId,
      name: entry.name,
      description: entry.description,
      categorySlug: entry.categorySlug,
      priceCents: cents(entry.price * 100),
      priceUnit: entry.priceUnit,
      durationMinutes: entry.durationMinutes,
      availability: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      location: (db.businesses.find((b) => b.id === businessId) || {}).location || '',
      status: 'active',
      sample: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  db.settings.marketplaceSeeded = now;
  return true;
}

export function purgePreviewMarketplace() {
  const businessIds = new Set(db.businesses.filter((row) => row.sample === true).map((row) => row.id));
  const removed = {
    businesses: businessIds.size,
    products: db.products.filter((row) => row.sample === true || businessIds.has(row.businessId)).length,
    services: db.services.filter((row) => row.sample === true || businessIds.has(row.businessId)).length,
  };
  db.businesses = db.businesses.filter((row) => !businessIds.has(row.id));
  db.products = db.products.filter((row) => row.sample !== true && !businessIds.has(row.businessId));
  db.services = db.services.filter((row) => row.sample !== true && !businessIds.has(row.businessId));
  persist();
  return removed;
}

export function ensureMarketplace() {
  let changed = ensureCategories();
  if (seedPreviewMarketplace()) changed = true;
  if (changed) persist();
  return changed;
}
