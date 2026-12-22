// Rendered `.bal` profile card — zero dependencies, pure Node (zlib + fetch).
// Layout: big circular avatar + username on top, weekly activity bars on the
// right, then stat tiles (Cash, Bank, Net worth, Properties, Passive, Hourly).
const zlib = require('zlib');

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
  '%': { w: 4, p: [[[0, 6], [4, 0]], [[1.1, 0.2], [1.9, 0.2], [1.9, 1.7], [1.1, 1.7], [1.1, 0.2]], [[2.1, 4.3], [2.9, 4.3], [2.9, 5.8], [2.1, 5.8], [2.1, 4.3]]] },
  '(': { w: 2, p: [[[1.6, 0], [0.5, 1.6], [0.5, 4.4], [1.6, 6]]] },
  ')': { w: 2, p: [[[0.4, 0], [1.5, 1.6], [1.5, 4.4], [0.4, 6]]] },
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

// ---------- classic `.bal` banner: animated pixel-art night island ----------
// Original pixel-art scene drawn on a 300x105 logical canvas and upscaled 4x to
// 1200x420: starry navy sky, glowing moon, drifting clouds, mountains, an island
// with round trees and a waterfall, a lake with shimmering reflections and a
// dark foreground bank. Every element animates on a seamless 12-frame loop and
// is encoded as a looping GIF89a (zero dependencies, built-in LZW + median-cut
// palette); a static PNG of frame 0 is kept as a fallback.
const BANNER_W = 300, BANNER_H = 105, BANNER_SCALE = 4, BANNER_FRAMES = 12, BANNER_DELAY_CS = 11;
const hexc = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const BANNER_PAL = {
  skyTop: hexc('#060f26'), skyMid: hexc('#0c1d43'), skyLow: hexc('#173461'),
  cloudDark: hexc('#14274c'), cloud: hexc('#213c6a'), cloudLight: hexc('#30558a'),
  mtnFar: hexc('#172b52'), mtnMid: hexc('#1f3a66'), snow: hexc('#4a6a98'), snowHi: hexc('#7c9cc4'),
  isleDark: hexc('#143a2c'), isle: hexc('#1f5a40'), isleLight: hexc('#2c7550'), isleHi: hexc('#46a066'),
  treeDark: hexc('#1a4f38'), tree: hexc('#2b8052'), treeHi: hexc('#4fae69'), treeHi2: hexc('#7ed88d'),
  trunk: hexc('#3b2a24'), trunkDark: hexc('#271b17'),
  waterTop: hexc('#1c4379'), water: hexc('#173766'), waterDeep: hexc('#102a55'), waterBottom: hexc('#0a1c3c'),
  ripple: hexc('#356aa6'), rippleHi: hexc('#5b93c8'),
  fall: hexc('#7fc8ec'), fallHi: hexc('#dff5ff'), fallMid: hexc('#4d97c7'),
  moon: hexc('#eaf6ff'), moonShade: hexc('#bcdcf4'), moonCrate: hexc('#9fc2df'),
  star: hexc('#cfe4ff'), starDim: hexc('#8fa9d6'),
  fg: hexc('#050d1c'), fgGrass: hexc('#0a1d2e'), fgGrass2: hexc('#10293b')
};

function drawBannerFrame(cv, t) {
  const P = BANNER_PAL, W = BANNER_W, H = BANNER_H;
  const ph = Math.PI * 2 * (t % BANNER_FRAMES) / BANNER_FRAMES; // loop phase 0..2π
  const wave = k => 0.5 + 0.5 * Math.sin(ph * k);

  // deterministic PRNG — same sequence every frame keeps static geometry identical
  let seed = 20261222;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  // ---- sky gradient (banded for pixel-art feel) ----
  for (let y = 0; y < 72; y++) {
    const tt = y / 72;
    const c = tt < 0.5 ? [
      Math.round(P.skyTop[0] + (P.skyMid[0] - P.skyTop[0]) * (tt / 0.5)),
      Math.round(P.skyTop[1] + (P.skyMid[1] - P.skyTop[1]) * (tt / 0.5)),
      Math.round(P.skyTop[2] + (P.skyMid[2] - P.skyTop[2]) * (tt / 0.5))
    ] : [
      Math.round(P.skyMid[0] + (P.skyLow[0] - P.skyMid[0]) * ((tt - 0.5) / 0.5)),
      Math.round(P.skyMid[1] + (P.skyLow[1] - P.skyMid[1]) * ((tt - 0.5) / 0.5)),
      Math.round(P.skyMid[2] + (P.skyLow[2] - P.skyMid[2]) * ((tt - 0.5) / 0.5))
    ];
    cv.rect(0, y, W, 1, c);
  }

  // ---- stars (twinkling) ----
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(rnd() * W), y = Math.floor(rnd() * 58);
    const bright = rnd();
    const tw = 0.66 + 0.34 * Math.sin(ph * 2 + i * 1.7);
    cv.px(x, y, bright > 0.72 ? P.star : P.starDim, (0.35 + bright * 0.6) * tw);
  }
  // cross sparkles (pulsing)
  const sparkles = [[34, 10, 1], [96, 22, 1], [142, 7, 2], [186, 17, 1], [274, 47, 1], [70, 45, 1], [228, 8, 1], [12, 34, 1]];
  sparkles.forEach(([sx, sy, s], i) => {
    const tw = 0.55 + 0.45 * Math.sin(ph * 2 + i * 1.1);
    cv.px(sx, sy, P.star, 1);
    for (let k = 1; k <= s; k++) {
      cv.px(sx - k, sy, P.star, 0.55 * tw); cv.px(sx + k, sy, P.star, 0.55 * tw);
      cv.px(sx, sy - k, P.star, 0.55 * tw); cv.px(sx, sy + k, P.star, 0.55 * tw);
    }
  });

  // ---- moon (top right, soft breathing halo) ----
  const mx = 252, my = 15;
  const halo = 0.72 + 0.28 * Math.sin(ph);
  cv.disc(mx, my, 14, hexc('#8fb8dc'), 0.06 * halo);
  cv.disc(mx, my, 12, hexc('#a9cdea'), 0.09 * halo);
  cv.disc(mx, my, 10, hexc('#c4e0f5'), 0.14 * halo);
  cv.disc(mx, my, 8, P.moonShade, 0.55);
  cv.disc(mx, my, 7, P.moon, 1);
  cv.disc(mx + 2.5, my + 2, 4, P.moonShade, 0.55);
  cv.disc(mx - 2, my - 2, 3.6, P.moon, 1);
  cv.px(mx - 3, my - 4, hexc('#ffffff'), 0.9); cv.px(mx - 2, my - 5, hexc('#ffffff'), 0.9);
  cv.px(mx + 2, my + 1, P.moonCrate, 0.8); cv.px(mx + 3, my + 2, P.moonCrate, 0.7); cv.px(mx - 1, my + 3, P.moonCrate, 0.6);

  // ---- clouds (gently swaying; shape is anchored to base x so it drifts, not morphs) ----
  const cloud = (bx, y, w, dense, dx) => {
    const x = bx + dx;
    for (let i = 0; i < w; i += 2) {
      const wv = Math.abs(Math.sin((i + bx * 0.7) * 0.24)) * 2.6 * dense;
      const hgt = 2 + Math.round(wv) + ((Math.floor(i / 2) + bx) % 4 === 0 ? 1 : 0);
      cv.rect(x + i, Math.round(y - hgt), 2, hgt + 2, P.cloud, 0.92);
      cv.rect(x + i, Math.round(y - hgt), 2, 1, P.cloudLight, 0.85);
    }
    cv.rect(x - 3, y + 1, w + 6, 1, P.cloudDark, 0.85);
    cv.rect(x + 2, y + 2, w - 6, 1, P.cloudDark, 0.55);
  };
  cloud(6, 27, 64, 1.1, Math.round(Math.sin(ph) * 9));
  cloud(48, 36, 36, 0.8, Math.round(Math.sin(ph + 1.2) * 7));
  cloud(196, 43, 54, 1.0, Math.round(Math.sin(ph + 2.4) * 10));
  cloud(258, 34, 34, 0.8, Math.round(Math.sin(ph + 0.6) * 8));
  cloud(118, 13, 30, 0.6, Math.round(Math.sin(ph + 3.1) * 6));
  cloud(0, 48, 28, 0.6, Math.round(Math.sin(ph + 4.2) * 5));

  // ---- mountains (far range) ----
  const mountain = (px, peakY, halfW, baseY, col, snowCol) => {
    cv.poly([[px - halfW, baseY], [px, peakY], [px + halfW, baseY]], col);
    const sh = Math.max(3, Math.round(halfW * 0.28));
    cv.poly([[px, peakY], [px - sh, peakY + sh * 1.15], [px - sh * 0.35, peakY + sh * 0.75], [px, peakY + sh * 1.05], [px + sh * 0.45, peakY + sh * 0.8], [px + sh, peakY + sh * 1.15]], snowCol);
  };
  mountain(26, 49, 34, 70, P.mtnFar, P.snow);
  mountain(84, 44, 40, 70, P.mtnFar, P.snow);
  mountain(140, 52, 30, 70, P.mtnFar, P.snow);
  mountain(252, 46, 36, 70, P.mtnFar, P.snow);
  mountain(300, 40, 28, 70, P.mtnFar, P.snow);
  mountain(56, 57, 30, 70, P.mtnMid, P.snowHi);
  mountain(112, 58, 26, 70, P.mtnMid, P.snowHi);
  mountain(278, 55, 26, 70, P.mtnMid, P.snowHi);
  // ridge light edges
  cv.line(26, 49, 8, 66, P.snow, 0.18);
  cv.line(84, 44, 62, 68, P.snow, 0.2);
  cv.line(252, 46, 232, 68, P.snow, 0.16);

  // ---- lake base ----
  const WATER_Y = 70;
  for (let y = WATER_Y; y < H; y++) {
    const tt = (y - WATER_Y) / (H - WATER_Y);
    const c = tt < 0.35 ? [
      Math.round(P.waterTop[0] + (P.water[0] - P.waterTop[0]) * (tt / 0.35)),
      Math.round(P.waterTop[1] + (P.water[1] - P.waterTop[1]) * (tt / 0.35)),
      Math.round(P.waterTop[2] + (P.water[2] - P.waterTop[2]) * (tt / 0.35))
    ] : tt < 0.7 ? [
      Math.round(P.water[0] + (P.waterDeep[0] - P.water[0]) * ((tt - 0.35) / 0.35)),
      Math.round(P.water[1] + (P.waterDeep[1] - P.water[1]) * ((tt - 0.35) / 0.35)),
      Math.round(P.water[2] + (P.waterDeep[2] - P.water[2]) * ((tt - 0.35) / 0.35))
    ] : [
      Math.round(P.waterDeep[0] + (P.waterBottom[0] - P.waterDeep[0]) * ((tt - 0.7) / 0.3)),
      Math.round(P.waterDeep[1] + (P.waterBottom[1] - P.waterDeep[1]) * ((tt - 0.7) / 0.3)),
      Math.round(P.waterDeep[2] + (P.waterBottom[2] - P.waterDeep[2]) * ((tt - 0.7) / 0.3))
    ];
    cv.rect(0, y, W, 1, c);
  }
  // horizon shimmer line (pulsing)
  cv.rect(0, WATER_Y, W, 1, P.rippleHi, 0.28 + 0.16 * wave(1));

  // ---- helpers for rounded land masses ----
  const hill = (cx, baseY, rx, ry, col, a = 1) => {
    for (let y = Math.max(0, Math.round(baseY - ry)); y <= baseY; y++) {
      for (let x = Math.round(cx - rx); x <= Math.max(0, Math.round(cx + rx)); x++) {
        const nx = (x - cx) / rx, ny = (y - baseY) / ry;
        if (nx * nx + ny * ny <= 1) cv.px(x, y, col, a);
      }
    }
  };
  const tree = (cx, baseY, r, sd) => {
    // trunk
    cv.rect(cx - 1, Math.round(baseY - r * 1.05), 2, Math.round(r * 1.1), P.trunk);
    cv.rect(cx - 1, Math.round(baseY - r * 1.05), 1, Math.round(r * 1.1), P.trunkDark);
    // canopy layers (pixel discs), lifted so the trunk stays visible
    cv.disc(cx, baseY - r * 1.5, r, P.treeDark);
    cv.disc(cx - r * 0.22, baseY - r * 1.6, r * 0.86, P.tree);
    cv.disc(cx - r * 0.34, baseY - r * 1.78, r * 0.58, P.treeHi);
    // dither highlights / dark clumps
    let s = sd || 1;
    for (let i = 0; i < r * 3; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const ang = (s % 360) * Math.PI / 180, rr = ((s >> 5) % 100) / 100 * r * 0.8;
      const hx = Math.round(cx - r * 0.28 + Math.cos(ang) * rr), hy = Math.round(baseY - r * 1.7 + Math.sin(ang) * rr);
      cv.px(hx, hy, i % 3 === 0 ? P.treeHi2 : P.treeHi, 0.75);
    }
    for (let i = 0; i < r * 1.6; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const hx = Math.round(cx - r * 0.5 + ((s >> 4) % 100) / 100 * r * 1.1);
      const hy = Math.round(baseY - r * 1.07 + ((s >> 9) % 100) / 100 * r * 0.38);
      cv.px(hx, hy, P.treeDark, 0.85);
    }
  };
  const bush = (cx, cy, r, col, hi) => {
    cv.disc(cx, cy, r, P.treeDark);
    cv.disc(cx - 0.4, cy - 0.5, Math.max(1, r - 1.2), col);
    if (hi) cv.px(Math.round(cx - 1), Math.round(cy - 1), hi, 0.9);
  };

  // ---- left small island ----
  hill(28, 71, 46, 11, P.isleDark);
  hill(30, 70, 38, 8, P.isle);
  hill(24, 69, 26, 5, P.isleLight);
  hill(14, 68.5, 12, 2.6, P.isleHi);
  tree(22, 69, 4.2, 11);
  tree(38, 69.5, 3.2, 23);
  tree(8, 70, 2.8, 37);
  bush(48, 69.5, 2.2, P.tree, P.treeHi);
  bush(54, 70, 1.6, P.tree, null);

  // ---- main island ----
  hill(196, 72, 100, 27, P.isleDark);
  hill(186, 72, 82, 23, P.isle);
  hill(232, 72, 56, 19, P.isle);
  hill(162, 71, 46, 16, P.isleLight);
  hill(212, 68, 40, 16, P.isleLight);
  hill(252, 72, 34, 12, P.isleLight);
  hill(150, 69, 20, 8, P.isleHi);
  hill(204, 63, 22, 10, P.isleHi);
  hill(246, 70, 16, 6, P.isleHi);
  hill(120, 72, 20, 7, P.isle);
  hill(120, 71, 14, 4, P.isleLight);

  // cliff shadow under island edge
  for (let x = 96; x < 296; x++) {
    for (let k = 0; k < 3; k++) {
      const yy = 72 + k;
      cv.px(x, yy, P.isleDark, 0.55 - k * 0.14);
    }
  }

  // ---- waterfall (flowing: highlight bands travel down, stream wobbles) ----
  // dark rock notch around the stream
  cv.rect(195, 61, 3, 11, P.isleDark, 0.85);
  cv.rect(204, 64, 2, 8, P.isleDark, 0.85);
  for (let y = 60; y <= 72; y++) {
    const wob = Math.round(Math.sin(y * 0.9 + ph * 2) * 1.0);
    const x = 199 + Math.round((y - 60) * 0.12) + wob;
    const flow = ((y + t * 2) % 6 + 6) % 6;
    cv.rect(x, y, 5, 1, P.fallMid, 0.9);
    cv.rect(x + 1, y, 3, 1, flow < 2 ? P.fallHi : P.fall, 1);
    cv.rect(x + 2, y, 1, 1, P.fallHi, flow < 3 ? 1 : 0.78);
    if (y % 3 === 0) cv.px(x + (flow < 3 ? 4 : 0), y, P.fallHi, 0.85);
  }
  // foam fan at the base (bubbles churn)
  for (let x = 193; x <= 211; x++) {
    const peak = 1 - Math.abs(x - 202) / 10;
    const maxY = 72 + Math.round(peak * 2);
    for (let y = 71; y <= maxY; y++) {
      if ((x * 3 + y + t) % 4 === 0) continue;
      cv.px(x, y, (x + y + t) % 2 ? P.fallHi : P.fall, 0.65 + peak * 0.3);
    }
  }
  cv.rect(190, 75, 25, 1, P.fall, 0.22 + 0.14 * wave(1));
  cv.rect(195, 76, 14, 1, P.fall, 0.13 + 0.09 * wave(1));
  for (let i = 0; i < 12; i++) {
    const sx = 192 + Math.floor(rnd() * 21);
    const sy = 68 + Math.floor(rnd() * 2);
    cv.px(sx, sy, P.fallHi, 0.22 + 0.38 * (0.5 + 0.5 * Math.sin(ph + i * 1.3)));
  }

  // ---- trees on the main island ----
  tree(216, 58, 11.5, 101);
  tree(172, 62, 7.6, 202);
  tree(246, 65, 5.6, 303);
  tree(132, 68, 4.2, 404);
  tree(188, 67, 3.6, 505);
  tree(276, 70, 3.4, 606);
  bush(152, 65, 3.2, P.tree, P.treeHi);
  bush(230, 64, 3.4, P.tree, P.treeHi);
  bush(262, 68, 2.6, P.tree, P.treeHi2);
  bush(108, 69, 2.8, P.tree, P.treeHi);
  bush(288, 70, 2.2, P.tree, null);

  // small rocks and path details
  for (const [rx, ry] of [[140, 66], [156, 68], [204, 60], [224, 68], [238, 70], [116, 70]]) {
    cv.rect(rx, ry, 3, 1, P.isleDark, 0.8);
    cv.px(rx, ry, P.snow, 0.35);
  }

  // ---- water ripples (sliding + twinkling) ----
  for (let i = 0; i < 150; i++) {
    const y = WATER_Y + 2 + Math.floor(rnd() * 33);
    const x = Math.floor(rnd() * (W + 20)) - 10;
    const len = 3 + Math.floor(rnd() * 14 * (1 - (y - WATER_Y) / 45));
    const a = 0.14 + rnd() * 0.22;
    const isHi = rnd() > 0.72;
    const dx = Math.round(Math.sin(ph + i * 0.9) * 4);
    const tw = 0.72 + 0.28 * Math.sin(ph * 2 + i * 1.3);
    cv.rect(x + dx, y, len, 1, isHi ? P.rippleHi : P.ripple, a * tw);
  }
  // bright short shimmer dashes near the viewer
  for (let i = 0; i < 46; i++) {
    const y = 78 + Math.floor(rnd() * 27);
    const x = Math.floor(rnd() * W);
    const len = 2 + Math.floor(rnd() * 4);
    const a = 0.22 + rnd() * 0.2;
    const dx = Math.round(Math.sin(ph + i * 1.1) * 5);
    cv.rect(x + dx, y, len, 1, P.rippleHi, a * (0.62 + 0.38 * Math.sin(ph * 2 + i * 0.7)));
  }

  // ---- reflections in the lake (all shimmer with the loop phase) ----
  // tree reflections (green shimmering columns below the island trees)
  for (const [tx, ty, r] of [[216, 74, 12], [172, 74, 8], [246, 74, 6], [132, 74, 5]]) {
    for (let y = 74; y < 74 + r * 2.4; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        const nx = (x - tx) / r, ny = (y - 74) / (r * 2.4);
        if (nx * nx + ny * ny > 1) continue;
        if (rnd() < 0.3 - ny * 0.18) {
          const dx = Math.round(Math.sin(y * 0.9 + ph) * 1.8);
          const a = (0.5 - ny * 0.25) * (0.8 + 0.2 * Math.sin(ph * 2 + y * 0.6));
          cv.px(x + dx, y, rnd() > 0.5 ? P.tree : P.isleDark, a);
        }
      }
    }
  }
  // waterfall reflection column (flowing bands)
  for (let y = 74; y < 99; y++) {
    const w = Math.max(1, 4 - Math.floor((y - 74) / 9));
    const xx = 201 - Math.floor(w / 2) + Math.round(Math.sin(y * 0.7 + ph) * 1.4);
    const flow = ((y + t * 2) % 6 + 6) % 6;
    if (rnd() < 0.72) {
      cv.rect(xx, y, w, 1, flow < 3 ? P.fallHi : P.fall, Math.max(0.18, 0.75 - (y - 74) * 0.022) * (0.82 + 0.18 * Math.sin(ph + y)));
    }
    if (rnd() < 0.3) cv.px(xx - w, y, P.fall, 0.28);
    if (rnd() < 0.3) cv.px(xx + w, y, P.fall, 0.28);
  }
  // moon reflection: dashed pale column rippling side to side
  for (let y = 73; y < 101; y++) {
    const w = Math.max(2, 9 - Math.floor((y - 73) / 4));
    const gap = Math.sin(y * 1.35 + ph * 2) > 0.15;
    if (!gap) continue;
    const cx = 252 + Math.round(Math.sin(y * 0.55 + ph) * 2.0);
    const x0 = cx - Math.floor(w / 2);
    const a = Math.max(0.16, 0.62 - (y - 73) * 0.018) * (0.82 + 0.18 * Math.sin(ph * 2 + y * 0.8));
    cv.rect(x0, y, w, 1, y < 82 ? P.moon : P.moonShade, a);
    if (w > 4) cv.rect(x0 + 1, y, w - 2, 1, hexc('#ffffff'), a * 0.55);
  }
  // sparkle dots on water surface (blinking)
  const dots = [[238, 82], [266, 86], [246, 92], [258, 79], [150, 86], [88, 90], [176, 94], [204, 77], [72, 80], [286, 93]];
  dots.forEach(([sx, sy], i) => {
    const tw = 0.5 + 0.38 * Math.sin(ph * 2 + i * 0.9);
    cv.px(sx, sy, hexc('#dff2ff'), 0.75 * tw);
    cv.px(sx + 1, sy, hexc('#9fd0f0'), 0.55 * tw);
  });

  // ---- fireflies drifting over the island and lake ----
  const flies = [[88, 64], [132, 57], [160, 60], [236, 55], [270, 63], [292, 59]];
  flies.forEach(([bx, by], i) => {
    const fx = Math.round(bx + Math.sin(ph + i * 1.9) * 6);
    const fy = Math.round(by + Math.cos(ph * 2 + i * 1.3) * 2.5);
    const tw = 0.5 + 0.5 * Math.sin(ph * 2 + i * 2.3);
    cv.px(fx, fy, hexc('#eef7a8'), 0.3 + 0.55 * tw);
    cv.px(fx + 1, fy, hexc('#c9e27a'), 0.18 + 0.28 * tw);
    if (tw > 0.6) cv.px(fx, fy - 1, hexc('#f7ffd0'), 0.28 * tw);
  });

  // ---- foreground banks ----
  cv.poly([[0, 93], [14, 92], [34, 96], [58, 98], [84, 101], [102, 105], [0, 105]], P.fg);
  cv.poly([[230, 105], [252, 101], [274, 98], [290, 95], [300, 94], [300, 105]], P.fg);
  cv.poly([[0, 100], [40, 102], [70, 105], [0, 105]], P.fgGrass, 0.9);
  cv.poly([[252, 105], [280, 101], [300, 99], [300, 105]], P.fgGrass, 0.9);
  // grass blades (tiny sway with the loop phase)
  for (let x = 0; x < 110; x += 2) {
    const base = 94 + Math.floor(x * 0.095) + Math.floor(Math.abs(Math.sin(x * 0.37)) * 2);
    const hgt = 1 + Math.floor(Math.abs(Math.sin(x * 1.7 + ph)) * 3);
    cv.rect(x, base - hgt, 1, hgt + 1, x % 4 === 0 ? P.fgGrass2 : P.fgGrass, 0.9);
  }
  for (let x = 244; x < 300; x += 2) {
    const base = 100 - Math.floor((x - 244) * 0.11) + Math.floor(Math.abs(Math.sin(x * 0.41)) * 2);
    const hgt = 1 + Math.floor(Math.abs(Math.sin(x * 1.3 + ph)) * 3);
    cv.rect(x, base - hgt, 1, hgt + 1, x % 4 === 0 ? P.fgGrass2 : P.fgGrass, 0.9);
  }
}

// ---------- GIF89a encoder (global palette, looping, LZW) ----------
function medianCutPalette(frames, maxColors = 256) {
  const counts = new Map();
  for (const f of frames) {
    for (let i = 0; i < f.length; i += 4) {
      const key = (f[i] << 16) | (f[i + 1] << 8) | f[i + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const colors = [];
  for (const [key, n] of counts) colors.push({ r: (key >> 16) & 255, g: (key >> 8) & 255, b: key & 255, n });
  if (colors.length <= maxColors) return colors.map(c => [c.r, c.g, c.b]);
  const rangeOf = box => {
    let rmin = 255, rmax = 0, gmin = 255, gmax = 0, bmin = 255, bmax = 0;
    for (const c of box) {
      if (c.r < rmin) rmin = c.r; if (c.r > rmax) rmax = c.r;
      if (c.g < gmin) gmin = c.g; if (c.g > gmax) gmax = c.g;
      if (c.b < bmin) bmin = c.b; if (c.b > bmax) bmax = c.b;
    }
    return { dr: rmax - rmin, dg: gmax - gmin, db: bmax - bmin };
  };
  let boxes = [colors];
  while (boxes.length < maxColors) {
    let bi = -1, best = 0;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length < 2) continue;
      const { dr, dg, db } = rangeOf(box);
      const range = Math.max(dr, dg, db);
      if (!range) continue;
      const score = range * (1 + Math.log2(box.length + 1));
      if (score > best) { best = score; bi = i; }
    }
    if (bi < 0) break;
    const box = boxes[bi];
    const { dr, dg, db } = rangeOf(box);
    const ch = dr >= dg && dr >= db ? 'r' : dg >= db ? 'g' : 'b';
    box.sort((a, b) => a[ch] - b[ch]);
    let total = 0;
    for (const c of box) total += c.n;
    let acc = 0, cut = 1;
    for (let i = 0; i < box.length; i++) {
      acc += box[i].n;
      if (acc >= total / 2) { cut = Math.min(box.length - 1, Math.max(1, i + 1)); break; }
    }
    boxes.splice(bi, 1, box.slice(0, cut), box.slice(cut));
  }
  return boxes.map(box => {
    let r = 0, g = 0, b = 0, n = 0;
    for (const c of box) { r += c.r * c.n; g += c.g * c.n; b += c.b * c.n; n += c.n; }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}

function lzwEncode(indices, minCodeSize = 8) {
  const clearCode = 1 << minCodeSize, eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1, nextCode = eoiCode + 1;
  let dict = new Map();
  const out = [];
  let acc = 0, accBits = 0;
  const emit = (code, size) => {
    acc |= code << accBits;
    accBits += size;
    while (accBits >= 8) { out.push(acc & 0xff); acc >>= 8; accBits -= 8; }
  };
  emit(clearCode, codeSize);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix, codeSize);
    if (nextCode < 4096) {
      dict.set(key, nextCode++);
      // GIF's "early change": the code width grows one code after the table
      // crosses a power of two (matches the decoder's next_code >= 1<<size bump).
      if (codeSize < 12 && nextCode > (1 << codeSize)) codeSize++;
    } else {
      emit(clearCode, codeSize);
      dict = new Map();
      nextCode = eoiCode + 1;
      codeSize = minCodeSize + 1;
    }
    prefix = k;
  }
  emit(prefix, codeSize);
  emit(eoiCode, codeSize);
  if (accBits > 0) out.push(acc & 0xff);
  return Buffer.from(out);
}

function encodeAnimatedGIF(frames, w, h, scale = 1, delayCs = 10) {
  const palette = medianCutPalette(frames, 256);
  const palCount = Math.max(2, palette.length);
  let palBits = 1;
  while ((1 << palBits) < palCount) palBits++;
  const palSize = 1 << palBits;
  // map each frame's RGBA pixels to palette indices (cached per unique colour)
  const cache = new Map();
  const toIndex = (f, i) => {
    const key = (f[i] << 16) | (f[i + 1] << 8) | f[i + 2];
    let pi = cache.get(key);
    if (pi === undefined) {
      let best = Infinity;
      pi = 0;
      for (let k = 0; k < palette.length; k++) {
        const c = palette[k];
        const dr = f[i] - c[0], dg = f[i + 1] - c[1], db = f[i + 2] - c[2];
        const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (d < best) { best = d; pi = k; if (d === 0) break; }
      }
      cache.set(key, pi);
    }
    return pi;
  };

  const outW = w * scale, outH = h * scale;
  const parts = [];
  // header + logical screen descriptor + global colour table
  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(outW, 0); lsd.writeUInt16LE(outH, 2);
  lsd[4] = 0x80 | ((palBits - 1) << 4) | (palBits - 1); // GCT present, colour resolution, GCT size
  parts.push(Buffer.from('GIF89a', 'ascii'), lsd);
  const gct = Buffer.alloc(palSize * 3);
  palette.forEach((c, i) => { gct[i * 3] = c[0]; gct[i * 3 + 1] = c[1]; gct[i * 3 + 2] = c[2]; });
  parts.push(gct);
  // NETSCAPE2.0 looping extension (loop forever)
  parts.push(Buffer.from([0x21, 0xff, 0x0b]), Buffer.from('NETSCAPE2.0', 'ascii'), Buffer.from([0x03, 0x01, 0x00, 0x00, 0x00]));

  for (const f of frames) {
    // upscale indices (nearest neighbour) into the output frame
    const idx = new Uint8Array(outW * outH);
    for (let y = 0; y < h; y++) {
      const rowStart = y * w;
      for (let sy = 0; sy < scale; sy++) {
        const oRow = (y * scale + sy) * outW;
        for (let x = 0; x < w; x++) {
          const v = toIndex(f, (rowStart + x) * 4);
          const o = oRow + x * scale;
          for (let sx = 0; sx < scale; sx++) idx[o + sx] = v;
        }
      }
    }
    const lzw = lzwEncode(idx, Math.max(2, palBits));
    // graphic control extension: disposal = do not dispose, delay, no transparency
    const gce = Buffer.from([0x21, 0xf9, 0x04, 0x04, delayCs & 0xff, (delayCs >> 8) & 0xff, 0x00, 0x00]);
    const desc = Buffer.alloc(10);
    desc[0] = 0x2c;
    desc.writeUInt16LE(0, 1); desc.writeUInt16LE(0, 3);
    desc.writeUInt16LE(outW, 5); desc.writeUInt16LE(outH, 7);
    desc[9] = 0x00; // no local colour table, not interlaced
    parts.push(gce, desc, Buffer.from([Math.max(2, palBits)]));
    // LZW data in sub-blocks of up to 255 bytes
    for (let p = 0; p < lzw.length; p += 255) {
      const chunk = lzw.subarray(p, p + 255);
      parts.push(Buffer.from([chunk.length]), chunk);
    }
    parts.push(Buffer.from([0x00]));
  }
  parts.push(Buffer.from([0x3b])); // trailer
  return Buffer.concat(parts);
}

let bannerGifCache = null, bannerPngCache = null;
function renderProfileBanner() {
  if (bannerGifCache) return bannerGifCache;
  const { Canvas } = require('./grow-card');
  const frames = [];
  for (let t = 0; t < BANNER_FRAMES; t++) {
    const cv = new Canvas(BANNER_W, BANNER_H, BANNER_PAL.skyTop);
    drawBannerFrame(cv, t);
    frames.push(cv.buf);
  }
  bannerGifCache = encodeAnimatedGIF(frames, BANNER_W, BANNER_H, BANNER_SCALE, BANNER_DELAY_CS);
  return bannerGifCache;
}

function renderProfileBannerPNG() {
  if (bannerPngCache) return bannerPngCache;
  const { Canvas, encodePNG } = require('./grow-card');
  const cv = new Canvas(BANNER_W, BANNER_H, BANNER_PAL.skyTop);
  drawBannerFrame(cv, 0);
  bannerPngCache = encodePNG(cv, BANNER_SCALE);
  return bannerPngCache;
}

module.exports = {
  renderProfileCard, renderProfileBanner, renderProfileBannerPNG,
  encodePNG, decodePNG, CardCanvas
};
