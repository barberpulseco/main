// Transactional email (verification, password reset) through Resend's REST API.
// Without RESEND_API_KEY, emails are printed to the server log instead, and kept
// in `outbox` outside production so tests and local dev can read the links.
const KEY = process.env.RESEND_API_KEY;
const FROM = process.env.MAIL_FROM || 'The Barber Pulse <hello@barberpulse.co>';
const PROD = process.env.NODE_ENV === 'production';
const enabled = Boolean(KEY);
const outbox = [];

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Simple branded layout: one heading, a paragraph, one button, a footnote.
function layout({ heading, body, button, url, footnote }) {
  const text = `${heading}\n\n${body}\n\n${button}: ${url}\n\n${footnote || ''}\n\n— The Barber Pulse · barberpulse.co`;
  const html = `<!doctype html><html><body style="margin:0;background:#f1e7d8;font-family:Arial,Helvetica,sans-serif;color:#161412">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" style="max-width:480px;background:#faf5ee;border-radius:14px;padding:28px" cellpadding="0" cellspacing="0"><tr><td>
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;font-weight:bold;color:#b5532a;text-transform:uppercase">The Barber Pulse</p>
    <h1 style="margin:0 0 12px;font-size:24px;text-transform:uppercase">${escHtml(heading)}</h1>
    <p style="margin:0 0 22px;font-size:15px;line-height:1.5">${escHtml(body)}</p>
    <p style="margin:0 0 22px"><a href="${escHtml(url)}" style="display:inline-block;background:#cf6a3d;color:#fff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px">${escHtml(button)}</a></p>
    <p style="margin:0;font-size:12px;color:#6c6157;line-height:1.5">${escHtml(footnote || '')}<br>If the button doesn't work, paste this link into your browser:<br>${escHtml(url)}</p>
  </td></tr></table></td></tr></table></body></html>`;
  return { text, html };
}

async function send({ to, subject, text, html }) {
  if (!PROD) { outbox.push({ to, subject, text, at: Date.now() }); if (outbox.length > 50) outbox.shift(); }
  if (!enabled) {
    console.log(`[mail] (no RESEND_API_KEY, not sent) to=${to} subject="${subject}"\n${text}`);
    return { sent: false };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    console.error(`[mail] Resend error ${res.status}: ${j.message || ''}`);
    return { sent: false };
  }
  return { sent: true };
}

function sendVerification(to, name, url) {
  return send({ to, subject: 'Confirm your email · The Barber Pulse', ...layout({
    heading: `Confirm your email${name ? `, ${name.split(' ')[0]}` : ''}`,
    body: 'Tap the button to confirm this is your email. You need a confirmed email to publish your profile, order cards and get paid as an affiliate.',
    button: 'Confirm my email', url,
    footnote: "This link works for 48 hours. If you didn't sign up for The Barber Pulse, ignore this email.",
  }) });
}

function sendPasswordReset(to, name, url) {
  return send({ to, subject: 'Reset your password · The Barber Pulse', ...layout({
    heading: 'Reset your password',
    body: `${name ? `Hey ${name.split(' ')[0]}, s` : 'S'}omeone (hopefully you) asked to reset the password for your Barber Pulse account.`,
    button: 'Choose a new password', url,
    footnote: "This link works for 1 hour and only once. If you didn't ask for this, ignore this email: your password stays the same.",
  }) });
}

module.exports = { enabled, outbox, send, sendVerification, sendPasswordReset };
