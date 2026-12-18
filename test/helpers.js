// Test harness: boots the real Express app against a throwaway LOCAL Postgres.
//
//   TEST_DATABASE_URL=postgres://postgres@localhost:5432/bp_test npm test
//
// The database is wiped (public schema dropped) before the run, so this refuses
// anything that isn't localhost or whose name doesn't contain "test".
const url = process.env.TEST_DATABASE_URL;
const safe = url && /@(localhost|127\.0\.0\.1)[:/]/.test(url) && /test/i.test(new URL(url).pathname);

let ctx;
async function setup() {
  if (ctx) return ctx;
  process.env.DATABASE_URL = url;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'test-secret';
  process.env.ADMIN_EMAIL = 'admin@test.local';
  process.env.ADMIN_PASSWORD = 'admin-password-123';
  delete process.env.RESEND_API_KEY; delete process.env.STRIPE_SECRET_KEY;
  delete process.env.SUPABASE_URL; delete process.env.SITE_URL;

  const { Client } = require('pg');
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();

  const app = require('../lib/app');
  const { pool } = require('../lib/db');
  const mail = require('../lib/mail');
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  ctx = { base, pool, mail, close: async () => { server.close(); await pool.end(); } };
  return ctx;
}

// A tiny browser: keeps its own session cookie between requests.
function agent() {
  let cookie = '';
  async function call(method, path, body) {
    const res = await fetch(ctx.base + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let json = null;
    try { json = await res.json(); } catch {}
    return { status: res.status, body: json };
  }
  return {
    get: (p) => call('GET', p),
    post: (p, b) => call('POST', p, b || {}),
    patch: (p, b) => call('PATCH', p, b || {}),
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
  };
}

// Pulls the token out of the newest email sent to `to` whose link contains `path`.
function lastLink(to, path) {
  const m = [...ctx.mail.outbox].reverse().find((x) => x.to === to && x.text.includes(path));
  if (!m) return null;
  return new URL(m.text.match(/https?:\/\/\S+/g).find((u) => u.includes(path))).searchParams.get('token');
}

module.exports = { safe, setup, agent, lastLink, get ctx() { return ctx; } };
