import path from 'node:path';

const truthy = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
};

const list = (value, fallback) =>
  String(value || fallback)
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  dataDir: process.env.DATA_DIR || path.join(process.cwd(), 'data'),
  nodeEnv: process.env.NODE_ENV || 'development',

  // Sessions
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 12),
  adminSessionTtlMinutes: Number(process.env.ADMIN_SESSION_TTL_MINUTES || 60),
  cookieName: 'bp_session',
  secureCookies: process.env.NODE_ENV === 'production' || truthy(process.env.FORCE_SECURE_COOKIES, false),

  // Administrator allowlist (server-side only, never shipped to the browser)
  adminEmails: list(process.env.ADMIN_EMAILS, 'brightpath681@gmail.com,lomorukaicaleb2011@gmail.com'),
  platformOwnerEmails: list(process.env.ADMIN_PLATFORM_OWNER_EMAILS, 'lomorukaicaleb2011@gmail.com'),

  // One-time passcodes
  otpTtlMinutes: Number(process.env.OTP_TTL_MINUTES || 10),
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS || 5),
  otpResendSeconds: Number(process.env.OTP_RESEND_SECONDS || 60),

  // Temporary bootstrap credential (rotate or disable once real OTP delivery is live)
  bootstrapCode: process.env.ADMIN_BOOTSTRAP_CODE || '36-25-11',
  bootstrapEnabled: truthy(process.env.ADMIN_BOOTSTRAP_ENABLED, true),

  // Rate limiting
  rateLimitWindowMinutes: Number(process.env.RATE_LIMIT_WINDOW_MINUTES || 15),
  maxAttemptsPerEmail: Number(process.env.MAX_ATTEMPTS_PER_EMAIL || 6),
  maxAttemptsPerIp: Number(process.env.MAX_ATTEMPTS_PER_IP || 25),

  currency: process.env.CURRENCY || 'UGX',

  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: truthy(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'BrightPath <no-reply@brightpath.app>',
  },

  ai: {
    apiKey: process.env.AI_API_KEY || process.env.OPENAI_API_KEY || '',
    baseUrl: process.env.AI_BASE_URL || 'https://api.openai.com/v1',
    model: process.env.AI_MODEL || 'gpt-4o-mini',
  },
};

export const DEFAULT_ADMIN_NAMES = {
  'brightpath681@gmail.com': 'BrightPath Administrator',
  'lomorukaicaleb2011@gmail.com': 'BrightPath Platform Owner',
};
