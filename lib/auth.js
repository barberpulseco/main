const crypto = require('node:crypto');
const { q, ensureSchema } = require('./db');

const PROD = process.env.NODE_ENV === 'production';
const SECRET = process.env.SESSION_SECRET || (PROD ? null : 'dev-only-insecure-secret');
if (!SECRET) throw new Error('SESSION_SECRET must be set in production (any long random string).');

const COOKIE = 'bp_session';
const MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
const safeEqual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Cookie: "<userId>.<expiry in ms>.<hmac>". Older cookies carry the expiry in seconds; both are accepted.
function issue(res, userId) {
  const exp = Date.now() + MAX_AGE_S * 1000;
  const body = `${userId}.${exp}`;
  res.cookie(COOKIE, `${body}.${sign(body)}`, {
    httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: MAX_AGE_S * 1000, path: '/',
  });
}
const clear = (res) => res.clearCookie(COOKIE, { path: '/' });

function readCookie(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

async function currentUser(req) {
  const tok = readCookie(req);
  if (!tok) return null;
  const [uid, exp, mac] = tok.split('.');
  if (!uid || !exp || !mac || !safeEqual(mac, sign(`${uid}.${exp}`))) return null;
  const expMs = Number(exp) > 1e12 ? Number(exp) : Number(exp) * 1000;
  if (!Number.isFinite(expMs) || expMs < Date.now()) return null;
  const u = await q.get(`select id, role, name, email, phone, instagram, shop_id, onboarded, email_verified_at, password_changed_at, disabled_at
    from users where id = $1`, [Number(uid)]);
  if (!u || u.disabled_at) return null;
  // a password reset/change logs out every session issued before it
  // (password_changed_at is written from this app's clock, the same clock that stamps cookies)
  const issuedAt = expMs - MAX_AGE_S * 1000;
  if (u.password_changed_at && issuedAt < new Date(u.password_changed_at).getTime()) return null;
  delete u.password_changed_at; delete u.disabled_at;
  return u;
}

// ---------- one-time email tokens (verify email, reset password) ----------
// Only a SHA-256 of the token is stored. Raw tokens exist only in the email link.
const TOKEN_TTL_S = { verify_email: 48 * 3600, reset_password: 3600 };
const TOKENS_PER_HOUR = 3;
const tokenHash = (raw) => crypto.createHash('sha256').update(String(raw)).digest('hex');

// Returns the raw token, or null if this user already asked for too many in the last hour.
async function createToken(userId, kind, db = q) {
  const recent = await db.get(`select count(*)::int n from auth_tokens
    where user_id = $1 and kind = $2 and created_at > now() - interval '1 hour'`, [userId, kind]);
  if (recent.n >= TOKENS_PER_HOUR) return null;
  const raw = crypto.randomBytes(32).toString('base64url');
  await db.run(`insert into auth_tokens (user_id, kind, token_hash, expires_at)
    values ($1, $2, $3, now() + make_interval(secs => $4))`, [userId, kind, tokenHash(raw), TOKEN_TTL_S[kind]]);
  return raw;
}

// Marks the token used and returns its user id; null if unknown, expired, used, or the wrong kind.
async function consumeToken(raw, kind, db = q) {
  if (!raw || typeof raw !== 'string' || raw.length > 100) return null;
  const r = await db.get(`update auth_tokens set used_at = now()
    where token_hash = $1 and kind = $2 and used_at is null and expires_at > now() returning user_id`, [tokenHash(raw), kind]);
  if (!r) return null;
  // one reset link spent → the others for that user stop working too
  await db.run('update auth_tokens set used_at = now() where user_id = $1 and kind = $2 and used_at is null', [r.user_id, kind]);
  return r.user_id;
}

// Creates Ethan's admin login from ADMIN_EMAIL / ADMIN_PASSWORD the first time the app boots.
let adminReady;
function ensureAdmin() {
  adminReady ||= (async () => {
    const email = process.env.ADMIN_EMAIL, pw = process.env.ADMIN_PASSWORD;
    if (!email || !pw) return;
    const exists = await q.get('select id from users where lower(email) = lower($1)', [email]);
    if (exists) {
      await q.run("update users set role = 'admin', onboarded = true, email_verified_at = coalesce(email_verified_at, now()) where id = $1", [exists.id]);
      return;
    }
    await q.run("insert into users (role, name, email, password_hash, onboarded, email_verified_at) values ('admin', $1, $2, $3, true, now())",
      [process.env.ADMIN_NAME || 'Ethan', email.toLowerCase(), hashPassword(pw)]);
    console.log(`Admin account created for ${email}`);
  })().catch((e) => { adminReady = null; throw e; });
  return adminReady;
}

async function attachUser(req, _res, next) {
  try { await ensureSchema(); await ensureAdmin(); req.user = await currentUser(req); next(); } catch (e) { next(e); }
}
function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}
// requireRole('barber', 'braider') → 403 for anyone else (admins always pass)
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  if (req.user.role !== 'admin' && !roles.includes(req.user.role)) return res.status(403).json({ error: "Your account can't do that." });
  next();
};
function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
  next();
}

module.exports = {
  ensureAdmin, hashPassword, verifyPassword, issue, clear, sign, safeEqual, attachUser, requireUser, requireAdmin, requireRole,
  createToken, consumeToken, tokenHash,
};
