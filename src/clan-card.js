// Dark-fantasy Clan Profile Card for `.clan info` (pure Node canvas, reuses
// the same renderer primitives as the Marriage Profile Card).
const { CardCanvas, encodePNG } = require('./profile-card');
const { drawFittedImage, loadRingImage } = require('./marriage-card');
const { money } = require('./utils');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t)
];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const C = {
  bg: hex('#0b0a10'), panel: hex('#15131d'), tile: hex('#1c1925'),
  border: hex('#3a3242'), gold: hex('#e8bf6a'), goldDim: hex('#9c7838'),
  goldBright: hex('#ffe5a3'), text: hex('#f5effa'), muted: hex('#9a91a8'),
  rose: hex('#e879a6'), violet: hex('#9f7aea'), blue: hex('#6aa8ff')
};

function drawCorner(cv, x, y, sx, sy) {
  cv.line(x, y, x + sx * 26, y, 2, C.gold, 0.65);
  cv.line(x, y, x, y + sy * 26, 2, C.gold, 0.65);
  cv.line(x + sx * 5, y + sy * 5, x + sx * 17, y + sy * 5, 1.2, C.goldDim, 0.8);
  cv.line(x + sx * 5, y + sy * 5, x + sx * 5, y + sy * 17, 1.2, C.goldDim, 0.8);
  cv.circle(x + sx * 10, y + sy * 10, 2.6, C.goldBright, 0.8);
}

function drawAvatar(cv, img, cx, cy, R, username) {
  if (!img || !img.data) {
    let h = 0;
    for (const ch of String(username || '?')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    const hue = h % 360;
    cv.circle(cx, cy, R, (x, y) => mix(
      [Math.round(90 + 50 * Math.sin(hue)), Math.round(70 + 40 * Math.sin(hue + 2)), Math.round(120 + 40 * Math.sin(hue + 4))],
      C.panel, clamp((y - (cy - R)) / (2 * R), 0, 1)
    ));
    const initials = String(username || '?').trim().split(/\s+/).map(s => s[0] || '').join('').slice(0, 2) || '?';
    const isz = Math.max(11, Math.round(R * 0.85));
    cv.text(initials, cx - cv.measure(initials, isz) / 2, cy - isz / 2, isz, C.text, { weight: 0.2 });
    return;
  }
  const aw = img.width, ah = img.height, d = img.data;
  const scale = Math.max((2 * R) / aw, (2 * R) / ah);
  const sample = (u, v, ch) => {
    if (u < 0 || v < 0 || u > aw - 1 || v > ah - 1) return 0;
    const ux = Math.floor(u), uy = Math.floor(v), fx = u - ux, fy = v - uy;
    const x2 = Math.min(aw - 1, ux + 1), y2 = Math.min(ah - 1, uy + 1);
    const p = (xx, yy) => d[(yy * aw + xx) * 4 + ch];
    return (p(ux, uy) * (1 - fx) + p(x2, uy) * fx) * (1 - fy) + (p(ux, y2) * (1 - fx) + p(x2, y2) * fx) * fy;
  };
  const x0 = Math.max(0, Math.floor(cx - R - 1)), x1 = Math.min(cv.w - 1, Math.ceil(cx + R + 1));
  const y0 = Math.max(0, Math.floor(cy - R - 1)), y1 = Math.min(cv.h - 1, Math.ceil(cy + R + 1));
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const dx = px + 0.5 - cx, dy = py + 0.5 - cy;
    const cov = clamp(R + 0.5 - Math.hypot(dx, dy), 0, 1);
    if (cov <= 0) continue;
    const a = (sample(dx / scale + aw / 2, dy / scale + ah / 2, 3) / 255) * cov;
    if (a <= 0) continue;
    cv.blend(px, py, [sample(dx / scale + aw / 2, dy / scale + ah / 2, 0),
      sample(dx / scale + aw / 2, dy / scale + ah / 2, 1),
      sample(dx / scale + aw / 2, dy / scale + ah / 2, 2)], a);
  }
}

function tile(cv, x, y, w, h, label, value, sub, color) {
  cv.roundRect(x, y, w, h, 14, C.tile);
  cv.strokeRoundRect(x, y, w, h, 14, 1.3, mix(C.goldDim, color, 0.35));
  cv.text(label, x + 18, y + 14, 10.5, mix(C.muted, color, 0.4), { weight: 0.17, maxWidth: w - 36 });
  let size = 24;
  while (size > 12 && cv.measure(value || '-', size) > w - 36) size -= 1;
  cv.text(value || '-', x + 18, y + 38, size, C.text, { weight: 0.2, maxWidth: w - 36 });
  if (sub) cv.text(sub, x + 18, y + h - 24, 10, C.muted, { weight: 0.15, maxWidth: w - 36 });
}

function renderClanCard(d) {
  const W = 900, H = 720;
  const cv = new CardCanvas(W, H, C.bg);
  const perks = d.perks || { robBonusPct: 50, lootBonusPct: 0, maxMembers: 20, bankSharePct: 10 };
  const quest = d.quest || null;

  cv.glow(110, 90, 340, C.gold, 0.10);
  cv.glow(780, 120, 320, C.violet, 0.09);
  cv.glow(740, 620, 300, C.rose, 0.05);
  for (let i = 0; i < 40; i++) {
    cv.circle(((i * 197 + 43) % (W - 60)) + 30, ((i * 131 + 71) % (H - 60)) + 30,
      i % 7 === 0 ? 1.4 : 0.9, C.goldBright, i % 3 === 0 ? 0.25 : 0.12);
  }
  cv.roundRect(12, 12, W - 24, H - 24, 22, C.panel);
  cv.strokeRoundRect(12, 12, W - 24, H - 24, 22, 2, C.goldDim, 0.9);
  cv.strokeRoundRect(20, 20, W - 40, H - 40, 18, 1, C.border, 0.7);
  drawCorner(cv, 30, 30, 1, 1);
  drawCorner(cv, W - 30, 30, -1, 1);
  drawCorner(cv, 30, H - 30, 1, -1);
  drawCorner(cv, W - 30, H - 30, -1, -1);

  // Clan crest: cropped ring PNG tied to the clan's level, framed in gold.
  const crestTier = ['simple', 'silver', 'gold', 'diamond', 'emerald', 'ruby', 'sapphire', 'eternal']
    [clamp(Math.floor((Number(d.level) || 1) / 2), 0, 7)];
  const cx = 106, cy = 104, R = 62;
  cv.glow(cx, cy, R + 40, C.gold, 0.24);
  cv.roundRect(cx - R, cy - R, 2 * R, 2 * R, 18, C.bg);
  cv.strokeRoundRect(cx - R, cy - R, 2 * R, 2 * R, 18, 3, C.gold);
  cv.strokeRoundRect(cx - R + 6, cy - R + 6, 2 * R - 12, 2 * R - 12, 13, 1, C.goldDim, 0.7);
  drawFittedImage(cv, loadRingImage(crestTier), cx - R + 10, cy - R + 10, 2 * R - 20, 2 * R - 20);
  if (!loadRingImage(crestTier)) {
    cv.text(String(d.tag || 'CLAN'), cx, cy - 12, 18, C.goldBright, { align: 'center', weight: 0.2, maxWidth: 2 * R - 16 });
  }

  const nx = 204;
  cv.text('CLAN PROFILE', nx, 36, 11.5, C.gold, { weight: 0.17 });
  let nameSize = 32;
  const name = String(d.name || 'Clan');
  while (nameSize > 17 && cv.measure(name, nameSize) > 620) nameSize -= 1;
  cv.text(name, nx, 58, nameSize, C.text, { weight: 0.2, maxWidth: 620 });
  cv.text(`TAG ${String(d.tag || '')}  ·  OWNER: ${String(d.ownerName || 'Unknown')}`, nx, 108, 15, C.goldBright, { weight: 0.19, maxWidth: 620 });
  cv.text(`LEVEL ${d.level || 1}  ·  ${d.xp || 0}/${d.xpNeeded || 100} XP TO NEXT`, nx, 140, 11.5, C.muted, { weight: 0.16, maxWidth: 620 });
  cv.line(44, 198, W - 44, 198, 1.4, mix(C.goldDim, C.border, 0.6));

  // 3x2 stat tiles
  const tiles = [
    { label: 'LEVEL', value: `${d.level || 1}`, sub: `NEXT AT ${d.xpNeeded || 100} XP`, color: C.gold },
    { label: 'CLAN BANK', value: money(d.bank || 0), sub: 'SHARED TREASURY', color: C.blue },
    { label: 'MEMBERS', value: `${d.memberCount || 0}/${perks.maxMembers}`, sub: 'ACTIVE RAIDERS', color: C.violet },
    { label: 'POWER', value: `${d.power || 0}`, sub: 'LEVEL + BANK + SQUAD', color: C.rose },
    { label: 'WAR COOLDOWN', value: d.warReady ? 'READY' : fmtShort(d.warCooldownUntil - Date.now()), sub: 'CLAN ROB / WAR', color: C.gold },
    { label: 'AMBUSH COOLDOWN', value: d.ambushReady ? 'READY' : fmtShort(d.ambushCooldownUntil - Date.now()), sub: 'CARAVAN RAIDS', color: C.blue }
  ];
  const tw = 256, th = 118, gx = 26, gy = 18;
  tiles.forEach((t, i) => {
    tile(cv, 44 + (i % 3) * (tw + gx), 216 + Math.floor(i / 3) * (th + gy), tw, th, t.label, t.value, t.sub, t.color);
  });

  // Bonuses + weekly quest
  cv.line(44, 490, W - 44, 490, 1.2, mix(C.goldDim, C.border, 0.6));
  cv.text('CLAN BONUSES', 46, 506, 11.5, C.gold, { weight: 0.17 });
  cv.text(`ROB +${perks.robBonusPct} PCT   ·   WAR LOOT +${perks.lootBonusPct} PCT   ·   BANK ${perks.bankSharePct} PCT   ·   MAX ${perks.maxMembers}`,
    46, 528, 12.5, C.text, { weight: 0.18, maxWidth: 810 });
  if (quest) {
    cv.text(`WEEKLY QUEST: ${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}${quest.claimed ? ' ✓' : ''}`,
      46, 558, 11.5, quest.claimed ? C.goldBright : C.muted, { weight: 0.16, maxWidth: 810 });
    const barW = 808, pct = clamp(quest.progress / Math.max(1, quest.target), 0, 1);
    cv.roundRect(46, 580, barW, 9, 4, C.tile);
    if (pct > 0) cv.roundRect(46, 580, Math.max(9, barW * pct), 9, 4, C.gold);
  }

  // Members row
  const members = (d.members || []).slice(0, 8);
  cv.line(44, 610, W - 44, 610, 1.1, mix(C.goldDim, C.border, 0.6));
  cv.text('RAIDING PARTY', 46, 624, 11, C.gold, { weight: 0.17 });
  if (members.length) {
    const slot = 100;
    members.forEach((m, i) => {
      const x = 46 + i * slot;
      drawAvatar(cv, null, x + 16, 656, 15, m.name || m.user_id);
      const label = String(m.name || ('USER ' + String(m.user_id).slice(-4))).toUpperCase().slice(0, 9);
      cv.text(label, x + 36, 646, 8.5, m.role === 'owner' ? C.goldBright : C.text, { weight: 0.15, maxWidth: 60 });
      cv.text(m.role === 'owner' ? 'OWNER' : 'MEMBER', x + 36, 662, 7.5, C.muted, { weight: 0.14, maxWidth: 60 });
    });
  } else {
    cv.text('NO MEMBERS YET', W / 2, 660, 12, C.muted, { align: 'center', weight: 0.16 });
  }
  cv.text('.CLAN QUEST  ·  .CLAN AMBUSH  ·  .CLAN WARS', W / 2, 692, 10.5, C.goldDim, { align: 'center', weight: 0.15 });
  return encodePNG(cv);
}

function fmtShort(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (s <= 0) return 'READY';
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
}

module.exports = { renderClanCard };
