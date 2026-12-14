// Promo codes: validation, discount maths, and recording a use.
const { q } = require('./db');

const clean = (code) => String(code || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 40);

function label(p) {
  const off = p.kind === 'percent' ? `${p.value}% off` : `$${(p.value / 100).toFixed(p.value % 100 ? 2 : 0)} off`;
  const scope = p.applies_to === 'cards' ? ' business cards' : p.applies_to === 'shoots' ? ' shoots' : '';
  return `${off}${scope}`;
}

// Returns { ok, promo, label } or { ok: false, error }.
async function check(code, target, db = q) {
  const c = clean(code);
  if (!c) return { ok: false, error: 'Enter a promo code.' };
  const p = await db.get('select * from promo_codes where upper(code) = $1', [c]);
  if (!p || !p.active) return { ok: false, error: "That promo code isn't valid." };
  if (p.expires_at && new Date(p.expires_at) < Date.now()) return { ok: false, error: 'That promo code has expired.' };
  if (p.max_uses && p.uses >= p.max_uses) return { ok: false, error: 'That promo code has been fully used.' };
  if (p.applies_to !== 'all' && p.applies_to !== target) {
    return { ok: false, error: `That code only works on ${p.applies_to === 'cards' ? 'business cards' : 'photo shoots'}.` };
  }
  return { ok: true, promo: p, label: label(p) };
}

function discount(p, totalCents) {
  if (!p || !totalCents) return 0;
  const d = p.kind === 'percent' ? Math.round((totalCents * Math.min(p.value, 100)) / 100) : p.value;
  return Math.min(d, totalCents);
}

// Atomically count a use; false if the code ran out in the meantime.
async function use(p, db = q) {
  const r = await db.run(
    'update promo_codes set uses = uses + 1 where id = $1 and active and (max_uses is null or uses < max_uses) returning id', [p.id]);
  return r.rowCount === 1;
}

module.exports = { clean, label, check, discount, use };
