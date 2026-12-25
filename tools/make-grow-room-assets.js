'use strict';
/**
 * Generates the hand-inked dark-comic grow-room assets with zero dependencies:
 *   assets/basement_empty.png                   (800x500, solid #000000)
 *   assets/plants/<strain>/stage_1..4.png       (transparent 96x112 sprites)
 *
 * The 8 terracotta pots are drawn at the exact PLOT_ANCHORS from src/grow-room.js.
 * You can replace basement_empty.png and the sprites with AI/painted art later —
 * just keep the same 800x500 size, pot centres, and transparent sprite backgrounds.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { PLOT_ANCHORS, ROOM_WIDTH, ROOM_HEIGHT, STRAINS } = require('../src/grow-room');

// PNG encoder that preserves RGBA alpha (grow-card's encodePNG forces opaque).
function encodePNGAlpha(cv, scale = 1) {
  const W = cv.w * scale, H = cv.h * scale;
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    const sy = (y / scale) | 0, row = y * (W * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < W; x++) {
      const sx = (x / scale) | 0, si = (sy * cv.w + sx) * 4, di = row + 1 + x * 4;
      raw[di] = cv.buf[si]; raw[di + 1] = cv.buf[si + 1];
      raw[di + 2] = cv.buf[si + 2]; raw[di + 3] = cv.buf[si + 3];
    }
  }
  const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let c = 0xffffffff;
    for (let i = 0; i < td.length; i++) c = crcTable[(c ^ td[i]) & 0xff] ^ (c >>> 8);
    const crc = Buffer.alloc(4); crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const INK = hex('#08090b');

// Minimal RGBA canvas (encodePNG from grow-card.js copies alpha verbatim).
class RGBA {
  constructor(w, h, bg = [0, 0, 0, 0]) {
    this.w = w; this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
    this.rect(0, 0, w, h, bg);
  }
  px(x, y, c, a = 1) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4;
    const alpha = Math.min(1, a) * (c.length > 3 ? c[3] / 255 : 1);
    this.buf[i] = Math.round(this.buf[i] * (1 - alpha) + c[0] * alpha);
    this.buf[i + 1] = Math.round(this.buf[i + 1] * (1 - alpha) + c[1] * alpha);
    this.buf[i + 2] = Math.round(this.buf[i + 2] * (1 - alpha) + c[2] * alpha);
    this.buf[i + 3] = Math.round(Math.max(this.buf[i + 3], alpha * 255));
  }
  rect(x, y, w, h, c, a = 1) {
    for (let yy = Math.max(0, y | 0); yy < Math.min(this.h, (y + h) | 0); yy++)
      for (let xx = Math.max(0, x | 0); xx < Math.min(this.w, (x + w) | 0); xx++) this.px(xx, yy, c, a);
  }
  poly(pts, c, a = 1) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(this.h - 1, Math.ceil(maxY)); y++) {
      const cy = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
        if ((y1 <= cy && y2 > cy) || (y2 <= cy && y1 > cy)) xs.push(x1 + (cy - y1) / (y2 - y1) * (x2 - x1));
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let x = Math.round(xs[k] - 0.5); x <= Math.round(xs[k + 1] - 0.5); x++) this.px(x, y, c, a);
    }
  }
  line(x1, y1, x2, y2, c, a = 1) {
    x1 |= 0; y1 |= 0; x2 |= 0; y2 |= 0;
    const dx = Math.abs(x2 - x1), dy = -Math.abs(y2 - y1), sx = x1 < x2 ? 1 : -1, sy = y1 < y2 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.px(x1, y1, c, a);
      if (x1 === x2 && y1 === y2) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x1 += sx; }
      if (e2 <= dx) { err += dx; y1 += sy; }
    }
  }
  outline(pts, c = INK) { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; this.line(a[0], a[1], b[0], b[1], c); } }
  disc(cx, cy, r, c, a = 1) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.px(x, y, c, a);
  }
  glow(cx, cy, rx, ry, c, alpha) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (d <= 1) this.px(x, y, c, alpha * (1 - d) * (1 - d));
      }
  }
}

const SLATE = hex('#2a3036'), SLATE_L = hex('#3a424a'), SLATE_D = hex('#171b20');
const COPPER = hex('#9a5732'), COPPER_HI = hex('#c9804a'), COPPER_D = hex('#5d331d');
const AMBER = hex('#f0a040'), AMBER_HI = hex('#ffd27a');
const TERRA = hex('#a75b3c'), TERRA_L = hex('#c9784e'), TERRA_D = hex('#5f3121');
const SOIL = hex('#241a15');

// ---------- Isometric empty basement ----------
function drawBasement() {
  const cv = new RGBA(ROOM_WIDTH, ROOM_HEIGHT, [0, 0, 0, 255]);
  const P = (x, y) => [Math.round(x), Math.round(y)];

  // Back walls (left and right planes of the isometric room), heavy ink outlines.
  const wallL = [P(120, 130), P(400, 40), P(400, 210), P(120, 300)];
  const wallR = [P(400, 40), P(680, 130), P(680, 300), P(400, 210)];
  cv.poly(wallL, SLATE_D); cv.outline(wallL);
  cv.poly(wallR, SLATE); cv.outline(wallR);
  // Cross-hatched stone texture on walls
  for (let i = 0; i < 26; i++) {
    const x = 130 + i * 10;
    cv.line(x, 145 - i * 3, x + 26, 168 - i * 3, hex('#101317'));
    cv.line(x, 160 - i * 3, x + 20, 180 - i * 3, hex('#101317'));
    const rx = 420 + i * 10;
    cv.line(rx, 58 + i * 3, rx + 24, 78 + i * 3, hex('#1e242a'));
  }

  // Warm furnace on the left wall with dramatic chiaroscuro glow
  cv.glow(205, 205, 150, 110, AMBER, 0.28);
  const furnace = [P(155, 178), P(238, 152), P(238, 248), P(155, 274)];
  cv.poly(furnace, hex('#3b241b')); cv.outline(furnace);
  cv.poly([P(170, 198), P(225, 180), P(225, 236), P(170, 254)], AMBER);
  cv.poly([P(178, 205), P(217, 192), P(217, 230), P(178, 243)], AMBER_HI);
  cv.outline([P(170, 198), P(225, 180), P(225, 236), P(170, 254)]);
  // Iron bars over the furnace mouth
  for (let k = 0; k < 3; k++) cv.line(184 + k * 14, 200 - k * 5, 184 + k * 14, 245 - k * 5, INK);

  // Tarnished copper pipes running along both walls
  const pipeSeg = (a, b) => {
    cv.line(a[0], a[1] + 6, b[0], b[1] + 6, INK);
    cv.line(a[0], a[1], b[0], b[1], COPPER_D);
    cv.line(a[0], a[1] - 2, b[0], b[1] - 2, COPPER);
    cv.line(a[0], a[1] - 4, b[0], b[1] - 4, COPPER_HI);
  };
  pipeSeg(P(140, 120), P(390, 42));
  pipeSeg(P(410, 42), P(660, 122));
  pipeSeg(P(150, 150), P(245, 121));
  pipeSeg(P(425, 80), P(425, 175));
  pipeSeg(P(620, 145), P(620, 235));

  // Isometric tiled floor diamond
  const floor = [P(400, 130), P(720, 250), P(400, 430), P(80, 250)];
  cv.poly(floor, SLATE_L); cv.outline(floor);
  // Isometric tile seams strictly inside the floor diamond
  for (let k = 1; k <= 7; k++) {
    cv.line(400 + k * 40, 130 + k * 15, 80 + k * 40, 250 + k * 15, hex('#1b2025'));
    cv.line(400 - k * 40, 130 + k * 15, 720 - k * 40, 250 + k * 15, hex('#1b2025'));
  }
  // Subtle floor cross-hatch + tile seams
  for (let t = 0; t < 8; t++) {
    const x = 130 + t * 40, y = 260 + (t % 2) * 18;
    cv.line(x, y, x + 18, y + 9, hex('#20262c'));
    cv.line(x + 6, y - 4, x + 24, y + 5, hex('#20262c'));
  }

  // 8 terracotta pots drawn back-to-front at the exact PLOT_ANCHORS
  for (const a of PLOT_ANCHORS) {
    const x = a.x, y = a.y;
    // Cast ink shadow on the slate floor
    cv.poly([P(x - 26, y - 4), P(x + 4, y - 14), P(x + 36, y - 2), P(x + 6, y + 10)], hex('#0d1013'));
    // Pot body: dark shaded side + lit front face, heavy ink outline
    const body = [P(x - 22, y - 22), P(x + 22, y - 22), P(x + 16, y - 3), P(x, y + 3), P(x - 16, y - 3)];
    cv.poly(body, TERRA); cv.outline(body);
    cv.poly([P(x, y - 22), P(x + 22, y - 22), P(x + 16, y - 3), P(x, y + 3)], TERRA_D);
    cv.line(x - 19, y - 19, x - 14, y - 6, TERRA_L);
    // Rim + soil
    const rim = [P(x - 23, y - 22), P(x, y - 30), P(x + 23, y - 22), P(x, y - 14)];
    cv.poly(rim, TERRA_L); cv.outline(rim);
    const soil = [P(x - 17, y - 22), P(x, y - 27), P(x + 17, y - 22), P(x, y - 17)];
    cv.poly(soil, SOIL); cv.outline(soil);
  }

  // Deep ink vignette at the outer corners (no blur, cel-shaded stepped shadow)
  cv.poly([P(0, 0), P(120, 130), P(120, 300), P(80, 250), P(0, 250)], [0, 0, 0, 255]);
  cv.poly([P(800, 0), P(680, 130), P(680, 300), P(720, 250), P(800, 250)], [0, 0, 0, 255]);
  return encodePNGAlpha(cv, 1);
}

// ---------- Transparent plant stage sprites (96x112, bottom-centre at (48,112)) ----------
const PALETTES = {
  green_leaf:     { leaf: hex('#3f8f4d'), hi: hex('#70c46b'), core: hex('#d8e88a') },
  emerald_bud:    { leaf: hex('#2f7a5c'), hi: hex('#59c494'), core: hex('#b9f5c8') },
  crimson_root:   { leaf: hex('#9c3b3b'), hi: hex('#d96a53'), core: hex('#f2b07e') },
  golden_blossom: { leaf: hex('#b5842c'), hi: hex('#e8bf55'), core: hex('#fff0a3') }
};

function drawSprite(strainId, stage) {
  const cv = new RGBA(96, 112);
  const pal = PALETTES[strainId] || PALETTES.green_leaf;
  const cx = 48, base = 108;
  const h = 16 + stage * 17; // grows taller with each stage
  const spread = 8 + stage * 5;

  // Stem with heavy ink outline
  cv.line(cx - 2, base, cx - 2, base - h, INK);
  cv.line(cx + 2, base, cx + 2, base - h, INK);
  cv.line(cx, base, cx, base - h, pal.leaf);

  // Leaves (cel-shaded blocks with black outlines)
  for (let k = 0; k < stage + 1; k++) {
    const ly = base - 10 - k * (h / (stage + 2));
    const dir = k % 2 ? 1 : -1;
    const leaf = [
      [cx, ly],
      [cx + dir * spread, ly - 10],
      [cx + dir * (spread + 8), ly - 4],
      [cx + dir * spread, ly + 4]
    ];
    cv.poly(leaf, pal.leaf); cv.outline(leaf);
    cv.line(cx + dir * 3, ly - 2, cx + dir * (spread + 3), ly - 6, pal.hi);
  }

  // Stage 4: full bloom crown
  if (stage === 4) {
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const px = cx + Math.cos(ang) * 14, py = base - h + Math.sin(ang) * 10;
      cv.disc(px, py, 8, pal.hi);
      cv.disc(px, py, 6, pal.core);
      cv.line(px - 8, py, px + 8, py, INK);
    }
    cv.disc(cx, base - h, 9, pal.core);
    cv.disc(cx, base - h, 11, INK, 0.25);
  } else {
    cv.disc(cx, base - h - 2, 3 + stage, pal.core);
  }
  return encodePNGAlpha(cv, 1);
}

function main() {
  const root = path.join(__dirname, '..');
  fs.writeFileSync(path.join(root, 'assets', 'basement_empty.png'), drawBasement());
  for (const [id] of Object.entries(STRAINS)) {
    const dir = path.join(root, 'assets', 'plants', id);
    fs.mkdirSync(dir, { recursive: true });
    for (let stage = 1; stage <= 4; stage++) {
      fs.writeFileSync(path.join(dir, `stage_${stage}.png`), drawSprite(id, stage));
    }
  }
  console.log('Generated basement_empty.png + 16 plant stage sprites');
}
main();
