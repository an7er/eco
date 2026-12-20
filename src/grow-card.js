// Grow House cards — original pixel-art PNGs rendered with zero dependencies.
// Logical canvas 400x250, upscaled x2 to 800x500. Everything is drawn in code:
//  • renderHideout(vm)  — the hideout card (`.grow`, `.hideout`, `.design`): isometric
//    room that reflects equipped cosmetics, grow plots and crew.
//  • renderBasement(vm) — the basement card (`.hood`): concrete basement with boiler,
//    stock shelves, plants with growth progress bars, crew, hatch light and live HUD.
const zlib = require('zlib');

// ---------- colours ----------
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const shade = (c, f) => [Math.max(0, Math.min(255, Math.round(c[0] * f))), Math.max(0, Math.min(255, Math.round(c[1] * f))), Math.max(0, Math.min(255, Math.round(c[2] * f)))];
const mix = (a, b, t) => [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t));

// Compact timer label for the cards: "M:SS" under an hour, "HH:MM" after (e.g. "4:05", "1H35").
function fmtCardTime(ms) {
  const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p2 = n => String(n).padStart(2, '0');
  return h ? `${h}H${p2(m)}` : `${m}:${p2(sec)}`;
}

// ---------- 5x7 bitmap font ----------
const GLYPHS = {
  A: '01110,10001,10001,11111,10001,10001,10001', B: '11110,10001,10001,11110,10001,10001,11110',
  C: '01111,10000,10000,10000,10000,10000,01111', D: '11110,10001,10001,10001,10001,10001,11110',
  E: '11111,10000,10000,11110,10000,10000,11111', F: '11111,10000,10000,11110,10000,10000,10000',
  G: '01111,10000,10000,10011,10001,10001,01111', H: '10001,10001,10001,11111,10001,10001,10001',
  I: '11111,00100,00100,00100,00100,00100,11111', J: '00111,00010,00010,00010,00010,10010,01100',
  K: '10001,10010,10100,11000,10100,10010,10001', L: '10000,10000,10000,10000,10000,10000,11111',
  M: '10001,11011,10101,10101,10001,10001,10001', N: '10001,11001,10101,10011,10001,10001,10001',
  O: '01110,10001,10001,10001,10001,10001,01110', P: '11110,10001,10001,11110,10000,10000,10000',
  Q: '01110,10001,10001,10001,10101,10010,01101', R: '11110,10001,10001,11110,10100,10010,10001',
  S: '01111,10000,10000,01110,00001,00001,11110', T: '11111,00100,00100,00100,00100,00100,00100',
  U: '10001,10001,10001,10001,10001,10001,01110', V: '10001,10001,10001,10001,10001,01010,00100',
  W: '10001,10001,10001,10101,10101,10101,01010', X: '10001,10001,01010,00100,01010,10001,10001',
  Y: '10001,10001,01010,00100,00100,00100,00100', Z: '11111,00001,00010,00100,01000,10000,11111',
  0: '01110,10001,10011,10101,11001,10001,01110', 1: '00100,01100,00100,00100,00100,00100,01110',
  2: '01110,10001,00001,00010,00100,01000,11111', 3: '11110,00001,00001,01110,00001,00001,11110',
  4: '00010,00110,01010,10010,11111,00010,00010', 5: '11111,10000,11110,00001,00001,10001,01110',
  6: '01110,10000,10000,11110,10001,10001,01110', 7: '11111,00001,00010,00100,01000,01000,01000',
  8: '01110,10001,10001,01110,10001,10001,01110', 9: '01110,10001,10001,01111,00001,00001,01110',
  $: '00100,01111,10100,01110,00101,11110,00100', ':': '00000,00100,00100,00000,00100,00100,00000',
  '.': '00000,00000,00000,00000,00000,01100,01100', ',': '00000,00000,00000,00000,00110,00100,01000',
  '/': '00001,00010,00010,00100,01000,01000,10000', '+': '00000,00100,00100,11111,00100,00100,00000',
  '-': '00000,00000,00000,11111,00000,00000,00000', '!': '00100,00100,00100,00100,00100,00000,00100',
  '?': '01110,10001,00001,00010,00100,00000,00100', '%': '11001,11010,00010,00100,01000,01011,10011',
  '(': '00010,00100,01000,01000,01000,00100,00010', ')': '01000,00100,00010,00010,00010,00100,01000',
  '_': '00000,00000,00000,00000,00000,00000,11111', ' ': '00000,00000,00000,00000,00000,00000,00000'
};
const GLYPH_CACHE = {};
for (const k of Object.keys(GLYPHS)) GLYPH_CACHE[k] = GLYPHS[k].split(',').map(r => r.split('').map(Number));

// ---------- canvas ----------
class Canvas {
  constructor(w, h, bg) {
    this.w = w; this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
    this.rect(0, 0, w, h, bg);
  }
  px(x, y, c, a = 1) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    if (a >= 1) { this.buf[i] = c[0]; this.buf[i + 1] = c[1]; this.buf[i + 2] = c[2]; this.buf[i + 3] = 255; return; }
    if (a <= 0) return;
    this.buf[i] = Math.round(this.buf[i] * (1 - a) + c[0] * a);
    this.buf[i + 1] = Math.round(this.buf[i + 1] * (1 - a) + c[1] * a);
    this.buf[i + 2] = Math.round(this.buf[i + 2] * (1 - a) + c[2] * a);
    this.buf[i + 3] = 255;
  }
  rect(x, y, w, h, c, a = 1) {
    for (let yy = Math.max(0, y | 0); yy < Math.min(this.h, (y + h) | 0); yy++)
      for (let xx = Math.max(0, x | 0); xx < Math.min(this.w, (x + w) | 0); xx++) this.px(xx, yy, c, a);
  }
  // Scanline polygon fill (pixel-centre sampling keeps edges crisp at 1x).
  poly(pts, c, a = 1) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    minY = Math.max(0, Math.floor(minY)); maxY = Math.min(this.h - 1, Math.ceil(maxY));
    for (let y = minY; y <= maxY; y++) {
      const cy = y + 0.5;
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
        if ((y1 <= cy && y2 > cy) || (y2 <= cy && y1 > cy)) xs.push(x1 + (cy - y1) / (y2 - y1) * (x2 - x1));
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.round(xs[k] - 0.5); x <= Math.round(xs[k + 1] - 0.5); x++) this.px(x, y, c, a);
      }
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
  disc(cx, cy, r, c, a = 1) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++)
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) this.px(x, y, c, a);
  }
  glow(cx, cy, rx, ry, c, alpha) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (d <= 1) this.px(x, y, c, alpha * (1 - d) * (1 - d));
      }
    }
  }
  roundRect(x, y, w, h, c, r = 4, a = 1) {
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
      const dx = xx < r ? r - xx : xx >= w - r ? xx - (w - r - 1) : 0;
      const dy = yy < r ? r - yy : yy >= h - r ? yy - (h - r - 1) : 0;
      if (dx * dx + dy * dy <= r * r + 1) this.px(x + xx, y + yy, c, a);
    }
  }
  measure(str, s = 1) { return String(str).length * 6 * s - s; }
  text(str, x, y, c, s = 1, shadow = null) {
    str = String(str).toUpperCase();
    let cx = x;
    for (const ch of str) {
      const g = GLYPH_CACHE[ch] || GLYPH_CACHE['?'];
      if (shadow) for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) if (g[gy][gx]) this.rect(cx + gx * s + 1, y + gy * s + 1, s, s, shadow, 0.9);
      for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) if (g[gy][gx]) this.rect(cx + gx * s, y + gy * s, s, s, c);
      cx += 6 * s;
    }
    return cx;
  }
  textRight(str, rightX, y, c, s = 1, shadow = null) { return this.text(str, rightX - this.measure(str, s), y, c, s, shadow); }
  textCenter(str, centerX, y, c, s = 1, shadow = null) { return this.text(str, Math.round(centerX - this.measure(str, s) / 2), y, c, s, shadow); }
}

// ---------- PNG encoder ----------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(canvas, scale = 2) {
  const W = canvas.w * scale, H = canvas.h * scale;
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    const sy = (y / scale) | 0, row = y * (W * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < W; x++) {
      const sx = (x / scale) | 0, si = (sy * canvas.w + sx) * 4, di = row + 1 + x * 4;
      raw[di] = canvas.buf[si]; raw[di + 1] = canvas.buf[si + 1]; raw[di + 2] = canvas.buf[si + 2]; raw[di + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------- palettes for equipped cosmetics ----------
const WALLS = {
  default:        { base: hex('#3d4a52'), trim: hex('#2b353c'), line: hex('#334047') },
  walls_brick:    { base: hex('#7c5140'), trim: hex('#5a3a2e'), line: hex('#5d3c30'), brick: true },
  walls_neon:     { base: hex('#241c3a'), trim: hex('#171126'), line: hex('#2e2448'), neon: true },
  walls_velvet:   { base: hex('#57203e'), trim: hex('#3a1529'), line: hex('#4a1b35'), stripes: true },
  walls_obsidian: { base: hex('#1b1c24'), trim: hex('#101117'), line: hex('#24252f') }
};
const FLOORS = {
  default:         { a: hex('#5a4632'), b: hex('#4f3d2b') },
  floor_concrete:  { a: hex('#565c63'), b: hex('#4c5259') },
  floor_tile:      { a: hex('#bfc3bd'), b: hex('#3a3f45') },
  floor_rugs:      { a: hex('#5b3a2a'), b: hex('#4e3124'), rug: true },
  floor_mirror:    { a: hex('#3f5468'), b: hex('#34485a'), shine: true }
};
const LIGHTS = {
  default:      { color: hex('#ffe9a8'), alpha: 0.16 },
  light_bulbs:  { color: hex('#ffc478'), alpha: 0.26 },
  light_uv:     { color: hex('#a45bff'), alpha: 0.30 },
  light_laser:  { color: hex('#ff4f8b'), alpha: 0.22, laser: true },
  light_sunset: { color: hex('#ff8a4a'), alpha: 0.30 }
};
const THEMES = {
  default:       { bg: hex('#0c1218'), panel: hex('#101820'), accent: hex('#2ecc71') },
  theme_cozy:    { bg: hex('#140f0c'), panel: hex('#1d1611'), accent: hex('#f0a35e') },
  theme_neon:    { bg: hex('#100c1e'), panel: hex('#181230'), accent: hex('#ff4fd8') },
  theme_mansion: { bg: hex('#14110a'), panel: hex('#201b10'), accent: hex('#e8c15a') },
  theme_empire:  { bg: hex('#08140f'), panel: hex('#0d2119'), accent: hex('#34e39a') }
};
const RARITY_COLORS = { common: hex('#9aa7b4'), rare: hex('#3d8bfd'), epic: hex('#a05bff'), legendary: hex('#ffc93c') };

// ---------- isometric room ----------
const CX = 200, T = 102, HW = 19, HH = 8, N = 7, WALL_H = 30;
const TOP = [CX, T], RIGHT = [CX + N * HW, T + N * HH], BOTTOM = [CX, T + N * HH * 2], LEFT = [CX - N * HW, T + N * HH];
const tc = (i, j) => [CX + (i - j) * HW, T + (i + j + 1) * HH]; // tile (i,j) centre, 0..N-1
const wp = (u, v) => { // point on the back-right wall: u 0..1 from top corner to right corner, v px up from floor
  const bx = TOP[0] + u * (RIGHT[0] - TOP[0]), by = TOP[1] + u * (RIGHT[1] - TOP[1]);
  return [bx, by - v];
};
const wl = (u, v) => { // point on the back-left wall: u 0..1 from top corner to left corner
  const bx = TOP[0] + u * (LEFT[0] - TOP[0]), by = TOP[1] + u * (LEFT[1] - TOP[1]);
  return [bx, by - v];
};

function drawBox(cv, x, baseY, w, d, h, top, left, right) {
  cv.poly([[x, baseY - h - d], [x + w, baseY - h], [x, baseY - h + d], [x - w, baseY - h]], top);
  cv.poly([[x - w, baseY - h], [x, baseY - h + d], [x, baseY + d], [x - w, baseY]], left);
  cv.poly([[x + w, baseY - h], [x, baseY - h + d], [x, baseY + d], [x + w, baseY]], right);
}

// Small timer pill + progress bar above a growing pot. `top` is the pill's top
// edge, `barY` the bar's top edge (drawn after the plant so it stays readable).
function drawPlotTimer(cv, x, state, top, barY, progress, leftMs) {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  if (state === 'growing') {
    const label = fmtCardTime(leftMs);
    const w = cv.measure(label) + 8;
    cv.roundRect(Math.round(x - w / 2), top, w, 11, hex('#0b1118'), 2, 0.88);
    cv.textCenter(label, x, top + 2, hex('#d7ffe5'), 1);
    const bw = 20, bx = Math.round(x - bw / 2);
    cv.rect(bx - 1, barY - 1, bw + 2, 5, hex('#0b1118'), 0.9);
    const fill = Math.max(1, Math.round(bw * p));
    cv.rect(bx, barY, fill, 3, hex('#3fbf6f'));
    cv.rect(bx, barY, fill, 1, hex('#8ef5b0'), 0.85);
  } else if (state === 'ready') {
    const label = 'OK';
    const w = cv.measure(label) + 8;
    cv.roundRect(Math.round(x - w / 2), top, w, 11, hex('#0b1118'), 2, 0.88);
    cv.textCenter(label, x, top + 2, hex('#8ef5b0'), 1);
    const bw = 20, bx = Math.round(x - bw / 2);
    cv.rect(bx, barY, bw, 3, hex('#59ffa8'));
    cv.rect(bx, barY, bw, 1, hex('#d7ffe5'), 0.85);
  }
}

function drawPlant(cv, x, y, state, seed, progress = 0, leftMs = 0) {
  const potTop = hex('#b06a4a'), potL = hex('#8c4f38'), potR = hex('#703d2b');
  drawBox(cv, x, y, 5, 3, 4, potTop, potL, potR);
  const soil = hex('#2c2018');
  cv.poly([[x, y - 7 - 3 + 0], [x + 4, y - 7], [x, y - 7 + 2], [x - 4, y - 7]], soil, 0.9);
  if (state === 'empty') return;
  const stem = hex('#2f7d4f'), leafA = hex('#3fbf6f'), leafB = hex('#2f9e5a'), leafC = hex('#7be08f');
  const grow = state === 'growing';
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  // growing plants visibly grow with progress (tiny sprout -> nearly ripe)
  const stemH = grow ? Math.max(3, Math.round(4 + p * 10)) : 15 + (seed % 3);
  cv.rect(x - 1, y - 7 - stemH, 2, stemH, stem);
  const leafRows = grow ? (p > 0.55 ? [0, 2] : [0]) : [0, 2, 4, 5];
  for (let k = 0; k < leafRows.length; k++) {
    const ly = y - 8 - stemH + leafRows[k] * (grow ? 2 : 3);
    const dir = (k + seed) % 2 === 0 ? 1 : -1;
    const len = grow ? Math.max(2, Math.round(1 + p * 4)) : 6 - (k % 2);
    cv.poly([[x, ly], [x + dir * len, ly - 2], [x + dir * (len + 2), ly - 4], [x + dir * 1, ly - 2]], k % 2 ? leafA : leafB);
    if (!grow) cv.poly([[x + dir * 1, ly - 2], [x + dir * (len - 1), ly - 4], [x + dir * 2, ly - 4]], leafC);
  }
  if (!grow) {
    // ripe glow + sparkles
    cv.glow(x, y - 8 - stemH, 12, 12, hex('#59ffa8'), 0.22);
    const sp = hex('#c9ffe0');
    cv.rect(x - 7, y - 20 - (seed % 4), 1, 3, sp); cv.rect(x - 8, y - 19 - (seed % 4), 3, 1, sp);
    cv.rect(x + 8, y - 14 + (seed % 3), 1, 2, hex('#ffe27a'));
  }
  drawPlotTimer(cv, x, state, y - 42, y - 29, p, leftMs);
}

function drawCrew(cv, x, y, rarity) {
  const body = RARITY_COLORS[rarity] || RARITY_COLORS.common;
  const skin = hex('#e0b08a'), hair = hex('#2b2f3a'), leg = hex('#20242c');
  cv.rect(x - 1, y - 3, 2, 4, leg);
  cv.rect(x - 4, y - 3, 8, 1, leg);
  cv.rect(x - 3, y - 11, 6, 8, body);
  cv.rect(x - 3, y - 11, 6, 2, shade(body, 1.25));
  cv.rect(x - 4, y - 17, 8, 6, skin);
  cv.rect(x - 4, y - 18, 8, 2, hair);
  cv.rect(x - 5, y - 17, 1, 3, hair); cv.rect(x + 4, y - 17, 1, 3, hair);
  cv.rect(x - 2, y - 14, 1, 1, hex('#1b1f27')); cv.rect(x + 1, y - 14, 1, 1, hex('#1b1f27'));
  cv.rect(x - 3, y - 8, 6, 1, shade(body, 0.7));
}

function drawRoom(cv, vm) {
  const eq = vm.equipped || {};
  const wall = WALLS[eq.walls] || WALLS.default;
  const floor = FLOORS[eq.floors] || FLOORS.default;
  const light = LIGHTS[eq.lighting] || LIGHTS.default;
  const theme = THEMES[eq.theme] || THEMES.default;
  const furn = eq.furniture || '';

  // wall shadows + wall faces
  const up = [0, -WALL_H];
  cv.poly([LEFT, TOP, [TOP[0], TOP[1] + up[1]], [LEFT[0], LEFT[1] + up[1]]], shade(wall.base, 0.82));
  cv.poly([TOP, RIGHT, [RIGHT[0], RIGHT[1] + up[1]], [TOP[0], TOP[1] + up[1]]], wall.base);
  // wall top rim
  cv.poly([wl(0, WALL_H), wp(0, WALL_H), wp(1, WALL_H), wl(1, WALL_H)], shade(wall.base, 1.35));
  cv.line(TOP[0], TOP[1] - WALL_H, LEFT[0], LEFT[1] - WALL_H, shade(wall.base, 1.5));
  cv.line(TOP[0], TOP[1] - WALL_H, RIGHT[0], RIGHT[1] - WALL_H, shade(wall.base, 1.55));
  // wall base trims
  cv.line(TOP[0], TOP[1], LEFT[0], LEFT[1], wall.trim);
  cv.line(TOP[0], TOP[1], RIGHT[0], RIGHT[1], wall.trim);

  // wall texture
  for (let k = 1; k < 5; k++) {
    const v = k * 7;
    cv.line(wl(0, v)[0], wl(0, v)[1], wl(1, v)[0], wl(1, v)[1], wall.line);
    cv.line(wp(0, v)[0], wp(0, v)[1], wp(1, v)[0], wp(1, v)[1], wall.line);
  }
  if (wall.brick) {
    for (let row = 0; row < 4; row++) {
      for (let c = 0; c < 4; c++) {
        const u = (c + (row % 2 ? 0.18 : 0.02)) / 4;
        const v0 = row * 8 + 2, v1 = v0 + 7;
        if (u > 0.02 && u < 0.98) {
          const a = wp(u, v0), b = wp(u, v1); cv.line(Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1]), wall.trim);
          const c2 = wl(u, v0), d2 = wl(u, v1); cv.line(Math.round(c2[0]), Math.round(c2[1]), Math.round(d2[0]), Math.round(d2[1]), wall.trim, 0.8);
        }
      }
    }
  }
  if (wall.stripes) {
    for (let k = 0; k < 9; k++) {
      const u = 0.06 + k * 0.11;
      const a = wp(u, 1), b = wp(u, WALL_H - 1); cv.line(Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1]), shade(wall.base, 0.86));
      const c2 = wl(u, 1), d2 = wl(u, WALL_H - 1); cv.line(Math.round(c2[0]), Math.round(c2[1]), Math.round(d2[0]), Math.round(d2[1]), shade(wall.base, 0.72));
    }
  }
  if (wall.neon) {
    // glowing panel seams
    const seams = [0.16, 0.5, 0.84];
    for (const u of seams) {
      const a = wp(u, 3), b = wp(u, WALL_H - 3); cv.line(Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1]), hex('#ff4fd8'), 0.55);
      cv.line(Math.round(a[0]) + 1, Math.round(a[1]), Math.round(b[0]) + 1, Math.round(b[1]), hex('#ff4fd8'), 0.25);
      const c2 = wl(u, 3), d2 = wl(u, WALL_H - 3); cv.line(Math.round(c2[0]), Math.round(c2[1]), Math.round(d2[0]), Math.round(d2[1]), hex('#35d6ff'), 0.5);
    }
  }

  // floor tiles
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const [x, y] = tc(i, j);
    const col = floor.rug && i >= 1 && i <= 4 && j >= 1 && j <= 4
      ? (i === 2 || j === 2 ? hex('#8a3b3b') : (i + j) % 2 ? hex('#7a2f2f') : hex('#6a2828'))
      : ((i + j) % 2 ? floor.a : floor.b);
    cv.poly([[x, y - HH], [x + HW, y], [x, y + HH], [x - HW, y]], col);
  }
  if (floor.shine) {
    for (let k = 0; k < 5; k++) { const [x, y] = tc((k * 2) % 7, (k * 3 + 1) % 7); cv.line(x - 8, y, x + 6, y, hex('#9fc6e8'), 0.25); }
  }
  // subtle floor grid
  for (let k = 0; k <= N; k++) {
    const a = [CX - (N - k) * HW, T + (N - k) * HH + k * HH - (N - k) * 0]; // unused helper kept simple below
  }
  for (let k = 0; k < N; k++) {
    cv.line(CX - (k + 1) * HW, T + (k + 1) * HH + 0, CX - HW + k * HW + HW, T + (2 * N - 1 - k) * HH + 0, shade(floor.b, 0.95), 0.0);
  }

  // door on the back-right wall
  {
    const p1 = wp(0.66, 0), p2 = wp(0.84, 0), p3 = wp(0.84, 24), p4 = wp(0.66, 24);
    cv.poly([p1, p2, p3, p4], hex('#3a271b'));
    cv.poly([wp(0.69, 2), wp(0.81, 2), wp(0.81, 22), wp(0.69, 22)], hex('#57391f'));
    const kn = wp(0.78, 11); cv.rect(Math.round(kn[0]), Math.round(kn[1]), 2, 2, hex('#f0c85a'));
  }

  // wall-mounted items from furniture
  if (furn === 'furn_screen') {
    const q = [wp(0.18, 9), wp(0.56, 9), wp(0.56, 28), wp(0.18, 28)];
    cv.poly(q, hex('#0b0f14'));
    const s = [wp(0.21, 11), wp(0.53, 11), wp(0.53, 25), wp(0.21, 25)];
    cv.poly(s, hex('#2a6fa8'));
    cv.poly([wp(0.21, 11), wp(0.36, 11), wp(0.36, 25), wp(0.21, 25)], hex('#3f93d6'), 0.8);
    const l1 = wp(0.24, 22), l2 = wp(0.48, 13); cv.line(Math.round(l1[0]), Math.round(l1[1]), Math.round(l2[0]), Math.round(l2[1]), hex('#9fe0ff'), 0.6);
  } else if (furn === 'furn_arcade' || furn === 'furn_bar' || furn === 'furn_table') {
    // small framed neon poster on the left wall
    const a = wl(0.42, 10), b = wl(0.66, 10), c = wl(0.66, 26), d = wl(0.42, 26);
    cv.poly([a, b, c, d], hex('#10151c'));
    cv.poly([wl(0.45, 12), wl(0.63, 12), wl(0.63, 24), wl(0.45, 24)], theme.accent, 0.75);
    cv.poly([wl(0.50, 15), wl(0.58, 15), wl(0.58, 21), wl(0.50, 21)], hex('#0d1117'), 0.6);
  }

  // floor lamp glow pool
  cv.glow(CX, T + N * HH + 2, 78, 34, light.color, light.alpha);

  // ---- furniture props (middle of the room, right side) ----
  const wood = { top: hex('#8a623f'), l: hex('#6b4a2e'), r: hex('#57391f') };
  if (furn === 'furn_table') {
    const [tx, ty] = tc(4, 2); drawBox(cv, tx, ty + 2, 14, 7, 6, hex('#2f8a58'), hex('#6b4a2e'), hex('#57391f'));
    cv.poly([[tx, ty - 7 - 6 + 3], [tx + 9, ty - 6], [tx, ty - 6 + 3], [tx - 9, ty - 6]], hex('#3fa86b'), 0.55); // felt
    cv.rect(tx - 3, ty - 11, 2, 3, hex('#f5f5f5')); cv.rect(tx + 3, ty - 8, 2, 3, hex('#e04f4f')); // cards / chips
    const [sx, sy] = tc(2, 3); drawBox(cv, sx, sy + 1, 4, 2, 4, hex('#a87b52'), hex('#7a5738'), hex('#644428'));
    const [sx2, sy2] = tc(5, 3); drawBox(cv, sx2, sy2 + 1, 4, 2, 4, hex('#a87b52'), hex('#7a5738'), hex('#644428'));
  } else if (furn === 'furn_screen') {
    const [tx, ty] = tc(4, 3); drawBox(cv, tx, ty + 2, 17, 8, 6, hex('#44507a'), hex('#2e3757'), hex('#252c46'));
    const [bx, by] = tc(4, 2); drawBox(cv, bx, by, 15, 7, 7, hex('#4f5c8c'), hex('#333c63'), hex('#282f4d'));
    cv.glow(tx, ty - 10, 18, 10, hex('#57b8ff'), 0.18);
  } else if (furn === 'furn_arcade') {
    const cab = (i, j, scr) => {
      const [x, y] = tc(i, j); drawBox(cv, x, y + 1, 6, 3, 17, hex('#2a2d3a'), hex('#1b1e29'), hex('#141720'));
      cv.poly([[x - 4, y - 12], [x - 1, y - 10], [x - 1, y - 6], [x - 4, y - 8]], scr);
      cv.poly([[x, y - 11], [x + 4, y - 13], [x + 4, y - 9], [x, y - 7]], scr, 0.9);
      cv.glow(x, y - 10, 8, 8, scr, 0.18);
      cv.rect(x - 2, y - 5, 4, 1, hex('#ff4fd8'));
    };
    cab(4, 1, hex('#35d6ff')); cab(5, 2, hex('#ffd23f'));
  } else if (furn === 'furn_bar') {
    const [x, y] = tc(4, 3);
    drawBox(cv, x, y + 3, 21, 9, 9, hex('#c9d0d8'), hex('#5a6470'), hex('#464f59'));
    cv.poly([[x - 16, y - 5], [x + 2, y + 4], [x + 2, y + 6], [x - 16, y - 3]], hex('#35d6ff'), 0.75); // neon strip
    cv.glow(x, y, 24, 12, hex('#35d6ff'), 0.14);
    for (let k = 0; k < 4; k++) { const bx = x - 12 + k * 7; cv.rect(bx, y - 16 - (k % 2), 2, 4, [hex('#59d98c'), hex('#ff6b6b'), hex('#ffd23f'), hex('#5bb8ff')][k]); }
  } else {
    const [x, y] = tc(5, 1); drawBox(cv, x, y + 1, 7, 4, 8, wood.top, wood.l, wood.r);
    cv.line(x - 7, y - 4, x, y, hex('#a87b52'), 0.6);
    const [x2, y2] = tc(5, 2); drawBox(cv, x2, y2 + 1, 5, 3, 5, hex('#7a5738'), wood.l, wood.r);
  }

  // ---- grow plots (back-left rows) ----
  const plotSpots = [[0, 0], [0, 1], [1, 0], [0, 2], [1, 1], [2, 0], [0, 3], [1, 2]];
  const nPlots = Math.max(0, Math.min(8, vm.plots || 0));
  for (let k = 0; k < nPlots; k++) {
    const [i, j] = plotSpots[k];
    const [x, y] = tc(i, j);
    const state = (vm.plotStates && vm.plotStates[k]) || 'empty';
    const prog = (vm.plotProgress && vm.plotProgress[k]) || 0;
    const left = (vm.plotLeft && vm.plotLeft[k]) || 0;
    drawPlant(cv, x, y + 2, state, k * 7 + 3, prog, left);
  }

  // ---- crew sprites ----
  const crewSpots = [[5, 5], [4, 4], [3, 5], [5, 3]];
  const crew = (vm.crew || []).slice(0, 4);
  for (let k = 0; k < crew.length; k++) {
    const [i, j] = crewSpots[k];
    const [x, y] = tc(i, j);
    drawCrew(cv, x, y + 3, crew[k]);
  }

  // ---- lighting fixtures ----
  const lampX = CX, lampY = T - 14;
  cv.line(lampX, T - WALL_H, lampX, lampY, hex('#0a0d11'));
  if (light.laser) {
    const cols = [hex('#ff4f8b'), hex('#35d6ff'), hex('#ffd23f')];
    for (let k = 0; k < 3; k++) {
      cv.line(lampX, lampY + 2, CX - 34 + k * 34, BOTTOM[1] - 12, cols[k], 0.55);
      cv.px(CX - 34 + k * 34, BOTTOM[1] - 12, cols[k]); cv.px(CX - 33 + k * 34, BOTTOM[1] - 12, cols[k]);
    }
    cv.rect(lampX - 4, lampY, 8, 4, hex('#1b1e29'));
  } else {
    const n = eq.lighting === 'light_bulbs' ? 3 : 1;
    for (let k = 0; k < n; k++) {
      const lx = lampX + (k - (n - 1) / 2) * 16;
      if (k !== (n - 1) / 2) cv.line(lx, T - WALL_H + 2, lx, lampY - 4, hex('#0a0d11'), 0.7);
      cv.rect(lx - 2, lampY - 2, 4, 4, light.color);
      cv.glow(lx, lampY, 10, 8, light.color, 0.35);
    }
  }
  // side glows in the panel margins (theme accent) + corner posts
  cv.glow(52, 150, 38, 44, light.color, 0.14);
  cv.glow(350, 150, 38, 44, light.color, 0.14);
}

// ---------- small pixel icons ----------
function drawIcon(cv, kind, x, y) {
  if (kind === 'coin') {
    cv.disc(x + 4, y + 4, 4, hex('#b8860b')); cv.disc(x + 4, y + 4, 3, hex('#ffd23f')); cv.rect(x + 3, y + 2, 2, 5, hex('#b8860b')); cv.px(x + 2, y + 3, hex('#b8860b')); cv.px(x + 5, y + 5, hex('#b8860b'));
  } else if (kind === 'crate') {
    cv.rect(x + 1, y + 1, 7, 7, hex('#8a623f')); cv.rect(x + 1, y + 1, 7, 1, hex('#a87b52')); cv.rect(x + 1, y + 4, 7, 1, hex('#57391f')); cv.rect(x + 4, y + 1, 1, 7, hex('#57391f'));
  } else if (kind === 'leaf') {
    cv.poly([[x + 1, y + 7], [x + 2, y + 2], [x + 7, y + 1], [x + 6, y + 6]], hex('#3fbf6f')); cv.line(x + 2, y + 6, x + 6, y + 2, hex('#1f7a4a'));
  } else if (kind === 'flame') {
    cv.poly([[x + 4, y], [x + 7, y + 4], [x + 7, y + 7], [x + 1, y + 7], [x + 1, y + 4]], hex('#ff7a2f')); cv.rect(x + 3, y + 4, 2, 3, hex('#ffd23f'));
  } else if (kind === 'person') {
    cv.rect(x + 3, y, 3, 3, hex('#e0b08a')); cv.rect(x + 2, y + 4, 5, 4, hex('#5b8def')); cv.rect(x + 1, y + 6, 7, 2, hex('#5b8def'));
  } else if (kind === 'star') {
    cv.rect(x + 3, y, 2, 8, hex('#ffd23f')); cv.rect(x + 1, y + 2, 6, 2, hex('#ffd23f')); cv.rect(x + 1, y + 4, 2, 2, hex('#ffd23f')); cv.rect(x + 5, y + 4, 2, 2, hex('#ffd23f'));
  }
}

function chip(cv, x, y, w, icon, label, color, panelCol, borderCol) {
  cv.roundRect(x, y, w, 19, panelCol, 4);
  cv.roundRect(x, y, w, 19, borderCol, 4, 0.0);
  // border (1px)
  for (let k = 0; k < w; k++) { cv.px(x + k < x + 4 ? x + k + 1 : x + k, y, borderCol); cv.px(x + k < x + 4 ? x + k + 1 : x + k, y + 18, borderCol); }
  for (let k = 2; k < 17; k++) { cv.px(x, y + k, borderCol); cv.px(x + w - 1, y + k, borderCol); }
  drawIcon(cv, icon, x + 5, y + 5);
  cv.text(label, x + 16, y + 6, color, 1);
}

// ---------- main render ----------
function renderHideout(vm) {
  const theme = THEMES[vm.equipped && vm.equipped.theme] || THEMES.default;
  const cv = new Canvas(400, 250, theme.bg);
  // faint backdrop gradient frame
  cv.rect(0, 0, 400, 3, theme.accent, 0.9);

  // header: wordmark + player
  const logo = 'GROW HOUSE';
  // letter blocks with alternating emerald/lime like a sign
  let lx = 14;
  for (let k = 0; k < logo.length; k++) {
    if (logo[k] === ' ') { lx += 6; continue; }
    const col = k % 2 ? hex('#8ef5b0') : theme.accent;
    cv.text(logo[k], lx, 11, col, 2, hex('#07130d'));
    lx += 12;
  }
  const name = String(vm.name || 'PLAYER').toUpperCase().slice(0, 12);
  cv.text(name, lx + 6, 12, hex('#c7d3df'), 2, hex('#05080b'));
  // level + xp bar on the right
  const lvlText = `LV ${vm.level || 1}`;
  cv.textRight(lvlText, 386, 12, hex('#ffd23f'), 2, hex('#1a1405'));
  const barW = 150, barX = 14, barY = 32;
  cv.roundRect(barX, barY, barW, 8, hex('#0a0f14'), 3);
  const pctv = Math.max(0, Math.min(1, (vm.xp || 0) / Math.max(1, vm.xpNeed || 1)));
  if (pctv > 0) {
    cv.roundRect(barX, barY, Math.max(6, Math.round(barW * pctv)), 8, hex('#2ecc71'), 3);
    cv.rect(barX + 2, barY + 1, Math.max(2, Math.round(barW * pctv) - 4), 2, hex('#8ef5b0'), 0.7);
  }
  cv.text(`${vm.xp || 0}/${vm.xpNeed || 0} XP`, barX + barW + 6, barY + 1, hex('#8b98a5'), 1);
  cv.textRight(vm.stockValue !== undefined ? `STOCK VALUE ${vm.stockValue}$` : '', 386, barY + 1, hex('#8b98a5'), 1);

  // chips row
  const cy = 44;
  const heat = Math.round(vm.heat || 0);
  const heatCol = heat >= 80 ? hex('#ff6b5e') : heat >= 55 ? hex('#ffb347') : hex('#8ef5b0');
  let cx0 = 14;
  const chips = [
    ['coin', `${Math.round(vm.coins || 0)}$`, hex('#ffd23f'), 86],
    ['crate', `${vm.stockQty || 0} STOCK`, hex('#e6edf3'), 96],
    ['flame', `HEAT ${heat}`, heatCol, 82],
    ['person', `CREW ${(vm.crew || []).length}/${vm.crewMax || 12}`, hex('#9fc6ff'), 98]
  ];
  for (const [icon, label, color, w] of chips) { chip(cv, cx0, cy, w, icon, label, color, hex('#131b24'), hex('#243240')); cx0 += w + 3; }

  // scene panel
  const px = 14, py = 68, pw = 372, ph = 150;
  cv.roundRect(px, py, pw, ph, theme.panel, 8);
  for (let k = 0; k < pw; k++) {
    const inset = k < 8 ? 8 - k : k >= pw - 8 ? k - (pw - 9) : 0;
    if (inset < 8) { cv.px(px + k, py + inset, hex('#263340')); cv.px(px + k, py + ph - 1 - inset, hex('#263340')); }
  }
  for (let k = 8; k < ph - 8; k++) { cv.px(px, py + k, hex('#263340')); cv.px(px + pw - 1, py + k, hex('#263340')); }
  // scene background accents
  if ((vm.equipped && vm.equipped.theme) === 'theme_neon') {
    for (let k = 0; k < 3; k++) cv.rect(px + 6, py + 16 + k * 42, 3, 26, hex('#ff4fd8'), 0.35 - k * 0.08), cv.rect(px + pw - 9, py + 22 + k * 42, 3, 26, hex('#35d6ff'), 0.35 - k * 0.08);
  } else if ((vm.equipped && vm.equipped.theme) === 'theme_empire') {
    cv.rect(px + 6, py + 14, 2, 120, hex('#34e39a'), 0.35); cv.rect(px + pw - 8, py + 14, 2, 120, hex('#34e39a'), 0.35);
  } else if ((vm.equipped && vm.equipped.theme) === 'theme_mansion') {
    cv.rect(px + 6, py + 14, 2, 120, hex('#e8c15a'), 0.4); cv.rect(px + pw - 8, py + 14, 2, 120, hex('#e8c15a'), 0.4);
  } else if ((vm.equipped && vm.equipped.theme) === 'theme_cozy') {
    cv.glow(px + 40, py + 70, 44, 60, hex('#f0a35e'), 0.12); cv.glow(px + pw - 40, py + 70, 44, 60, hex('#f0a35e'), 0.12);
  }

  // room
  drawRoom(cv, vm);

  // corner status tags inside the scene
  const tagBg = hex('#0b1118');
  cv.roundRect(px + 7, py + 7, 36, 13, tagBg, 3, 0.8); cv.text('SOLO', px + 12, py + 10, hex('#8b98a5'), 1);
  if (vm.coop) { cv.roundRect(px + 7, py + 7, 56, 13, tagBg, 3, 0.8); cv.text('CO-OP', px + 12, py + 10, hex('#34e39a'), 1); }
  const plotsLabel = `PLOTS ${vm.plots || 0}/8`;
  cv.roundRect(px + pw - 7 - cv.measure(plotsLabel) - 10, py + 7, cv.measure(plotsLabel) + 10, 13, tagBg, 3, 0.8);
  cv.text(plotsLabel, px + pw - 7 - cv.measure(plotsLabel) - 5, py + 10, hex('#8ef5b0'), 1);

  // footer
  const fy = 226;
  cv.text(`FRONTS ${vm.fronts || 0}/7  ROUTES ${vm.activeRoutes || 0}  RAIDS ${vm.raids || 0}`, 16, fy, hex('#7f8c99'), 1);
  cv.textRight(vm.title ? vm.title.toUpperCase().slice(0, 18) : 'GROW HOUSE', 386, fy, hex('#4d5b68'), 1);
  const hint = vm.viewHint || 'LIVE BASEMENT: .HOOD - TIMERS: .PLOTS';
  cv.textCenter(hint, 200, 238, hex('#5f6d7a'), 1);

  return encodePNG(cv, 2);
}

// =====================================================================
// Basement view (`.hood`)
// =====================================================================

function drawBasementPlant(cv, x, y, state, seed, progress, leftMs = 0) {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  // countdown pill + progress bar above the pot
  drawPlotTimer(cv, x, state, y - 45, y - 33, p, leftMs);
  // planter box
  const potTop = hex('#8a5a3c'), potL = hex('#6e4530'), potR = hex('#583626');
  drawBox(cv, x, y, 6, 3, 4, potTop, potL, potR);
  const soil = hex('#241a14');
  cv.poly([[x, y - 7 - 3], [x + 5, y - 7], [x, y - 7 + 2], [x - 5, y - 7]], soil, 0.95);
  if (state === 'empty') return;
  const stem = hex('#2f7d4f'), leafA = hex('#3fbf6f'), leafB = hex('#2f9e5a'), leafC = hex('#8ff0a6');
  const grow = state === 'growing';
  const stemH = grow ? Math.max(2, Math.round(3 + p * 12)) : 16 + (seed % 4);
  cv.rect(x - 1, y - 7 - stemH, 2, stemH, stem);
  const leafRows = grow ? (p > 0.55 ? [0, 2] : [0]) : [0, 2, 4, 5];
  for (let k = 0; k < leafRows.length; k++) {
    const ly = y - 8 - stemH + leafRows[k] * (grow ? 2 : 3);
    const dir = (k + seed) % 2 === 0 ? 1 : -1;
    const len = grow ? Math.max(2, Math.round(1 + p * 4)) : 7 - (k % 2);
    cv.poly([[x, ly], [x + dir * len, ly - 2], [x + dir * (len + 3), ly - 5], [x + dir * 1, ly - 2]], k % 2 ? leafA : leafB);
    if (!grow) cv.poly([[x + dir * 1, ly - 2], [x + dir * (len - 1), ly - 4], [x + dir * 2, ly - 4]], leafC);
  }
  if (!grow) {
    cv.glow(x, y - 8 - stemH, 12, 12, hex('#59ffa8'), 0.22);
    const sp = hex('#c9ffe0');
    cv.rect(x - 7, y - 20 - (seed % 4), 1, 3, sp); cv.rect(x - 8, y - 19 - (seed % 4), 3, 1, sp);
    cv.rect(x + 8, y - 14 + (seed % 3), 1, 2, hex('#ffe27a'));
  } else if (p > 0.85) {
    cv.glow(x, y - 10 - stemH, 8, 8, hex('#8ef5b0'), 0.12);
  }
}

function drawBasementRoom(cv, vm) {
  const wallL = hex('#3f444b'), wallR = hex('#4c525a'), trim = hex('#262a2f'), seam = hex('#353a41');
  const floorA = hex('#3a3f46'), floorB = hex('#33383f');
  // walls
  cv.poly([LEFT, TOP, [TOP[0], TOP[1] - WALL_H], [LEFT[0], LEFT[1] - WALL_H]], shade(wallL, 0.86));
  cv.poly([TOP, RIGHT, [RIGHT[0], RIGHT[1] - WALL_H], [TOP[0], TOP[1] - WALL_H]], wallR);
  // rim + edges
  cv.poly([wl(0, WALL_H), wp(0, WALL_H), wp(1, WALL_H), wl(1, WALL_H)], hex('#2f343a'));
  cv.line(TOP[0], TOP[1] - WALL_H, LEFT[0], LEFT[1] - WALL_H, hex('#6a717a'));
  cv.line(TOP[0], TOP[1] - WALL_H, RIGHT[0], RIGHT[1] - WALL_H, hex('#7a828c'));
  cv.line(TOP[0], TOP[1], LEFT[0], LEFT[1], trim);
  cv.line(TOP[0], TOP[1], RIGHT[0], RIGHT[1], trim);
  // concrete seams
  for (let k = 1; k < 5; k++) {
    const v = k * 6 + 1;
    cv.line(wl(0, v)[0], wl(0, v)[1], wl(1, v)[0], wl(1, v)[1], seam);
    cv.line(wp(0, v)[0], wp(0, v)[1], wp(1, v)[0], wp(1, v)[1], shade(wallR, 0.86));
  }
  // floor tiles (checker concrete + cracks)
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const [x, y] = tc(i, j);
    const col = (i + j) % 2 ? floorA : floorB;
    cv.poly([[x, y - HH], [x + HW, y], [x, y + HH], [x - HW, y]], col);
    if ((i * 7 + j * 3) % 11 === 0) cv.poly([[x - 4, y], [x + 2, y - 3], [x + 5, y + 1], [x - 1, y + 3]], shade(col, 0.82), 0.8);
  }
  // floor drain
  {
    const [dx, dy] = tc(3, 3);
    cv.poly([[dx, dy - 4], [dx + 8, dy], [dx, dy + 4], [dx - 8, dy]], hex('#1f2328'));
    for (let k = -1; k <= 1; k++) cv.line(dx - 4, dy + k * 2, dx + 4, dy + k * 2, hex('#4a5159'), 0.9);
  }

  // exposed pipes on the walls
  const pipeLine = (fn, u0, u1, v, col) => {
    const a = fn(u0, v), b = fn(u1, v);
    cv.line(a[0], a[1], b[0], b[1], col);
    cv.line(a[0], a[1] + 1, b[0], b[1] + 1, shade(col, 0.8));
    cv.line(a[0], a[1] - 1, b[0], b[1] - 1, shade(col, 1.2));
  };
  pipeLine(wl, 0.05, 0.97, 24, hex('#6f7883'));
  pipeLine(wp, 0.02, 0.55, 20, hex('#7a6a4f'));
  pipeLine(wp, 0.56, 0.98, 16, hex('#6f7883'));
  for (const u of [0.25, 0.55, 0.85]) { const p = wl(u, 24); cv.rect(Math.round(p[0]) - 1, Math.round(p[1]) - 3, 3, 7, hex('#5a636e')); }
  for (const u of [0.2, 0.45]) { const p = wp(u, 20); cv.rect(Math.round(p[0]) - 1, Math.round(p[1]) - 3, 3, 7, hex('#5c5040')); }

  // ladder + ceiling hatch with light from above (back-right wall)
  {
    const u0 = 0.72, u1 = 0.82;
    const a0 = wp(u0, 2), a1 = wp(u0, 29), b0 = wp(u1, 2), b1 = wp(u1, 29);
    cv.line(a0[0], a0[1], a1[0], a1[1], hex('#c9a45a')); cv.line(b0[0], b0[1], b1[0], b1[1], hex('#c9a45a'));
    for (let r = 0; r < 7; r++) { const v = 4 + r * 4; const p = wp(u0, v), q = wp(u1, v); cv.line(p[0], p[1], q[0], q[1], hex('#a8853f')); }
    const hatch = [wp(0.66, 30), wp(0.88, 30), wp(0.88, 33), wp(0.66, 33)];
    cv.poly(hatch, hex('#ffe2a0'), 0.55);
    const hp = wp(0.77, 24);
    cv.glow(hp[0], hp[1] + 12, 26, 34, hex('#ffd98a'), 0.10);
  }

  // boiler / furnace (back-right) with flue pipe
  {
    const [x, y] = tc(3, 0);
    cv.line(x, y + 2 - 22, x, T - WALL_H + 4, hex('#6f7883'));
    cv.line(x + 1, y + 2 - 22, x + 1, T - WALL_H + 4, hex('#4f565e'));
    drawBox(cv, x, y + 2, 9, 5, 15, hex('#70777f'), hex('#454a50'), hex('#32363b'));
    cv.rect(x - 5, y - 8, 10, 6, hex('#15181c'));
    cv.rect(x - 4, y - 7, 8, 4, hex('#ff8a3a'), 0.9);
    cv.rect(x - 2, y - 6, 4, 2, hex('#ffd23f'), 0.95);
    cv.glow(x, y - 6, 14, 11, hex('#ff8a3a'), 0.30);
    cv.rect(x - 6, y - 18, 12, 2, hex('#8a929b'));
  }

  // stock shelves with jars + a crate (right side)
  {
    const [x, y] = tc(5, 1);
    drawBox(cv, x, y + 2, 12, 6, 22, hex('#6b4a2e'), hex('#4a3121'), hex('#38251a'));
    const jarCols = [hex('#59d98c'), hex('#a45bff'), hex('#5bb8ff'), hex('#ffd23f'), hex('#ff6b6b')];
    const sq = vm.stockQty || 0;
    for (let r = 0; r < 3; r++) {
      const sy = y + 2 - 6 - r * 6;
      cv.line(x - 12, sy, x, sy + 6, hex('#2a1b12'));
      cv.line(x, sy + 6, x + 12, sy, hex('#2a1b12'));
      for (let c = 0; c < 4; c++) {
        const t = 0.15 + c * 0.22;
        const lx = x - 12 + t * 12, ly = sy + t * 6;
        if ((r * 4 + c + sq % 3) % 4 !== 3) { cv.rect(lx - 1, ly - 4, 3, 4, jarCols[(r + c) % jarCols.length]); cv.rect(lx - 1, ly - 5, 3, 1, hex('#d9dde2')); }
        const rx = x + t * 12, ry = sy + 6 - t * 6;
        if ((r * 3 + c + sq % 2) % 4 !== 3) { cv.rect(rx - 1, ry - 4, 3, 4, jarCols[(r + c + 2) % jarCols.length]); cv.rect(rx - 1, ry - 5, 3, 1, hex('#d9dde2')); }
      }
    }
    const [cx2, cy2] = tc(6, 1);
    drawBox(cv, cx2, cy2 + 2, 6, 3, 7, hex('#8a623f'), hex('#6b4a2e'), hex('#553a24'));
  }

  // hanging bulb + warm light pool
  {
    const lx = CX, ly = T - 8;
    cv.line(lx, T - WALL_H, lx, ly, hex('#0a0d11'));
    cv.rect(lx - 2, ly - 1, 4, 4, hex('#ffe9a8'));
    cv.glow(lx, ly + 2, 12, 9, hex('#ffe9a8'), 0.4);
    cv.glow(CX, T + N * HH + 4, 82, 36, hex('#ffe2b0'), 0.13);
  }

  // grow plots (planters with progress bars)
  const plotSpots = [[0, 0], [0, 1], [1, 0], [0, 2], [1, 1], [2, 0], [0, 3], [1, 2]];
  const nPlots = Math.max(0, Math.min(8, vm.plots || 0));
  for (let k = 0; k < nPlots; k++) {
    const [i, j] = plotSpots[k];
    const [x, y] = tc(i, j);
    const state = (vm.plotStates && vm.plotStates[k]) || 'empty';
    const prog = (vm.plotProgress && vm.plotProgress[k]) || 0;
    const left = (vm.plotLeft && vm.plotLeft[k]) || 0;
    drawBasementPlant(cv, x, y + 2, state, k * 7 + 3, prog, left);
  }

  // crew
  const crewSpots = [[5, 4], [4, 4], [3, 5], [5, 3]];
  const crew = (vm.crew || []).slice(0, 4);
  for (let k = 0; k < crew.length; k++) {
    const [i, j] = crewSpots[k];
    const [x, y] = tc(i, j);
    drawCrew(cv, x, y + 3, crew[k]);
  }
}

// Basement card (`.hood`): warm amber HUD, concrete basement scene, live stats.
function renderBasement(vm) {
  const accent = hex('#f0a35e');
  const bg = hex('#0f0d0b'), panel = hex('#17130f');
  const cv = new Canvas(400, 250, bg);
  cv.rect(0, 0, 400, 3, accent, 0.9);

  // header: wordmark + player
  const logo = 'YOUR HOOD';
  let lx = 14;
  for (let k = 0; k < logo.length; k++) {
    if (logo[k] === ' ') { lx += 6; continue; }
    const col = k % 2 ? hex('#ffd98a') : accent;
    cv.text(logo[k], lx, 11, col, 2, hex('#1a1208'));
    lx += 12;
  }
  const name = String(vm.name || 'PLAYER').toUpperCase().slice(0, 11);
  cv.text(name, lx + 6, 12, hex('#c7d3df'), 2, hex('#05080b'));
  cv.textRight(`LV ${vm.level || 1}`, 386, 12, hex('#ffd23f'), 2, hex('#1a1405'));

  // xp bar
  const barW = 150, barX = 14, barY = 32;
  cv.roundRect(barX, barY, barW, 8, hex('#0a0f14'), 3);
  const pctv = Math.max(0, Math.min(1, (vm.xp || 0) / Math.max(1, vm.xpNeed || 1)));
  if (pctv > 0) {
    cv.roundRect(barX, barY, Math.max(6, Math.round(barW * pctv)), 8, accent, 3);
    cv.rect(barX + 2, barY + 1, Math.max(2, Math.round(barW * pctv) - 4), 2, hex('#ffe2b0'), 0.7);
  }
  cv.text(`${vm.xp || 0}/${vm.xpNeed || 0} XP`, barX + barW + 6, barY + 1, hex('#8b98a5'), 1);
  cv.textRight(vm.stockValue !== undefined ? `STOCK VALUE ${vm.stockValue}$` : '', 386, barY + 1, hex('#8b98a5'), 1);

  // chips row
  const cy = 44;
  const heat = Math.round(vm.heat || 0);
  const heatCol = heat >= 80 ? hex('#ff6b5e') : heat >= 55 ? hex('#ffb347') : hex('#8ef5b0');
  let cx0 = 14;
  const chips = [
    ['coin', `${Math.round(vm.coins || 0)}$`, hex('#ffd23f'), 86],
    ['crate', `${vm.stockQty || 0} STOCK`, hex('#e6edf3'), 96],
    ['flame', `HEAT ${heat}`, heatCol, 82],
    ['person', `CREW ${(vm.crew || []).length}/${vm.crewMax || 12}`, hex('#9fc6ff'), 98]
  ];
  for (const [icon, label, color, w] of chips) { chip(cv, cx0, cy, w, icon, label, color, hex('#1c1712'), hex('#332a20')); cx0 += w + 3; }

  // scene panel
  const px = 14, py = 68, pw = 372, ph = 150;
  cv.roundRect(px, py, pw, ph, panel, 8);
  for (let k = 0; k < pw; k++) {
    const inset = k < 8 ? 8 - k : k >= pw - 8 ? k - (pw - 9) : 0;
    if (inset < 8) { cv.px(px + k, py + inset, hex('#3a2f24')); cv.px(px + k, py + ph - 1 - inset, hex('#3a2f24')); }
  }
  for (let k = 8; k < ph - 8; k++) { cv.px(px, py + k, hex('#3a2f24')); cv.px(px + pw - 1, py + k, hex('#3a2f24')); }

  drawBasementRoom(cv, vm);

  // corner tags
  const tagBg = hex('#0b0f14');
  cv.roundRect(px + 7, py + 7, 62, 13, tagBg, 3, 0.82); cv.text('BASEMENT', px + 12, py + 10, hex('#f0a35e'), 1);
  if (vm.coop) { cv.roundRect(px + 73, py + 7, 44, 13, tagBg, 3, 0.82); cv.text('CO-OP', px + 78, py + 10, hex('#34e39a'), 1); }
  const plotsLabel = `PLOTS ${vm.plots || 0}/8`;
  cv.roundRect(px + pw - 7 - cv.measure(plotsLabel) - 10, py + 7, cv.measure(plotsLabel) + 10, 13, tagBg, 3, 0.82);
  cv.text(plotsLabel, px + pw - 7 - cv.measure(plotsLabel) - 5, py + 10, hex('#8ef5b0'), 1);
  if (vm.live) {
    const lw = 36, lx0 = px + 7 + 62 + 3 + (vm.coop ? 47 : 0);
    cv.roundRect(lx0, py + 7, lw, 13, hex('#2a0f0c'), 3, 0.9);
    cv.disc(lx0 + 7, py + 13, 2, hex('#ff5a4f'));
    cv.text('LIVE', lx0 + 13, py + 10, hex('#ff9a8a'), 1);
  }

  // footer
  const fy = 226;
  const states = Array.from({ length: vm.plots || 0 }, (_, k) => (vm.plotStates && vm.plotStates[k]) || 'empty');
  const growing = states.filter(s => s === 'growing').length;
  const ready = states.filter(s => s === 'ready').length;
  const empty = states.filter(s => s === 'empty').length;
  cv.text(`GROWING ${growing}  READY ${ready}  EMPTY ${empty}  FRONTS ${vm.fronts || 0}/7`, 16, fy, hex('#9a8f83'), 1);
  cv.textRight(vm.title ? vm.title.toUpperCase().slice(0, 16) : 'NIGHT SHIFT', 386, fy, hex('#6a5f55'), 1);
  const hint = vm.viewHint || 'LIVE TIMERS - .HOOD TO REFRESH';
  cv.textCenter(hint, 200, 238, hex('#7a6c5e'), 1);

  return encodePNG(cv, 2);
}

module.exports = { renderHideout, renderBasement, encodePNG, Canvas };
