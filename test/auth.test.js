// Accounts: migrations, sign-up roles, email verification, password reset,
// session invalidation, settings, and the admin role guard.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const skip = h.safe ? false : 'set TEST_DATABASE_URL to a local database whose name contains "test"';
let ctx;
before(async () => { if (!skip) ctx = await h.setup(); });
after(async () => { if (ctx) await ctx.close(); });

const signup = (a, over = {}) => a.post('/api/auth/signup', {
  name: 'Maya Cuts', email: `maya${Math.random().toString(36).slice(2, 8)}@test.local`, phone: '416-555-0123', password: 'password123', ...over,
});

test('migrations are recorded once and re-running applies nothing', { skip }, async () => {
  await h.agent().get('/api/me'); // first request runs pending migrations
  const { rows } = await ctx.pool.query('select version from schema_migrations order by version');
  assert.deepEqual(rows.map((r) => r.version), ['001', '002']);
  const applied = await require('../lib/migrate').runPending(ctx.pool);
  assert.deepEqual(applied, []);
});

test('sign-up stores the chosen role; admin cannot be self-assigned', { skip }, async () => {
  const a = h.agent();
  assert.equal((await signup(a, { role: 'braider' })).status, 200);
  const me = (await a.get('/api/me')).body.user;
  assert.equal(me.role, 'braider');
  assert.equal(me.email_verified, false);

  const b = h.agent();
  await signup(b, { role: 'admin' });
  assert.equal((await b.get('/api/me')).body.user.role, 'barber');
});

test('email verification link works once', { skip }, async () => {
  const a = h.agent();
  const email = 'verify-me@test.local';
  await signup(a, { email });
  const token = h.lastLink(email, '/verify?token=');
  assert.ok(token, 'verification email was sent');
  assert.equal((await a.post('/api/auth/verify', { token })).status, 200);
  assert.equal((await a.get('/api/me')).body.user.email_verified, true);
  assert.equal((await a.post('/api/auth/verify', { token })).status, 400, 'second use is refused');
  assert.equal((await a.post('/api/auth/verify', { token: 'nonsense' })).status, 400);
});

test('forgot password does not reveal whether an account exists', { skip }, async () => {
  const before = ctx.mail.outbox.length;
  const r = await h.agent().post('/api/auth/forgot', { email: 'nobody-here@test.local' });
  assert.equal(r.status, 200);
  assert.equal(ctx.mail.outbox.length, before, 'no email for an unknown address');
});

test('password reset: new password works, old sessions and old password do not, link is single-use', { skip }, async () => {
  const email = 'reset-me@test.local';
  const phone1 = h.agent();
  await signup(phone1, { email });
  await phone1.post('/api/onboarding', { shop: { name: 'Test Shop', address: '1 Main St' } });
  assert.ok((await phone1.get('/api/me')).body.user, 'logged in before reset');

  const stranger = h.agent();
  assert.equal((await stranger.post('/api/auth/forgot', { email })).status, 200);
  const token = h.lastLink(email, '/reset?token=');
  assert.ok(token);
  assert.equal((await stranger.post('/api/auth/reset', { token, password: 'short' })).status, 400);
  const r = await stranger.post('/api/auth/reset', { token, password: 'brand-new-pass' });
  assert.equal(r.status, 200);
  assert.equal(r.body.next, '/dashboard');

  assert.equal((await phone1.get('/api/me')).body.user, null, 'the old session is logged out');
  assert.equal((await stranger.get('/api/me')).body.user.email, email, 'the reset session is logged in');
  assert.equal((await stranger.get('/api/me')).body.user.email_verified, true, 'reset proves the inbox');
  assert.equal((await stranger.post('/api/auth/reset', { token, password: 'another-pass-1' })).status, 400, 'single use');

  assert.equal((await h.agent().post('/api/auth/login', { email, password: 'password123' })).status, 401);
  const login = await h.agent().post('/api/auth/login', { email, password: 'brand-new-pass' });
  assert.equal(login.status, 200);
  assert.equal(login.body.next, '/dashboard');
});

test('reset emails are rate limited to 3 an hour per account', { skip }, async () => {
  const email = 'limited@test.local';
  await signup(h.agent(), { email });
  const count = () => ctx.mail.outbox.filter((m) => m.to === email && m.text.includes('/reset?token=')).length;
  for (let i = 0; i < 5; i++) await h.agent().post('/api/auth/forgot', { email });
  assert.equal(count(), 3);
});

test('changing password needs the current one and logs out other devices', { skip }, async () => {
  const email = 'change-pw@test.local';
  const laptop = h.agent();
  await signup(laptop, { email });
  const phone = h.agent();
  await phone.post('/api/auth/login', { email, password: 'password123' });

  assert.equal((await laptop.post('/api/me/password', { current_password: 'wrong', new_password: 'whatever-123' })).status, 401);
  assert.equal((await laptop.post('/api/me/password', { current_password: 'password123', new_password: 'whatever-123' })).status, 200);
  assert.ok((await laptop.get('/api/me')).body.user, 'this device stays logged in');
  assert.equal((await phone.get('/api/me')).body.user, null, 'other device is logged out');
});

test('changing email resets verification and sends a new link', { skip }, async () => {
  const a = h.agent();
  await signup(a, { email: 'old-address@test.local' });
  await a.post('/api/auth/verify', { token: h.lastLink('old-address@test.local', '/verify?token=') });
  assert.equal((await a.post('/api/me/email', { email: 'new-address@test.local', current_password: 'nope' })).status, 401);
  assert.equal((await a.post('/api/me/email', { email: 'new-address@test.local', current_password: 'password123' })).status, 200);
  const me = (await a.get('/api/me')).body.user;
  assert.equal(me.email, 'new-address@test.local');
  assert.equal(me.email_verified, false);
  assert.ok(h.lastLink('new-address@test.local', '/verify?token='));
});

test('admin routes are admin-only; role changes are audited', { skip }, async () => {
  const barber = h.agent();
  await signup(barber, { email: 'role-change@test.local' });
  assert.equal((await barber.get('/api/admin/barbers')).status, 403);

  const admin = h.agent();
  const login = await admin.post('/api/auth/login', { email: 'admin@test.local', password: 'admin-password-123' });
  assert.equal(login.body.next, '/admin');
  const list = (await admin.get('/api/admin/barbers')).body.barbers;
  const row = list.find((b) => b.email === 'role-change@test.local');
  assert.ok(row);
  assert.equal((await admin.patch(`/api/admin/users/${row.id}/role`, { role: 'admin' })).status, 400, 'cannot promote to admin');
  assert.equal((await admin.patch(`/api/admin/users/${row.id}/role`, { role: 'shop_owner' })).status, 200);
  assert.equal((await barber.get('/api/me')).body.user.role, 'shop_owner');
  const { rows } = await ctx.pool.query("select before, after from audit_log where action = 'user.role' and entity_id = $1", [String(row.id)]);
  assert.deepEqual(rows[0], { before: { role: 'barber' }, after: { role: 'shop_owner' } });
});

test('login sends people to the right place', { skip }, async () => {
  const a = h.agent();
  await signup(a, { email: 'route@test.local' });
  assert.equal((await h.agent().post('/api/auth/login', { email: 'route@test.local', password: 'password123' })).body.next, '/signup?step=shop');
  await a.post('/api/onboarding', { shop: { name: 'Route Shop', address: '2 Main St' } });
  assert.equal((await h.agent().post('/api/auth/login', { email: 'route@test.local', password: 'password123' })).body.next, '/dashboard');
});
