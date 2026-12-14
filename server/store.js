import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, DEFAULT_ADMIN_NAMES } from './config.js';
import { sha256, digitsOnly, normalizeEmail } from './security.js';

const FILE = path.join(CONFIG.dataDir, 'brightpath.json');

const COLLECTIONS = [
  'users',
  'allowlist',
  'sessions',
  'otps',
  'loginEvents',
  'audit',
  'businesses',
  'products',
  'orders',
  'orderItems',
  'payments',
  'bookings',
  'deliveries',
  'staffApplications',
  'staffMembers',
  'tasks',
  'expenses',
  'reviews',
  'tickets',
  'ticketReplies',
  'notifications',
  'automationRules',
  'automationRuns',
  'categories',
  'services',
  'wishlists',
  'transportRequests',
  'driverApplications',
];

function blankState() {
  const state = { settings: {}, counters: {} };
  for (const name of COLLECTIONS) state[name] = [];
  return state;
}

function readFromDisk() {
  try {
    const raw = fs.readFileSync(FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const state = blankState();
    for (const name of COLLECTIONS) {
      if (Array.isArray(parsed[name])) state[name] = parsed[name];
    }
    state.settings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {};
    state.counters = parsed.counters && typeof parsed.counters === 'object' ? parsed.counters : {};
    return state;
  } catch {
    return blankState();
  }
}

export const db = readFromDisk();

let writeTimer = null;

export function persist() {
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    flush();
  }, 15);
}

export function flush() {
  try {
    fs.mkdirSync(CONFIG.dataDir, { recursive: true });
    const tmp = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (error) {
    console.error('[brightpath] failed to persist data store:', error.message);
  }
}

export function nextId(collection) {
  db.counters[collection] = (db.counters[collection] || 0) + 1;
  return db.counters[collection];
}

export function nowIso() {
  return new Date().toISOString();
}

export function findById(collection, id) {
  const numeric = Number(id);
  return db[collection].find((row) => Number(row.id) === numeric) || null;
}

export function filterBy(collection, predicate) {
  return db[collection].filter(predicate);
}

const DEFAULT_CATEGORIES = [
  'Retail & Wholesale',
  'Food & Beverage',
  'Transport & Logistics',
  'Professional Services',
  'Health & Wellness',
  'Construction & Hardware',
  'Technology & Media',
  'Education & Training',
  'Agriculture & Supplies',
  'Beauty & Personal Care',
];

const DEFAULT_AUTOMATION_RULES = [
  {
    name: 'Notify the business when an order arrives',
    trigger: 'order.created',
    action: 'notify_business_owner',
    detail: 'Business owners receive an internal notification for every new order.',
  },
  {
    name: 'Confirm bookings to customers',
    trigger: 'booking.confirmed',
    action: 'notify_customer',
    detail: 'Customers receive a notification when a business confirms a booking.',
  },
  {
    name: 'Alert managers about low stock',
    trigger: 'inventory.low',
    action: 'notify_business_owner',
    detail: 'A stock alert is raised when a product falls below its threshold.',
  },
  {
    name: 'Notify administrators about new business applications',
    trigger: 'business.application',
    action: 'notify_admins',
    detail: 'Administrators are alerted when a business applies to join the marketplace.',
  },
  {
    name: 'Notify customers when a delivery is assigned',
    trigger: 'delivery.assigned',
    action: 'notify_customer',
    detail: 'Customers are told when a delivery partner is assigned to their order.',
  },
  {
    name: 'Notify administrators about new support tickets',
    trigger: 'ticket.created',
    action: 'notify_admins',
    detail: 'Administrators are alerted when a customer opens a support request.',
  },
];

function seed() {
  if (!db.categories.length) {
    db.categories = DEFAULT_CATEGORIES.map((name) => ({
      id: nextId('categories'),
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    }));
  }

  for (const email of CONFIG.adminEmails) {
    if (!db.allowlist.some((entry) => entry.email === normalizeEmail(email))) {
      db.allowlist.push({
        id: nextId('allowlist'),
        email: normalizeEmail(email),
        fullName: DEFAULT_ADMIN_NAMES[normalizeEmail(email)] || 'BrightPath Administrator',
        role: CONFIG.platformOwnerEmails.includes(normalizeEmail(email)) ? 'platform_owner' : 'administrator',
        active: true,
        createdBy: 'system-bootstrap',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      });
    }
  }

  db.settings = Object.assign(
    {
      platformName: 'BrightPath',
      tagline: 'A Brighter Path to Business, Services and Opportunities.',
      motto: 'A Brighter Path to Every Opportunity.',
      supportEmail: 'brightpath681@gmail.com',
      currency: CONFIG.currency,
      marketplaceOpen: 'true',
      bootstrapCodeHash: '',
    },
    db.settings || {},
  );

  if (!db.settings.bootstrapCodeHash) {
    db.settings.bootstrapCodeHash = sha256(digitsOnly(CONFIG.bootstrapCode));
  }
  if (process.env.ADMIN_BOOTSTRAP_CODE) {
    db.settings.bootstrapCodeHash = sha256(digitsOnly(process.env.ADMIN_BOOTSTRAP_CODE));
  }

  if (!db.automationRules.length) {
    db.automationRules = DEFAULT_AUTOMATION_RULES.map((rule) => ({
      id: nextId('automationRules'),
      ...rule,
      enabled: true,
      createdAt: nowIso(),
    }));
  }

  persist();
}

seed();

export function pruneSessions() {
  const now = Date.now();
  db.sessions = db.sessions.filter((session) => new Date(session.expiresAt).getTime() > now);
}
