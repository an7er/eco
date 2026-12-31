// Wide 16:9 Clan Banner (1200x675) for `.clan` / `.clan info`.
// Pure programmatic drawing over the darkened fortress background
// (assets/clan-banner-bg.png with a 65% black gradient overlay) — no AI text
// or generated icons. Large bold text (24-52px) stays readable on PC & mobile.
const fs = require('fs');
const path = require('path');
const { CardCanvas, encodePNG, decodePNG } = require('./profile-card');
const { drawFittedImage, loadRingImage } = require('./marriage-card');
const { money } = require('./utils');

const W = 1200, H = 675;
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
    cv.line(a[0], a[1], b[0], b[1], 3, col);
  }
  cv.roundRect(x + 10, y + 10, s - 20, s - 20, 4, C.bg, 0.65);
  // Castle walls & towers
  cv.roundRect(x + s * 0.2, y + s * 0.52, s * 0.6, s * 0.22, 2, col, 0.22);
  cv.strokeRoundRect(x + s * 0.2, y + s * 0.52, s * 0.6, s * 0.22, 2, 1.6, col);
  for (const tx of [0.2, 0.68]) {
    cv.roundRect(x + s * tx, y + s * 0.34, s * 0.12, s * 0.4, 1, col, 0.25);
    cv.strokeRoundRect(x + s * tx, y + s * 0.34, s * 0.12, s * 0.4, 1, 1.4, col);
    for (let k = 0; k < 3; k++) {
      cv.line(x + s * tx + k * s * 0.04, y + s * 0.34,
        x + s * tx + k * s * 0.04, y + s * 0.28, 1.8, col);
    }
  }
  // Central keep + pointed roof
  cv.roundRect(x + s * 0.41, y + s * 0.26, s * 0.18, s * 0.48, 1, col, 0.28);
  cv.strokeRoundRect(x + s * 0.41, y + s * 0.26, s * 0.18, s * 0.48, 1, 1.6, col);
  cv.line(x + s * 0.39, y + s * 0.26, x + s * 0.5, y + s * 0.12, 2.2, col);
  cv.line(x + s * 0.61, y + s * 0.26, x + s * 0.5, y + s * 0.12, 2.2, col);
  // Gate
  cv.roundRect(x + s * 0.46, y + s * 0.6, s * 0.08, s * 0.14, 4, C.bg, 0.9);
  cv.strokeRoundRect(x + s * 0.46, y + s * 0.6, s * 0.08, s * 0.14, 4, 1.2, col);
}

function fmtShort(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (s <= 0) return 'READY';
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
}

function statCard(cv, x, y, w, h, label, value, color = C.white, size = 42, sub = '') {
  cv.roundRect(x, y, w, h, 12, C.card, 0.85);
  cv.strokeRoundRect(x, y, w, h, 12, 1.2, C.gold, 0.9);
  cv.text(label, x + 18, y + 16, 22, C.muted, { weight: 0.18, maxWidth: w - 36 });
  let vs = size;
  while (vs > 20 && cv.measure(value || '-', vs) > w - 36) vs -= 1;
  cv.text(value || '-', x + 18, y + 56, vs, color, { weight: 0.21, maxWidth: w - 36 });
  if (sub) cv.text(sub, x + 18, y + h - 28, 15, C.muted, { weight: 0.15, maxWidth: w - 36 });
}

function renderClanCard(d) {
  const cv = new CardCanvas(W, H, C.bg);
  const bg = loadBannerBg();
  if (bg && bg.width === W && bg.height === H) blitExact(cv, bg);
  else drawFittedImage(cv, bg, 0, 0, W, H);

  cv.strokeRoundRect(10, 10, W - 20, H - 20, 16, 2, C.goldDim, 0.85);

  const level = Number(d.level) || 1;
  const xpNeed = d.xpNeeded || 100;
  const perks = d.perks || { robBonusPct: 50, lootBonusPct: 0, maxMembers: 20, bankSharePct: 10 };
  const quest = d.quest || null;
  const power = d.power != null ? d.power : Math.floor(level * 100 + (Number(d.bank) || 0) / 10000 + (d.memberCount || 0) * 20);
  const logo = d.logo || null;
  const accent = logo && /^#[0-9a-f]{6}$/i.test(logo.color || '') ? hex(logo.color) : C.gold;
  const now = Date.now();

  // ---------- Top header: icon + name/tag + owner/level + XP bar ----------
  const ix = 26, iy = 22, is = 96;
  cv.glow(ix + is / 2, iy + is / 2, is, accent, 0.16);
  cv.roundRect(ix, iy, is, is, 10, C.bg, 0.9);
  cv.strokeRoundRect(ix, iy, is, is, 10, 2.5, accent);
  if (logo && logo.kind === 'upload' && d.logoImage) {
    drawFittedImage(cv, d.logoImage, ix + 6, iy + 6, is - 12, is - 12);
  } else if (logo && logo.kind === 'preset') {
    drawFittedImage(cv, loadRingImage(logo.tier || 'simple'), ix + 8, iy + 8, is - 16, is - 16);
    if (logo.letters) {
      cv.roundRect(ix + 10, iy + is - 34, is - 20, 26, 5, accent, 0.94);
      cv.text(logo.letters, ix + is / 2, iy + is - 30, 16, C.bg, { align: 'center', weight: 0.22, maxWidth: is - 26 });
    }
  } else {
    drawCastleShield(cv, ix, iy, is);
  }

  const nx = 142;
  let titleSize = 52;
  const title = `${String(d.name || 'Clan')} [${String(d.tag || '')}]`;
  while (titleSize > 28 && cv.measure(title, titleSize) > W - nx - 28) titleSize -= 1;
  cv.text(title, nx, 28, titleSize, C.white, { weight: 0.22, maxWidth: W - nx - 28 });

  let ownerSize = 26;
  const ownerLine = `OWNER: ${String(d.ownerName || 'Unknown')}  ·  LEVEL ${level} (${d.xp || 0}/${xpNeed} XP)`;
  while (ownerSize > 18 && cv.measure(ownerLine, ownerSize) > W - nx - 28) ownerSize -= 1;
  cv.text(ownerLine, nx, 92, ownerSize, C.gold, { weight: 0.19, maxWidth: W - nx - 28 });

  const barW = W - nx - 28;
  cv.roundRect(nx, 126, barW, 10, 5, C.card, 0.9);
  const pct = clamp((Number(d.xp) || 0) / Math.max(1, xpNeed), 0, 1);
  if (pct > 0) cv.roundRect(nx, 126, Math.max(10, barW * pct), 10, 5, C.gold);

  // ---------- Middle stat grid: 2 rows x 3 columns ----------
  const cw = 368, ch = 158, gx = 18, gy = 18, x0 = 26, y0 = 148;
  const warReady = d.warReady !== false && !(Number(d.warCooldownUntil) > now);
  const ambReady = d.ambushReady !== false && !(Number(d.ambushCooldownUntil) > now);
  const stats = [
    { label: 'CLAN BANK', value: fmtMoney(d.bank), color: C.white, size: 42, sub: 'SHARED TREASURY' },
    { label: 'MEMBERS', value: `${d.memberCount || 0} / ${perks.maxMembers}`, color: C.white, size: 42, sub: 'ACTIVE RAIDERS' },
    { label: 'CLAN POWER', value: String(power), color: C.white, size: 42, sub: 'LEVEL + BANK + SQUAD' },
    { label: 'WAR COOLDOWN', value: warReady ? 'READY' : fmtShort(d.warCooldownUntil - now), color: warReady ? C.green : C.white, size: 36 },
    { label: 'AMBUSH COOLDOWN', value: ambReady ? 'READY' : fmtShort(d.ambushCooldownUntil - now), color: ambReady ? C.green : C.white, size: 36 },
    { label: 'WEEKLY QUEST', value: quest ? `${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}` : 'NO QUEST', color: C.white, size: 36 }
  ];
  stats.forEach((st, i) => statCard(cv,
    x0 + (i % 3) * (cw + gx), y0 + Math.floor(i / 3) * (ch + gy),
    cw, ch, st.label, st.value, st.color, st.size, st.sub || ''));

  // ---------- Bottom bar: bonuses ----------
  cv.roundRect(26, 502, W - 52, 148, 14, C.bg, 0.72);
  cv.strokeRoundRect(26, 502, W - 52, 148, 14, 1.2, C.goldDim, 0.9);
  cv.text(`BONUSES: ROB +${perks.robBonusPct}%  ·  WAR LOOT +${perks.lootBonusPct}%  ·  BANK +${perks.bankSharePct}%`,
    48, 524, 24, C.white, { weight: 0.19, maxWidth: W - 96 });
  if (quest) {
    cv.text(`WEEKLY QUEST: ${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}${quest.claimed ? ' COMPLETED' : ''}  ·  REWARD ${Number(quest.reward_xp) || 0} XP + ${fmtMoney(quest.reward_bank)}`,
      48, 566, 20, quest.claimed ? C.goldBright : C.muted, { weight: 0.16, maxWidth: W - 96 });
  }
  cv.text('CLAN QUEST   ·   CLAN AMBUSH   ·   CLAN WARS', W - 48, 618, 16, C.goldDim, { align: 'right', weight: 0.15 });

  return encodePNG(cv);
}

module.exports = { renderClanCard, loadBannerBg };
