// Wide 16:9 Clan Banner, upscaled to 1600x900 (2x native 1200x675).
// Pure programmatic drawing over the clean darkened fortress background
// (assets/clan-banner-bg.png, 65% black gradient overlay) — no AI text/icons,
// no Discord chrome. Logical layout is 1200x675 scaled cleanly onto 1600x900
// with slightly larger fonts, padding and borders for crisp mobile/desktop text.
const fs = require('fs');
const path = require('path');
const { CardCanvas, encodePNG, decodePNG } = require('./profile-card');
const { drawFittedImage, loadRingImage } = require('./marriage-card');

const LW = 1200, LH = 675, S = 1600 / 1200;
const W = 1600, H = 900;
const BG_FILE = path.join(__dirname, '..', 'assets', 'clan-banner-bg.png');
let bgCache = null;

function loadBannerBg() {
  if (!bgCache) {
    try { bgCache = fs.existsSync(BG_FILE) ? decodePNG(fs.readFileSync(BG_FILE)) : null; }
    catch (_) { bgCache = null; }
  }
  return bgCache;
}

function blitExact(cv, img) {
  const d = img.data, buf = cv.buf;
  for (let i = 0, j = 0; i < buf.length; i += 3, j += 4) {
    const a = d[j + 3] / 255;
    if (a <= 0) continue;
    buf[i] += (d[j] - buf[i]) * a;
    buf[i + 1] += (d[j + 1] - buf[i + 1]) * a;
    buf[i + 2] += (d[j + 2] - buf[i + 2]) * a;
  }
}

class ScaledCanvas {
  constructor(base) { this.base = base; this.w = W; this.h = H; }
  blend(x, y, c, a) { return this.base.blend(x * S, y * S, c, a); }
  roundRect(x, y, w, h, r, c, a) { return this.base.roundRect(x * S, y * S, w * S, h * S, r * S, c, a); }
  strokeRoundRect(x, y, w, h, r, t, c, a) { return this.base.strokeRoundRect(x * S, y * S, w * S, h * S, r * S, t * S, c, a); }
  circle(cx, cy, r, c, a) { return this.base.circle(cx * S, cy * S, r * S, c, a); }
  strokeCircle(cx, cy, r, t, c, a) { return this.base.strokeCircle(cx * S, cy * S, r * S, t * S, c, a); }
  line(x1, y1, x2, y2, t, c, a) { return this.base.line(x1 * S, y1 * S, x2 * S, y2 * S, t * S, c, a); }
  glow(cx, cy, r, c, s) { return this.base.glow(cx * S, cy * S, r * S, c, s); }
  text(str, x, y, size, color, opts = {}) {
    return this.base.text(str, x * S, y * S, size * S, color,
      { ...opts, maxWidth: opts.maxWidth ? opts.maxWidth * S : undefined }) / S;
  }
  measure(str, size) { return this.base.measure(str, size * S) / S; }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t)
];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const fmtMoney = n => Math.round(Number(n) || 0).toLocaleString('en-US') + '$';

const C = {
  bg: hex('#07060b'), card: hex('#141519'),
  gold: hex('#f5a623'), goldDim: hex('#9c7838'),
  goldBright: hex('#ffe5a3'), white: hex('#ffffff'),
  muted: hex('#c4bdca'), green: hex('#4ade80')
};

// Default crest: pure-code dark-fantasy castle shield (no ring / AI icon).
function drawCastleShield(cv, x, y, s) {
  const col = C.gold;
  const pts = [
    [x + 8, y + 8], [x + s - 8, y + 8], [x + s - 8, y + s * 0.62],
    [x + s / 2, y + s - 8], [x + 8, y + s * 0.62]
  ];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    cv.line(a[0], a[1], b[0], b[1], 3.2, col);
  }
  cv.roundRect(x + 10, y + 10, s - 20, s - 20, 4, C.bg, 0.65);
  cv.roundRect(x + s * 0.2, y + s * 0.52, s * 0.6, s * 0.22, 2, col, 0.22);
  cv.strokeRoundRect(x + s * 0.2, y + s * 0.52, s * 0.6, s * 0.22, 2, 1.8, col);
  for (const tx of [0.2, 0.68]) {
    cv.roundRect(x + s * tx, y + s * 0.34, s * 0.12, s * 0.4, 1, col, 0.25);
    cv.strokeRoundRect(x + s * tx, y + s * 0.34, s * 0.12, s * 0.4, 1, 1.6, col);
    for (let k = 0; k < 3; k++) {
      cv.line(x + s * tx + k * s * 0.04, y + s * 0.34,
        x + s * tx + k * s * 0.04, y + s * 0.28, 2, col);
    }
  }
  cv.roundRect(x + s * 0.41, y + s * 0.26, s * 0.18, s * 0.48, 1, col, 0.28);
  cv.strokeRoundRect(x + s * 0.41, y + s * 0.26, s * 0.18, s * 0.48, 1, 1.8, col);
  cv.line(x + s * 0.39, y + s * 0.26, x + s * 0.5, y + s * 0.12, 2.4, col);
  cv.line(x + s * 0.61, y + s * 0.26, x + s * 0.5, y + s * 0.12, 2.4, col);
  cv.roundRect(x + s * 0.46, y + s * 0.6, s * 0.08, s * 0.14, 4, C.bg, 0.9);
  cv.strokeRoundRect(x + s * 0.46, y + s * 0.6, s * 0.08, s * 0.14, 4, 1.4, col);
}

function fmtShort(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (s <= 0) return 'READY';
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
}

function statCard(cv, x, y, w, h, label, value, color = C.white, size = 50, sub = '') {
  cv.roundRect(x, y, w, h, 13, C.card, 0.87);
  cv.strokeRoundRect(x, y, w, h, 13, 2, C.gold, 0.95);
  cv.text(label, x + 24, y + 16, 28, C.muted, { weight: 0.19, maxWidth: w - 48 });
  let vs = size;
  while (vs > 24 && cv.measure(value || '-', vs) > w - 48) vs -= 1;
  cv.text(value || '-', x + 24, y + 56, vs, color, { weight: 0.22, maxWidth: w - 48 });
  if (sub) cv.text(sub, x + 24, y + h - 28, 20, C.muted, { weight: 0.16, maxWidth: w - 48 });
}

function renderClanCard(d) {
  const base = new CardCanvas(W, H, C.bg);
  const bg = loadBannerBg();
  if (bg && bg.width === W && bg.height === H) blitExact(base, bg);
  else drawFittedImage(base, bg, 0, 0, W, H);
  const cv = new ScaledCanvas(base);

  cv.strokeRoundRect(10, 10, LW - 20, LH - 20, 16, 2.6, C.goldDim, 0.9);

  const level = Number(d.level) || 1;
  const xpNeed = d.xpNeeded || 100;
  const perks = d.perks || { robBonusPct: 50, lootBonusPct: 0, maxMembers: 20, bankSharePct: 10 };
  const quest = d.quest || null;
  const power = d.power != null ? d.power : Math.floor(level * 100 + (Number(d.bank) || 0) / 10000 + (d.memberCount || 0) * 20);
  const logo = d.logo || null;
  const accent = logo && /^#[0-9a-f]{6}$/i.test(logo.color || '') ? hex(logo.color) : C.gold;
  const now = Date.now();

  // ---------- Top header (big crest, 150px logical = 200px rendered) ----------
  const ix = 24, iy = 18, is = 150;
  cv.glow(ix + is / 2, iy + is / 2, is, accent, 0.18);
  cv.roundRect(ix, iy, is, is, 12, C.bg, 0.9);
  cv.strokeRoundRect(ix, iy, is, is, 12, 3.5, accent);
  if (logo && logo.kind === 'upload' && d.logoImage) {
    drawFittedImage(base, d.logoImage, (ix + 9) * S, (iy + 9) * S, (is - 18) * S, (is - 18) * S);
  } else if (logo && logo.kind === 'preset') {
    drawFittedImage(base, loadRingImage(logo.tier || 'simple'), (ix + 12) * S, (iy + 12) * S, (is - 24) * S, (is - 24) * S);
    if (logo.letters) {
      cv.roundRect(ix + 14, iy + is - 44, is - 28, 34, 7, accent, 0.94);
      cv.text(logo.letters, ix + is / 2, iy + is - 38, 22, C.bg, { align: 'center', weight: 0.22, maxWidth: is - 36 });
    }
  } else {
    drawCastleShield(cv, ix, iy, is);
  }

  const nx = 198;
  let titleSize = 62;
  const title = `${String(d.name || 'Clan')} [${String(d.tag || '')}]`;
  while (titleSize > 32 && cv.measure(title, titleSize) > LW - nx - 24) titleSize -= 1;
  cv.text(title, nx, 24, titleSize, C.white, { weight: 0.22, maxWidth: LW - nx - 24 });

  let ownerSize = 32;
  const ownerLine = `OWNER: ${String(d.ownerName || 'Unknown')}  ·  LEVEL ${level} (${d.xp || 0}/${xpNeed} XP)`;
  while (ownerSize > 20 && cv.measure(ownerLine, ownerSize) > LW - nx - 24) ownerSize -= 1;
  cv.text(ownerLine, nx, 100, ownerSize, C.gold, { weight: 0.2, maxWidth: LW - nx - 24 });

  const barW = LW - nx - 24;
  cv.roundRect(nx, 144, barW, 12, 6, C.card, 0.92);
  const pct = clamp((Number(d.xp) || 0) / Math.max(1, xpNeed), 0, 1);
  if (pct > 0) cv.roundRect(nx, 144, Math.max(12, barW * pct), 12, 6, C.gold);

  // ---------- Middle stat grid (2 rows x 3 columns) ----------
  const cw = 368, ch = 156, gx = 18, gy = 16, x0 = 26, y0 = 172;
  const warReady = d.warReady !== false && !(Number(d.warCooldownUntil) > now);
  const ambReady = d.ambushReady !== false && !(Number(d.ambushCooldownUntil) > now);
  const stats = [
    { label: 'CLAN BANK', value: fmtMoney(d.bank), color: C.white, size: 50, sub: 'SHARED TREASURY' },
    { label: 'MEMBERS', value: `${d.memberCount || 0} / ${perks.maxMembers}`, color: C.white, size: 50, sub: 'ACTIVE RAIDERS' },
    { label: 'CLAN POWER', value: String(power), color: C.white, size: 50, sub: 'LEVEL + BANK + SQUAD' },
    { label: 'WAR COOLDOWN', value: warReady ? 'READY' : fmtShort(d.warCooldownUntil - now), color: warReady ? C.green : C.white, size: 44 },
    { label: 'AMBUSH COOLDOWN', value: ambReady ? 'READY' : fmtShort(d.ambushCooldownUntil - now), color: ambReady ? C.green : C.white, size: 44 },
    { label: 'WEEKLY QUEST', value: quest ? `${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}` : 'NO QUEST', color: C.white, size: 44 }
  ];
  stats.forEach((st, i) => statCard(cv,
    x0 + (i % 3) * (cw + gx), y0 + Math.floor(i / 3) * (ch + gy),
    cw, ch, st.label, st.value, st.color, st.size, st.sub || ''));

  // ---------- Bottom bar ----------
  cv.roundRect(26, 514, LW - 52, 142, 14, C.bg, 0.74);
  cv.strokeRoundRect(26, 514, LW - 52, 142, 14, 1.8, C.goldDim, 0.95);
  cv.text(`BONUSES: ROB +${perks.robBonusPct}%  ·  WAR LOOT +${perks.lootBonusPct}%  ·  BANK +${perks.bankSharePct}%`,
    48, 532, 28, C.white, { weight: 0.2, maxWidth: LW - 96 });
  if (quest) {
    cv.text(`WEEKLY QUEST: ${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}${quest.claimed ? ` COMPLETED · NEXT IN ${fmtShort(quest.next_in_ms)}` : ''}  ·  REWARD ${Number(quest.reward_xp) || 0} XP + ${fmtMoney(quest.reward_bank)}`,
      48, 576, 24, quest.claimed ? C.goldBright : C.muted, { weight: 0.17, maxWidth: LW - 96 });
  }
  cv.text('CLAN QUEST   ·   CLAN AMBUSH   ·   CLAN WARS', LW - 48, 622, 19, C.goldDim, { align: 'right', weight: 0.16 });

  return encodePNG(base);
}

module.exports = { renderClanCard, loadBannerBg };
