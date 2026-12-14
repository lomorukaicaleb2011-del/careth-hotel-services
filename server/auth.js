import { CONFIG } from './config.js';
import { db, persist, nextId, nowIso, pruneSessions } from './store.js';
import { sendMail } from './mailer.js';
import {
  normalizeEmail,
  digitsOnly,
  sha256,
  randomToken,
  randomCode,
  safeEqual,
  emailLooksValid,
} from './security.js';

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'request_failed';
  }
}

export const ADMIN_ROLES = ['administrator', 'platform_owner'];

export function isAdminRole(role) {
  return ADMIN_ROLES.includes(role);
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function cookieHeader(name, value, maxAgeSeconds) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAgeSeconds !== undefined) parts.push(`Max-Age=${maxAgeSeconds}`);
  if (CONFIG.secureCookies) parts.push('Secure');
  return parts.join('; ');
}

export function allowlistEntry(email) {
  const normalized = normalizeEmail(email);
  return db.allowlist.find((entry) => entry.email === normalized && entry.active) || null;
}

export function isAllowlisted(email) {
  return Boolean(allowlistEntry(email));
}

export function createSession(req, res, { user, kind }) {
  pruneSessions();
  const token = randomToken(32);
  const ttlMinutes = kind === 'admin' ? CONFIG.adminSessionTtlMinutes : CONFIG.sessionTtlHours * 60;
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
  const session = {
    id: sha256(token),
    userId: user.id,
    kind,
    createdAt: nowIso(),
    expiresAt: expiresAt.toISOString(),
    ip: req.ip,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    revokedAt: null,
    mfa: kind === 'admin',
  };
  db.sessions.push(session);
  persist();
  res.setHeader('Set-Cookie', cookieHeader(CONFIG.cookieName, token, ttlMinutes * 60));
  return session;
}

export function revokeSession(req, res) {
  const token = parseCookies(req)[CONFIG.cookieName];
  if (token) {
    const session = db.sessions.find((row) => row.id === sha256(token));
    if (session) session.revokedAt = nowIso();
    persist();
  }
  res.setHeader('Set-Cookie', cookieHeader(CONFIG.cookieName, '', 0));
}

export function readSession(req) {
  const token = parseCookies(req)[CONFIG.cookieName];
  if (!token) return null;
  const session = db.sessions.find((row) => row.id === sha256(token));
  if (!session || session.revokedAt) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) return null;
  const user = db.users.find((row) => row.id === session.userId);
  if (!user || user.status !== 'active') return null;

  let role = user.role;
  if (isAdminRole(role) || session.kind === 'admin') {
    // Administrator rights are re-derived from the server-side allowlist on every request,
    // so removing an allowlist entry revokes access immediately.
    const entry = allowlistEntry(user.email);
    if (!entry) {
      session.revokedAt = nowIso();
      persist();
      return null;
    }
    role = entry.role;
    user.role = entry.role;
  }
  session.lastSeenAt = nowIso();
  return { session, user, role, email: user.email };
}

export function attachAuth(req, res, next) {
  req.auth = readSession(req);
  req.role = req.auth ? req.auth.role : null;
  next();
}

export function requireUser(req, res, next) {
  if (!req.auth) return next(new HttpError(401, 'Authentication required.', 'auth_required'));
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.auth) return next(new HttpError(401, 'Administrator session required.', 'auth_required'));
  if (!isAdminRole(req.auth.role)) return next(new HttpError(403, 'Administrator access denied.', 'admin_required'));
  next();
}

export function requirePlatformOwner(req, res, next) {
  if (!req.auth) return next(new HttpError(401, 'Administrator session required.', 'auth_required'));
  if (req.auth.role !== 'platform_owner') {
    return next(new HttpError(403, 'Only the Platform Owner can perform this action.', 'owner_required'));
  }
  next();
}

export function recordLoginEvent(email, ip, outcome, reason) {
  db.loginEvents.push({
    id: nextId('loginEvents'),
    email: normalizeEmail(email),
    ip: ip || 'unknown',
    outcome,
    reason: reason || '',
    createdAt: nowIso(),
  });
  if (db.loginEvents.length > 2000) db.loginEvents.splice(0, db.loginEvents.length - 2000);
  persist();
}

export function recentFailures(email, ip) {
  const since = Date.now() - CONFIG.rateLimitWindowMinutes * 60 * 1000;
  const events = db.loginEvents.filter((event) => new Date(event.createdAt).getTime() > since && event.outcome !== 'success');
  return {
    email: events.filter((event) => event.email === normalizeEmail(email)).length,
    ip: events.filter((event) => event.ip === ip).length,
  };
}

export function assertNotRateLimited(email, ip) {
  const failures = recentFailures(email, ip);
  if (failures.email >= CONFIG.maxAttemptsPerEmail || failures.ip >= CONFIG.maxAttemptsPerIp) {
    throw new HttpError(429, 'Too many failed attempts. Please wait a few minutes and try again.', 'rate_limited');
  }
}

export function audit({ actor, action, targetType = null, targetId = null, detail = null, ip = null }) {
  db.audit.push({
    id: nextId('audit'),
    actorUserId: actor ? actor.id : null,
    actorEmail: actor ? actor.email : 'anonymous',
    actorRole: actor ? actor.role : 'anonymous',
    action,
    targetType,
    targetId,
    detail,
    ip,
    createdAt: nowIso(),
  });
  if (db.audit.length > 5000) db.audit.splice(0, db.audit.length - 5000);
  persist();
}

export function bootstrapCodeMatches(code) {
  if (!CONFIG.bootstrapEnabled) return false;
  const stored = db.settings.bootstrapCodeHash;
  if (!stored) return false;
  const digits = digitsOnly(code);
  if (!digits) return false;
  return safeEqual(stored, sha256(digits));
}

export function setBootstrapCode(code) {
  const digits = digitsOnly(code);
  if (digits.length < 6) throw new HttpError(400, 'The verification code must contain at least 6 digits.', 'weak_code');
  db.settings.bootstrapCodeHash = sha256(digits);
  db.settings.bootstrapRotatedAt = nowIso();
  persist();
}

export async function issueAdminChallenge({ email, fullName, ip }) {
  const normalized = normalizeEmail(email);
  if (!emailLooksValid(normalized)) throw new HttpError(400, 'Enter a valid email address.', 'invalid_email');
  if (String(fullName || '').trim().length < 2) throw new HttpError(400, 'Enter your full name.', 'invalid_name');

  const entry = allowlistEntry(normalized);
  if (!entry) {
    recordLoginEvent(normalized, ip, 'denied', 'not_allowlisted');
    audit({ actor: null, action: 'admin.login.denied', targetType: 'email', targetId: normalized, detail: 'Email is not on the administrator allowlist.', ip });
    throw new HttpError(403, 'This email address is not authorised for BrightPath administrator access.', 'not_authorised');
  }

  assertNotRateLimited(normalized, ip);

  const previous = db.otps
    .filter((row) => row.email === normalized && row.purpose === 'admin_login' && !row.consumedAt)
    .sort((a, b) => b.id - a.id)[0];
  if (previous && Date.now() - new Date(previous.createdAt).getTime() < CONFIG.otpResendSeconds * 1000) {
    const wait = Math.ceil((CONFIG.otpResendSeconds * 1000 - (Date.now() - new Date(previous.createdAt).getTime())) / 1000);
    throw new HttpError(429, `Please wait ${wait} seconds before requesting another code.`, 'resend_too_soon');
  }

  const code = randomCode();
  const record = {
    id: nextId('otps'),
    email: normalized,
    purpose: 'admin_login',
    codeHash: sha256(`admin_login:${normalized}:${code}`),
    attempts: 0,
    maxAttempts: CONFIG.otpMaxAttempts,
    expiresAt: new Date(Date.now() + CONFIG.otpTtlMinutes * 60 * 1000).toISOString(),
    createdAt: nowIso(),
    consumedAt: null,
    ip,
    fullName: String(fullName).trim(),
  };
  db.otps.push(record);
  persist();

  const delivery = await sendMail({
    to: normalized,
    subject: 'Your BrightPath administrator verification code',
    text: `Your BrightPath administrator verification code is ${code}. It expires in ${CONFIG.otpTtlMinutes} minutes. If you did not request it, ignore this message and review your administrator access.`,
  });

  if (!delivery.sent) {
    console.log(`[brightpath] administrator OTP for ${normalized}: ${code} (expires ${record.expiresAt})`);
  }
  audit({ actor: null, action: 'admin.challenge.issued', targetType: 'email', targetId: normalized, detail: `Delivery: ${delivery.sent ? 'email' : 'server logs (SMTP not configured)'}`, ip });

  return { record, delivery: delivery.sent ? 'email' : 'server_logs' };
}

export function verifyAdminChallenge({ challengeId, code, ip, fullName }) {
  const record = db.otps.find((row) => row.id === Number(challengeId) && row.purpose === 'admin_login');
  if (!record) throw new HttpError(401, 'This verification request is no longer valid. Start again.', 'invalid_challenge');
  if (record.consumedAt) throw new HttpError(401, 'This code has already been used. Start again.', 'code_used');
  if (record.attempts >= record.maxAttempts) throw new HttpError(429, 'Too many incorrect codes. Start again.', 'attempts_exhausted');
  if (new Date(record.expiresAt).getTime() <= Date.now()) {
    record.attempts += 1;
    persist();
    recordLoginEvent(record.email, ip, 'failure', 'code_expired');
    throw new HttpError(401, 'That verification code has expired. Request a new one.', 'code_expired');
  }

  const digits = digitsOnly(code);
  const otpMatches = safeEqual(record.codeHash, sha256(`admin_login:${record.email}:${digits}`));
  const bootstrapMatches = bootstrapCodeMatches(digits);

  if (!digits || (!otpMatches && !bootstrapMatches)) {
    record.attempts += 1;
    persist();
    recordLoginEvent(record.email, ip, 'failure', 'invalid_code');
    audit({ actor: null, action: 'admin.login.failed', targetType: 'email', targetId: record.email, detail: 'Incorrect verification code.', ip });
    const remaining = Math.max(0, record.maxAttempts - record.attempts);
    throw new HttpError(401, `Incorrect verification code. ${remaining} attempt(s) remaining.`, 'invalid_code');
  }

  const entry = allowlistEntry(record.email);
  if (!entry) {
    record.consumedAt = nowIso();
    persist();
    recordLoginEvent(record.email, ip, 'denied', 'not_allowlisted');
    throw new HttpError(403, 'This email address is not authorised for BrightPath administrator access.', 'not_authorised');
  }

  record.consumedAt = nowIso();
  record.usedBootstrap = bootstrapMatches && !otpMatches;
  persist();

  const user = ensureAdminUser(record.email, fullName || record.fullName);
  audit({
    actor: user,
    action: 'admin.login.success',
    targetType: 'user',
    targetId: user.id,
    detail: `Administrator session created via ${record.usedBootstrap ? 'bootstrap credential' : 'one-time passcode'}.`,
    ip,
  });
  recordLoginEvent(record.email, ip, 'success', record.usedBootstrap ? 'bootstrap_code' : 'otp');

  return { user, role: entry.role, usedBootstrap: Boolean(record.usedBootstrap) };
}

export function ensureAdminUser(email, fullName) {
  const normalized = normalizeEmail(email);
  const entry = allowlistEntry(normalized);
  if (!entry) throw new HttpError(403, 'Not authorised.', 'not_authorised');
  let user = db.users.find((row) => row.email === normalized);
  if (!user) {
    user = {
      id: nextId('users'),
      email: normalized,
      fullName: fullName || entry.fullName,
      passwordHash: null,
      role: entry.role,
      emailVerified: 1,
      status: 'active',
      createdAt: nowIso(),
    };
    db.users.push(user);
  } else {
    user.role = entry.role;
    user.emailVerified = 1;
    if (fullName) user.fullName = String(fullName).trim();
  }
  persist();
  return user;
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt,
  };
}
