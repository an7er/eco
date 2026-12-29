// Dark-fantasy Marriage Profile Card renderer (pure Node, no extra runtime deps).
// Uses the same anti-aliased CardCanvas / PNG codec as `.profile`, and draws the
// exact cropped ring PNGs from `assets/rings/` in a framed showcase + owned row.
const fs = require('fs');
const { CardCanvas, encodePNG, decodePNG, drawAvatarImage } = require('./profile-card');
const { ringImagePath, ringAsset, RING_DEFS } = require('./ring-assets');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t)
];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const C = {
  bg: hex('#0b0a10'),
  panel: hex('#15131d'),
  panel2: hex('#1c1925'),
  border: hex('#3a3242'),
  gold: hex('#e8bf6a'),
  goldDim: hex('#9c7838'),
  goldBright: hex('#ffe5a3'),
  text: hex('#f5effa'),
  muted: hex('#9a91a8'),
  rose: hex('#e879a6'),
  violet: hex('#9f7aea')
};

const ringCache = new Map();
function loadRingImage(tier) {
  const key = String(tier || '').toLowerCase();
  if (!key) return null;
  if (ringCache.has(key)) return ringCache.get(key);
  let img = null;
  try {
    const file = ringImagePath(key);
    if (file && fs.existsSync(file)) img = decodePNG(fs.readFileSync(file));
  } catch (_) { img = null; }
  ringCache.set(key, img);
  return img;
}

// Bilinear, aspect-preserving image paste with alpha (for cropped ring PNGs).
function drawFittedImage(cv, img, x, y, w, h) {
  if (!img || !img.data) return;
  const scale = Math.min(w / img.width, h / img.height);
  const dw = img.width * scale, dh = img.height * scale;
  const ox = x + (w - dw) / 2, oy = y + (h - dh) / 2;
  const x0 = Math.max(0, Math.floor(ox)), x1 = Math.min(cv.w - 1, Math.ceil(ox + dw));
  const y0 = Math.max(0, Math.floor(oy)), y1 = Math.min(cv.h - 1, Math.ceil(oy + dh));
  const { width: aw, height: ah, data: d } = img;
  const sample = (u, v, ch) => {
    if (u < 0 || v < 0 || u > aw - 1 || v > ah - 1) return 0;
    const ux = Math.floor(u), uy = Math.floor(v), fx = u - ux, fy = v - uy;
    const x2 = Math.min(aw - 1, ux + 1), y2 = Math.min(ah - 1, uy + 1);
    const p = (xx, yy) => d[(yy * aw + xx) * 4 + ch];
    return (p(ux, uy) * (1 - fx) + p(x2, uy) * fx) * (1 - fy) + (p(ux, y2) * (1 - fx) + p(x2, y2) * fx) * fy;
  };
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const u = (px + 0.5 - ox) / scale - 0.5;
    const v = (py + 0.5 - oy) / scale - 0.5;
    const a = (sample(u, v, 3) / 255) * clamp(Math.min(px + 0.5 - ox, ox + dw - px - 0.5, py + 0.5 - oy, oy + dh - py - 0.5), 0, 1);
    if (a <= 0) continue;
    cv.blend(px, py, [sample(u, v, 0), sample(u, v, 1), sample(u, v, 2)], a);
  }
}

function drawInitials(cv, name, cx, cy, R) {
  let h = 0;
  for (const ch of String(name || '?')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const hue = h % 360;
  cv.circle(cx, cy, R, (x, y) => mix(
    [Math.round(90 + 50 * Math.sin(hue)), Math.round(70 + 40 * Math.sin(hue + 2)), Math.round(120 + 40 * Math.sin(hue + 4))],
    C.panel2,
    clamp((y - (cy - R)) / (2 * R), 0, 1)
  ));
  const initials = String(name || '?').trim().split(/\s+/).map(s => s[0] || '').join('').slice(0, 2) || '?';
  const size = 44;
  cv.text(initials, cx - cv.measure(initials, size) / 2, cy - size / 2, size, C.text, { weight: 0.2, alpha: 0.95 });
}

function drawCornerFlourish(cv, x, y, sx, sy) {
  cv.line(x, y, x + sx * 26, y, 2, C.gold, 0.65);
  cv.line(x, y, x, y + sy * 26, 2, C.gold, 0.65);
  cv.line(x + sx * 5, y + sy * 5, x + sx * 17, y + sy * 5, 1.2, C.goldDim, 0.8);
  cv.line(x + sx * 5, y + sy * 5, x + sx * 5, y + sy * 17, 1.2, C.goldDim, 0.8);
  cv.circle(x + sx * 10, y + sy * 10, 2.6, C.goldBright, 0.8);
}

function drawStatIcon(cv, kind, cx, cy, color) {
  cv.circle(cx, cy, 15, color, 0.13);
  cv.strokeCircle(cx, cy, 15, 1.2, color, 0.45);
  if (kind === 'spouse') {
    // interlocking rings
    cv.strokeCircle(cx - 4, cy, 6, 2, color);
    cv.strokeCircle(cx + 4, cy, 6, 2, color);
  } else if (kind === 'days') {
    cv.strokeRoundRect(cx - 8, cy - 7, 16, 15, 2, 1.7, color);
    cv.line(cx - 8, cy - 2, cx + 8, cy - 2, 1.5, color);
    cv.line(cx - 4, cy - 10, cx - 4, cy - 4, 1.7, color);
    cv.line(cx + 4, cy - 10, cx + 4, cy - 4, 1.7, color);
    cv.circle(cx, cy + 4, 1.8, color);
  } else if (kind === 'love') {
    cv.circle(cx - 4, cy - 3, 4.5, color, 0.9);
    cv.circle(cx + 4, cy - 3, 4.5, color, 0.9);
    cv.line(cx - 8.5, cy - 1, cx, cy + 9, 2.4, color);
    cv.line(cx + 8.5, cy - 1, cx, cy + 9, 2.4, color);
  } else if (kind === 'vault') {
    cv.strokeRoundRect(cx - 9, cy - 7, 18, 14, 2, 1.8, color);
    cv.strokeCircle(cx, cy, 3.5, 1.6, color);
    cv.line(cx - 3.5, cy, cx - 3.5, cy + 3.5, 1.6, color);
    cv.line(cx + 3.5, cy, cx + 3.5, cy + 3.5, 1.6, color);
  }
}

function drawStatTile(cv, x, y, w, h, label, value, sub, color, iconKind) {
  cv.roundRect(x, y, w, h, 14, C.panel2);
  cv.strokeRoundRect(x, y, w, h, 14, 1.3, mix(C.border, color, 0.35));
  drawStatIcon(cv, iconKind, x + 30, y + 30, color);
  cv.text(label, x + 54, y + 23, 11.5, mix(C.muted, color, 0.4), { weight: 0.17, maxWidth: w - 66 });
  let size = 24;
  const maxW = w - 36;
  while (size > 12 && cv.measure(value || '-', size) > maxW) size -= 1;
  cv.text(value || '-', x + 18, y + 58, size, C.text, { weight: 0.2, maxWidth: maxW });
  if (sub) cv.text(sub, x + 18, y + h - 24, 10.5, C.muted, { weight: 0.15, maxWidth: maxW });
}

// Love Level: grows with marriage days, the tier of the wedding ring, and the
// couple's combined vault. Deterministic and capped at 100.
function loveLevelFor(days, ringTier, mutualVault = 0) {
  const dayPart = Math.floor(Math.max(0, Number(days) || 0) / 30);
  const tierRank = Math.max(0, RING_DEFS.findIndex(r => r.tier === String(ringTier || '').toLowerCase()));
  const vaultPart = Math.floor(Math.log10(Math.max(1, Number(mutualVault) || 0) + 1) / 2);
  return clamp(1 + dayPart + tierRank + vaultPart, 1, 100);
}

function renderMarriageProfileCard(d) {
  const W = 900, H = 720;
  const cv = new CardCanvas(W, H, C.bg);
  const ring = d.equippedRing || null;
  const accent = ring && ring.color ? hex(ring.color) : C.gold;

  // Dark fantasy ambience: rose/violet/gold glows + faint star specks.
  cv.glow(120, 90, 360, C.violet, 0.10);
  cv.glow(760, 120, 340, C.rose, 0.07);
  cv.glow(160, 560, 380, C.gold, 0.06);
  cv.glow(700, 620, 300, accent, 0.07);
  for (let i = 0; i < 42; i++) {
    const sx = ((i * 197 + 43) % (W - 60)) + 30;
    const sy = ((i * 131 + 71) % (H - 60)) + 30;
    cv.circle(sx, sy, i % 7 === 0 ? 1.5 : 0.9, C.goldBright, i % 3 === 0 ? 0.28 : 0.13);
  }

  // Ornate double border.
  cv.roundRect(12, 12, W - 24, H - 24, 22, C.panel);
  cv.strokeRoundRect(12, 12, W - 24, H - 24, 22, 2, C.goldDim, 0.9);
  cv.strokeRoundRect(20, 20, W - 40, H - 40, 18, 1, mix(C.goldDim, C.border, 0.4), 0.7);
  drawCornerFlourish(cv, 30, 30, 1, 1);
  drawCornerFlourish(cv, W - 30, 30, -1, 1);
  drawCornerFlourish(cv, 30, H - 30, 1, -1);
  drawCornerFlourish(cv, W - 30, H - 30, -1, -1);

  // ---------- Header: avatar + name + MARRIED TO + date / days ----------
  const ax = 104, ay = 104, R = 62;
  cv.glow(ax, ay, R + 36, accent, 0.20);
  if (d.avatar) drawAvatarImage(cv, d.avatar, ax, ay, R);
  else drawInitials(cv, d.username || '?', ax, ay, R);
  cv.strokeCircle(ax, ay, R + 1.5, 3, C.panel);
  cv.strokeCircle(ax, ay, R + 5, 4.5, (x, y) => mix(C.goldBright, C.goldDim, clamp((y - (ay - R)) / (2 * R), 0, 1)));
  cv.strokeCircle(ax, ay, R + 10, 1.2, accent, 0.4);

  const nx = 200;
  cv.text('MARRIAGE PROFILE', nx, 36, 11.5, C.gold, { weight: 0.17 });
  let nameSize = 32;
  const name = String(d.username || 'Player');
  while (nameSize > 17 && cv.measure(name, nameSize) > 620) nameSize -= 1;
  cv.text(name, nx, 58, nameSize, C.text, { weight: 0.2, maxWidth: 620 });
  const spouseLabel = `MARRIED TO: ${String(d.spouseName || 'Unknown')}`;
  let spSize = 20;
  while (spSize > 12 && cv.measure(spouseLabel, spSize) > 620) spSize -= 1;
  cv.text(spouseLabel, nx, 108, spSize, C.goldBright, { weight: 0.19, maxWidth: 620 });
  const dateText = d.marriedDate ? `SINCE ${d.marriedDate}` : 'MARRIED';
  cv.text(`${dateText}  ·  ${d.marriageDays || 0} DAYS TOGETHER`, nx, 142, 12, C.muted, { weight: 0.16, maxWidth: 620 });
  if (d.title) cv.text(String(d.title), nx, 164, 11, C.rose, { weight: 0.16, maxWidth: 620 });

  cv.line(44, 198, W - 44, 198, 1.4, mix(C.goldDim, C.border, 0.6));

  // ---------- Left: equipped ring in an ornate framed box ----------
  const bx = 44, by = 216, bw = 258, bh = 292;
  cv.glow(bx + bw / 2, by + 140, 150, accent, 0.13);
  cv.roundRect(bx, by, bw, bh, 16, C.panel2);
  cv.strokeRoundRect(bx, by, bw, bh, 16, 2, C.goldDim);
  cv.strokeRoundRect(bx + 7, by + 7, bw - 14, bh - 14, 12, 1, mix(accent, C.goldDim, 0.5), 0.7);
  cv.text('EQUIPPED RING', bx + bw / 2, by + 18, 11.5, C.gold, { align: 'center', weight: 0.17 });
  const ringImg = ring ? loadRingImage(ring.tier) : null;
  drawFittedImage(cv, ringImg, bx + 26, by + 46, bw - 52, 184);
  cv.line(bx + 30, by + 240, bx + bw - 30, by + 240, 1, mix(C.goldDim, C.border, 0.4));
  const ringName = ring ? ring.name : 'NO RING';
  let rSize = 17;
  while (rSize > 11 && cv.measure(ringName, rSize) > bw - 28) rSize -= 1;
  cv.text(ringName, bx + bw / 2, by + 255, rSize, C.goldBright, { align: 'center', weight: 0.18, maxWidth: bw - 28 });

  // ---------- Right: 2x2 stat tiles ----------
  const sx = 330, sy = 216, tw = 258, th = 136, gap = 14;
  const stats = [
    { label: 'SPOUSE', value: String(d.spouseName || '-'), sub: 'PARTNER IN LIFE', color: C.rose, icon: 'spouse' },
    { label: 'MARRIAGE DAYS', value: `${d.marriageDays || 0}`, sub: String(d.marriedDate || 'TOGETHER'), color: C.gold, icon: 'days' },
    { label: 'LOVE LEVEL', value: `LV ${d.loveLevel || 1}`, sub: 'BOND STRENGTH', color: C.violet, icon: 'love' },
    { label: 'MUTUAL VAULT', value: String(d.mutualVaultLabel || '0$'), sub: 'COMBINED CASH + BANK', color: hex('#6aa8ff'), icon: 'vault' }
  ];
  stats.forEach((st, i) => {
    const x = sx + (i % 2) * (tw + gap);
    const y = sy + Math.floor(i / 2) * (th + gap);
    drawStatTile(cv, x, y, tw, th, st.label, st.value, st.sub, st.color, st.icon);
  });

  // ---------- Bottom: owned rings row (exact assets/rings PNGs) ----------
  cv.line(44, 530, W - 44, 530, 1.2, mix(C.goldDim, C.border, 0.6));
  cv.text('RINGS OWNED', 46, 548, 12, C.gold, { weight: 0.17 });
  const owned = Array.isArray(d.ownedRings) ? d.ownedRings.slice(0, 8) : [];
  if (owned.length) {
    const slot = 98, startX = 46, y = 566;
    owned.forEach((r, i) => {
      const x = startX + i * slot;
      const isEquipped = ring && r.tier === ring.tier;
      cv.roundRect(x, y, 84, 84, 10, C.panel2);
      cv.strokeRoundRect(x, y, 84, 84, 10, isEquipped ? 2 : 1.2, isEquipped ? C.goldBright : C.goldDim, isEquipped ? 1 : 0.7);
      drawFittedImage(cv, loadRingImage(r.tier), x + 6, y + 6, 72, 72);
      const nm = String(r.name || r.tier || '').replace(/\s+(Ring|Band)$/i, '').toUpperCase();
      cv.text(nm, x + 42, y + 90, 9.5, isEquipped ? C.goldBright : C.muted, { align: 'center', weight: 0.15, maxWidth: 92 });
    });
  } else {
    cv.text('NO SPARE RINGS IN INVENTORY', W / 2, 610, 12, C.muted, { align: 'center', weight: 0.16 });
  }

  cv.text('FOREVER BOND  ·  BROTHERHOOD DZ', W / 2, 686, 11, mix(C.goldDim, C.muted, 0.4), { align: 'center', weight: 0.16 });
  return encodePNG(cv);
}

module.exports = {
  renderMarriageProfileCard,
  loveLevelFor,
  loadRingImage,
  decodePNG,
  drawFittedImage
};
