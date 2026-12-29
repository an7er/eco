// Rendered Wedding Rings Shop card (pure Node canvas, no extra runtime deps).
// Shows the exact cropped PNGs from assets/rings/ next to each ring's shop
// number (51-58), name, price and description, so `.shop rings` / `.rings`
// displays real ring artwork even before custom Discord emoji IDs are pasted.
const { CardCanvas, encodePNG } = require('./profile-card');
const { drawFittedImage, loadRingImage } = require('./marriage-card');
const { ringAsset } = require('./ring-assets');
const { money } = require('./utils');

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
  tile: hex('#1c1925'),
  border: hex('#3a3242'),
  gold: hex('#e8bf6a'),
  goldDim: hex('#9c7838'),
  goldBright: hex('#ffe5a3'),
  text: hex('#f5effa'),
  muted: hex('#9a91a8')
};

function drawCorner(cv, x, y, sx, sy) {
  cv.line(x, y, x + sx * 20, y, 1.6, C.gold, 0.65);
  cv.line(x, y, x, y + sy * 20, 1.6, C.gold, 0.65);
  cv.circle(x + sx * 8, y + sy * 8, 2, C.goldBright, 0.75);
}

function renderRingShopCard(entries, page = 1, pages = 1, total = entries.length) {
  const list = Array.isArray(entries) ? entries : [];
  const rows = Math.max(1, Math.ceil(list.length / 2));
  const W = 900;
  const H = 150 + rows * 146 + 54;
  const cv = new CardCanvas(W, H, C.bg);

  cv.glow(120, 80, 340, C.gold, 0.09);
  cv.glow(780, H - 80, 320, hex('#9f7aea'), 0.06);
  cv.roundRect(12, 12, W - 24, H - 24, 22, C.panel);
  cv.strokeRoundRect(12, 12, W - 24, H - 24, 22, 2, C.goldDim, 0.9);
  cv.strokeRoundRect(20, 20, W - 40, H - 40, 18, 1, C.border, 0.7);
  drawCorner(cv, 30, 30, 1, 1);
  drawCorner(cv, W - 30, 30, -1, 1);
  drawCorner(cv, 30, H - 30, 1, -1);
  drawCorner(cv, W - 30, H - 30, -1, -1);

  cv.text('MARRIAGE RINGS  ·  SHOP', W / 2, 40, 20, C.goldBright, { align: 'center', weight: 0.2 });
  cv.text(`ALL ${total} WEDDING RINGS  ·  PAGE ${page}/${pages}`, W / 2, 72, 11, C.muted, { align: 'center', weight: 0.16 });
  cv.line(44, 100, W - 44, 100, 1.2, mix(C.goldDim, C.border, 0.6));

  const tw = 398, th = 130, gx = 16, gy = 16, x0 = 44, y0 = 118;
  list.forEach((entry, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = x0 + col * (tw + gx), y = y0 + row * (th + gy);
    const item = entry.item || {};
    const d = item.data || {};
    const def = ringAsset(d.tier);
    const accent = d.color || (def && def.color) || '#e8bf6a';
    cv.roundRect(x, y, tw, th, 14, C.tile);
    cv.strokeRoundRect(x, y, tw, th, 14, 1.4, mix(C.goldDim, hex(accent), 0.35));

    // Framed cropped ring PNG (or letter badge for custom rings).
    const fx = x + 12, fy = y + 11, fs = 108;
    cv.glow(fx + fs / 2, fy + fs / 2, 58, hex(accent), 0.12);
    cv.roundRect(fx, fy, fs, fs, 10, C.bg);
    cv.strokeRoundRect(fx, fy, fs, fs, 10, 1.5, C.goldDim);
    const ringImg = loadRingImage(d.tier);
    if (ringImg) {
      drawFittedImage(cv, ringImg, fx + 6, fy + 6, fs - 12, fs - 12);
    } else if ((d.iconType || 'emoji') === 'letter' && d.icon) {
      cv.text(`[${d.icon}]`, fx + fs / 2, fy + fs / 2 - 11, 16, C.goldBright, { align: 'center', weight: 0.2, maxWidth: fs - 12 });
    }

    const tx = fx + fs + 16;
    const maxTextW = tw - (tx - x) - 14;
    cv.text(`#${entry.num}`, tx, y + 14, 12, C.gold, { weight: 0.18 });
    let nameSize = 19;
    const name = String(item.name || '').replace(/^Wedding Ring:\s*/, '');
    while (nameSize > 12 && cv.measure(name, nameSize) > maxTextW) nameSize -= 1;
    cv.text(name, tx, y + 34, nameSize, C.text, { weight: 0.2, maxWidth: maxTextW });
    cv.text(money(item.price), tx, y + 68, 19, C.goldBright, { weight: 0.21, maxWidth: maxTextW });
    const desc = String(d.description || def && def.description || '').replace(/\s+/g, ' ').trim();
    if (desc) cv.text(desc, tx, y + 100, 10, C.muted, { weight: 0.15, maxWidth: maxTextW });
  });

  cv.text('BUY WITH .BUY 51 OR RING NAME  ·  PROPOSE WITH .MARRY USER', W / 2, H - 46, 11, C.gold, { align: 'center', weight: 0.16 });
  return encodePNG(cv);
}

module.exports = { renderRingShopCard };
