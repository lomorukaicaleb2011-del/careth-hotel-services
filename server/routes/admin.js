import express from 'express';
import { db, persist, nextId, nowIso, findById } from '../store.js';
import { wrap, need, text, number } from './helpers.js';
import { HttpError, requireAdmin, requirePlatformOwner, audit, allowlistEntry, setBootstrapCode } from '../auth.js';
import { notifyUser, notifyAdmins, emitEvent } from '../automation.js';
import { platformMetrics, businessMetrics } from '../analytics.js';
import { normalizeEmail, emailLooksValid } from '../security.js';
import { CONFIG } from '../config.js';
import { STAFF_PERMISSIONS } from './business.js';

const router = express.Router();

router.use(requireAdmin);

router.get(
  '/overview',
  wrap(async (req, res) => {
    const metrics = platformMetrics();
    res.json({
      metrics,
      admin: { email: req.auth.user.email, fullName: req.auth.user.fullName, role: req.auth.role },
      pendingBusinesses: db.businesses.filter((business) => business.status === 'pending').slice(0, 5),
      pendingStaff: db.staffApplications.filter((application) => application.status === 'pending').slice(0, 5),
      openTickets: db.tickets.filter((ticket) => ticket.status !== 'closed').slice(-5).reverse(),
      recentAudit: db.audit.slice(-8).reverse(),
      currency: db.settings.currency,
      mailerConfigured: Boolean(CONFIG.smtp.host && CONFIG.smtp.user),
      aiConfigured: Boolean(CONFIG.ai.apiKey),
    });
  }),
);

router.get(
  '/businesses',
  wrap(async (req, res) => {
    const status = text(req.query.status, 20);
    const businesses = db.businesses
      .filter((business) => (status ? business.status === status : true))
      .sort((a, b) => b.id - a.id)
      .map((business) => {
        const owner = findById('users', business.ownerUserId);
        return {
          ...business,
          ownerName: owner ? owner.fullName : 'Unknown owner',
          ownerEmail: owner ? owner.email : '',
          productCount: db.products.filter((product) => product.businessId === business.id).length,
          orderCount: db.orders.filter((order) => order.businessId === business.id).length,
        };
      });
    res.json({ businesses });
  }),
);

router.patch(
  '/businesses/:id',
  wrap(async (req, res) => {
    const business = findById('businesses', req.params.id);
    need(business, 404, 'Business not found.', 'not_found');
    need(['approved', 'rejected', 'pending', 'suspended'].includes(req.body.status), 400, 'Unknown business status.', 'invalid_status');
    business.status = req.body.status;
    business.verified = req.body.status === 'approved';
    business.rejectionReason = req.body.status === 'rejected' ? text(req.body.reason, 500) : null;
    business.reviewedBy = req.auth.user.id;
    business.reviewedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: `business.${business.status}`, targetType: 'business', targetId: business.id, detail: business.name, ip: req.ip });
    const owner = findById('users', business.ownerUserId);
    if (owner) {
      notifyUser(
        owner.id,
        business.status === 'approved' ? 'Business approved' : `Business ${business.status}`,
        business.status === 'approved'
          ? `${business.name} is now live on the BrightPath marketplace.`
          : business.rejectionReason || `${business.name} was ${business.status}.`,
        '/workspace',
      );
    }
    res.json({ business });
  }),
);

router.get(
  '/staff-applications',
  wrap(async (req, res) => {
    const status = text(req.query.status, 20);
    res.json({
      applications: db.staffApplications
        .filter((application) => (status ? application.status === status : true))
        .sort((a, b) => b.id - a.id),
    });
  }),
);

router.patch(
  '/staff-applications/:id',
  wrap(async (req, res) => {
    const application = findById('staffApplications', req.params.id);
    need(application, 404, 'Staff application not found.', 'not_found');
    need(['approved', 'rejected'].includes(req.body.status), 400, 'Choose approved or rejected.', 'invalid_status');
    application.status = req.body.status;
    application.reviewedBy = req.auth.user.id;
    application.reviewedAt = nowIso();
    persist();

    if (application.status === 'approved') {
      const staffUser = findById('users', application.userId);
      if (staffUser) staffUser.role = 'staff';
      const existing = db.staffMembers.find((member) => member.userId === application.userId && member.businessId === application.businessId);
      if (!existing) {
        db.staffMembers.push({
          id: nextId('staffMembers'),
          businessId: application.businessId,
          userId: application.userId,
          fullName: application.fullName,
          email: application.email,
          position: application.position,
          department: application.department,
          permissions: ['orders', 'tasks'],
          status: 'active',
          createdAt: nowIso(),
        });
      }
      persist();
      notifyUser(application.userId, 'Staff application approved', `You can now work in ${application.businessName || 'your business'} on BrightPath.`, '/workspace');
    } else {
      notifyUser(application.userId, 'Staff application reviewed', `Your application for ${application.position} was not approved.`, '/workspace');
    }
    audit({ actor: req.auth.user, action: `staff_application.${application.status}`, targetType: 'staffApplication', targetId: application.id, ip: req.ip });
    res.json({ application });
  }),
);

router.get(
  '/users',
  wrap(async (req, res) => {
    const query = text(req.query.q, 80).toLowerCase();
    const role = text(req.query.role, 30);
    const users = db.users
      .filter((user) => (role ? user.role === role : true))
      .filter((user) => (query ? `${user.fullName} ${user.email}`.toLowerCase().includes(query) : true))
      .sort((a, b) => b.id - a.id)
      .slice(0, 200)
      .map((user) => ({
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        status: user.status,
        emailVerified: Boolean(user.emailVerified),
        createdAt: user.createdAt,
        allowlisted: Boolean(allowlistEntry(user.email)),
        orders: db.orders.filter((order) => order.customerUserId === user.id).length,
      }));
    res.json({ users, roles: ['customer', 'business_owner', 'staff', 'administrator', 'platform_owner'] });
  }),
);

router.patch(
  '/users/:id/role',
  requirePlatformOwner,
  wrap(async (req, res) => {
    const user = findById('users', req.params.id);
    need(user, 404, 'Account not found.', 'not_found');
    const role = text(req.body.role, 30);
    need(['customer', 'business_owner', 'staff', 'administrator', 'platform_owner'].includes(role), 400, 'Unknown role.', 'invalid_role');

    if (role === 'administrator' || role === 'platform_owner') {
      const entry = allowlistEntry(user.email);
      need(entry, 403, 'Administrator rights require the email to be on the server-side allowlist first.', 'not_allowlisted');
      need(entry.role === role, 400, 'The allowlist role governs administrator rights. Update the allowlist entry instead.', 'role_governed_by_allowlist');
    } else if (allowlistEntry(user.email)) {
      need(false, 400, 'This account is on the administrator allowlist. Remove the allowlist entry before changing its role.', 'remove_allowlist_first');
    }

    if (user.id === req.auth.user.id) {
      need(false, 403, 'You cannot change your own role.', 'self_role_change');
    }
    if (user.role === 'platform_owner') {
      const owners = db.users.filter((row) => row.role === 'platform_owner');
      need(owners.length > 1, 403, 'At least one Platform Owner must remain.', 'last_owner');
    }

    const previous = user.role;
    user.role = role;
    persist();
    audit({ actor: req.auth.user, action: 'user.role_changed', targetType: 'user', targetId: user.id, detail: `${previous} → ${role}`, ip: req.ip });
    notifyUser(user.id, 'Account role updated', `Your BrightPath role is now ${role}.`, '/workspace');
    res.json({ user: { id: user.id, email: user.email, role: user.role } });
  }),
);

router.get(
  '/orders',
  wrap(async (req, res) => {
    const status = text(req.query.status, 20);
    const orders = db.orders
      .filter((order) => (status ? order.status === status : true))
      .sort((a, b) => b.id - a.id)
      .slice(0, 200)
      .map((order) => {
        const business = findById('businesses', order.businessId);
        const customer = order.customerUserId ? findById('users', order.customerUserId) : null;
        const payment = db.payments.find((row) => row.orderId === order.id) || null;
        const delivery = db.deliveries.find((row) => row.orderId === order.id) || null;
        return {
          ...order,
          businessName: business ? business.name : '—',
          customerName: customer ? customer.fullName : order.customerName || 'Walk-in customer',
          items: db.orderItems.filter((item) => item.orderId === order.id),
          paymentStatus: payment ? payment.status : null,
          deliveryStatus: delivery ? delivery.status : null,
        };
      });
    res.json({ orders });
  }),
);

router.patch(
  '/orders/:id',
  wrap(async (req, res) => {
    const order = findById('orders', req.params.id);
    need(order, 404, 'Order not found.', 'not_found');
    if (req.body.status !== undefined) {
      need(['pending', 'confirmed', 'preparing', 'ready', 'delivering', 'completed', 'cancelled', 'refunded'].includes(req.body.status), 400, 'Unknown order status.', 'invalid_status');
      order.status = req.body.status;
    }
    order.updatedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'admin.order_updated', targetType: 'order', targetId: order.id, detail: order.status, ip: req.ip });
    if (order.customerUserId) notifyUser(order.customerUserId, 'Order updated', `${order.reference} is now ${order.status}.`, '/workspace');
    res.json({ order });
  }),
);

router.get(
  '/bookings',
  wrap(async (req, res) => {
    const bookings = db.bookings
      .sort((a, b) => b.id - a.id)
      .slice(0, 200)
      .map((booking) => ({
        ...booking,
        businessName: (findById('businesses', booking.businessId) || {}).name || '—',
        customerName: (findById('users', booking.customerUserId) || {}).fullName || '—',
      }));
    res.json({ bookings });
  }),
);

router.patch(
  '/bookings/:id',
  wrap(async (req, res) => {
    const booking = findById('bookings', req.params.id);
    need(booking, 404, 'Booking not found.', 'not_found');
    need(['pending', 'confirmed', 'declined', 'completed', 'cancelled'].includes(req.body.status), 400, 'Unknown booking status.', 'invalid_status');
    booking.status = req.body.status;
    booking.updatedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'admin.booking_updated', targetType: 'booking', targetId: booking.id, detail: booking.status, ip: req.ip });
    notifyUser(booking.customerUserId, 'Booking updated', `Your booking ${booking.reference} is now ${booking.status}.`, '/workspace');
    res.json({ booking });
  }),
);

router.get(
  '/payments',
  wrap(async (req, res) => {
    const payments = db.payments
      .sort((a, b) => b.id - a.id)
      .slice(0, 200)
      .map((payment) => {
        const order = findById('orders', payment.orderId);
        return {
          ...payment,
          orderReference: order ? order.reference : '—',
          businessName: (findById('businesses', payment.businessId) || {}).name || '—',
        };
      });
    const confirmed = db.payments.filter((payment) => payment.status === 'confirmed');
    res.json({
      payments,
      totals: {
        confirmedCents: confirmed.reduce((total, payment) => total + Number(payment.amountCents || 0), 0),
        pendingCents: db.payments.filter((payment) => payment.status === 'pending').reduce((total, payment) => total + Number(payment.amountCents || 0), 0),
        count: db.payments.length,
      },
      currency: db.settings.currency,
    });
  }),
);

router.patch(
  '/payments/:id',
  wrap(async (req, res) => {
    const payment = findById('payments', req.params.id);
    need(payment, 404, 'Transaction not found.', 'not_found');
    need(['pending', 'confirmed', 'failed', 'refunded'].includes(req.body.status), 400, 'Unknown payment status.', 'invalid_status');
    payment.status = req.body.status;
    payment.updatedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'admin.payment_updated', targetType: 'payment', targetId: payment.id, detail: payment.status, ip: req.ip });
    res.json({ payment });
  }),
);

router.get(
  '/products',
  wrap(async (req, res) => {
    res.json({
      products: db.products
        .sort((a, b) => b.id - a.id)
        .slice(0, 300)
        .map((product) => ({
          ...product,
          businessName: (findById('businesses', product.businessId) || {}).name || '—',
        })),
    });
  }),
);

router.patch(
  '/products/:id',
  wrap(async (req, res) => {
    const product = findById('products', req.params.id);
    need(product, 404, 'Product not found.', 'not_found');
    if (req.body.active !== undefined) product.active = Boolean(req.body.active);
    if (req.body.stock !== undefined) product.stock = Math.max(0, number(req.body.stock, product.stock));
    persist();
    audit({ actor: req.auth.user, action: 'admin.product_updated', targetType: 'product', targetId: product.id, ip: req.ip });
    res.json({ product });
  }),
);

router.get(
  '/deliveries',
  wrap(async (req, res) => {
    res.json({
      deliveries: db.deliveries
        .sort((a, b) => b.id - a.id)
        .slice(0, 200)
        .map((delivery) => ({
          ...delivery,
          businessName: (findById('businesses', delivery.businessId) || {}).name || '—',
          orderReference: (findById('orders', delivery.orderId) || {}).reference || '—',
          driverName: delivery.driverUserId ? (findById('users', delivery.driverUserId) || {}).fullName || '—' : 'Unassigned',
        })),
      drivers: db.users
        .filter((user) => user.status === 'active')
        .map((user) => ({ id: user.id, fullName: user.fullName, email: user.email })),
    });
  }),
);

router.post(
  '/deliveries/:id/assign',
  wrap(async (req, res) => {
    const delivery = findById('deliveries', req.params.id);
    need(delivery, 404, 'Delivery not found.', 'not_found');
    const driver = findById('users', req.body.driverUserId);
    need(driver && driver.status === 'active', 400, 'Choose an active driver account.', 'invalid_driver');
    delivery.driverUserId = driver.id;
    delivery.status = 'assigned';
    delivery.assignedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'delivery.assigned', targetType: 'delivery', targetId: delivery.id, detail: driver.email, ip: req.ip });
    notifyUser(driver.id, 'Delivery assigned', `Pickup: ${delivery.pickup}. Destination: ${delivery.destination}.`, '/workspace');
    if (delivery.customerUserId) {
      notifyUser(delivery.customerUserId, 'Delivery partner assigned', `${driver.fullName} will deliver your order.`, '/workspace');
      emitEvent('delivery.assigned', { businessId: delivery.businessId, customerUserId: delivery.customerUserId, title: 'Delivery partner assigned', body: `${driver.fullName} is handling your delivery.`, link: '/workspace' });
    }
    res.json({ delivery });
  }),
);

router.patch(
  '/deliveries/:id',
  wrap(async (req, res) => {
    const delivery = findById('deliveries', req.params.id);
    need(delivery, 404, 'Delivery not found.', 'not_found');
    need(['unassigned', 'assigned', 'picked_up', 'in_transit', 'delivered', 'failed'].includes(req.body.status), 400, 'Unknown delivery status.', 'invalid_status');
    delivery.status = req.body.status;
    if (delivery.status === 'delivered') delivery.deliveredAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'admin.delivery_updated', targetType: 'delivery', targetId: delivery.id, detail: delivery.status, ip: req.ip });
    if (delivery.customerUserId) notifyUser(delivery.customerUserId, 'Delivery update', `Delivery is now ${delivery.status.replace('_', ' ')}.`, '/workspace');
    res.json({ delivery });
  }),
);

router.get(
  '/tickets',
  wrap(async (req, res) => {
    const tickets = db.tickets
      .sort((a, b) => b.id - a.id)
      .slice(0, 200)
      .map((ticket) => ({
        ...ticket,
        customerName: (findById('users', ticket.userId) || {}).fullName || '—',
        customerEmail: (findById('users', ticket.userId) || {}).email || '',
        replies: db.ticketReplies.filter((reply) => reply.ticketId === ticket.id),
      }));
    res.json({ tickets });
  }),
);

router.post(
  '/tickets/:id/reply',
  wrap(async (req, res) => {
    const ticket = findById('tickets', req.params.id);
    need(ticket, 404, 'Support request not found.', 'not_found');
    const body = text(req.body.body, 4000);
    need(body.length >= 2, 400, 'Enter a reply.', 'invalid_message');
    const reply = { id: nextId('ticketReplies'), ticketId: ticket.id, authorUserId: req.auth.user.id, authorRole: req.auth.role, body, createdAt: nowIso() };
    db.ticketReplies.push(reply);
    ticket.status = 'pending_customer';
    ticket.updatedAt = nowIso();
    persist();
    notifyUser(ticket.userId, 'Support replied', `${ticket.reference}: ${body.slice(0, 120)}`, '/workspace');
    audit({ actor: req.auth.user, action: 'ticket.replied', targetType: 'ticket', targetId: ticket.id, ip: req.ip });
    res.status(201).json({ reply });
  }),
);

router.patch(
  '/tickets/:id',
  wrap(async (req, res) => {
    const ticket = findById('tickets', req.params.id);
    need(ticket, 404, 'Support request not found.', 'not_found');
    need(['open', 'pending_customer', 'closed'].includes(req.body.status), 400, 'Unknown ticket status.', 'invalid_status');
    ticket.status = req.body.status;
    ticket.updatedAt = nowIso();
    persist();
    audit({ actor: req.auth.user, action: 'ticket.status_changed', targetType: 'ticket', targetId: ticket.id, detail: ticket.status, ip: req.ip });
    res.json({ ticket });
  }),
);

router.get(
  '/analytics',
  wrap(async (req, res) => {
    res.json({ metrics: platformMetrics(), currency: db.settings.currency });
  }),
);

router.get(
  '/businesses/:id/detail',
  wrap(async (req, res) => {
    const business = findById('businesses', req.params.id);
    need(business, 404, 'Business not found.', 'not_found');
    res.json({
      business,
      metrics: businessMetrics(business.id),
      products: db.products.filter((product) => product.businessId === business.id),
      staff: db.staffMembers.filter((member) => member.businessId === business.id),
      orders: db.orders.filter((order) => order.businessId === business.id).slice(-20).reverse(),
      currency: business.currency || db.settings.currency,
    });
  }),
);

router.get(
  '/automation',
  wrap(async (req, res) => {
    res.json({
      rules: db.automationRules,
      runs: db.automationRuns.slice(-50).reverse(),
    });
  }),
);

router.patch(
  '/automation/:id',
  wrap(async (req, res) => {
    const rule = findById('automationRules', req.params.id);
    need(rule, 404, 'Automation rule not found.', 'not_found');
    if (req.body.enabled !== undefined) rule.enabled = Boolean(req.body.enabled);
    persist();
    audit({ actor: req.auth.user, action: 'automation.rule_updated', targetType: 'automationRule', targetId: rule.id, detail: rule.enabled ? 'enabled' : 'disabled', ip: req.ip });
    res.json({ rule });
  }),
);

router.get(
  '/settings',
  wrap(async (req, res) => {
    res.json({
      settings: {
        platformName: db.settings.platformName,
        tagline: db.settings.tagline,
        motto: db.settings.motto,
        supportEmail: db.settings.supportEmail,
        currency: db.settings.currency,
        marketplaceOpen: db.settings.marketplaceOpen !== 'false',
      },
      allowlist: db.allowlist,
      bootstrap: {
        enabled: CONFIG.bootstrapEnabled,
        rotatedAt: db.settings.bootstrapRotatedAt || null,
        codeStoredHashed: Boolean(db.settings.bootstrapCodeHash),
      },
      mailer: { configured: Boolean(CONFIG.smtp.host && CONFIG.smtp.user) },
      ai: { configured: Boolean(CONFIG.ai.apiKey), model: CONFIG.ai.model },
      otp: { ttlMinutes: CONFIG.otpTtlMinutes, maxAttempts: CONFIG.otpMaxAttempts },
      session: { adminMinutes: CONFIG.adminSessionTtlMinutes },
    });
  }),
);

router.put(
  '/settings',
  wrap(async (req, res) => {
    const allowed = ['platformName', 'tagline', 'motto', 'supportEmail', 'currency', 'marketplaceOpen'];
    for (const key of allowed) {
      if (req.body[key] !== undefined) db.settings[key] = String(req.body[key]).slice(0, 300);
    }
    persist();
    audit({ actor: req.auth.user, action: 'settings.updated', targetType: 'settings', detail: JSON.stringify(Object.keys(req.body)), ip: req.ip });
    res.json({ settings: db.settings });
  }),
);

router.post(
  '/settings/bootstrap-code',
  requirePlatformOwner,
  wrap(async (req, res) => {
    setBootstrapCode(req.body.code);
    audit({ actor: req.auth.user, action: 'settings.bootstrap_code_rotated', targetType: 'settings', detail: 'Bootstrap verification code rotated (stored hashed).', ip: req.ip });
    res.json({ ok: true, rotatedAt: db.settings.bootstrapRotatedAt });
  }),
);

router.get(
  '/admins',
  wrap(async (req, res) => {
    res.json({
      allowlist: db.allowlist.map((entry) => ({
        ...entry,
        isYou: entry.email === req.auth.user.email,
        activeSessions: db.sessions.filter((session) => {
          if (session.revokedAt) return false;
          const user = findById('users', session.userId);
          return user && user.email === entry.email && new Date(session.expiresAt).getTime() > Date.now();
        }).length,
      })),
    });
  }),
);

router.post(
  '/admins',
  requirePlatformOwner,
  wrap(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    need(emailLooksValid(email), 400, 'Enter a valid email address.', 'invalid_email');
    need(!db.allowlist.some((entry) => entry.email === email), 409, 'This email is already on the administrator allowlist.', 'already_listed');
    const role = req.body.role === 'platform_owner' ? 'platform_owner' : 'administrator';
    const entry = {
      id: nextId('allowlist'),
      email,
      fullName: text(req.body.fullName, 120) || 'BrightPath Administrator',
      role,
      active: true,
      createdBy: req.auth.user.email,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    db.allowlist.push(entry);
    persist();
    audit({ actor: req.auth.user, action: 'admin.allowlist_added', targetType: 'email', targetId: email, detail: role, ip: req.ip });
    res.status(201).json({ entry });
  }),
);

router.delete(
  '/admins/:id',
  requirePlatformOwner,
  wrap(async (req, res) => {
    const entry = findById('allowlist', req.params.id);
    need(entry, 404, 'Allowlist entry not found.', 'not_found');
    need(entry.email !== req.auth.user.email, 403, 'You cannot remove your own administrator access.', 'self_removal');
    if (entry.role === 'platform_owner') {
      const owners = db.allowlist.filter((row) => row.role === 'platform_owner' && row.active && row.id !== entry.id);
      need(owners.length > 0, 403, 'At least one Platform Owner must remain on the allowlist.', 'last_owner');
    }
    db.allowlist = db.allowlist.filter((row) => row.id !== entry.id);
    for (const session of db.sessions) {
      const user = findById('users', session.userId);
      if (user && user.email === entry.email && !session.revokedAt) session.revokedAt = nowIso();
    }
    const user = db.users.find((row) => row.email === entry.email);
    if (user && (user.role === 'administrator' || user.role === 'platform_owner')) user.role = 'customer';
    persist();
    audit({ actor: req.auth.user, action: 'admin.allowlist_removed', targetType: 'email', targetId: entry.email, ip: req.ip });
    res.json({ ok: true });
  }),
);

router.get(
  '/audit',
  wrap(async (req, res) => {
    res.json({ audit: db.audit.slice(-200).reverse() });
  }),
);

router.get(
  '/login-events',
  wrap(async (req, res) => {
    res.json({ events: db.loginEvents.slice(-200).reverse() });
  }),
);

router.get(
  '/staff-permissions',
  wrap(async (req, res) => {
    res.json({ permissions: STAFF_PERMISSIONS });
  }),
);

export default router;
