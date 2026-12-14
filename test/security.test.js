/**
 * BrightPath administrator access regression suite.
 *
 * Each test boots a real server process against a throwaway DATA_DIR and drives
 * it over HTTP, so the checks cover the same server-side authorisation path the
 * deployed application uses. Scenarios mirror the required security matrix:
 *
 *  1. First approved email            -> OTP verification allowed
 *  2. Second approved email           -> OTP verification allowed (case-insensitive)
 *  3. Unapproved email                -> denied
 *  4. Incorrect code                  -> denied
 *  5. Expired code                    -> denied
 *  6. Dashboard URL without login     -> denied
 *  7. Ordinary customer on admin API  -> denied
 *  8. Logged-out administrator        -> denied
 *  9. Privilege escalation attempt    -> denied
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN_ONE = 'brightpath681@gmail.com';
const ADMIN_TWO = 'lomorukaicaleb2011@gmail.com';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let nextPort = 3400 + Math.floor(Math.random() * 300);

async function startServer(env = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'brightpath-test-'));
  const port = nextPort++;
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DATA_DIR: dataDir,
      PORT: String(port),
      ADMIN_BOOTSTRAP_ENABLED: '1',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const state = { log: '', exitCode: null };
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { state.log += chunk; });
  child.stderr.on('data', (chunk) => { state.log += chunk; });
  child.on('exit', (code) => { state.exitCode = code; });

  const deadline = Date.now() + 20_000;
  while (!/listening on/.test(state.log)) {
    if (state.exitCode !== null) throw new Error(`server exited (${state.exitCode}):\n${state.log}`);
    if (Date.now() > deadline) throw new Error(`server did not start in time:\n${state.log}`);
    await sleep(50);
  }

  return {
    base: `http://127.0.0.1:${port}`,
    log: () => state.log,
    /** Latest one-time code written to the server log for an administrator email. */
    otpFor(email) {
      const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`administrator OTP for ${escaped}: (\\d{6})`, 'g');
      const codes = [...state.log.matchAll(pattern)].map((match) => match[1]);
      assert.ok(codes.length, `expected a logged OTP for ${email}`);
      return codes[codes.length - 1];
    },
    stop() {
      if (state.exitCode === null) child.kill('SIGTERM');
    },
  };
}

function client(base) {
  let cookie = '';

  async function call(method, route, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.cookie = cookie;

    const response = await fetch(base + route, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });

    for (const line of response.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(';');
      if (!pair.startsWith('bp_session=')) continue;
      cookie = pair.endsWith('bp_session=') ? '' : pair;
    }

    const type = response.headers.get('content-type') || '';
    const payload = type.includes('json') ? await response.json().catch(() => null) : null;
    return { status: response.status, payload, location: response.headers.get('location') };
  }

  return {
    get: (route) => call('GET', route),
    post: (route, body = {}) => call('POST', route, body),
    patch: (route, body = {}) => call('PATCH', route, body),
    hasSession: () => Boolean(cookie),
    reset: () => { cookie = ''; },
  };
}

async function startAdminChallenge(api, server, email, fullName = 'BrightPath Administrator') {
  const start = await api.post('/api/auth/admin/auth/start', { fullName, email });
  assert.equal(start.status, 200, `challenge should be issued for ${email}: ${JSON.stringify(start.payload)}`);
  assert.ok(start.payload.challengeId, 'challenge id returned');
  return { challengeId: start.payload.challengeId, code: server.otpFor(email.toLowerCase()) };
}

const server = await startServer();
test.after(() => server.stop());

test('1. first approved email completes OTP verification and reaches the dashboard', async () => {
  const api = client(server.base);
  const { challengeId, code } = await startAdminChallenge(api, server, ADMIN_ONE);

  const verify = await api.post('/api/auth/admin/auth/verify', { challengeId, code, fullName: 'BrightPath Administrator' });
  assert.equal(verify.status, 200, JSON.stringify(verify.payload));
  assert.equal(verify.payload.ok, true);
  assert.equal(verify.payload.admin.email, ADMIN_ONE);
  assert.ok(['administrator', 'platform_owner'].includes(verify.payload.admin.role));
  assert.equal(verify.payload.usedBootstrap, false, 'real OTP was used, not the bootstrap credential');

  const overview = await api.get('/api/admin/overview');
  assert.equal(overview.status, 200, 'administrator session reads the admin API');

  const dashboard = await api.get('/admin');
  assert.equal(dashboard.status, 200, 'administrator session renders the dashboard page');

  const session = await api.get('/api/auth/admin/auth/session');
  assert.equal(session.status, 200);
  assert.equal(session.payload.authenticated, true);
  assert.equal(session.payload.admin.email, ADMIN_ONE);
});

test('2. second approved email is accepted and matches case-insensitively', async () => {
  const api = client(server.base);
  const start = await api.post('/api/auth/admin/auth/start', {
    fullName: 'BrightPath Platform Owner',
    email: 'Lomorukaicaleb2011@Gmail.Com',
  });
  assert.equal(start.status, 200, JSON.stringify(start.payload));
  assert.equal(start.payload.email, ADMIN_TWO, 'email is normalised to lower case');

  const verify = await api.post('/api/auth/admin/auth/verify', {
    challengeId: start.payload.challengeId,
    code: server.otpFor(ADMIN_TWO),
    fullName: 'BrightPath Platform Owner',
  });
  assert.equal(verify.status, 200, JSON.stringify(verify.payload));
  assert.equal(verify.payload.admin.email, ADMIN_TWO);
  assert.equal(verify.payload.admin.role, 'platform_owner');

  assert.equal((await api.get('/api/admin/overview')).status, 200);
  assert.equal((await api.get('/admin')).status, 200);
});

test('3. an unapproved email address is denied before any code is issued', async () => {
  const api = client(server.base);
  const start = await api.post('/api/auth/admin/auth/start', { fullName: 'Intruder', email: 'intruder@example.com' });
  assert.equal(start.status, 403, JSON.stringify(start.payload));
  assert.equal(start.payload.code, 'not_authorised');
  assert.equal(start.payload.challengeId, undefined, 'no challenge is created for an unapproved email');
  assert.equal(api.hasSession(), false, 'no session cookie is issued');
  assert.equal((await api.get('/api/admin/overview')).status, 401);
});

test('4. an incorrect verification code is denied', async () => {
  const api = client(server.base);
  const { challengeId, code } = await startAdminChallenge(api, server, ADMIN_ONE);

  const wrong = await api.post('/api/auth/admin/auth/verify', { challengeId, code: '000000', fullName: 'BrightPath Administrator' });
  assert.equal(wrong.status, 401, JSON.stringify(wrong.payload));
  assert.equal(wrong.payload.code, 'invalid_code');
  assert.equal(api.hasSession(), false, 'a failed code must not create an administrator session');
  assert.equal((await api.get('/api/admin/overview')).status, 401);
  assert.equal((await api.get('/admin')).status, 302, 'dashboard still redirects when unauthenticated');

  // The genuine code still works for that challenge, proving only the wrong code was refused.
  const correct = await api.post('/api/auth/admin/auth/verify', { challengeId, code, fullName: 'BrightPath Administrator' });
  assert.equal(correct.status, 200, JSON.stringify(correct.payload));
  await api.post('/api/auth/admin/auth/logout');
});

test('5. an expired verification code is denied', async () => {
  const expiredServer = await startServer({ OTP_TTL_MINUTES: '-1' });
  try {
    const api = client(expiredServer.base);
    const start = await api.post('/api/auth/admin/auth/start', { fullName: 'BrightPath Administrator', email: ADMIN_ONE });
    assert.equal(start.status, 200, JSON.stringify(start.payload));

    const verify = await api.post('/api/auth/admin/auth/verify', {
      challengeId: start.payload.challengeId,
      code: expiredServer.otpFor(ADMIN_ONE),
      fullName: 'BrightPath Administrator',
    });
    assert.equal(verify.status, 401, JSON.stringify(verify.payload));
    assert.equal(verify.payload.code, 'code_expired');
    assert.equal(api.hasSession(), false);
    assert.equal((await api.get('/api/admin/overview')).status, 401);
  } finally {
    expiredServer.stop();
  }
});

test('6. the dashboard URL and admin API are closed without a session', async () => {
  const api = client(server.base);

  const dashboard = await api.get('/admin');
  assert.equal(dashboard.status, 302);
  assert.equal(dashboard.location, '/admin/login');

  for (const route of ['/api/admin/overview', '/api/admin/users', '/api/admin/settings', '/api/admin/audit']) {
    assert.equal((await api.get(route)).status, 401, `${route} requires an administrator session`);
  }

  const session = await api.get('/api/auth/admin/auth/session');
  assert.equal(session.status, 401);
  assert.equal(session.payload.authenticated, false);
});

test('7. an ordinary customer cannot use the administrator API or pages', async () => {
  const api = client(server.base);
  const register = await api.post('/api/auth/register', {
    fullName: 'Ordinary Customer',
    email: `customer-${Date.now()}@example.com`,
    password: 'BrightPath!2026',
    accountType: 'customer',
  });
  assert.equal(register.status, 201, JSON.stringify(register.payload));
  assert.equal(register.payload.user.role, 'customer');

  const me = await api.get('/api/auth/me');
  assert.equal(me.payload.authenticated, true);
  assert.equal(me.payload.isAdmin, false);

  assert.equal((await api.get('/api/admin/overview')).status, 403);
  assert.equal((await api.get('/api/admin/users')).status, 403);
  assert.equal((await api.get('/api/auth/admin/auth/session')).status, 401);
  assert.equal((await api.get('/admin')).status, 302, 'customer session is sent to the administrator login');
});

test('8. a logged-out administrator loses access', async () => {
  const api = client(server.base);
  const { challengeId, code } = await startAdminChallenge(api, server, ADMIN_TWO, 'BrightPath Platform Owner');
  const verify = await api.post('/api/auth/admin/auth/verify', { challengeId, code, fullName: 'BrightPath Platform Owner' });
  assert.equal(verify.status, 200, JSON.stringify(verify.payload));
  assert.equal((await api.get('/api/admin/overview')).status, 200);

  const logout = await api.post('/api/auth/admin/auth/logout');
  assert.equal(logout.status, 200);
  assert.equal(api.hasSession(), false, 'session cookie is cleared on logout');

  assert.equal((await api.get('/api/admin/overview')).status, 401);
  assert.equal((await api.get('/api/auth/admin/auth/session')).status, 401);
  assert.equal((await api.get('/admin')).status, 302);

  // Replaying the already-consumed code must not resurrect the session.
  const replay = await api.post('/api/auth/admin/auth/verify', { challengeId, code, fullName: 'BrightPath Platform Owner' });
  assert.equal(replay.status, 401, JSON.stringify(replay.payload));
  assert.ok(['code_used', 'invalid_challenge'].includes(replay.payload.code));
});

test('9. privilege escalation attempts are refused', async () => {
  // (a) Public registration cannot mint administrator rights.
  const customer = client(server.base);
  const register = await customer.post('/api/auth/register', {
    fullName: 'Self Promoter',
    email: `promoter-${Date.now()}@example.com`,
    password: 'BrightPath!2026',
    accountType: 'administrator',
  });
  assert.equal(register.status, 201, JSON.stringify(register.payload));
  assert.equal(register.payload.user.role, 'customer', 'accountType cannot grant an admin role');
  const me = await customer.get('/api/auth/me');
  assert.equal(me.payload.isAdmin, false);
  const ownId = register.payload.user.id;

  // (b) A customer cannot call administrator management endpoints.
  assert.equal((await customer.patch(`/api/admin/users/${ownId}/role`, { role: 'platform_owner' })).status, 403);
  assert.equal((await customer.post('/api/admin/admins', { email: 'attacker@example.com', role: 'platform_owner' })).status, 403);
  assert.equal((await customer.post('/api/admin/settings/bootstrap-code', { code: '11-11-11' })).status, 403);
  assert.equal((await customer.get('/api/admin/audit')).status, 403);

  // (c) A signed-in administrator (not the Platform Owner) cannot promote anyone.
  const admin = client(server.base);
  const { challengeId, code } = await startAdminChallenge(admin, server, ADMIN_ONE);
  const verify = await admin.post('/api/auth/admin/auth/verify', { challengeId, code, fullName: 'BrightPath Administrator' });
  assert.equal(verify.status, 200, JSON.stringify(verify.payload));
  assert.equal(verify.payload.admin.role, 'administrator');

  const promote = await admin.patch(`/api/admin/users/${ownId}/role`, { role: 'platform_owner' });
  assert.equal(promote.status, 403, JSON.stringify(promote.payload));
  assert.equal(promote.payload.code, 'owner_required');
  assert.equal((await admin.post('/api/admin/admins', { email: ADMIN_ONE, role: 'platform_owner' })).status, 403);

  // The targeted account is still an ordinary customer.
  const users = await admin.get('/api/admin/users?role=customer');
  assert.equal(users.status, 200);
  assert.ok(users.payload.users.some((user) => user.id === ownId && user.role === 'customer'));
});
