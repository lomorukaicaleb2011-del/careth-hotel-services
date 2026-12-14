import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './config.js';
import { db } from './store.js';
import { attachAuth, isAdminRole, HttpError, publicUser } from './auth.js';
import { allowlistEntry } from './auth.js';
import { wrap } from './routes/helpers.js';
import authRoutes from './routes/auth.js';
import marketplaceRoutes from './routes/marketplace.js';
import businessRoutes from './routes/business.js';
import adminRoutes from './routes/admin.js';
import aiRoutes from './routes/ai.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const publicDir = path.join(root, 'public');
const viewDir = path.join(here, 'views');

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'",
    );
    next();
  });

  app.use(attachAuth);

  // ---- API ---------------------------------------------------------------
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'brightpath', time: new Date().toISOString() });
  });

  app.get('/api/session', (req, res) => {
    if (!req.auth) return res.json({ authenticated: false, user: null, role: null, isAdmin: false });
    const admin = isAdminRole(req.auth.role);
    res.json({
      authenticated: true,
      user: publicUser(req.auth.user),
      role: req.auth.role,
      isAdmin: admin,
      adminSession: admin ? { expiresAt: req.auth.session.expiresAt } : null,
      businessId: req.auth.user.businessId || null,
      platform: { name: db.settings.platformName, tagline: db.settings.tagline, motto: db.settings.motto, currency: db.settings.currency },
      capabilities: {
        managePlatform: req.auth.role === 'platform_owner',
        manageAdminAllowlist: req.auth.role === 'platform_owner',
      },
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api', marketplaceRoutes);
  app.use('/api', businessRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', aiRoutes);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Unknown API endpoint.', code: 'not_found' });
  });

  // ---- Pages -------------------------------------------------------------
  // Gated pages live outside the static directory and are only served after a
  // server-side session check, so typing a URL directly cannot bypass them.
  const sendView = (res, file) => res.sendFile(path.join(viewDir, file));

  app.get('/admin', (req, res) => {
    if (!req.auth || !isAdminRole(req.auth.role)) return res.redirect(302, '/admin/login');
    sendView(res, 'admin.html');
  });

  app.get('/admin/login', (req, res) => {
    if (req.auth && isAdminRole(req.auth.role)) return res.redirect(302, '/admin');
    sendView(res, 'admin-login.html');
  });

  app.get('/workspace', (req, res) => {
    if (!req.auth) return res.redirect(302, '/login?next=/workspace');
    sendView(res, 'workspace.html');
  });

  app.use(express.static(publicDir, { index: ['index.html'], extensions: ['html'] }));

  app.use((req, res) => {
    if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Unknown API endpoint.' });
    res.status(404).sendFile(path.join(publicDir, '404.html'));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error('[brightpath] request failed:', error.message);
    if (req.path.startsWith('/api')) {
      return res.status(status).json({
        error: status >= 500 && !(error instanceof HttpError) ? 'Something went wrong on the server.' : error.message,
        code: error.code || 'request_failed',
      });
    }
    res.status(status).sendFile(path.join(publicDir, '404.html'));
  });

  return app;
}

export { CONFIG, allowlistEntry };
