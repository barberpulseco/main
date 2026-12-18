// Barber / braider / shop-owner dashboard: tab shell, email-confirmation banner and Settings.
// My Photos lives in photos.js (the original portal).
let ME;
const TABS = ['card', 'profile', 'photos', 'orders', 'affiliate', 'settings'];
const ROLE_NAME = { barber: 'Barber dashboard', braider: 'Braider dashboard', shop_owner: 'Shop owner dashboard' };
const loaded = new Set();

(async function init() {
  const { user } = await api('/api/me');
  if (!user) return (location.href = '/login');
  if (user.role === 'admin') return (location.href = '/admin');
  if (user.role === 'client') return (location.href = '/');
  if (!user.onboarded) return (location.href = '/signup');
  ME = user;
  document.getElementById('who').textContent = user.email;
  document.getElementById('hello').textContent = `Hey ${user.name.split(' ')[0]}`;
  document.getElementById('role-label').textContent = ROLE_NAME[user.role] || 'Dashboard';
  renderVerifyBanner();

  document.querySelector('.dash-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) location.hash = b.dataset.tab;
  });
  window.addEventListener('hashchange', route);
  // coming back from Stripe → My Photos
  if (new URLSearchParams(location.search).has('paid') || new URLSearchParams(location.search).has('cancelled')) {
    if (!location.hash) history.replaceState(null, '', `${location.pathname}${location.search}#photos`);
  }
  route();
})().catch((e) => toast(e.message, true));

function route() {
  let tab = location.hash.slice(1);
  if (tab === 'book') tab = 'photos'; // "#book" anchor inside My Photos
  if (!TABS.includes(tab)) tab = 'photos'; // only section with content until the card editor ships
  document.querySelectorAll('.dash-tabs button').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-current', on ? 'page' : 'false');
  });
  document.querySelectorAll('.dash-panel').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  if (!loaded.has(tab)) {
    loaded.add(tab);
    if (tab === 'photos') initPhotos(ME).catch((e) => toast(e.message, true));
    if (tab === 'settings') initSettings();
  }
  if (location.hash === '#book') setTimeout(() => document.getElementById('book').scrollIntoView({ behavior: 'smooth' }), 50);
}

function renderVerifyBanner() {
  const el = document.getElementById('verify-banner');
  if (ME.email_verified) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="banner warn"><b>Confirm your email.</b> We sent a link to ${esc(ME.email)}. You'll need it to publish your profile, order cards and get paid.
    <button class="linkbtn" id="vb-resend">Send it again</button></div>`;
  document.getElementById('vb-resend').onclick = resendVerification;
}

async function resendVerification(e) {
  const btn = e.currentTarget;
  busy(btn, true, 'Sending…');
  try {
    const r = await api('/api/auth/resend-verification', { method: 'POST' });
    toast(r.already ? 'Your email is already confirmed.' : `Sent. Check ${ME.email} (and spam).`);
  } catch (err) { toast(err.message, true); }
  busy(btn, false);
}

function initSettings() {
  const $ = (id) => document.getElementById(id);
  $('s-name').value = ME.name; $('s-phone').value = ME.phone || ''; $('s-ig').value = ME.instagram ? `@${ME.instagram}` : '';
  $('s-email').value = ME.email;
  $('s-email-status').textContent = ME.email_verified ? 'Confirmed ✓' : 'Not confirmed yet.';
  $('s-resend').classList.toggle('hide', ME.email_verified);
  $('s-resend').onclick = resendVerification;

  const submit = (form, fn) => form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button.btn-primary');
    busy(btn, true, 'Saving…');
    try { await fn(); } catch (err) { toast(err.message, true); }
    busy(btn, false);
  });

  submit($('sf-details'), async () => {
    await api('/api/me', { method: 'PATCH', body: { name: $('s-name').value, phone: $('s-phone').value, instagram: $('s-ig').value } });
    ME.name = $('s-name').value.trim() || ME.name;
    document.getElementById('hello').textContent = `Hey ${ME.name.split(' ')[0]}`;
    toast('Saved.');
  });

  submit($('sf-email'), async () => {
    const email = $('s-email').value.trim();
    if (email.toLowerCase() === ME.email.toLowerCase()) { toast('That is already your email.'); return; }
    await api('/api/me/email', { method: 'POST', body: { email, current_password: $('s-email-pw').value } });
    ME.email = email.toLowerCase(); ME.email_verified = false;
    $('s-email-pw').value = '';
    $('s-email-status').textContent = 'Not confirmed yet.'; $('s-resend').classList.remove('hide');
    document.getElementById('who').textContent = ME.email;
    renderVerifyBanner();
    toast(`Email changed. We sent a confirmation link to ${ME.email}.`);
  });

  submit($('sf-password'), async () => {
    await api('/api/me/password', { method: 'POST', body: { current_password: $('s-cur').value, new_password: $('s-new').value } });
    $('sf-password').reset();
    toast('Password changed. Other devices are logged out.');
  });
}
