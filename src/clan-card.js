// Big dark-fantasy Clan Banner for `.clan` / `.clan info`.
// Uses assets/clan-banner-bg.png (castle + crescent moon, with a soft black
// blurred veil behind the text zones) and draws large, crisp clan stats on top.
const fs = require('fs');
const path = require('path');
const { CardCanvas, encodePNG, decodePNG } = require('./profile-card');
const { drawFittedImage, loadRingImage } = require('./marriage-card');
const { money } = require('./utils');

// Logical layout is 1600x800; rendered at 2000x1000 (1.25x) so text stays
// crisp and large when Discord scales the image down in chat.
const LW = 1600, LH = 800, S = 1.25, W = LW * S, H = LH * S;
const BG_FILE = path.join(__dirname, '..', 'assets', 'clan-banner-bg.png');
let bgCache = null;

function loadBannerBg() {
  if (!bgCache) {
    try { bgCache = fs.existsSync(BG_FILE) ? decodePNG(fs.readFileSync(BG_FILE)) : null; }
    catch (_) { bgCache = null; }
  }
  return bgCache;
}

// Fast full-canvas blit when the background already matches W x H.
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
  cv.strokeCircle(cx, cy, R, 1.2, C.goldDim, 0.8);
  const initials = String(name || '?').trim().split(/\s+/).map(s => s[0] || '').join('').slice(0, 2) || '?';
  const isz = Math.max(11, Math.round(R * 0.85));
  cv.text(initials, cx - cv.measure(initials, isz) / 2, cy - isz / 2, isz, C.text, { weight: 0.2 });
}

function tile(cv, x, y, w, h, label, value, sub, color) {
  cv.roundRect(x, y, w, h, 12, C.tile, 0.88);
  cv.strokeRoundRect(x, y, w, h, 12, 1.3, mix(C.goldDim, color, 0.4), 0.85);
  cv.text(label, x + 14, y + 12, 12, mix(C.muted, color, 0.45), { weight: 0.17, maxWidth: w - 28 });
  let size = 28;
  while (size > 14 && cv.measure(value || '-', size) > w - 28) size -= 1;
  cv.text(value || '-', x + 14, y + 36, size, C.text, { weight: 0.21, maxWidth: w - 28 });
  if (sub) cv.text(sub, x + 14, y + h - 22, 10.5, C.muted, { weight: 0.15, maxWidth: w - 28 });
}

function fmtShort(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (s <= 0) return 'READY';
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
}

// Proxies logical 1600x800 coordinates onto the 2000x1000 canvas.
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

function renderClanCard(d) {
  const base = new CardCanvas(W, H, hex('#08070d'));
  const bg = loadBannerBg();
  if (bg && bg.width === W && bg.height === H) blitExact(base, bg);
  else drawFittedImage(base, bg, 0, 0, W, H);
  const cv = new ScaledCanvas(base);

  const perks = d.perks || { robBonusPct: 50, lootBonusPct: 0, maxMembers: 20, bankSharePct: 10 };
  const quest = d.quest || null;
  const now = Date.now();
  const xpNeed = d.xpNeeded || 100;
  const level = Number(d.level) || 1;

  // Subtle black translucent bands (over the pre-blurred background) for crisp words.
  cv.roundRect(24, 24, LW - 48, 196, 18, C.dark, 0.62);
  cv.strokeRoundRect(24, 24, LW - 48, 196, 18, 1.6, C.goldDim, 0.85);
  cv.roundRect(24, 498, LW - 48, 278, 18, C.dark, 0.68);
  cv.strokeRoundRect(24, 498, LW - 48, 278, 18, 1.6, C.goldDim, 0.85);

  // Header: framed ring crest + huge name + tag/owner + level/XP bar + power
  const bx = 48, by = 44, bs = 156;
  const logo = d.logo || null;
  const accent = logo && /^#[0-9a-f]{6}$/i.test(logo.color || '') ? hex(logo.color) : C.gold;
  cv.glow(bx + bs / 2, by + bs / 2, bs, accent, 0.18);
  cv.roundRect(bx, by, bs, bs, 16, C.dark, 0.9);
  cv.strokeRoundRect(bx, by, bs, bs, 16, 3, accent);
  cv.strokeRoundRect(bx + 7, by + 7, bs - 14, bs - 14, 11, 1, C.goldDim, 0.8);
  const crestTier = logo && logo.kind === 'preset' && logo.tier
    ? logo.tier
    : ['simple', 'silver', 'gold', 'diamond', 'emerald', 'ruby', 'sapphire', 'eternal'][clamp(Math.floor(level / 2), 0, 7)];
  const crestImg = logo && logo.kind === 'upload'
    ? (d.logoImage || null)
    : loadRingImage(crestTier);
  drawFittedImage(base, crestImg, (bx + 12) * S, (by + 12) * S, (bs - 24) * S, (bs - 24) * S);
  if (!crestImg) {
    cv.text(String(d.tag || 'CLAN'), bx + bs / 2, by + bs / 2 - 14, 22, C.goldBright, { align: 'center', weight: 0.2, maxWidth: bs - 20 });
  }
  if (logo && logo.kind === 'preset' && logo.letters) {
    cv.roundRect(bx + bs / 2 - 48, by + bs - 56, 96, 36, 8, accent, 0.92);
    cv.text(logo.letters, bx + bs / 2, by + bs - 49, 19, C.dark, { align: 'center', weight: 0.22, maxWidth: 88 });
  }

  const nx = 236;
  cv.text('CLAN PROFILE', nx, 44, 15, C.gold, { weight: 0.18 });
  let nameSize = 54;
  const name = String(d.name || 'Clan');
  while (nameSize > 24 && cv.measure(name, nameSize) > 950) nameSize -= 1;
  cv.text(name, nx, 68, nameSize, C.text, { weight: 0.21, maxWidth: 950 });
  cv.text(`TAG ${String(d.tag || '')}  ·  OWNER: ${String(d.ownerName || 'Unknown')}`, nx, 136, 22, C.goldBright, { weight: 0.19, maxWidth: 950 });
  cv.text(`LEVEL ${level}  ·  ${d.xp || 0}/${xpNeed} XP TO NEXT`, nx, 174, 16, C.muted, { weight: 0.16, maxWidth: 950 });
  const barW = 760;
  cv.roundRect(nx, 198, barW, 10, 5, C.tile, 0.9);
  const pct = clamp((Number(d.xp) || 0) / Math.max(1, xpNeed), 0, 1);
  if (pct > 0) cv.roundRect(nx, 198, Math.max(10, barW * pct), 10, 5, C.gold);

  const power = d.power != null ? d.power : Math.floor(level * 100 + (Number(d.bank) || 0) / 10000 + (d.memberCount || 0) * 20);
  cv.text('CLAN POWER', LW - 60, 78, 14, C.gold, { align: 'right', weight: 0.17 });
  cv.text(String(power), LW - 60, 104, 40, C.goldBright, { align: 'right', weight: 0.21 });
  cv.text(`BONUSES +${perks.robBonusPct} PCT ROB`, LW - 60, 162, 13, C.muted, { align: 'right', weight: 0.15, maxWidth: 350 });

  // Bottom band: 6 big stat tiles
  const stats = [
    { label: 'CLAN BANK', value: money(d.bank || 0), sub: 'SHARED TREASURY', color: C.blue },
    { label: 'MEMBERS', value: `${d.memberCount || 0}/${perks.maxMembers}`, sub: 'ACTIVE RAIDERS', color: C.violet },
    { label: 'POWER', value: String(power), sub: 'LEVEL + BANK + SQUAD', color: C.rose },
    { label: 'WAR COOLDOWN', value: d.warReady ? 'READY' : fmtShort(d.warCooldownUntil - now), sub: 'CLAN ROB / WAR', color: C.gold },
    { label: 'AMBUSH COOLDOWN', value: d.ambushReady ? 'READY' : fmtShort(d.ambushCooldownUntil - now), sub: 'CARAVAN RAIDS', color: C.blue },
    { label: 'WEEKLY QUEST', value: quest ? `${quest.progress}/${quest.target}` : '—', sub: quest ? quest.kind.toUpperCase() + (quest.claimed ? ' DONE' : '') : 'NO QUEST', color: C.green }
  ];
  const tw = 238, gap = 14, ty = 518, th = 112;
  stats.forEach((st, i) => tile(cv, 48 + i * (tw + gap), ty, tw, th, st.label, st.value, st.sub, st.color));

  cv.text(`ROB +${perks.robBonusPct} PCT   ·   WAR LOOT +${perks.lootBonusPct} PCT   ·   BANK SHARE ${perks.bankSharePct} PCT   ·   MAX MEMBERS ${perks.maxMembers}`,
    48, 654, 16, C.text, { weight: 0.18, maxWidth: LW - 96 });

  if (quest) {
    cv.text(`WEEKLY QUEST: ${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}${quest.claimed ? ' COMPLETED' : ''}   ·   REWARD ${Number(quest.reward_xp) || 0} XP + ${money(quest.reward_bank || 0)}`,
      48, 686, 14, quest.claimed ? C.goldBright : C.muted, { weight: 0.16, maxWidth: LW - 96 });
    const qW = LW - 96, qPct = clamp(quest.progress / Math.max(1, quest.target), 0, 1);
    cv.roundRect(48, 706, qW, 8, 4, C.tile, 0.9);
    if (qPct > 0) cv.roundRect(48, 706, Math.max(8, qW * qPct), 8, 4, C.gold);
  }

  const members = (d.members || []).slice(0, 8);
  cv.text('RAIDING PARTY', 48, 726, 12, C.gold, { weight: 0.17 });
  if (members.length) {
    members.forEach((m, i) => {
      const x = 200 + i * 168;
      drawAvatar(cv, x + 14, 738, 14, m.name || m.user_id);
      const label = String(m.name || ('USER ' + String(m.user_id).slice(-4))).toUpperCase().slice(0, 13);
      cv.text(label, x + 34, 728, 10, m.role === 'owner' ? C.goldBright : C.text, { weight: 0.15, maxWidth: 126 });
      cv.text(m.role === 'owner' ? 'OWNER' : 'MEMBER', x + 34, 742, 8.5, C.muted, { weight: 0.14, maxWidth: 126 });
    });
  } else {
    cv.text('NO MEMBERS YET', 260, 732, 12, C.muted, { weight: 0.16 });
  }
  cv.text('CLAN QUEST   ·   CLAN AMBUSH   ·   CLAN WARS', LW - 48, 754, 11, C.goldDim, { align: 'right', weight: 0.15 });

  return encodePNG(base);
}

module.exports = { renderClanCard, loadBannerBg };
