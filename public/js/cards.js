// Business Card Index: gallery, style filters, order dialog with promo code.
let DESIGNS = [], STYLE = 'All', QUERY = '', picked = null, orderPromo, orderPhoto = null;
const numLabel = (d) => (d.number ? `No. ${String(d.number).padStart(2, '0')}` : '');
const fullName = (d) => [numLabel(d), d.name].filter(Boolean).join(' · ');

// A code applied here is remembered and pre-filled in the order form.
promoWidget(document.getElementById('hero-promo'), 'cards');

(async function init() {
  api('/api/me').then(({ user }) => {
    if (!user) return;
    const a = document.getElementById('nav-login'); a.textContent = 'My account'; a.href = user.role === 'admin' ? '/admin' : '/dashboard';
    document.getElementById('o-n').value ||= user.name || '';
    document.getElementById('o-e').value ||= user.email || '';
    document.getElementById('o-p').value ||= user.phone || '';
  }).catch(() => {});
  try { DESIGNS = (await api('/api/cards')).designs; } catch (e) { DESIGNS = []; }
  renderChips(); render();
  const want = new URLSearchParams(location.search).get('design');
  if (want && DESIGNS.some((d) => d.id === want)) openOrder(want);
})();

function renderChips() {
  const styles = ['All', ...new Set(DESIGNS.map((d) => d.style).filter(Boolean))];
  const el = document.getElementById('chips');
  el.hidden = styles.length < 3;
  el.innerHTML = styles.map((s) => `<button type="button" class="chip ${s === STYLE ? 'on' : ''}" aria-pressed="${s === STYLE}">${esc(s)}</button>`).join('');
  el.onclick = (e) => { const b = e.target.closest('.chip'); if (!b) return; STYLE = b.textContent; renderChips(); render(); };
}

function render() {
  const grid = document.getElementById('grid');
  const q = QUERY.trim().toLowerCase().replace(/^(no\.?|#)\s*/, '');
  const list = DESIGNS.filter((d) => (STYLE === 'All' || d.style === STYLE)
    && (!q || (/^\d+$/.test(q) ? Number(q) === d.number : `${d.name} ${d.style || ''} ${d.description || ''}`.toLowerCase().includes(q))));
  document.getElementById('count').textContent = `${list.length} design${list.length === 1 ? '' : 's'}`;
  if (!DESIGNS.length) {
    grid.innerHTML = `<div class="card empty" style="grid-column:1/-1"><b>New designs are on the way</b>We're adding our card designs now. Want one made for your shop? DM <a href="https://www.instagram.com/barberpulse.co/" target="_blank" rel="noopener">@barberpulse.co</a>.</div>`;
    return;
  }
  if (!list.length) { grid.innerHTML = `<p class="muted" style="grid-column:1/-1">No card matches "${esc(QUERY)}". Try another number or name.</p>`; return; }
  grid.innerHTML = list.map((d) => `
    <article class="bcard">
      <button type="button" class="bcard-img ${d.back_url ? 'has-back' : ''}" data-id="${esc(d.id)}" aria-label="${d.back_url ? 'Flip to see the back of' : 'Choose'} ${esc(fullName(d))}">
        ${d.number ? `<span class="bcard-num" aria-hidden="true">${String(d.number).padStart(2, '0')}</span>` : ''}
        <img class="front" src="${esc(d.front_url)}" alt="${esc(d.name)} business card, front" loading="lazy">
        ${d.back_url ? `<img class="back" src="${esc(d.back_url)}" alt="${esc(d.name)} business card, back" loading="lazy"><span class="flip-hint">Tap to flip</span>` : ''}
      </button>
      <div class="bcard-info">
        <div>${d.number ? `<p class="bcard-no">${numLabel(d)}</p>` : ''}<h3>${esc(d.name)}</h3>${d.style ? `<span class="tag">${esc(d.style)}</span>` : ''}</div>
        ${d.price_cents != null ? `<span class="bcard-price">from ${money(d.price_cents)}</span>` : ''}
      </div>
      ${d.description ? `<p class="bcard-desc">${esc(d.description)}</p>` : ''}
      <button type="button" class="btn btn-primary btn-sm bcard-go" data-order="${esc(d.id)}">Choose this design</button>
    </article>`).join('');
  grid.querySelectorAll('.bcard-img').forEach((b) => b.addEventListener('click', () => {
    if (b.classList.contains('has-back')) b.classList.toggle('flipped'); else openOrder(b.dataset.id);
  }));
  grid.querySelectorAll('[data-order]').forEach((b) => b.addEventListener('click', () => openOrder(b.dataset.order)));
}

const dlg = document.getElementById('order');
function openOrder(id) {
  picked = DESIGNS.find((d) => d.id === id);
  if (!picked) return;
  document.getElementById('o-img').src = picked.front_url;
  document.getElementById('o-img').alt = `${fullName(picked)} business card`;
  document.getElementById('o-name').textContent = fullName(picked);
  document.getElementById('o-meta').textContent = [picked.style, picked.price_cents != null ? `from ${money(picked.price_cents)}` : ''].filter(Boolean).join(' · ');
  document.getElementById('of').hidden = false; document.getElementById('order-done').hidden = true;
  document.getElementById('o-err').textContent = '';
  orderPromo = promoWidget(document.getElementById('order-promo'), 'cards');
  history.replaceState(null, '', `?design=${encodeURIComponent(id)}`);
  dlg.showModal();
}
function closeOrder() { dlg.close(); history.replaceState(null, '', location.pathname); }
document.getElementById('order-close').onclick = closeOrder;
document.getElementById('done-close').onclick = closeOrder;
dlg.addEventListener('click', (e) => { if (e.target === dlg) closeOrder(); });

document.getElementById('of').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('o-err'), btn = document.getElementById('o-go');
  err.textContent = '';
  busy(btn, true, 'Sending…');
  try {
    const r = await api('/api/cards/orders', { method: 'POST', body: {
      design_id: picked.id, name: document.getElementById('o-n').value, business_name: document.getElementById('o-b').value,
      email: document.getElementById('o-e').value, phone: document.getElementById('o-p').value,
      quantity: Number(document.getElementById('o-q').value), details: document.getElementById('o-d').value,
      promo_code: orderPromo?.code || '', has_photo: Boolean(orderPhoto) } });
    if (r.uploads?.photo && orderPhoto) {
      const up = await fetch(r.uploads.photo, { method: 'PUT', body: orderPhoto, headers: { 'Content-Type': orderPhoto.type || 'image/jpeg', 'x-upsert': 'false' } });
      if (!up.ok) toast("Your order was sent, but the photo didn't upload. You can DM it to us.", true);
    }
    setOrderPhoto(null);
    promoStore.set('');
    document.getElementById('done-msg').textContent = `We got your request for "${fullName(picked)}"${r.promo_label ? ` with ${r.promo_label}` : ''}. We'll reach out shortly to confirm your details.`;
    document.getElementById('of').hidden = true; document.getElementById('order-done').hidden = false;
  } catch (ex) { err.textContent = ex.message; }
  busy(btn, false);
});

document.getElementById('find').addEventListener('input', (e) => { QUERY = e.target.value; render(); });

// ---------- Custom card request ----------
(function customCard() {
  const f = document.getElementById('cf'); if (!f) return;
  const cPromo = promoWidget(document.getElementById('c-promo'), 'cards');
  let file = null;
  document.getElementById('c-photo').addEventListener('change', (e) => {
    file = e.target.files[0] || null;
    document.getElementById('c-file').textContent = file ? `📎 ${file.name} (tap to change)` : '📎 Attach a photo';
  });
  api('/api/me').then(({ user }) => { if (!user) return;
    document.getElementById('c-n').value ||= user.name || ''; document.getElementById('c-e').value ||= user.email || '';
    document.getElementById('c-p').value ||= user.phone || ''; document.getElementById('c-h').value ||= user.instagram ? `@${user.instagram}` : '';
  }).catch(() => {});
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('c-err'), btn = document.getElementById('c-go'); err.textContent = '';
    const v = (id) => document.getElementById(id).value.trim();
    const when = v('c-w');
    const details = [v('c-d'), v('c-h') && `Instagram: ${v('c-h')}`, when && `Needed by: ${new Date(`${when}T12:00`).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })}`].filter(Boolean).join('\n');
    busy(btn, true, 'Sending…');
    try {
      const r = await api('/api/cards/orders', { method: 'POST', body: { design_id: 'custom', name: v('c-n'), email: v('c-e'), phone: v('c-p'),
        business_name: v('c-s'), quantity: Number(v('c-q')), details: v('c-d') ? details : '', has_photo: Boolean(file), promo_code: cPromo.code } });
      if (r.uploads?.photo && file) await fetch(r.uploads.photo, { method: 'PUT', body: file, headers: { 'Content-Type': file.type || 'image/jpeg', 'x-upsert': 'false' } });
      promoStore.set('');
      [...f.children].forEach((el) => { if (el.id !== 'c-done') el.hidden = true; });
      document.getElementById('c-msg').textContent = `Thanks ${v('c-n').split(' ')[0]}! We'll reach out shortly to start designing your one-of-one card.`;
      document.getElementById('c-done').hidden = false;
      document.getElementById('custom').scrollIntoView({ behavior: 'smooth' });
    } catch (ex) { err.textContent = ex.message; }
    busy(btn, false);
  });
})();

// photo picker in the order form
function setOrderPhoto(file) {
  orderPhoto = file;
  const prev = document.getElementById('o-prev');
  if (prev.src) URL.revokeObjectURL(prev.src);
  prev.hidden = !file; if (file) prev.src = URL.createObjectURL(file); else prev.removeAttribute('src');
  document.getElementById('o-file').innerHTML = file ? `📸 ${esc(file.name)} <u>(change)</u>` : '📸 <u>Add a picture</u> of you or your work';
  document.getElementById('o-clear').hidden = !file;
  if (!file) document.getElementById('o-photo').value = '';
}
document.getElementById('o-photo').addEventListener('change', (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (!f.type.startsWith('image/')) { toast('Please choose an image file.', true); return; }
  if (f.size > 25 * 1024 * 1024) { toast('That photo is over 25 MB. Try a smaller one.', true); return; }
  setOrderPhoto(f);
});
document.getElementById('o-clear').addEventListener('click', () => setOrderPhoto(null));
