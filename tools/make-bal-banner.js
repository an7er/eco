// Build the animated `.bal` banner assets from the night-island artwork.
//
//   node tools/make-bal-banner.js [source.png] [outDir]
//
// source.png is the reference pixel-art picture (assets/bal-banner-src.png,
// 1696x598). It is resized to 1200x420 and the moving parts are re-drawn on a
// seamless 12-frame loop; the result is written as:
//   assets/bal-banner.gif  — 1200x420 looping GIF89a, 12 full frames (~11 cs each)
//   assets/bal-banner.png  — 1200x420 static frame-0 fallback (full colour)
//
// The bot loads those two files directly (see renderProfileBanner() in
// src/profile-card.js); this script is only needed when the artwork or the
// animation changes. Zero npm dependencies.
//
// What moves:
//   • lake    — water pixels are shifted sideways per row + shimmer, so the
//               moon, tree and waterfall reflections wobble on the surface
//   • falls   — waterfall pixels slide downward and wobble inside two boxes
//   • stars   — the brightest sky stars twinkle in 9x9 patches
//   • flies   — a few fireflies drift and pulse over the lake and island
// Everything else (sky, clouds, moon, island, trees, foreground) is static.
const fs = require('fs');
const path = require('path');
const pc = require('../src/profile-card.js');

const SRC = process.argv[2] || path.join(__dirname, '..', 'assets', 'bal-banner-src.png');
const OUT_DIR = process.argv[3] || path.join(__dirname, '..', 'assets');
const W = 1200, H = 420, FRAMES = 12, DELAY_CS = 11, TAU = Math.PI * 2;

// ---------- decode source PNG + high-quality resize to 1200x420 ----------
const src = pc.decodePNG(fs.readFileSync(SRC));
if (!src) throw new Error('could not decode source PNG (needs 8-bit non-interlaced PNG)');
const base = new Float32Array(W * H * 3);
{
  const sx = src.width / W, sy = src.height / H;
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) * sy - 0.5;
    const y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(src.height - 1, y0 + 1), ty = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5) * sx - 0.5;
      const x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(src.width - 1, x0 + 1), tx = Math.max(0, Math.min(1, fx - x0));
      const di = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const p00 = src.data[(y0 * src.width + x0) * 4 + c], p10 = src.data[(y0 * src.width + x1) * 4 + c];
        const p01 = src.data[(y1 * src.width + x0) * 4 + c], p11 = src.data[(y1 * src.width + x1) * 4 + c];
        base[di + c] = (p00 * (1 - tx) + p10 * tx) * (1 - ty) + (p01 * (1 - tx) + p11 * tx) * ty;
      }
    }
  }
}

const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const c8 = v => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);

// ---------- regions (1200x420 coordinates) ----------
const FALLS = [
  { x: 812, y: 166, w: 62, h: 84, speed: 4, period: 12, wob: 1.2 },   // upper cascade
  { x: 716, y: 240, w: 90, h: 86, speed: 4, period: 12, wob: 1.2 }    // lower cascade + foam
];
const MOON = { x: 226, y: 172 };

// water mask: blue/teal pixels in the lake band (rocks, grass, silhouettes excluded)
const waterMask = new Uint8Array(W * H);
for (let y = 284; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, r = base[i], g = base[i + 1], b = base[i + 2];
    if (lum(r, g, b) < 26) continue;                 // dark foreground silhouettes
    if (b < r + 8 || b < g - 10) continue;           // not blue/teal
    waterMask[y * W + x] = 1;
  }
}

// waterfall mask: bright cyan/white pixels inside the fall boxes
const fallMask = new Uint8Array(W * H);
for (const F of FALLS) {
  for (let y = F.y; y < F.y + F.h && y < H; y++) {
    for (let x = F.x; x < F.x + F.w && x < W; x++) {
      const i = (y * W + x) * 3, r = base[i], g = base[i + 1], b = base[i + 2];
      const l = lum(r, g, b);
      if (l > 96 && (b > r + 20 || l > 185)) fallMask[y * W + x] = 1;
    }
  }
}

// ---------- stars (sky only: bright blue-white local maxima on dark sky) ----------
function findStars() {
  const cands = [];
  for (let y = 6; y < 280; y++) {
    for (let x = 6; x < W - 6; x++) {
      if (x > 430 && y > 70) continue;                      // island + trees + waterfalls
      if (x > 880 && y > 20 && y < 90) continue;            // tall tree tops
      if (Math.hypot(x - MOON.x, y - MOON.y) < 60) continue;
      const i = (y * W + x) * 3, r = base[i], g = base[i + 1], b = base[i + 2];
      const l = lum(r, g, b);
      if (l < 150 || b < r - 10 || b < g - 4) continue;     // stars are blue/white, not green leaves
      let isMax = true;
      for (let dy = -2; dy <= 2 && isMax; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (!dx && !dy) continue;
          const j = ((y + dy) * W + (x + dx)) * 3;
          if (lum(base[j], base[j + 1], base[j + 2]) > l + 2) { isMax = false; break; }
        }
      }
      if (!isMax) continue;
      // must sit on dark neutral-blue sky (rejects bright cloud rims and foliage)
      const ring = [[x - 7, y], [x + 7, y], [x, y - 7], [x, y + 7]];
      let sky = 0;
      for (const [rx, ry] of ring) {
        const j = (ry * W + rx) * 3, rl = lum(base[j], base[j + 1], base[j + 2]);
        if (rl < 95 && base[j + 2] >= base[j + 1] - 6 && base[j + 2] >= base[j]) sky++;
      }
      if (sky < 3) continue;
      cands.push({ x, y, l });
    }
  }
  cands.sort((a, b) => b.l - a.l);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= 40) break;
    if (picked.some(p => Math.hypot(p.x - c.x, p.y - c.y) < 22)) continue;
    picked.push(c);
  }
  return picked;
}
const STARS = findStars();

// ---------- fireflies over the lake / island shore ----------
const FLIES = [
  { x: 170, y: 304, rx: 10, ry: 6 }, { x: 404, y: 314, rx: 12, ry: 5 }, { x: 572, y: 294, rx: 9, ry: 5 },
  { x: 668, y: 300, rx: 10, ry: 4 }, { x: 884, y: 330, rx: 12, ry: 5 }, { x: 1054, y: 322, rx: 12, ry: 5 },
  { x: 1138, y: 344, rx: 8, ry: 5 }, { x: 312, y: 350, rx: 11, ry: 5 }
];
function flyPos(i, t) {
  const F = FLIES[i];
  const ph = TAU * ((((t % FRAMES) + FRAMES) % FRAMES)) / FRAMES;
  return {
    x: F.x + Math.round(F.rx * Math.sin(ph + i * 1.7)),
    y: F.y + Math.round(F.ry * Math.sin(ph * 2 + i * 1.1)),
    a: Math.max(0.12, 0.5 + 0.4 * Math.sin(ph * 2 + i * 2.1))
  };
}

// ---------- compose one full frame (t = 0 is the untouched picture) ----------
function composeFrame(t) {
  if (t === 0) return new Float32Array(base);
  const buf = new Float32Array(base);
  const ph = TAU * t / FRAMES;
  const put = (x, y, r, g, b) => { const i = (y * W + x) * 3; buf[i] = c8(r); buf[i + 1] = c8(g); buf[i + 2] = c8(b); };
  const get = (x, y) => { const i = (y * W + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };

  // ---- lake ripples / reflection shimmer ----
  for (let y = 284; y < H; y++) {
    const yn = (y - 286) / (H - 286);
    const amp = 0.6 + 2.9 * yn;                       // 0.6px far → 3.5px near
    const wave = ph + y * 0.31;
    for (let x = 0; x < W; x++) {
      const m = y * W + x;
      if (!waterMask[m]) continue;
      const dx = Math.round(amp * Math.sin(wave + x * 0.02));
      let sx = x;
      if (dx !== 0) {
        const nx = x - dx;
        if (nx >= 0 && nx < W && waterMask[y * W + nx]) sx = nx;
      }
      const si = (y * W + sx) * 3;
      const r = base[si], g = base[si + 1], b = base[si + 2];
      const l = lum(r, g, b);
      const refl = sx >= 714 && sx <= 884 && y >= 300 && l > 78;   // waterfall reflection column
      const moonRefl = sx >= 180 && sx <= 280 && y >= 288 && l > 90;
      const k = refl ? 0.2 : moonRefl ? 0.22 : l > 95 ? 0.14 : 0.05;
      const p2 = refl ? ph * 2 + y * 0.55 : moonRefl ? ph * 2 + y * 0.9 : ph * 2 + y * 0.85 + sx * 0.045;
      const f = 1 + k * Math.sin(p2);
      put(x, y, r * f, g * f, b * f);
    }
  }

  // ---- waterfall flow ----
  for (const F of FALLS) {
    const shift = (t * F.speed) % F.period;
    const foamTop = F.y + F.h - 30;
    for (let y = F.y; y < F.y + F.h && y < H; y++) {
      const wob = Math.round(F.wob * Math.sin(ph * 2 + y * 0.35));
      for (let x = F.x; x < F.x + F.w && x < W; x++) {
        const m = y * W + x;
        if (!fallMask[m]) continue;
        const sy = y - shift;
        let sx = x + wob;
        let si = m * 3;
        if (sy >= F.y && sy < F.y + F.h && sy < H) {
          if (sx < 0) sx = 0; if (sx >= W) sx = W - 1;
          if (fallMask[sy * W + sx]) si = (sy * W + sx) * 3;
        }
        const r = base[si], g = base[si + 1], b = base[si + 2];
        const foam = y >= foamTop;
        const f = 1 + (foam ? 0.26 : 0.16) * Math.sin(foam ? ph * 2 + x * 0.6 + y * 0.2 : ph * 3 + y * 0.7 + x * 0.25);
        put(x, y, r * f, g * f, b * f);
      }
    }
  }

  // ---- twinkling stars ----
  STARS.forEach((s, idx) => {
    const f = 0.68 + 0.32 * Math.sin(ph * 2 + idx * 1.9);
    const x0 = Math.max(0, s.x - 4), x1 = Math.min(W - 1, s.x + 4);
    const y0 = Math.max(0, s.y - 4), y1 = Math.min(H - 1, s.y + 4);
    // background estimate from the four rect corners
    const bg = [0, 0, 0];
    for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      const ci = (cy * W + cx) * 3;
      bg[0] += base[ci] / 4; bg[1] += base[ci + 1] / 4; bg[2] += base[ci + 2] / 4;
    }
    const bgL = lum(bg[0], bg[1], bg[2]);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = (y * W + x) * 3;
        const r = base[i], g = base[i + 1], b = base[i + 2];
        if (lum(r, g, b) < bgL + 12) continue;
        put(x, y, bg[0] + (r - bg[0]) * f, bg[1] + (g - bg[1]) * f, bg[2] + (b - bg[2]) * f);
      }
    }
  });

  // ---- drifting fireflies (yellow-green glow) ----
  FLIES.forEach((F, i) => {
    const cur = flyPos(i, t);
    for (let y = cur.y - 3; y <= cur.y + 3; y++) {
      for (let x = cur.x - 3; x <= cur.x + 3; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const d2 = (x - cur.x) ** 2 + (y - cur.y) ** 2;
        if (d2 > 10) continue;
        const g = Math.exp(-d2 / 2.4) * cur.a;
        const [r0, g0, b0] = get(x, y);
        put(x, y, r0 + 225 * g * 0.85, g0 + 242 * g * 0.9, b0 + 130 * g * 0.7);
      }
    }
  });
  return buf;
}

// ---------- palette (median cut over every frame) + nearest-colour mapping ----------
function quantize(frames) {
  const counts = new Map();
  for (const buf of frames) {
    for (let i = 0; i < buf.length; i += 3) {
      const key = (Math.round(buf[i]) << 16) | (Math.round(buf[i + 1]) << 8) | Math.round(buf[i + 2]);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const colors = [];
  for (const [key, n] of counts) colors.push({ r: (key >> 16) & 255, g: (key >> 8) & 255, b: key & 255, n });
  console.log('unique colours:', colors.length);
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
  while (boxes.length < 256) {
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
    let total = 0, acc = 0, cut = 1;
    for (const c of box) total += c.n;
    for (let i = 0; i < box.length; i++) { acc += box[i].n; if (acc >= total / 2) { cut = Math.min(box.length - 1, Math.max(1, i + 1)); break; } }
    boxes.splice(bi, 1, box.slice(0, cut), box.slice(cut));
  }
  const palette = boxes.map(box => {
    let r = 0, g = 0, b = 0, n = 0;
    for (const c of box) { r += c.r * c.n; g += c.g * c.n; b += c.b * c.n; n += c.n; }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
  // nearest-colour cache (Map is far faster than a 16M-entry array)
  const cache = new Map();
  const index = (buf, i) => {
    const r = Math.round(buf[i]), g = Math.round(buf[i + 1]), b = Math.round(buf[i + 2]);
    const key = (r << 16) | (g << 8) | b;
    let pi = cache.get(key);
    if (pi === undefined) {
      let bd = Infinity; pi = 0;
      for (let k = 0; k < palette.length; k++) {
        const c = palette[k];
        const dr = r - c[0], dg = g - c[1], db = b - c[2];
        const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (d < bd) { bd = d; pi = k; if (d === 0) break; }
      }
      cache.set(key, pi);
    }
    return pi;
  };
  return { palette, index };
}

// ---------- GIF89a writer: one full frame per time step ----------
function lzwEncode(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize, eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1, nextCode = eoiCode + 1, dict = new Map();
  const out = [];
  let acc = 0, accBits = 0;
  const emit = (code, size) => {
    acc |= code << accBits; accBits += size;
    while (accBits >= 8) { out.push(acc & 0xff); acc >>= 8; accBits -= 8; }
  };
  emit(clearCode, codeSize);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix, codeSize);
    if (nextCode < 4096) {
      dict.set(key, nextCode++);
      if (codeSize < 12 && nextCode > (1 << codeSize)) codeSize++;   // GIF early change
    } else {
      emit(clearCode, codeSize); dict = new Map(); nextCode = eoiCode + 1; codeSize = minCodeSize + 1;
    }
    prefix = k;
  }
  emit(prefix, codeSize); emit(eoiCode, codeSize);
  if (accBits > 0) out.push(acc & 0xff);
  return Buffer.from(out);
}

function encodeGif(frames, palette, index) {
  const palBits = 8;                                  // 256-colour global table
  const parts = [];
  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(W, 0); lsd.writeUInt16LE(H, 2);
  lsd[4] = 0x80 | ((palBits - 1) << 4) | (palBits - 1);   // GCT present · 8-bit resolution · 256 entries
  parts.push(Buffer.from('GIF89a', 'ascii'), lsd);
  const gct = Buffer.alloc(256 * 3);
  palette.forEach((c, i) => { gct[i * 3] = c[0]; gct[i * 3 + 1] = c[1]; gct[i * 3 + 2] = c[2]; });
  parts.push(gct);
  parts.push(Buffer.from([0x21, 0xff, 0x0b]), Buffer.from('NETSCAPE2.0', 'ascii'), Buffer.from([0x03, 0x01, 0x00, 0x00, 0x00]));

  const idx = new Uint8Array(W * H);
  let payload = 0;
  frames.forEach((buf, t) => {
    for (let i = 0, p = 0; i < buf.length; i += 3, p++) idx[p] = index(buf, i);
    const lzw = lzwEncode(idx, palBits);
    payload += lzw.length;
    // graphic control extension: disposal = do not dispose (1), delay, no transparency
    const gce = Buffer.from([0x21, 0xf9, 0x04, 0x04, DELAY_CS & 0xff, (DELAY_CS >> 8) & 0xff, 0x00, 0x00]);
    const desc = Buffer.alloc(10);
    desc[0] = 0x2c; desc.writeUInt16LE(0, 1); desc.writeUInt16LE(0, 3);
    desc.writeUInt16LE(W, 5); desc.writeUInt16LE(H, 7); desc[9] = 0x00;
    parts.push(gce, desc, Buffer.from([palBits]));
    for (let p = 0; p < lzw.length; p += 255) {
      const chunk = lzw.subarray(p, p + 255);
      parts.push(Buffer.from([chunk.length]), chunk);
    }
    parts.push(Buffer.from([0x00]));
  });
  parts.push(Buffer.from([0x3b])); // trailer
  console.log('lzw payload bytes:', payload);
  return Buffer.concat(parts);
}

// ---------- build ----------
const t0 = Date.now();
const frames = [];
for (let t = 0; t < FRAMES; t++) frames.push(composeFrame(t));
console.log('source', src.width + 'x' + src.height, '| stars:', STARS.length, '| compose ms', Date.now() - t0);
const q0 = Date.now();
const { palette, index } = quantize(frames);
console.log('quantize ms', Date.now() - q0);
const gif = encodeGif(frames, palette, index);

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'bal-banner.gif'), gif);

// static PNG fallback = full-colour frame 0 (the untouched picture, no palette loss)
const cv = new pc.CardCanvas(W, H, [0, 0, 0]);
cv.buf = base;
const png = pc.encodePNG(cv);
fs.writeFileSync(path.join(OUT_DIR, 'bal-banner.png'), png);

console.log('gif', gif.length, 'bytes | png', png.length, 'bytes | total ms', Date.now() - t0);
