import express from 'express';
import { CONFIG } from '../config.js';
import { db, persist, nextId, nowIso } from '../store.js';
import { wrap, need, text } from './helpers.js';
import {
  HttpError,
  createSession,
  revokeSession,
  publicUser,
  requireUser,
  issueAdminChallenge,
  verifyAdminChallenge,
  recordLoginEvent,
  assertNotRateLimited,
  audit,
  allowlistEntry,
  isAdminRole,
  readSession,
} from '../auth.js';
import {
  normalizeEmail,
  hashPassword,
  verifyPassword,
  emailLooksValid,
  passwordProblem,
  randomCode,
  sha256,
  digitsOnly,
  safeEqual,
} from '../security.js';
import { businessForUser } from '../analytics.js';
import { mailerConfigured, sendMail } from '../mailer.js';

const router = express.Router();

router.post(
  '/auth/register',
  wrap(async (req, res) => {
    const fullName = text(req.body.fullName, 120);
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');
    const accountType = req.body.accountType === 'business' ? 'business' : 'customer';

    need(fullName.length >= 2, 400, 'Enter your full name.', 'invalid_name');
    need(emailLooksValid(email), 400, 'Enter a valid email address.', 'invalid_email');
    const problem = passwordProblem(password);
    need(!problem, 400, problem || 'Weak password.', 'weak_password');
    need(!db.users.some((user) => user.email === email), 409, 'An account already exists for this email address.', 'email_taken');

    const user = {
      id: nextId('users'),
      email,
      fullName,
      phone: '',
      passwordHash: hashPassword(password),
      role: accountType === 'business' ? 'business_owner' : 'customer',
      emailVerified: 0,
      status: 'active',
      createdAt: nowIso(),
    };
    db.users.push(user);

    const code = randomCode();
    db.otps.push({
      id: nextId('otps'),
      email,
      purpose: 'email_verify',
      codeHash: sha256(`email_verify:${email}:${code}`),
      attempts: 0,
      maxAttempts: 8,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      createdAt: nowIso(),
      consumedAt: null,
    });
    persist();

    const delivery = await sendMail({
      to: email,
      subject: 'Verify your BrightPath account',
      text: `Welcome to BrightPath. Your email verification code is ${code}. It expires in 30 minutes.`,
    });

    audit({ actor: user, action: 'account.registered', targetType: 'user', targetId: user.id, detail: `Account type: ${accountType}`, ip: req.ip });

    createSession(req, res, { user, kind: 'user' });

    res.status(201).json({
      user: publicUser(user),
      verification: delivery.sent
        ? { delivery: 'email', required: true }
        : {
            delivery: 'local',
            required: true,
            note: 'Email delivery is not configured on this deployment, so the verification code is returned once to the account owner.',
            code,
          },
    });
  }),
);

router.post(
  '/auth/login',
  wrap(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');
    assertNotRateLimited(email, req.ip);

    const user = db.users.find((row) => row.email === email);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      recordLoginEvent(email, req.ip, 'failure', 'bad_credentials');
      throw new HttpError(401, 'Email or password is incorrect.', 'bad_credentials');
    }
    if (user.status !== 'active') {
      recordLoginEvent(email, req.ip, 'failure', 'suspended');
      throw new HttpError(403, 'This account is not active. Contact support.', 'account_inactive');
    }

    recordLoginEvent(email, req.ip, 'success', 'password');
    audit({ actor: user, action: 'account.login', targetType: 'user', targetId: user.id, ip: req.ip });
    createSession(req, res, { user, kind: 'user' });
    res.json({ user: publicUser(user), redirect: isAdminRole(user.role) ? '/admin' : '/workspace' });
  }),
);

router.post(
  '/auth/logout',
  wrap(async (req, res) => {
    const auth = readSession(req);
    if (auth) audit({ actor: auth.user, action: 'account.logout', targetType: 'user', targetId: auth.user.id, ip: req.ip });
    revokeSession(req, res);
    res.json({ ok: true });
  }),
);

router.get(
  '/auth/me',
  wrap(async (req, res) => {
    if (!req.auth) return res.json({ authenticated: false });
    const { user, role } = req.auth;
    const context = businessForUser(user);
    res.json({
      authenticated: true,
      user: { ...publicUser(user), role },
      isAdmin: isAdminRole(role),
      business: context ? { id: context.business.id, name: context.business.name, status: context.business.status, isOwner: Boolean(!context.membership) } : null,
    });
  }),
);

router.post(
  '/auth/verify-email',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    if (user.emailVerified) return res.json({ ok: true, alreadyVerified: true });
    const record = db.otps
      .filter((row) => row.email === user.email && row.purpose === 'email_verify' && !row.consumedAt)
      .sort((a, b) => b.id - a.id)[0];
    need(record, 400, 'Request a new verification code.', 'no_code');
    need(new Date(record.expiresAt).getTime() > Date.now(), 401, 'That code has expired. Request a new one.', 'code_expired');
    need(record.attempts < record.maxAttempts, 429, 'Too many attempts. Request a new code.', 'attempts_exhausted');
    const digits = digitsOnly(req.body.code);
    record.attempts += 1;
    if (!safeEqual(record.codeHash, sha256(`email_verify:${user.email}:${digits}`))) {
      persist();
      throw new HttpError(401, 'Incorrect verification code.', 'invalid_code');
    }
    record.consumedAt = nowIso();
    user.emailVerified = 1;
    persist();
    audit({ actor: user, action: 'account.email_verified', targetType: 'user', targetId: user.id, ip: req.ip });
    res.json({ ok: true });
  }),
);

router.post(
  '/auth/verification-code',
  requireUser,
  wrap(async (req, res) => {
    const { user } = req.auth;
    const code = randomCode();
    db.otps.push({
      id: nextId('otps'),
      email: user.email,
      purpose: 'email_verify',
      codeHash: sha256(`email_verify:${user.email}:${code}`),
      attempts: 0,
      maxAttempts: 8,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      createdAt: nowIso(),
      consumedAt: null,
    });
    persist();
    const delivery = await sendMail({
      to: user.email,
      subject: 'Your BrightPath verification code',
      text: `Your BrightPath verification code is ${code}. It expires in 30 minutes.`,
    });
    res.json({
      delivery: delivery.sent ? 'email' : 'local',
      code: delivery.sent ? undefined : code,
      note: delivery.sent ? undefined : 'Email delivery is not configured; the code is shown only to the signed-in account owner.',
    });
  }),
);

/* ------------------------------ Administrator ----------------------------- */

router.post(
  '/admin/auth/start',
  wrap(async (req, res) => {
    const fullName = text(req.body.fullName, 120);
    const email = normalizeEmail(req.body.email);
    const { record, delivery } = await issueAdminChallenge({ email, fullName, ip: req.ip });
    res.json({
      challengeId: record.id,
      email,
      expiresAt: record.expiresAt,
      expiresInMinutes: CONFIG.otpTtlMinutes,
      delivery,
      bootstrapAvailable: CONFIG.bootstrapEnabled,
      message:
        delivery === 'email'
          ? 'A verification code has been sent to your administrator email address.'
          : 'Email delivery is not configured, so the one-time code is written to the server log. The bootstrap verification code is also accepted for allowlisted administrators.',
    });
  }),
);

router.post(
  '/admin/auth/verify',
  wrap(async (req, res) => {
    const { user, role, usedBootstrap } = verifyAdminChallenge({
      challengeId: req.body.challengeId,
      code: req.body.code,
      fullName: req.body.fullName,
      ip: req.ip,
    });
    createSession(req, res, { user, kind: 'admin' });
    res.json({
      ok: true,
      redirect: '/admin',
      admin: { email: user.email, fullName: user.fullName, role },
      usedBootstrap,
      sessionMinutes: CONFIG.adminSessionTtlMinutes,
    });
  }),
);

router.post(
  '/admin/auth/logout',
  wrap(async (req, res) => {
    const auth = readSession(req);
    if (auth) audit({ actor: auth.user, action: 'admin.logout', targetType: 'user', targetId: auth.user.id, ip: req.ip });
    revokeSession(req, res);
    res.json({ ok: true });
  }),
);

router.get(
  '/admin/auth/session',
  wrap(async (req, res) => {
    if (!req.auth || !isAdminRole(req.auth.role)) return res.status(401).json({ authenticated: false });
    const entry = allowlistEntry(req.auth.user.email);
    res.json({
      authenticated: true,
      admin: {
        id: req.auth.user.id,
        email: req.auth.user.email,
        fullName: req.auth.user.fullName,
        role: req.auth.role,
        allowlistedAt: entry ? entry.createdAt : null,
      },
      sessionExpiresAt: req.auth.session.expiresAt,
      mailerConfigured: mailerConfigured(),
      bootstrapEnabled: CONFIG.bootstrapEnabled,
    });
  }),
);

export default router;
