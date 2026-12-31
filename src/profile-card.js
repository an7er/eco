// Rendered `.profile` card (pure Node, zero dependencies) + `.bal` banner assets.
// Layout: big circular avatar + username on top, weekly activity bars on the
// right, then stat tiles (Cash, Bank, Net worth, Properties, Passive, Hourly).
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t)
];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// ---------- stroke font (4x6 glyph grid, drawn as thick capsules) ----------
const G = {
  A: { w: 4, p: [[[0, 6], [2, 0], [4, 6]], [[0.85, 4], [3.15, 4]]] },
  B: { w: 4, p: [[[0, 0], [0, 6]], [[0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]], [[0, 3], [3.2, 3], [4, 4], [4, 5], [3, 6], [0, 6]]] },
  C: { w: 4, p: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5]]] },
  D: { w: 4, p: [[[0, 0], [0, 6]], [[0, 0], [2.5, 0], [4, 1.5], [4, 4.5], [2.5, 6], [0, 6]]] },
  E: { w: 4, p: [[[4, 0], [0, 0], [0, 6], [4, 6]], [[0, 3], [3, 3]]] },
  F: { w: 4, p: [[[4, 0], [0, 0], [0, 6]], [[0, 3], [3, 3]]] },
  G: { w: 4, p: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 3], [2.2, 3]]] },
  H: { w: 4, p: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]] },
  I: { w: 1.5, p: [[[0.75, 0], [0.75, 6]], [[0, 0], [1.5, 0]], [[0, 6], [1.5, 6]]] },
  J: { w: 4, p: [[[1, 0], [4, 0]], [[3, 0], [3, 5], [2, 6], [1, 6], [0, 5]]] },
  K: { w: 4, p: [[[0, 0], [0, 6]], [[4, 0], [0, 3.6]], [[1.4, 2.6], [4, 6]]] },
  L: { w: 4, p: [[[0, 0], [0, 6], [4, 6]]] },
  M: { w: 4, p: [[[0, 6], [0, 0], [2, 3.4], [4, 0], [4, 6]]] },
  N: { w: 4, p: [[[0, 6], [0, 0], [4, 6], [4, 0]]] },
  O: { w: 4, p: [[[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]]] },
  P: { w: 4, p: [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3.2], [0, 3.2]]] },
  Q: { w: 4, p: [[[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]], [[2.6, 4.6], [4.2, 6.3]]] },
  R: { w: 4, p: [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3.2], [0, 3.2]], [[2, 3.2], [4, 6]]] },
  S: { w: 4, p: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 2], [0.8, 2.8], [3.2, 3.2], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  T: { w: 4, p: [[[0, 0], [4, 0]], [[2, 0], [2, 6]]] },
  U: { w: 4, p: [[[0, 0], [0, 5], [1, 6], [3, 6], [4, 5], [4, 0]]] },
  V: { w: 4, p: [[[0, 0], [2, 6], [4, 0]]] },
  W: { w: 4, p: [[[0, 0], [1, 6], [2, 2.8], [3, 6], [4, 0]]] },
  X: { w: 4, p: [[[0, 0], [4, 6]], [[4, 0], [0, 6]]] },
  Y: { w: 4, p: [[[0, 0], [2, 3], [4, 0]], [[2, 3], [2, 6]]] },
  Z: { w: 4, p: [[[0, 0], [4, 0], [0, 6], [4, 6]]] },
  0: { w: 4, p: [[[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]]] },
  1: { w: 3.4, p: [[[0.6, 1.2], [2.1, 0], [2.1, 6]], [[0.4, 6], [3.4, 6]]] },
  2: { w: 4, p: [[[0, 1.2], [1, 0], [3, 0], [4, 1], [4, 2.2], [0, 6], [4, 6]]] },
  3: { w: 4, p: [[[0, 0], [4, 0], [2.2, 2.6], [3.2, 2.6], [4, 3.4], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  4: { w: 4, p: [[[3, 6], [3, 0], [0, 4.2], [4, 4.2]]] },
  5: { w: 4, p: [[[4, 0], [0.4, 0], [0, 2.8], [2.8, 2.8], [4, 3.8], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  6: { w: 4, p: [[[3.4, 0], [1.4, 0], [0, 1.6], [0, 5], [1, 6], [3, 6], [4, 5], [4, 3.6], [3, 2.8], [0.2, 2.8]]] },
  7: { w: 4, p: [[[0, 0], [4, 0], [1.6, 6]]] },
  8: { w: 4, p: [[[1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [1, 3], [0, 2], [0, 1], [1, 0]], [[1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3]]] },
  9: { w: 4, p: [[[0, 6], [2.6, 6], [4, 4.4], [4, 1], [3, 0], [1, 0], [0, 1], [0, 2.4], [1, 3.2], [3.8, 3.2]]] },
  $: { w: 4, p: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 2], [0.8, 2.8], [3.2, 3.2], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]], [[2, -0.8], [2, 6.8]]] },
  '.': { w: 1, p: [[[0.5, 5.6], [0.5, 6.2]]] },
  ',': { w: 1, p: [[[0.9, 5.2], [0.4, 6.6]]] },
  ':': { w: 1, p: [[[0.5, 2.2], [0.5, 2.6]], [[0.5, 5.6], [0.5, 6]]] },
  '!': { w: 1, p: [[[0.5, 0], [0.5, 4]], [[0.5, 5.6], [0.5, 6.2]]] },
  '?': { w: 4, p: [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [2, 3.6], [2, 4.4]], [[2, 5.5], [2, 6]]] },
  '-': { w: 3, p: [[[0.2, 3], [2.8, 3]]] },
  '_': { w: 4, p: [[[0, 6.5], [4, 6.5]]] },
  '+': { w: 4, p: [[[2, 1.4], [2, 4.6]], [[0.4, 3], [3.6, 3]]] },
  '=': { w: 4, p: [[[0.4, 2.2], [3.6, 2.2]], [[0.4, 3.9], [3.6, 3.9]]] },
  '·': { w: 1, p: [[[0.5, 2.9], [0.5, 3.4]]] },
  '•': { w: 1, p: [[[0.5, 2.9], [0.5, 3.4]]] },
  '/': { w: 4, p: [[[0, 6], [4, 0]]] },
  '#': { w: 4, p: [[[1.2, 0], [0.6, 6]], [[3.4, 0], [2.8, 6]], [[0, 2], [4, 2]], [[0, 4], [4, 4]]] },
  '%': { w: 5, p: [
    [[0.4, 6], [4.6, 0]],
    [[1.4, 0], [2.2, 0], [2.6, 0.7], [2.6, 1.7], [2.2, 2.4], [1.4, 2.4], [1.0, 1.7], [1.0, 0.7], [1.4, 0]],
    [[2.8, 3.6], [3.6, 3.6], [4.0, 4.3], [4.0, 5.3], [3.6, 6], [2.8, 6], [2.4, 5.3], [2.4, 4.3], [2.8, 3.6]]
  ] },
  '(': { w: 2, p: [[[1.6, 0], [0.5, 1.6], [0.5, 4.4], [1.6, 6]]] },
  ')': { w: 2, p: [[[0.4, 0], [1.5, 1.6], [1.5, 4.4], [0.4, 6]]] },
  '[': { w: 2, p: [[[1.6, 0], [0.5, 0], [0.5, 6], [1.6, 6]]] },
  ']': { w: 2, p: [[[0.4, 0], [1.5, 0], [1.5, 6], [0.4, 6]]] },
  '@': { w: 4.8, p: [
    [[2.3, 0], [3.6, 0.5], [4.4, 1.7], [4.4, 4.3], [3.6, 5.5], [2.3, 6], [1.0, 5.5], [0.2, 4.3], [0.2, 1.7], [1.0, 0.5], [2.3, 0]],
    [[4.4, 2.2], [4.4, 4.3]],
    [[3.2, 4.3], [3.2, 2.2], [2.6, 1.7], [1.8, 1.7], [1.3, 2.4], [1.3, 3.8], [1.8, 4.4], [2.6, 4.4], [3.2, 3.9]]
  ] },
  "'": { w: 1, p: [[[0.5, 0], [0.5, 1.6]]] },
  ' ': { w: 1.5, p: [] }
};

// ---------- anti-aliased canvas ----------
class CardCanvas {
  constructor(w, h, bg = [0, 0, 0]) {
    this.w = w; this.h = h;
    this.buf = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) { this.buf[i * 3] = bg[0]; this.buf[i * 3 + 1] = bg[1]; this.buf[i * 3 + 2] = bg[2]; }
  }
  blend(x, y, c, a) {
    if (a <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const k = Math.min(1, a), i = (y * this.w + x) * 3;
    this.buf[i] += (c[0] - this.buf[i]) * k;
    this.buf[i + 1] += (c[1] - this.buf[i + 1]) * k;
    this.buf[i + 2] += (c[2] - this.buf[i + 2]) * k;
  }
  roundRect(x, y, w, h, r, c, a = 1) {
    const x0 = Math.max(0, Math.floor(x - 1)), x1 = Math.min(this.w - 1, Math.ceil(x + w + 1));
    const y0 = Math.max(0, Math.floor(y - 1)), y1 = Math.min(this.h - 1, Math.ceil(y + h + 1));
    const cx = x + w / 2, cy = y + h / 2, hw = w / 2 - r, hh = h / 2 - r;
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const dx = Math.max(Math.abs(px + 0.5 - cx) - hw, 0);
      const dy = Math.max(Math.abs(py + 0.5 - cy) - hh, 0);
      const dist = Math.hypot(dx, dy) - r;
      const cov = clamp(0.5 - dist, 0, 1) * a;
      if (cov <= 0) continue;
      const col = typeof c === 'function' ? c(px + 0.5, py + 0.5) : c;
      this.blend(px, py, col, cov);
    }
  }
  strokeRoundRect(x, y, w, h, r, thick, c, a = 1) {
    const x0 = Math.max(0, Math.floor(x - 1)), x1 = Math.min(this.w - 1, Math.ceil(x + w + 1));
    const y0 = Math.max(0, Math.floor(y - 1)), y1 = Math.min(this.h - 1, Math.ceil(y + h + 1));
    const sd = (px, py, rx, ry, rw, rh, rr) => {
      const dx = Math.max(Math.abs(px + 0.5 - (rx + rw / 2)) - (rw / 2 - rr), 0);
      const dy = Math.max(Math.abs(py + 0.5 - (ry + rh / 2)) - (rh / 2 - rr), 0);
      return Math.hypot(dx, dy) - rr;
    };
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const covOut = clamp(0.5 - sd(px, py, x, y, w, h, r), 0, 1);
      if (covOut <= 0) continue;
      const covIn = clamp(0.5 - sd(px, py, x + thick, y + thick, w - thick * 2, h - thick * 2, Math.max(0, r - thick)), 0, 1);
      const cov = clamp(covOut - covIn, 0, 1) * a;
      if (cov <= 0) continue;
      const col = typeof c === 'function' ? c(px + 0.5, py + 0.5) : c;
      this.blend(px, py, col, cov);
    }
  }
  circle(cx, cy, r, c, a = 1) {
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(this.w - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(this.h - 1, Math.ceil(cy + r + 1));
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const cov = clamp(r + 0.5 - Math.hypot(px + 0.5 - cx, py + 0.5 - cy), 0, 1) * a;
      if (cov <= 0) continue;
      const col = typeof c === 'function' ? c(px + 0.5, py + 0.5) : c;
      this.blend(px, py, col, cov);
    }
  }
  ellipse(cx, cy, rx, ry, c, a = 1) {
    const x0 = Math.max(0, Math.floor(cx - rx - 1)), x1 = Math.min(this.w - 1, Math.ceil(cx + rx + 1));
    const y0 = Math.max(0, Math.floor(cy - ry - 1)), y1 = Math.min(this.h - 1, Math.ceil(cy + ry + 1));
    const minR = Math.min(rx, ry);
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const nx = (px + 0.5 - cx) / rx, ny = (py + 0.5 - cy) / ry;
      const sd = (Math.hypot(nx, ny) - 1) * minR;
      const cov = clamp(0.5 - sd, 0, 1) * a;
      if (cov <= 0) continue;
      const col = typeof c === 'function' ? c(px + 0.5, py + 0.5) : c;
      this.blend(px, py, col, cov);
    }
  }
  strokeCircle(cx, cy, r, thick, c, a = 1) {
    const outer = r + thick / 2, inner = Math.max(0, r - thick / 2);
    const x0 = Math.max(0, Math.floor(cx - outer - 1)), x1 = Math.min(this.w - 1, Math.ceil(cx + outer + 1));
    const y0 = Math.max(0, Math.floor(cy - outer - 1)), y1 = Math.min(this.h - 1, Math.ceil(cy + outer + 1));
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
      const cov = clamp(outer + 0.5 - d, 0, 1) - clamp(inner + 0.5 - d, 0, 1);
      if (cov <= 0) continue;
      const col = typeof c === 'function' ? c(px + 0.5, py + 0.5) : c;
      this.blend(px, py, col, clamp(cov, 0, 1) * a);
    }
  }
  glow(cx, cy, r, c, strength = 0.15) {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.h - 1, Math.ceil(cy + r));
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const t = 1 - Math.hypot(px + 0.5 - cx, py + 0.5 - cy) / r;
      if (t > 0) this.blend(px, py, c, strength * t * t);
    }
  }
  line(x1, y1, x2, y2, thick, c, a = 1) {
    const half = thick / 2;
    const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - half - 1)), x3 = Math.min(this.w - 1, Math.ceil(Math.max(x1, x2) + half + 1));
    const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - half - 1)), y3 = Math.min(this.h - 1, Math.ceil(Math.max(y1, y2) + half + 1));
    const vx = x2 - x1, vy = y2 - y1, len2 = vx * vx + vy * vy || 1;
    for (let py = y0; py <= y3; py++) for (let px = x0; px <= x3; px++) {
      const wx = px + 0.5 - x1, wy = py + 0.5 - y1;
      const t = clamp((wx * vx + wy * vy) / len2, 0, 1);
      const dist = Math.hypot(wx - vx * t, wy - vy * t);
      const cov = clamp(half + 0.5 - dist, 0, 1) * a;
      if (cov <= 0) continue;
      const col = typeof c === 'function' ? c(px + 0.5, py + 0.5) : c;
      this.blend(px, py, col, cov);
    }
  }
  // Draw a glyph-stroke text line. Returns measured width.
  text(str, x, y, size, color, opts = {}) {
    const s = String(str == null ? '' : str).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const weight = opts.weight == null ? 0.17 : opts.weight;
    const unit = size / 6;
    const stroke = Math.max(1.1, size * weight);
    const chars = [...s].map(ch => G[ch] || G['?']);
    let width = 0;
    for (const g of chars) width += (g.w + 1.7) * unit;
    if (width) width -= 1.7 * unit;
    let cx = opts.align === 'center' ? x - width / 2 : opts.align === 'right' ? x - width : x;
    const alpha = opts.alpha == null ? 1 : opts.alpha;
    const limit = opts.maxWidth;
    let scale = 1;
    if (limit && width > limit) { scale = limit / width; width = limit; }
    for (let ci = 0; ci < chars.length; ci++) {
      const g = chars[ci];
      for (const poly of g.p) {
        for (let i = 0; i + 1 < poly.length; i++) {
          const a = poly[i], b = poly[i + 1];
          this.line(cx + a[0] * unit * scale, y + a[1] * unit * scale, cx + b[0] * unit * scale, y + b[1] * unit * scale, stroke * scale, color, alpha);
        }
      }
      cx += (g.w + 1.7) * unit * scale;
    }
    return width;
  }
  measure(str, size) {
    const s = String(str == null ? '' : str).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const unit = size / 6;
    let width = 0;
    for (const ch of s) width += ((G[ch] || G['?']).w + 1.7) * unit;
    return width ? width - 1.7 * unit : 0;
  }
}

// ---------- PNG encode / decode ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(cv) {
  const W = cv.w, H = cv.h;
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    const row = y * (W * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < W; x++) {
      const si = (y * W + x) * 3, di = row + 1 + x * 4;
      raw[di] = clamp(Math.round(cv.buf[si]), 0, 255);
      raw[di + 1] = clamp(Math.round(cv.buf[si + 1]), 0, 255);
      raw[di + 2] = clamp(Math.round(cv.buf[si + 2]), 0, 255);
      raw[di + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

// Decode an 8-bit non-interlaced PNG (RGB / RGBA / gray / gray+alpha) into RGBA.
function decodePNG(buf) {
  if (!buf || buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let pos = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0;
  const idat = [];
  let palette = null;
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (!w || !h || depth !== 8 || interlace !== 0) return null;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!channels) return null;
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(idat)); } catch { return null; }
  const stride = w * channels;
  if (raw.length < (stride + 1) * h) return null;
  const out = new Uint8Array(w * h * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  for (let y = 0; y < h; y++) {
    const row = y * (stride + 1);
    const filter = raw[row];
    for (let i = 0; i < stride; i++) {
      const x = raw[row + 1 + i];
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v;
      if (filter === 0) v = x;
      else if (filter === 1) v = x + a;
      else if (filter === 2) v = x + b;
      else if (filter === 3) v = x + ((a + b) >> 1);
      else if (filter === 4) v = x + paeth(a, b, c);
      else return null;
      cur[i] = v & 0xff;
    }
    for (let px = 0; px < w; px++) {
      const si = px * channels, di = (y * w + px) * 4;
      if (ctype === 6) { out[di] = cur[si]; out[di + 1] = cur[si + 1]; out[di + 2] = cur[si + 2]; out[di + 3] = cur[si + 3]; }
      else if (ctype === 2) { out[di] = cur[si]; out[di + 1] = cur[si + 1]; out[di + 2] = cur[si + 2]; out[di + 3] = 255; }
      else if (ctype === 4) { out[di] = out[di + 1] = out[di + 2] = cur[si]; out[di + 3] = cur[si + 1]; }
      else if (ctype === 0) { out[di] = out[di + 1] = out[di + 2] = cur[si]; out[di + 3] = 255; }
      else if (ctype === 3 && palette) {
        const pi = cur[si] * 3;
        out[di] = palette[pi]; out[di + 1] = palette[pi + 1]; out[di + 2] = palette[pi + 2]; out[di + 3] = 255;
      }
    }
    prev.set(cur);
  }
  return { width: w, height: h, data: out };
}

// ---------- avatar compositing ----------
function hashHue(str) {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % 360;
}
function hsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
function drawAvatarImage(cv, img, cx, cy, R) {
  const x0 = Math.max(0, Math.floor(cx - R - 1)), x1 = Math.min(cv.w - 1, Math.ceil(cx + R + 1));
  const y0 = Math.max(0, Math.floor(cy - R - 1)), y1 = Math.min(cv.h - 1, Math.ceil(cy + R + 1));
  const aw = img.width, ah = img.height, d = img.data;
  const scale = Math.max((2 * R) / aw, (2 * R) / ah);
  const sample = (u, v, ch) => {
    if (u < 0 || v < 0 || u > aw - 1 || v > ah - 1) return 0;
    const ux = Math.floor(u), uy = Math.floor(v), fx = u - ux, fy = v - uy;
    const x2 = Math.min(aw - 1, ux + 1), y2 = Math.min(ah - 1, uy + 1);
    const p = (xx, yy) => d[(yy * aw + xx) * 4 + ch];
    return (p(ux, uy) * (1 - fx) + p(x2, uy) * fx) * (1 - fy) + (p(ux, y2) * (1 - fx) + p(x2, y2) * fx) * fy;
  };
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const dx = px + 0.5 - cx, dy = py + 0.5 - cy;
    const dist = Math.hypot(dx, dy) - R;
    const cov = clamp(0.5 - dist, 0, 1);
    if (cov <= 0) continue;
    const u = dx / scale + aw / 2, v = dy / scale + ah / 2;
    const a = (sample(u, v, 3) / 255) * cov;
    if (a <= 0) continue;
    cv.blend(px, py, [sample(u, v, 0), sample(u, v, 1), sample(u, v, 2)], a);
  }
}
function drawInitials(cv, name, cx, cy, R) {
  const hue = hashHue(name);
  const cA = hsl(hue, 0.45, 0.36), cB = hsl((hue + 42) % 360, 0.55, 0.2);
  cv.circle(cx, cy, R, (x, y) => mix(cA, cB, clamp((y - (cy - R)) / (2 * R), 0, 1)));
  const initials = String(name || '?').trim().split(/\s+/).map(s => s[0] || '').join('').slice(0, 2) || '?';
  const size = 46;
  const w = cv.measure(initials, size);
  cv.text(initials, cx - w / 2, cy - size / 2, size, [255, 255, 255], { weight: 0.2, alpha: 0.95 });
}

// ---------- small vector icons ----------
function drawIcon(cv, kind, cx, cy, color) {
  cv.circle(cx, cy, 16, color, 0.12);
  cv.strokeCircle(cx, cy, 16, 1.2, color, 0.35);
  const c = color;
  if (kind === 'coin') {
    cv.strokeCircle(cx, cy, 7.4, 2, c);
    const w = cv.measure('$', 11);
    cv.text('$', cx - w / 2, cy - 5.5, 11, c, { weight: 0.22 });
  } else if (kind === 'bank') {
    cv.line(cx - 9, cy - 2, cx, cy - 8, 2, c);
    cv.line(cx, cy - 8, cx + 9, cy - 2, 2, c);
    cv.line(cx - 9, cy - 2, cx + 9, cy - 2, 1.8, c);
    for (const dx of [-5.5, 0, 5.5]) cv.line(cx + dx, cy - 0.5, cx + dx, cy + 6, 2, c);
    cv.line(cx - 8.5, cy + 8, cx + 8.5, cy + 8, 2, c);
  } else if (kind === 'star') {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 === 0 ? 9 : 4;
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
    }
    for (let i = 0; i < 10; i++) cv.line(pts[i][0], pts[i][1], pts[(i + 1) % 10][0], pts[(i + 1) % 10][1], 1.8, c);
  } else if (kind === 'house') {
    cv.line(cx - 9, cy - 1, cx, cy - 9, 2.2, c);
    cv.line(cx, cy - 9, cx + 9, cy - 1, 2.2, c);
    cv.line(cx - 6.5, cy - 1.5, cx - 6.5, cy + 8, 2, c);
    cv.line(cx + 6.5, cy - 1.5, cx + 6.5, cy + 8, 2, c);
    cv.line(cx - 6.5, cy + 8, cx + 6.5, cy + 8, 2, c);
    cv.line(cx - 2, cy + 8, cx - 2, cy + 2.5, 1.8, c);
    cv.line(cx + 2, cy + 8, cx + 2, cy + 2.5, 1.8, c);
  } else if (kind === 'shop') {
    cv.line(cx - 9, cy - 3, cx + 9, cy - 3, 2, c);
    cv.line(cx - 7, cy - 8, cx + 7, cy - 8, 2, c);
    cv.line(cx - 7, cy - 8, cx - 9, cy - 3, 1.8, c);
    cv.line(cx + 7, cy - 8, cx + 9, cy - 3, 1.8, c);
    cv.line(cx - 7, cy - 2, cx - 7, cy + 8, 2, c);
    cv.line(cx + 7, cy - 2, cx + 7, cy + 8, 2, c);
    cv.line(cx - 7, cy + 8, cx + 7, cy + 8, 2, c);
    cv.line(cx - 2.5, cy + 8, cx - 2.5, cy + 2, 1.8, c);
    cv.line(cx + 2.5, cy + 8, cx + 2.5, cy + 2, 1.8, c);
  } else if (kind === 'chart') {
    cv.line(cx - 7, cy + 7, cx - 7, cy + 1, 3, c);
    cv.line(cx, cy + 7, cx, cy - 5, 3, c);
    cv.line(cx + 7, cy + 7, cx + 7, cy - 2, 3, c);
    cv.line(cx - 10, cy + 9, cx + 10, cy + 9, 1.6, c);
  }
}

// ---------- main renderer ----------
// Layout rhythm (900x620):
//   header  y 32..153   name → 22px → badges → 22-24px → title / ECONOMY PROFILE
//   avatar  centre (112, 104) r 72, gold ring → bottom ~186
//   divider y 212
//   tiles   row 1: y 236..386, row 2: y 410..560 (tile 256x150, grid gap 26 x 24)
//   footer  y 578
// Inside each tile: 22px padding · icon+label row (y+22..54) · 18px gap ·
//   value (y+72..104) · 17px gap · subtitle (y+121..132.5) · 17.5px bottom padding.
function renderProfileCard(d) {
  const W = 900, H = 620;
  const cv = new CardCanvas(W, H, hex('#0b0d11'));

  // soft ambient glows
  cv.glow(120, 70, 340, hex('#f0b232'), 0.10);
  cv.glow(820, 560, 320, hex('#2ecc71'), 0.05);

  // card panel
  cv.roundRect(14, 14, W - 28, H - 28, 24, hex('#12151b'));
  cv.strokeRoundRect(14, 14, W - 28, H - 28, 24, 1.5, hex('#232a35'));

  // ---------- top header: avatar + name + pills + subtitle, weekly graph on the right ----------
  const ax = 112, ay = 104, R = 72;
  cv.glow(ax, ay, R + 34, hex('#f0b232'), 0.16);
  if (d.avatar) drawAvatarImage(cv, d.avatar, ax, ay, R);
  else drawInitials(cv, d.username || '?', ax, ay, R);
  cv.strokeCircle(ax, ay, R + 1.5, 3.5, hex('#12151b'));
  cv.strokeCircle(ax, ay, R + 5, 5, (x, y) => {
    const t = clamp((y - (ay - R - 8)) / (2 * R + 16), 0, 1);
    return mix(hex('#ffe6a3'), hex('#c98a2e'), t);
  });
  cv.strokeCircle(ax, ay, R + 9.5, 1.5, hex('#f0b232'), 0.35);

  // header rhythm: name (y 32..66) → 22px gap → pills (y 88..116) → 22-24px gap → subtitle (y 138..153)
  const nameX = 216, nameY = 32;
  const name = String(d.username || 'Player');
  let nameSize = 34;
  const maxNameW = 380;
  if (cv.measure(name, nameSize) > maxNameW) {
    nameSize = Math.max(18, Math.floor(nameSize * (maxNameW / cv.measure(name, nameSize))));
  }
  cv.text(name, nameX, nameY, nameSize, hex('#f4f6fa'), { weight: 0.2, maxWidth: maxNameW });

  // pills row: RANK + TOTAL EARNED with a 14px horizontal gap between the badges
  const pillY = 88, pillH = 28, pillGap = 14, pillPadX = 13;
  const drawPill = (px, label, col, bgA, bdA) => {
    const size = 13;
    const tw = cv.measure(label, size);
    const pw = tw + pillPadX * 2;
    cv.roundRect(px, pillY, pw, pillH, pillH / 2, col, bgA);
    cv.strokeRoundRect(px, pillY, pw, pillH, pillH / 2, 1.2, col, bdA);
    cv.text(label, px + pillPadX, pillY + (pillH - size) / 2, size, col, { weight: 0.19 });
    return pw;
  };
  const rankLabel = `RANK #${d.rank || '-'}`;
  const rw = drawPill(nameX, rankLabel, hex('#ff5d68'), 0.12, 0.5);
  const earnedLabel = `EARNED ${d.totalEarnedLabel || '0$'}`;
  const ex = nameX + rw + pillGap;
  const maxPillRight = 596;
  if (ex + cv.measure(earnedLabel, 13) + pillPadX * 2 <= maxPillRight) {
    drawPill(ex, earnedLabel, hex('#f0b232'), 0.10, 0.38);
  }

  // subtitle: player title, or the ECONOMY PROFILE label
  if (d.title) {
    cv.text(String(d.title), nameX, 138, 14, hex('#f5c451'), { weight: 0.18, maxWidth: 380 });
  } else {
    cv.text('ECONOMY PROFILE', nameX, 140, 12, hex('#6f7a8c'), { weight: 0.16 });
  }

  // weekly activity graph (top-right)
  const gx0 = 612, gx1 = 862, gBaseY = 166, gMaxH = 84;
  const weekly = Array.isArray(d.weekly) && d.weekly.length ? d.weekly.slice(-7) : [];
  cv.text('WEEKLY ACTIVITY', gx1, 40, 11, hex('#7c8799'), { align: 'right', weight: 0.17 });
  cv.line(gx0, gBaseY + 1, gx1, gBaseY + 1, 1.2, hex('#232a35'));
  if (weekly.length) {
    const vals = weekly.map(w => Math.max(0, Number(w.value) || 0));
    const max = Math.max(1, ...vals);
    const slot = (gx1 - gx0) / weekly.length;
    const bw = Math.min(20, slot - 14);
    weekly.forEach((w, i) => {
      const v = vals[i];
      const cx = gx0 + slot * i + slot / 2;
      const bh = v > 0 ? Math.max(6, Math.round((v / max) * gMaxH)) : 3;
      const isToday = i === weekly.length - 1;
      const grad = (x, y) => {
        const t = clamp((y - (gBaseY - bh)) / Math.max(1, bh), 0, 1);
        return isToday ? mix(hex('#ffe9a8'), hex('#e3a13a'), t) : mix(hex('#e7b24c'), hex('#8a6220'), t);
      };
      cv.roundRect(cx - bw / 2, gBaseY - bh, bw, bh, Math.min(5, bh / 2), grad);
      if (v > 0 && isToday) cv.glow(cx, gBaseY - bh, bw, hex('#ffd978'), 0.25);
      cv.text(String(w.label || ''), cx, gBaseY + 14, 11, isToday ? hex('#e8edf5') : hex('#7c8799'), { align: 'center', weight: 0.16 });
    });
  }

  cv.line(40, 212, 860, 212, 1.4, hex('#232a35'));

  // ---------- stat tiles ----------
  const tiles = [
    { icon: 'coin', color: hex('#f0b232'), label: 'CASH', value: d.cashLabel, sub: 'WALLET' },
    { icon: 'bank', color: hex('#6aa8ff'), label: 'BANK', value: d.bankLabel, sub: 'SAFE BALANCE' },
    { icon: 'star', color: hex('#ffd166'), label: 'NET WORTH', value: d.netLabel, sub: 'CASH + BANK + RESALE', highlight: true },
    { icon: 'house', color: hex('#72de8c'), label: 'PROPERTIES', value: d.propertyResaleLabel, sub: `${d.propertyCount || 0} OWNED · 55% RESALE` },
    { icon: 'shop', color: hex('#c79bff'), label: 'PASSIVE INCOME', value: d.passiveResaleLabel, sub: `${d.passiveCount || 0} OWNED · 55% RESALE` },
    { icon: 'chart', color: hex('#5ad1c8'), label: 'HOURLY INCOME', value: d.hourlyLabel, sub: 'PASSIVE PAYOUT / HOUR' }
  ];
  const tw = 256, th = 150, gapX = 26, gapY = 24;
  const tx0 = 40, ty0 = 236;
  const padX = 22;            // left/right inner padding
  const iconCx = 38, iconCy = 38; // icon centre inside the tile (top padding ~22px)
  const labelY = 32;          // icon+label row: y+22 .. y+54
  const valueY = 72;          // 18px below the icon row → value y+72 .. y+104
  const subY = 121;           // 17px below the value → subtitle y+121 .. y+132.5
  tiles.forEach((t, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = tx0 + col * (tw + gapX), y = ty0 + row * (th + gapY);
    if (t.highlight) {
      cv.glow(x + tw / 2, y + th / 2, tw * 0.62, hex('#f0b232'), 0.10);
      cv.roundRect(x, y, tw, th, 18, hex('#221c0f'));
      cv.strokeRoundRect(x, y, tw, th, 18, 1.8, (px, py) => {
        const tt = clamp((px - x + py - y) / (tw + th), 0, 1);
        return mix(hex('#ffd978'), hex('#b77a22'), tt);
      });
    } else {
      cv.roundRect(x, y, tw, th, 18, hex('#171b22'));
      cv.strokeRoundRect(x, y, tw, th, 18, 1.4, hex('#252c37'));
    }
    drawIcon(cv, t.icon, x + iconCx, y + iconCy, t.color);
    cv.text(t.label, x + 62, y + labelY, 12, t.highlight ? hex('#f0c060') : hex('#8c97a9'), { weight: 0.18, maxWidth: tw - 62 - 18 });
    let size = 32;
    const maxValW = tw - padX * 2;
    while (size > 16 && cv.measure(t.value || '0$', size) > maxValW) size -= 1;
    cv.text(t.value || '0$', x + padX, y + valueY, size, t.highlight ? hex('#ffe08a') : hex('#f3f6fa'), { weight: 0.21, maxWidth: maxValW });
    if (t.sub) cv.text(t.sub, x + padX, y + subY, 11.5, hex('#778295'), { weight: 0.15, maxWidth: maxValW });
  });

  // footer
  cv.text('NET WORTH = CASH + BANK + PROPERTY RESALE + PASSIVE RESALE (55% EACH)', W / 2, 578, 12, hex('#6f7a8c'), { align: 'center', weight: 0.16 });

  return encodePNG(cv);
}

// ---------- classic `.bal` banner: night-island pixel-art picture (animated) ----------
// The banner files are generated ahead of time from the reference artwork by
// `tools/make-bal-banner.js` (which reads assets/bal-banner-src.png) and are
// committed with the bot:
//   assets/bal-banner.gif — 1200x420 looping GIF89a, 12 frames (~1.3s loop):
//       rippling lake + wobbling reflections, flowing waterfall, twinkling
//       stars and drifting fireflies
//   assets/bal-banner.png — 1200x420 static frame-0 fallback (full colour)
// Both are read once and cached in memory; nothing is rendered per request.
const BANNER_GIF_FILE = path.join(__dirname, '..', 'assets', 'bal-banner.gif');
const BANNER_PNG_FILE = path.join(__dirname, '..', 'assets', 'bal-banner.png');
let bannerGifCache = null, bannerPngCache = null;

function renderProfileBanner() {
  if (!bannerGifCache) bannerGifCache = fs.readFileSync(BANNER_GIF_FILE);
  return bannerGifCache;
}

function renderProfileBannerPNG() {
  if (!bannerPngCache) bannerPngCache = fs.readFileSync(BANNER_PNG_FILE);
  return bannerPngCache;
}

module.exports = {
  renderProfileCard, renderProfileBanner, renderProfileBannerPNG,
  encodePNG, decodePNG, CardCanvas, GLYPHS: G
};
