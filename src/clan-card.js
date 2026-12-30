// Tall portrait Clan Banner for `.clan` / `.clan info`.
// Discord caps image width in chat (~432px) but not height, so a portrait
// 1200x2000 poster renders much larger and clearer than a wide landscape card.
const fs = require('fs');
const path = require('path');
const { CardCanvas, encodePNG, decodePNG } = require('./profile-card');
const { drawFittedImage, loadRingImage } = require('./marriage-card');
const { money } = require('./utils');

const W = 1200, H = 2000;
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

const C = {
  dark: hex('#07060b'), tile: hex('#100e18'),
  gold: hex('#e8bf6a'), goldDim: hex('#9c7838'),
  goldBright: hex('#ffe5a3'), text: hex('#faf5fd'),
  muted: hex('#b6adc4'), blue: hex('#8bb4ff'),
  rose: hex('#e879a6'), violet: hex('#b79aff'), green: hex('#5eead4')
};

function drawAvatar(cv, cx, cy, R, name) {
  let h = 0;
  for (const ch of String(name || '?')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const hue = h % 360;
  cv.circle(cx, cy, R, (x, y) => mix(
    [Math.round(95 + 45 * Math.sin(hue)), Math.round(75 + 35 * Math.sin(hue + 2)), Math.round(125 + 35 * Math.sin(hue + 4))],
    C.tile, clamp((y - (cy - R)) / (2 * R), 0, 1)
  ));
  cv.strokeCircle(cx, cy, R, 1.6, C.goldDim, 0.8);
  const initials = String(name || '?').trim().split(/\s+/).map(s => s[0] || '').join('').slice(0, 2) || '?';
  const isz = Math.max(13, Math.round(R * 0.85));
  cv.text(initials, cx - cv.measure(initials, isz) / 2, cy - isz / 2, isz, C.text, { weight: 0.2 });
}

function tile(cv, x, y, w, h, label, value, sub, color) {
  cv.roundRect(x, y, w, h, 16, C.tile, 0.9);
  cv.strokeRoundRect(x, y, w, h, 16, 1.8, mix(C.goldDim, color, 0.4), 0.9);
  cv.text(label, x + 20, y + 16, 18, mix(C.muted, color, 0.45), { weight: 0.17, maxWidth: w - 40 });
  let size = 44;
  while (size > 20 && cv.measure(value || '-', size) > w - 40) size -= 1;
  cv.text(value || '-', x + 20, y + 48, size, C.text, { weight: 0.21, maxWidth: w - 40 });
  if (sub) cv.text(sub, x + 20, y + h - 30, 14, C.muted, { weight: 0.15, maxWidth: w - 40 });
}

function fmtShort(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (s <= 0) return 'READY';
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
}

function renderClanCard(d) {
  const cv = new CardCanvas(W, H, hex('#08070d'));
  const bg = loadBannerBg();
  if (bg && bg.width === W && bg.height === H) blitExact(cv, bg);
  else drawFittedImage(cv, bg, 0, 0, W, H);

  const perks = d.perks || { robBonusPct: 50, lootBonusPct: 0, maxMembers: 20, bankSharePct: 10 };
  const quest = d.quest || null;
  const now = Date.now();
  const xpNeed = d.xpNeeded || 100;
  const level = Number(d.level) || 1;
  const logo = d.logo || null;
  const accent = logo && /^#[0-9a-f]{6}$/i.test(logo.color || '') ? hex(logo.color) : C.gold;

  // Ornate outer frame
  cv.strokeRoundRect(16, 16, W - 32, H - 32, 24, 3, C.goldDim, 0.9);
  cv.strokeRoundRect(26, 26, W - 52, H - 52, 18, 1.2, C.border || hex('#3a3242'), 0.7);

  // ---------- Top header panel ----------
  cv.roundRect(36, 36, W - 72, 570, 22, C.dark, 0.66);
  cv.strokeRoundRect(36, 36, W - 72, 570, 22, 2, C.goldDim, 0.9);

  const bx = 60, by = 62, bs = 220;
  cv.glow(bx + bs / 2, by + bs / 2, bs, accent, 0.2);
  cv.roundRect(bx, by, bs, bs, 18, C.dark, 0.92);
  cv.strokeRoundRect(bx, by, bs, bs, 18, 4, accent);
  cv.strokeRoundRect(bx + 9, by + 9, bs - 18, bs - 18, 12, 1.5, C.goldDim, 0.8);
  const crestTier = logo && logo.kind === 'preset' && logo.tier
    ? logo.tier
    : ['simple', 'silver', 'gold', 'diamond', 'emerald', 'ruby', 'sapphire', 'eternal'][clamp(Math.floor(level / 2), 0, 7)];
  const crestImg = logo && logo.kind === 'upload' ? (d.logoImage || null) : loadRingImage(crestTier);
  drawFittedImage(cv, crestImg, bx + 16, by + 16, bs - 32, bs - 32);
  if (!crestImg) {
    cv.text(String(d.tag || 'CLAN'), bx + bs / 2, by + bs / 2 - 20, 30, C.goldBright, { align: 'center', weight: 0.2, maxWidth: bs - 24 });
  }
  if (logo && logo.kind === 'preset' && logo.letters) {
    cv.roundRect(bx + bs / 2 - 70, by + bs - 76, 140, 50, 10, accent, 0.94);
    cv.text(logo.letters, bx + bs / 2, by + bs - 66, 28, C.dark, { align: 'center', weight: 0.22, maxWidth: 128 });
  }

  const nx = 316;
  cv.text('CLAN PROFILE', nx, 62, 20, C.gold, { weight: 0.18 });
  let nameSize = 72;
  const name = String(d.name || 'Clan');
  while (nameSize > 30 && cv.measure(name, nameSize) > W - nx - 60) nameSize -= 1;
  cv.text(name, nx, 92, nameSize, C.text, { weight: 0.21, maxWidth: W - nx - 60 });
  cv.text(`TAG ${String(d.tag || '')}`, nx, 188, 34, C.goldBright, { weight: 0.19, maxWidth: W - nx - 60 });
  cv.text(`OWNER: ${String(d.ownerName || 'Unknown')}`, nx, 236, 28, C.text, { weight: 0.18, maxWidth: W - nx - 60 });
  cv.text(`LEVEL ${level}  ·  ${d.xp || 0}/${xpNeed} XP`, nx, 286, 24, C.muted, { weight: 0.16, maxWidth: W - nx - 60 });
  const barW = W - nx - 60;
  cv.roundRect(nx, 324, barW, 16, 8, C.tile, 0.9);
  const pct = clamp((Number(d.xp) || 0) / Math.max(1, xpNeed), 0, 1);
  if (pct > 0) cv.roundRect(nx, 324, Math.max(16, barW * pct), 16, 8, C.gold);

  const power = d.power != null ? d.power : Math.floor(level * 100 + (Number(d.bank) || 0) / 10000 + (d.memberCount || 0) * 20);
  cv.text('CLAN POWER', W - 60, 372, 22, C.gold, { align: 'right', weight: 0.17 });
  cv.text(String(power), W - 60, 406, 60, C.goldBright, { align: 'right', weight: 0.21 });
  cv.text(`ROB +${perks.robBonusPct} PCT   ·   WAR LOOT +${perks.lootBonusPct} PCT   ·   BANK ${perks.bankSharePct} PCT   ·   MAX ${perks.maxMembers}`,
    60, 520, 22, C.text, { weight: 0.18, maxWidth: W - 120 });

  // ---------- Middle: castle & crescent moon artwork window ----------
  cv.strokeRoundRect(36, 640, W - 72, 570, 18, 2.5, C.goldDim, 0.85);

  // ---------- Bottom stats panel ----------
  cv.roundRect(36, 1230, W - 72, 734, 22, C.dark, 0.72);
  cv.strokeRoundRect(36, 1230, W - 72, 734, 22, 2, C.goldDim, 0.9);
  const stats = [
    { label: 'CLAN BANK', value: money(d.bank || 0), sub: 'SHARED TREASURY', color: C.blue },
    { label: 'MEMBERS', value: `${d.memberCount || 0}/${perks.maxMembers}`, sub: 'ACTIVE RAIDERS', color: C.violet },
    { label: 'POWER', value: String(power), sub: 'LEVEL + BANK + SQUAD', color: C.rose },
    { label: 'WAR COOLDOWN', value: d.warReady ? 'READY' : fmtShort(d.warCooldownUntil - now), sub: 'CLAN ROB / WAR', color: C.gold },
    { label: 'AMBUSH COOLDOWN', value: d.ambushReady ? 'READY' : fmtShort(d.ambushCooldownUntil - now), sub: 'CARAVAN RAIDS', color: C.blue },
    { label: 'WEEKLY QUEST', value: quest ? `${quest.progress}/${quest.target}` : '—', sub: quest ? quest.kind.toUpperCase() + (quest.claimed ? ' DONE' : '') : 'NO QUEST', color: C.green }
  ];
  const tw = 540, th = 136, gx = 24, gy = 20;
  stats.forEach((st, i) => tile(cv,
    60 + (i % 2) * (tw + gx), 1252 + Math.floor(i / 2) * (th + gy), tw, th, st.label, st.value, st.sub, st.color));

  if (quest) {
    cv.text(`WEEKLY QUEST: ${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}${quest.claimed ? ' COMPLETED' : ''}`,
      60, 1722, 20, quest.claimed ? C.goldBright : C.muted, { weight: 0.16, maxWidth: W - 120 });
    cv.text(`REWARD ${Number(quest.reward_xp) || 0} XP + ${money(quest.reward_bank || 0)}`,
      W - 60, 1722, 20, C.gold, { align: 'right', weight: 0.17, maxWidth: 420 });
    const qW = W - 120, qPct = clamp(quest.progress / Math.max(1, quest.target), 0, 1);
    cv.roundRect(60, 1756, qW, 14, 7, C.tile, 0.9);
    if (qPct > 0) cv.roundRect(60, 1756, Math.max(14, qW * qPct), 14, 7, C.gold);
  }

  const members = (d.members || []).slice(0, 8);
  cv.text('RAIDING PARTY', 60, 1794, 20, C.gold, { weight: 0.17 });
  if (members.length) {
    members.forEach((m, i) => {
      const x = 60 + (i % 4) * 275;
      const y = 1834 + Math.floor(i / 4) * 60;
      drawAvatar(cv, x + 22, y + 22, 21, m.name || m.user_id);
      const label = String(m.name || ('USER ' + String(m.user_id).slice(-4))).toUpperCase().slice(0, 13);
      cv.text(label, x + 52, y + 8, 16, m.role === 'owner' ? C.goldBright : C.text, { weight: 0.15, maxWidth: 210 });
      cv.text(m.role === 'owner' ? 'OWNER' : 'MEMBER', x + 52, y + 30, 12, C.muted, { weight: 0.14, maxWidth: 210 });
    });
  } else {
    cv.text('NO MEMBERS YET', 300, 1860, 20, C.muted, { weight: 0.16 });
  }
  cv.text('CLAN QUEST   ·   CLAN AMBUSH   ·   CLAN WARS', W - 60, 1940, 16, C.goldDim, { align: 'right', weight: 0.15 });

  return encodePNG(cv);
}

module.exports = { renderClanCard, loadBannerBg };
