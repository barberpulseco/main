// Card Studio: live business-card builder. Everything is drawn on a <canvas> in the browser,
// so the barber's photo never leaves their device until they choose to order.
const W = 900, H = 1575; // 4:7 portrait, same shape as the Business Card Index

// ---------- state ----------
const S = {
  template: 'legacy', variant: 'White Gold',
  f: { role: 'Barber', name: 'Your Name', handle: '@yourname', specialty: 'Fade Specialist', shop: 'Your Shop', city: 'Toronto, Ontario', tagline: '', number: '1' },
  photo: null, gray: null, zoom: 1, ox: 0, oy: 0, // photo + pan/zoom
};

// ---------- small drawing helpers ----------
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
const ell = (c, cx, cy, rx, ry) => { c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); };
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function fit(c, str, font, size, maxW, min = 18) {
  let s = size;
  c.font = font.replace('{s}', s);
  while (c.measureText(str).width > maxW && s > min) { s -= 2; c.font = font.replace('{s}', s); }
  return s;
}
function txt(c, str, x, y, { font, size, color = '#fff', align = 'center', maxW = 9999, track = 0, base = 'alphabetic', min } = {}) {
  str = String(str ?? '');
  c.save();
  c.fillStyle = color; c.textBaseline = base;
  const s = fit(c, str, font, size, maxW - track * str.length, min);
  c.font = font.replace('{s}', s);
  if (!track) { c.textAlign = align; c.fillText(str, x, y); c.restore(); return s; }
  const w = c.measureText(str).width + track * (str.length - 1);
  let cx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  c.textAlign = 'left';
  for (const ch of str) { c.fillText(ch, cx, y); cx += c.measureText(ch).width + track; }
  c.restore(); return s;
}
const up = (s) => String(s || '').toUpperCase();
const handle = () => { const h = S.f.handle.trim(); return h ? (h.startsWith('@') ? h : `@${h}`) : '@yourname'; };
const num = () => String(S.f.number || '1').replace(/^#/, '').slice(0, 3) || '1';

// photo clipped into the current path; mono = black & white
function photo(c, x, y, w, h, mono, placeholder = '#2a2622') {
  c.save(); c.clip();
  const img = mono ? S.gray : S.photo;
  if (!img) {
    c.fillStyle = placeholder; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,.18)';
    ell(c, x + w / 2, y + h * 0.42, w * 0.2, w * 0.22); c.fill();
    ell(c, x + w / 2, y + h * 0.98, w * 0.42, h * 0.36); c.fill();
    txt(c, '?', x + w / 2, y + h * 0.5, { font: '900 {s}px Anton', size: Math.round(w * 0.36), color: 'rgba(255,255,255,.85)', base: 'middle' });
  } else {
    const iw = img.width, ih = img.height, sc = Math.max(w / iw, h / ih) * S.zoom;
    const dw = iw * sc, dh = ih * sc;
    const mx = (dw - w) / 2, my = (dh - h) / 2;
    c.drawImage(img, x - mx + S.ox * mx, y - my + S.oy * my, dw, dh);
  }
  c.restore();
}
function ticks(c, cx, cy, rx, ry, n, len, color, width = 3) {
  c.save(); c.strokeStyle = color; c.lineWidth = width;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    c.beginPath(); c.moveTo(cx + ca * rx, cy + sa * ry); c.lineTo(cx + ca * (rx + len), cy + sa * (ry + len)); c.stroke();
  }
  c.restore();
}
function metal(c, x0, y0, x1, y1, stops) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  return g;
}
function pill(c, str, x, y, { bg, color, font = '800 {s}px Archivo', size = 22, padX = 22, h = 46, track = 3, stroke } = {}) {
  c.save(); c.font = font.replace('{s}', size);
  const w = Math.min(780, c.measureText(str).width + track * str.length + padX * 2);
  rr(c, x - w / 2, y - h / 2, w, h, h / 2);
  if (bg) { c.fillStyle = bg; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 2.5; c.stroke(); }
  c.restore();
  txt(c, str, x, y + 1, { font, size, color, track, base: 'middle', maxW: w - padX });
  return w;
}
function stars(c, x, y, size, color) {
  c.save(); c.fillStyle = color;
  for (let k = 0; k < 5; k++) {
    const cx = x + k * size * 1.25; c.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? size * 0.22 : size * 0.5, a = -Math.PI / 2 + (i * Math.PI) / 5; c.lineTo(cx + Math.cos(a) * r, y + Math.sin(a) * r); }
    c.fill();
  }
  c.restore();
}
function brand(c, x, y, color, size = 22) {
  c.save(); c.fillStyle = '#f1e7d8'; ell(c, x + 20, y, 20, 20); c.fill();
  c.strokeStyle = '#161412'; c.lineWidth = 2.5; c.stroke();
  c.fillStyle = '#161412'; c.fillRect(x + 15, y - 11, 10, 22);
  c.strokeStyle = '#cf6a3d'; c.lineWidth = 3; c.beginPath(); c.moveTo(x + 4, y + 2); c.lineTo(x + 14, y + 2); c.lineTo(x + 18, y - 7); c.lineTo(x + 22, y + 9); c.lineTo(x + 26, y + 2); c.lineTo(x + 36, y + 2); c.stroke();
  c.restore();
  txt(c, 'BARBER PULSE', x + 54, y + 8, { font: '800 {s}px Archivo', size, color, align: 'left', track: 5 });
}
function script(c, word, x, y, size, color, sub = 'of the Block', shadow = true) {
  c.save(); if (shadow) { c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 12; c.shadowOffsetY = 4; }
  txt(c, word, x, y, { font: '400 {s}px "Kaushan Script"', size, color });
  if (sub) txt(c, sub, x + size * 0.12, y + size * 0.55, { font: '400 {s}px "Kaushan Script"', size: Math.round(size * 0.5), color });
  c.restore();
}

// ---------- templates ----------
const T = {};

T.legacy = {
  name: 'Legacy', variants: ['White Gold', 'Ice', 'Amethyst'],
  pal: {
    'White Gold': { bg: '#f8f4ea', line: 'rgba(150,130,90,.16)', ink: '#1f1b16', acc: '#8a6d34', met: ['#b9b2a2', '#fffdf6', '#cfc6b2', '#fff', '#a59d8a'] },
    Ice: { bg: '#f3f7fb', line: 'rgba(80,110,150,.14)', ink: '#13233c', acc: '#5d7ea9', met: ['#a9bdd6', '#ffffff', '#c7d6e8', '#fff', '#8ea6c4'] },
    Amethyst: { bg: '#f8f2fa', line: 'rgba(120,80,150,.15)', ink: '#38184d', acc: '#8a5bb0', met: ['#c8afdb', '#ffffff', '#dccaea', '#fff', '#a987c4'] },
  },
  draw(c, v) {
    const p = this.pal[v];
    c.fillStyle = metal(c, 0, 0, W, H, p.met); rr(c, 0, 0, W, H, 56); c.fill();
    c.fillStyle = p.bg; rr(c, 24, 24, W - 48, H - 48, 40); c.fill();
    c.save(); rr(c, 24, 24, W - 48, H - 48, 40); c.clip(); c.strokeStyle = p.line; c.lineWidth = 1.2;
    for (let r = 20; r < 1100; r += 9) { ell(c, W / 2, H * 0.47, r, r * 1.05); c.stroke(); }
    c.restore();
    c.strokeStyle = p.ink; c.lineWidth = 3; rr(c, 54, 54, W - 108, H - 108, 22); c.stroke();
    c.strokeStyle = p.acc; c.lineWidth = 1.5; rr(c, 66, 66, W - 132, H - 132, 18); c.stroke();
    const medal = (x, y, label) => {
      ticks(c, x, y, 40, 40, 60, 14, p.ink, 2); c.fillStyle = '#fff'; ell(c, x, y, 38, 38); c.fill();
      c.strokeStyle = p.acc; c.lineWidth = 2; c.stroke();
      txt(c, label, x, y + 1, { font: '700 {s}px "DM Serif Display"', size: label === '★' ? 34 : 30, color: p.ink, base: 'middle', maxW: 64 });
    };
    medal(150, 160, `#${num()}`); medal(W - 150, 160, `#${num()}`); medal(150, H - 160, '★'); medal(W - 150, H - 160, '★');
    txt(c, 'BARBER PULSE · LEGACY SERIES', W / 2, 132, { font: '800 {s}px Archivo', size: 19, color: p.acc, track: 4 });
    c.save(); c.fillStyle = metal(c, 0, 150, 0, 230, [p.ink, p.acc, p.ink]);
    c.font = '400 96px "DM Serif Display"'; c.textAlign = 'center'; c.fillText('LEGACY', W / 2, 228); c.restore();
    txt(c, `${up(v)} EDITION`, W / 2, 268, { font: '800 {s}px Archivo', size: 20, color: p.acc, track: 7 });
    txt(c, `BP ${num().padStart(3, '0')}      SERIES ${new Date().getFullYear()}`, W / 2, 312, { font: '700 {s}px "Courier New"', size: 24, color: p.acc, track: 3 });
    const cx = W / 2, cy = 640;
    ticks(c, cx, cy, 236, 286, 120, 22, p.ink, 4);
    ell(c, cx, cy, 226, 276); c.fillStyle = metal(c, 0, cy - 280, 0, cy + 280, p.met); c.fill();
    ell(c, cx, cy, 214, 264); photo(c, cx - 214, cy - 264, 428, 528, true, '#555');
    c.strokeStyle = p.acc; c.lineWidth = 3; ell(c, cx, cy, 214, 264); c.stroke();
    txt(c, handle(), W / 2, 1035, { font: '400 {s}px "DM Serif Display"', size: 86, color: p.ink, maxW: 700 });
    c.save(); c.font = '800 22px Archivo'; const sw = c.measureText(up(S.f.specialty)).width + 70; c.restore();
    const px = W / 2 - 80;
    c.fillStyle = metal(c, px - sw / 2, 0, px + sw / 2, 0, p.met); rr(c, px - sw / 2, 1068, sw, 48, 24); c.fill();
    txt(c, up(S.f.specialty || 'Master Barber'), px, 1100, { font: '800 {s}px Archivo', size: 22, color: p.ink, track: 4, maxW: 480 });
    stars(c, px + sw / 2 + 30, 1092, 34, '#c49a3a');
    const tags = [S.f.shop, S.f.role === 'Braider' ? 'Braider of the Block' : 'Barber of the Block'].filter(Boolean).map(up);
    let tx = W / 2 - (tags.length - 1) * 150;
    tags.forEach((t) => { pill(c, t, tx, 1170, { stroke: p.ink, color: p.ink, size: 17, h: 42, track: 3 }); tx += 300; });
    c.fillStyle = p.ink; c.beginPath(); c.moveTo(150, 1222); c.lineTo(W - 150, 1222); c.lineTo(W - 130, 1252); c.lineTo(W - 150, 1282); c.lineTo(150, 1282); c.lineTo(130, 1252); c.closePath(); c.fill();
    txt(c, up(`${S.f.name} · ${S.f.tagline || 'Book your cut'}`), W / 2, 1261, { font: '800 {s}px Archivo', size: 22, color: '#fff', track: 5, maxW: 560 });
    txt(c, S.f.city, W / 2, 1348, { font: 'italic 400 {s}px "DM Serif Display"', size: 36, color: p.ink, maxW: 560 });
    txt(c, `№ ${num().padStart(3, '0')} · 1 OF 1`, W / 2, 1410, { font: '700 {s}px "Courier New"', size: 26, color: p.acc, track: 4 });
  },
};

T.diamond = {
  name: 'Black Diamond', variants: ['Silver'],
  draw(c) {
    c.fillStyle = metal(c, 0, 0, W, H, ['#8b8b8b', '#f4f4f4', '#9a9a9a', '#e8e8e8', '#7a7a7a']); rr(c, 0, 0, W, H, 56); c.fill();
    c.fillStyle = '#111'; rr(c, 22, 22, W - 44, H - 44, 40); c.fill();
    c.save(); rr(c, 22, 22, W - 44, H - 44, 40); c.clip();
    const s = 64;
    for (let y = -s; y < H + s; y += s) for (let x = -s; x < W + s; x += s) {
      const g = c.createLinearGradient(x, y, x + s, y + s); g.addColorStop(0, '#2a2a2a'); g.addColorStop(1, '#0c0c0c');
      c.fillStyle = g; c.beginPath(); c.moveTo(x + s / 2, y); c.lineTo(x + s, y + s / 2); c.lineTo(x + s / 2, y + s); c.lineTo(x, y + s / 2); c.fill();
    }
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; rr(c, 56, 56, W - 112, H - 112, 24); c.stroke();
    brand(c, 90, 130, '#eee');
    txt(c, `#${num()}`, W - 100, 146, { font: '400 {s}px Anton', size: 58, color: '#fff', align: 'right' });
    c.save(); c.fillStyle = metal(c, 380, 200, 520, 280, ['#9a9a9a', '#ffffff', '#b5b5b5']); c.beginPath();
    c.moveTo(390, 220); c.lineTo(510, 220); c.lineTo(540, 250); c.lineTo(450, 320); c.lineTo(360, 250); c.closePath(); c.fill(); c.restore();
    const cx = W / 2, cy = 640;
    ell(c, cx, cy, 262, 312); c.fillStyle = metal(c, 0, cy - 320, 0, cy + 320, ['#777', '#fff', '#999', '#eee', '#666']); c.fill();
    ell(c, cx, cy, 248, 298); photo(c, cx - 248, cy - 298, 496, 596, true, '#333');
    script(c, S.f.role || 'Barber', W / 2, 1075, 108, '#fff', S.f.role === 'Stylist' ? '' : 'of the Block');
    c.strokeStyle = '#ccc'; c.lineWidth = 2; c.beginPath(); c.moveTo(250, 1175); c.lineTo(650, 1175); c.stroke();
    txt(c, `BLACK DIAMOND EDITION · ${up(S.f.specialty || 'Master Barber')}`, W / 2, 1225, { font: '800 {s}px Archivo', size: 21, color: '#d9d9d9', track: 5, maxW: 760 });
    txt(c, handle(), W / 2, 1312, { font: '400 {s}px "DM Serif Display"', size: 76, color: '#fff', maxW: 740 });
    txt(c, up(S.f.shop), W / 2, 1380, { font: '800 {s}px Archivo', size: 24, color: '#fff', track: 6, maxW: 700 });
    txt(c, up(S.f.city), W / 2, 1422, { font: '800 {s}px Archivo', size: 20, color: '#9a9a9a', track: 6, maxW: 700 });
  },
};

T.finish = {
  name: 'Finish Line', variants: ['Orange', 'Pink'],
  pal: { Orange: '#ec5b1f', Pink: '#e0569a' },
  draw(c, v) {
    const a = this.pal[v];
    c.fillStyle = a; rr(c, 0, 0, W, H, 56); c.fill();
    c.fillStyle = '#0c0c0c'; rr(c, 20, 20, W - 40, H - 40, 42); c.fill();
    c.strokeStyle = '#f4ece3'; c.lineWidth = 3; rr(c, 34, 34, W - 68, H - 68, 34); c.stroke();
    c.save(); rr(c, 34, 34, W - 68, H - 68, 34); c.clip();
    const checker = (y0, slant) => {
      const q = 26;
      for (let r = 0; r < 3; r++) for (let i = 0; i < 40; i++) {
        c.fillStyle = (i + r) % 2 ? '#f4ece3' : '#0c0c0c';
        c.fillRect(i * q, y0 + r * q + (slant ? (i * q) * 0.05 : -(i * q) * 0.05), q, q);
      }
    };
    checker(40, false); checker(H - 150, true);
    c.fillStyle = a; c.beginPath(); c.moveTo(430, 34); c.lineTo(480, 34); c.lineTo(440, 330); c.lineTo(390, 330); c.fill();
    c.beginPath(); c.moveTo(500, 34); c.lineTo(520, 34); c.lineTo(480, 330); c.lineTo(460, 330); c.fill();
    c.restore();
    brand(c, 70, 260, '#f4ece3');
    c.fillStyle = '#fff'; ell(c, W - 130, 262, 58, 58); c.fill(); c.strokeStyle = a; c.lineWidth = 10; c.stroke();
    txt(c, num(), W - 130, 266, { font: '400 {s}px Anton', size: 64, color: '#111', base: 'middle', maxW: 90 });
    rr(c, 130, 340, W - 260, 560, 30); c.fillStyle = metal(c, 0, 340, 0, 900, ['#ddd', '#fff', '#aaa']); c.fill();
    rr(c, 144, 354, W - 288, 532, 22); photo(c, 144, 354, W - 288, 532, false);
    txt(c, `FINISH LINE EDITION · ${up(S.f.role || 'Barber')}`, W / 2, 965, { font: '800 {s}px Archivo', size: 24, color: a, track: 8, maxW: 760 });
    const nm = up(S.f.name || 'Your Name').split(' ');
    const l1 = nm.slice(0, Math.ceil(nm.length / 2)).join(' '), l2 = nm.slice(Math.ceil(nm.length / 2)).join(' ');
    c.save(); c.translate(W / 2, 0); c.transform(1, 0, -0.08, 1, 0, 0);
    txt(c, l1, 0, 1075, { font: '400 {s}px Anton', size: 112, color: '#fff', maxW: 740 });
    if (l2) txt(c, l2, 0, 1185, { font: '400 {s}px Anton', size: 112, color: '#fff', maxW: 740 });
    c.restore();
    const ty = l2 ? 1245 : 1140;
    c.save(); c.translate(W / 2, ty); c.transform(1, 0, -0.12, 1, 0, 0);
    c.font = '800 24px Archivo'; const tw = Math.min(700, c.measureText(up(S.f.specialty)).width + 140);
    c.fillStyle = '#f4ece3'; c.fillRect(-tw / 2, -28, tw, 56); c.restore();
    txt(c, up(S.f.specialty || 'Master Barber'), W / 2, ty + 9, { font: 'italic 800 {s}px Archivo', size: 24, color: '#111', track: 6, maxW: 640 });
    txt(c, handle(), W / 2, ty + 85, { font: '700 {s}px Archivo', size: 38, color: '#fff', maxW: 700 });
    txt(c, up(S.f.city), 80, H - 175, { font: '800 {s}px Archivo', size: 21, color: '#f4ece3', align: 'left', track: 6, maxW: 400 });
    txt(c, up(S.f.shop), W - 80, H - 175, { font: '800 {s}px Archivo', size: 21, color: a, align: 'right', track: 6, maxW: 380 });
  },
};

T.shattered = {
  name: 'Shattered', variants: ['Orange & Blue', 'Pink & Purple'],
  pal: { 'Orange & Blue': ['#e0561d', '#2d6e93', '#9a9a9a', '#f1e7d8'], 'Pink & Purple': ['#e0569a', '#8a5cc9', '#9a9a9a', '#f6e8f1'] },
  draw(c, v) {
    const p = this.pal[v], r = rng(7);
    c.fillStyle = p[3]; rr(c, 0, 0, W, H, 56); c.fill();
    c.fillStyle = '#0b0b0b'; rr(c, 18, 18, W - 36, H - 36, 42); c.fill();
    c.save(); rr(c, 18, 18, W - 36, H - 36, 42); c.clip();
    for (let i = 0; i < 70; i++) {
      const x = r() * W, y = r() * H, s = 60 + r() * 170, a0 = r() * Math.PI * 2;
      c.globalAlpha = 0.35 + r() * 0.5; c.fillStyle = p[Math.floor(r() * 3)];
      c.beginPath(); for (let k = 0; k < 3; k++) { const a = a0 + (k * 2 * Math.PI) / 3; c.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); } c.fill();
    }
    c.globalAlpha = 1; c.restore();
    c.strokeStyle = p[0]; c.lineWidth = 3; rr(c, 44, 44, W - 88, H - 88, 28); c.stroke();
    brand(c, 80, 120, '#fff');
    c.fillStyle = p[0]; c.fillRect(W - 190, 80, 110, 86); txt(c, `#${num()}`, W - 135, 142, { font: '400 {s}px Anton', size: 56, color: '#111', maxW: 96 });
    c.save(); c.translate(W / 2, 600); c.rotate(-0.045);
    c.fillStyle = p[0]; c.fillRect(-300 + 22, -340 + 22, 600, 680);
    c.fillStyle = '#fff'; c.fillRect(-300, -340, 600, 680);
    c.beginPath(); c.rect(-282, -322, 564, 644); photo(c, -282, -322, 564, 644, false);
    c.restore();
    txt(c, `SHATTERED EDITION · ${up(S.f.role || 'Barber')}`, W / 2, 1035, { font: '800 {s}px Archivo', size: 24, color: p[0], track: 8, maxW: 760 });
    c.save(); c.shadowColor = '#000'; c.shadowOffsetX = 5; c.shadowOffsetY = 5;
    const nm = up(S.f.name || 'Your Name').split(' '), half = Math.ceil(nm.length / 2);
    txt(c, nm.slice(0, half).join(' '), W / 2, 1135, { font: '400 {s}px "DM Serif Display"', size: 98, color: '#fff', maxW: 760 });
    if (nm.length > 1) txt(c, nm.slice(half).join(' '), W / 2, 1232, { font: '400 {s}px "DM Serif Display"', size: 98, color: '#fff', maxW: 760 });
    c.restore();
    const ty = nm.length > 1 ? 1295 : 1200;
    pill(c, up(S.f.specialty || 'All Hair Types'), W / 2, ty, { bg: p[3], color: '#111', size: 22, h: 50, track: 6 });
    txt(c, handle(), W / 2, ty + 72, { font: '700 {s}px Archivo', size: 36, color: '#fff', maxW: 700 });
    txt(c, up(S.f.city), 80, H - 80, { font: '800 {s}px Archivo', size: 20, color: '#fff', align: 'left', track: 6, maxW: 400 });
    txt(c, up(S.f.shop), W - 80, H - 80, { font: '800 {s}px Archivo', size: 20, color: p[1] === '#2d6e93' ? '#7fb6d8' : '#c9a6f0', align: 'right', track: 6, maxW: 380 });
  },
};

T.royalty = {
  name: 'Royalty', variants: ['Purple', 'Crimson', 'Silver'],
  pal: { Purple: ['#3a1663', '#1c0a33', '#d4af37'], Crimson: ['#6b1018', '#2b0508', '#d4af37'], Silver: ['#3a3d44', '#15161a', '#d9d9de'] },
  draw(c, v) {
    const [a, b, gold] = this.pal[v];
    c.fillStyle = metal(c, 0, 0, W, H, [gold, '#fff6d6', gold, '#a9843a']); if (v === 'Silver') c.fillStyle = metal(c, 0, 0, W, H, ['#9aa0a8', '#fff', '#c5c9cf', '#7d838b']);
    rr(c, 0, 0, W, H, 56); c.fill();
    const g = c.createRadialGradient(W / 2, H * 0.4, 60, W / 2, H * 0.5, 900); g.addColorStop(0, a); g.addColorStop(1, b);
    c.fillStyle = g; rr(c, 20, 20, W - 40, H - 40, 42); c.fill();
    c.save(); rr(c, 20, 20, W - 40, H - 40, 42); c.clip(); c.strokeStyle = 'rgba(255,255,255,.06)'; c.lineWidth = 2;
    for (let i = -H; i < W + H; i += 46) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + H, H); c.stroke(); c.beginPath(); c.moveTo(i + H, 0); c.lineTo(i, H); c.stroke(); }
    c.restore();
    c.strokeStyle = gold; c.lineWidth = 3; rr(c, 50, 50, W - 100, H - 100, 26); c.stroke();
    brand(c, 82, 110, '#fff', 20);
    txt(c, `${num()}/1`, W - 90, 120, { font: '800 {s}px Archivo', size: 26, color: '#fff', align: 'right' });
    const cx = W / 2, cy = 640;
    c.fillStyle = gold; c.beginPath(); c.moveTo(cx - 90, 300); c.lineTo(cx - 90, 240); c.lineTo(cx - 45, 275); c.lineTo(cx, 220); c.lineTo(cx + 45, 275); c.lineTo(cx + 90, 240); c.lineTo(cx + 90, 300); c.closePath(); c.fill();
    ell(c, cx, cy, 252, 312); c.fillStyle = metal(c, 0, cy - 320, 0, cy + 320, [gold, '#fff6d6', gold, '#8c6a2a']); c.fill();
    ell(c, cx, cy, 236, 296); photo(c, cx - 236, cy - 296, 472, 592, false);
    script(c, S.f.role || 'Barber', W / 2, 1065, 104, gold, S.f.role === 'Stylist' ? '' : 'of the Block', false);
    txt(c, `ROYALTY EDITION · ${up(S.f.specialty || 'Winner')}`, W / 2, 1180, { font: '800 {s}px Archivo', size: 20, color: '#fff', track: 6, maxW: 720 });
    txt(c, handle(), W / 2, 1270, { font: '400 {s}px "DM Serif Display"', size: 76, color: gold, maxW: 720 });
    txt(c, up(S.f.shop || 'Your Shop'), W / 2, 1330, { font: '800 {s}px Archivo', size: 22, color: '#fff', track: 7, maxW: 700 });
    txt(c, `“${S.f.tagline || 'Line ups straighter than a ruler.'}”`, W / 2, 1395, { font: 'italic 400 {s}px "DM Serif Display"', size: 30, color: 'rgba(255,255,255,.8)', maxW: 700 });
    txt(c, up(S.f.city), W / 2, 1460, { font: '800 {s}px Archivo', size: 18, color: gold, track: 6, maxW: 700 });
  },
};

T.grit = {
  name: 'Grit', variants: ['Red Alert', 'Camo', 'Rust', 'Blue Steel', 'Toxic'],
  pal: { 'Red Alert': ['#3a0f12', '#e0352b'], Camo: ['#2c3324', '#8fb04a'], Rust: ['#3a2216', '#d2692b'], 'Blue Steel': ['#152238', '#3b8fe0'], Toxic: ['#14180e', '#a6f03a'] },
  draw(c, v) {
    const [bg, a] = this.pal[v], r = rng(11);
    c.fillStyle = '#111'; rr(c, 0, 0, W, H, 40); c.fill();
    c.fillStyle = bg; rr(c, 14, 14, W - 28, H - 28, 30); c.fill();
    c.save(); rr(c, 14, 14, W - 28, H - 28, 30); c.clip();
    for (let i = 0; i < 5000; i++) { c.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() * 0.06})`; c.fillRect(r() * W, r() * H, 2 + r() * 3, 2 + r() * 3); }
    const hazard = (y) => { for (let x = -60; x < W + 60; x += 44) { c.fillStyle = a; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 22, y); c.lineTo(x + 2, y + 30); c.lineTo(x - 20, y + 30); c.fill(); } };
    hazard(36); hazard(H - 66);
    c.restore();
    brand(c, 70, 110, '#eee', 20);
    txt(c, `${num()}/1`, W - 80, 120, { font: '800 {s}px Archivo', size: 26, color: '#eee', align: 'right' });
    c.save(); c.translate(W / 2, 560); c.rotate(-0.03);
    c.fillStyle = '#f4f1ea'; c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 30; c.fillRect(-330, -360, 660, 720); c.shadowBlur = 0;
    c.beginPath(); c.rect(-306, -336, 612, 612); photo(c, -306, -336, 612, 612, false);
    c.fillStyle = 'rgba(230,225,210,.75)'; c.save(); c.translate(-300, -350); c.rotate(-0.6); c.fillRect(-70, -22, 160, 46); c.restore();
    c.save(); c.translate(300, -350); c.rotate(0.6); c.fillRect(-90, -22, 160, 46); c.restore();
    c.restore();
    txt(c, `GRIT · ${up(v)}`, 80, 1000, { font: '800 {s}px Archivo', size: 22, color: a, align: 'left', track: 6 });
    const parts = up(handle()).replace('@', '@ ').trim().split(' ');
    const l1 = parts.length > 2 ? parts.slice(0, 2).join('') : parts.join(''), l2 = parts.length > 2 ? parts.slice(2).join(' ') : '';
    const slant = (str, y) => { c.save(); c.translate(80, y); c.transform(1, 0, -0.08, 1, 0, 0);
      txt(c, str, 0, 0, { font: '400 {s}px Anton', size: 104, color: '#fff', align: 'left', maxW: 500 }); c.restore(); };
    slant(l1, 1110); if (l2) slant(l2, 1215);
    script(c, S.f.role || 'Barber', W - 165, 1100, 60, '#eee', 'of the Block', false);
    txt(c, up(S.f.shop), W - 165, 1190, { font: '800 {s}px Archivo', size: 19, color: a, track: 4, maxW: 230 });
    const sy = l2 ? 1300 : 1210;
    c.save(); c.font = '800 24px Archivo'; const sw = Math.min(740, c.measureText(up(S.f.specialty)).width + 90); c.restore();
    c.fillStyle = a; c.fillRect(80, sy - 34, sw, 52);
    txt(c, up(S.f.specialty || 'Blurry Fade Specialist'), 80 + sw / 2, sy + 1, { font: '800 {s}px Archivo', size: 24, color: '#111', track: 5, maxW: sw - 30 });
    txt(c, up(S.f.city), 80, sy + 80, { font: '800 {s}px Archivo', size: 20, color: '#ccc', align: 'left', track: 6, maxW: 700 });
  },
};

// ---------- render ----------
// Designs are laid out on a 900 x 1575 grid and drawn at a multiple of it:
// the on-screen preview at 2x, downloads and print files at 3x (2700 x 4725 px, ~770 DPI at 2" x 3.5").
const PREVIEW_SCALE = 2, PRINT_SCALE = 3;
const cv = document.getElementById('card');
const ctx = cv.getContext('2d');
cv.width = W * PREVIEW_SCALE; cv.height = H * PREVIEW_SCALE;
function hq(c) { c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; return c; }
function drawAt(canvas, scale, template = S.template, variant = S.variant) {
  const c = hq(canvas.getContext('2d'));
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  T[template].draw(c, variant);
  c.setTransform(1, 0, 0, 1, 0, 0);
}
// full-resolution file for download / printing
function printCanvas() {
  const c = document.createElement('canvas'); c.width = W * PRINT_SCALE; c.height = H * PRINT_SCALE;
  drawAt(c, PRINT_SCALE); return c;
}
function render() {
  drawAt(cv, PREVIEW_SCALE);
}

// mini previews in the template picker
function renderThumbs() {
  document.querySelectorAll('.tpl canvas').forEach((t) => {
    const k = t.dataset.t, x = t.getContext('2d');
    const tw = Math.round(120 * Math.max(2, window.devicePixelRatio || 1));
    t.width = tw; t.height = Math.round(tw * H / W);
    drawAt(t, tw / W, k, k === S.template ? S.variant : T[k].variants[0]);
  });
}

// ---------- UI ----------
function buildPicker() {
  document.getElementById('tpls').innerHTML = Object.entries(T).map(([k, t]) =>
    `<button type="button" class="tpl ${k === S.template ? 'on' : ''}" data-t="${k}" aria-pressed="${k === S.template}"><canvas data-t="${k}" aria-hidden="true"></canvas><span>${t.name}</span></button>`).join('');
  document.getElementById('tpls').onclick = (e) => {
    const b = e.target.closest('.tpl'); if (!b) return;
    S.template = b.dataset.t; S.variant = T[S.template].variants[0];
    document.querySelectorAll('.tpl').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    buildVariants(); render(); renderThumbs();
  };
}
function buildVariants() {
  const vs = T[S.template].variants, el = document.getElementById('variants');
  el.parentElement.hidden = vs.length < 2;
  el.innerHTML = vs.map((v) => `<button type="button" class="chip ${v === S.variant ? 'on' : ''}" aria-pressed="${v === S.variant}">${v}</button>`).join('');
  el.onclick = (e) => { const b = e.target.closest('.chip'); if (!b) return; S.variant = b.textContent; buildVariants(); render(); renderThumbs(); };
}

document.getElementById('fields').addEventListener('input', (e) => {
  const k = e.target.name; if (!k || !(k in S.f)) return;
  S.f[k] = e.target.value; render();
  clearTimeout(window._tt); window._tt = setTimeout(renderThumbs, 250);
});

function toGray(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const g = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11; p[i] = p[i + 1] = p[i + 2] = Math.min(255, (g - 128) * 1.1 + 128); }
  x.putImageData(d, 0, 0); return c;
}
document.getElementById('photo').addEventListener('change', (e) => {
  const file = e.target.files[0]; if (!file) return;
  const img = new Image();
  img.onload = () => {
    // downscale big phone photos so everything stays fast
    const max = 3000, s = Math.min(1, max / Math.max(img.width, img.height)); // keep full detail for print
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    hq(c.getContext('2d')).drawImage(img, 0, 0, c.width, c.height);
    S.photo = c; S.gray = toGray(c); S.zoom = 1; S.ox = 0; S.oy = 0;
    document.getElementById('zoom').value = 1; document.getElementById('photo-tools').hidden = false;
    render(); renderThumbs(); URL.revokeObjectURL(img.src);
  };
  img.onerror = () => toast("That photo couldn't be opened. Try a JPG or PNG.", true);
  img.src = URL.createObjectURL(file);
});
document.getElementById('zoom').addEventListener('input', (e) => { S.zoom = Number(e.target.value); render(); });
document.getElementById('reset-photo').addEventListener('click', () => { S.zoom = 1; S.ox = 0; S.oy = 0; document.getElementById('zoom').value = 1; render(); });

// drag on the card to move the photo
let drag = null;
cv.addEventListener('pointerdown', (e) => { if (!S.photo) return; drag = { x: e.clientX, y: e.clientY, ox: S.ox, oy: S.oy }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const k = 4 / cv.getBoundingClientRect().width;
  S.ox = Math.max(-1.6, Math.min(1.6, drag.ox + (e.clientX - drag.x) * k));
  S.oy = Math.max(-1.6, Math.min(1.6, drag.oy + (e.clientY - drag.y) * k));
  render();
});
['pointerup', 'pointercancel'].forEach((t) => cv.addEventListener(t, () => { drag = null; }));

const slug = (s) => String(s || 'card').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card';
document.getElementById('download').addEventListener('click', () => {
  printCanvas().toBlob((b) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(b);
    a.download = `barber-pulse-${slug(handle())}-${slug(T[S.template].name)}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
});

// ---------- order ----------
const dlg = document.getElementById('order');
let orderPromo;
document.getElementById('order-btn').addEventListener('click', () => {
  document.getElementById('sf').hidden = false; document.getElementById('done').hidden = true;
  document.getElementById('s-err').textContent = '';
  document.getElementById('s-img').src = cv.toDataURL('image/jpeg', 0.85);
  document.getElementById('s-name').textContent = `${T[S.template].name}${T[S.template].variants.length > 1 ? ` · ${S.variant}` : ''}`;
  if (!document.getElementById('s-n').value && S.f.name !== 'Your Name') document.getElementById('s-n').value = S.f.name;
  orderPromo = promoWidget(document.getElementById('s-promo'), 'cards');
  dlg.showModal();
});
document.getElementById('s-close').onclick = () => dlg.close();
document.getElementById('done-close').onclick = () => dlg.close();
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
const blob = (canvas, q) => new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
document.getElementById('sf').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('s-err'), btn = document.getElementById('s-go'); err.textContent = '';
  busy(btn, true, 'Sending…');
  try {
    const r = await api('/api/cards/orders', { method: 'POST', body: {
      design_id: `studio:${S.template}/${S.variant}`, studio: S.f, has_photo: Boolean(S.photo),
      name: document.getElementById('s-n').value, email: document.getElementById('s-e').value, phone: document.getElementById('s-p').value,
      business_name: S.f.shop, quantity: Number(document.getElementById('s-q').value), details: document.getElementById('s-d').value,
      promo_code: orderPromo?.code || '' } });
    if (r.uploads) {
      const put = (url, b) => fetch(url, { method: 'PUT', body: b, headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false' } });
      await Promise.all([put(r.uploads.preview, await blob(printCanvas(), 0.95)), r.uploads.photo && S.photo ? put(r.uploads.photo, await blob(S.photo, 0.95)) : null]);
    }
    promoStore.set('');
    document.getElementById('done-msg').textContent = `We got your ${T[S.template].name} card${r.promo_label ? ` with ${r.promo_label}` : ''}. We'll reach out shortly to confirm everything before we print.`;
    document.getElementById('sf').hidden = true; document.getElementById('done').hidden = false;
  } catch (ex) { err.textContent = ex.message; }
  busy(btn, false);
});

// ---------- go ----------
(async function init() {
  buildPicker(); buildVariants();
  try {
    await Promise.all(['400 40px Anton', '400 40px "DM Serif Display"', 'italic 400 40px "DM Serif Display"', '400 40px "Kaushan Script"', '800 40px Archivo', '700 40px Archivo']
      .map((f) => document.fonts.load(f)));
  } catch {}
  render(); renderThumbs();
  api('/api/me').then(({ user }) => {
    if (!user) return;
    const a = document.getElementById('nav-login'); a.textContent = 'My account'; a.href = user.role === 'admin' ? '/admin' : '/dashboard';
    document.getElementById('s-n').value ||= user.name || ''; document.getElementById('s-e').value ||= user.email || ''; document.getElementById('s-p').value ||= user.phone || '';
  }).catch(() => {});
})();
