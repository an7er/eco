// Rendered Wedding Rings Shop card (pure Node canvas, no extra runtime deps).
// Compact dark-fantasy list: a small cropped ring PNG at the start of each
// line followed by its shop number, name, price and description — no bulky
// framed picture boxes. Used by `.shop rings` / `.rings` (8 rings per page).
const { CardCanvas, encodePNG } = require('./profile-card');
const { drawFittedImage, loadRingImage } = require('./marriage-card');
const { ringAsset } = require('./ring-assets');
const { money } = require('./utils');

const mix = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t)
];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const C = {
  bg: hex('#0b0a10'),
  panel: hex('#15131d'),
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
  const W = 900;
  const headH = 108, rowH = 72, footH = 54;
  const H = headH + Math.max(1, list.length) * rowH + footH;
  const cv = new CardCanvas(W, H, C.bg);

  cv.glow(120, 80, 300, C.gold, 0.08);
  cv.glow(780, H - 80, 280, hex('#9f7aea'), 0.05);
  cv.roundRect(12, 12, W - 24, H - 24, 22, C.panel);
  cv.strokeRoundRect(12, 12, W - 24, H - 24, 22, 2, C.goldDim, 0.9);
  cv.strokeRoundRect(20, 20, W - 40, H - 40, 18, 1, C.border, 0.7);
  drawCorner(cv, 30, 30, 1, 1);
  drawCorner(cv, W - 30, 30, -1, 1);
  drawCorner(cv, 30, H - 30, 1, -1);
  drawCorner(cv, W - 30, H - 30, -1, -1);

  cv.text('MARRIAGE RINGS  ·  SHOP', W / 2, 38, 20, C.goldBright, { align: 'center', weight: 0.2 });
  cv.text(`ALL ${total} WEDDING RINGS  ·  PAGE ${page}/${pages}`, W / 2, 70, 11, C.muted, { align: 'center', weight: 0.16 });
  cv.line(44, 96, W - 44, 96, 1.2, mix(C.goldDim, C.border, 0.6));

  const textX = 124, priceRight = W - 52, maxNameW = 520;
  list.forEach((entry, i) => {
    const y = headH + i * rowH;
    const item = entry.item || {};
    const d = item.data || {};
    const def = ringAsset(d.tier);
    const accent = d.color || (def && def.color) || '#e8bf6a';

    // Small ring PNG at the start of the line (no framed box).
    cv.glow(78, y + 36, 36, hex(accent), 0.12);
    const ringImg = loadRingImage(d.tier);
    if (ringImg) {
      drawFittedImage(cv, ringImg, 52, y + 10, 52, 52);
    } else if ((d.iconType || 'emoji') === 'letter' && d.icon) {
      cv.text(`[${d.icon}]`, 78, y + 28, 14, C.goldBright, { align: 'center', weight: 0.2, maxWidth: 52 });
    }

    cv.text(`#${entry.num}`, textX, y + 10, 11, C.gold, { weight: 0.18 });
    let nameSize = 18;
    const name = String(item.name || '').replace(/^Wedding Ring:\s*/, '');
    while (nameSize > 12 && cv.measure(name, nameSize) > maxNameW) nameSize -= 1;
    cv.text(name, textX, y + 28, nameSize, C.text, { weight: 0.2, maxWidth: maxNameW });

    const desc = String(d.description || (def && def.description) || '').replace(/\s+/g, ' ').trim();
    if (desc) cv.text(desc, textX, y + 55, 9.5, C.muted, { weight: 0.15, maxWidth: maxNameW });

    cv.text(money(item.price), priceRight, y + 28, 18, C.goldBright, { align: 'right', weight: 0.21, maxWidth: 210 });
    if (i < list.length - 1) cv.line(52, y + rowH - 1, W - 52, y + rowH - 1, 1, mix(C.goldDim, C.border, 0.7), 0.6);
  });

  cv.text('BUY WITH .BUY 51 OR RING NAME  ·  PROPOSE WITH .MARRY USER', W / 2, H - 42, 11, C.gold, { align: 'center', weight: 0.16 });
  return encodePNG(cv);
}

module.exports = { renderRingShopCard };
