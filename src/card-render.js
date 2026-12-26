// Deterministic, dependency-free PNG card renderers for the economy bot:
//   renderInventoryCard(userData)   -> PNG Buffer  ("INVENTORY")
//   renderPropertiesCard(userData)  -> PNG Buffer  ("PROPERTIES & ASSETS")
//   renderCardsSideBySide(userData) -> PNG Buffer  (both cards, like the mock)
//
// Pure Node (no native canvas): everything is drawn with the anti-aliased
// CardCanvas from profile-card.js plus the painted icon set in
// assets/cards/icons (user-supplied art + the missing icons drawn in-house).
// Layout follows the supplied reference: dark rounded cards, raised tiles,
// icon + label rows, green income figures, equipped pill in the header.

'use strict';

const fs = require('fs');
const path = require('path');
const { CardCanvas, encodePNG, decodePNG, GLYPHS } = require('./profile-card');
const income = require('./income');
const config = require('./config');
const { PRODUCTS: CANNABIS_PRODUCTS } = require('./grow-content');

const ICONS_DIR = path.join(__dirname, '..', 'assets', 'cards', 'icons');

// ---------- palette (matches the reference screenshot) ----------
const C = {
  page: [23, 24, 27],
  cardTop: [43, 45, 50], cardBot: [37, 39, 43], cardBorder: [67, 70, 77], divider: [64, 67, 74],
  tileTop: [51, 53, 59], tileBot: [45, 47, 52], tileBorder: [64, 67, 74],
  white: [243, 244, 246], label: [214, 217, 222], muted: [154, 160, 168], dim: [124, 129, 137], footer: [132, 137, 146],
  green: [92, 217, 128], gold: [242, 199, 86], red: [226, 94, 82], amber: [232, 184, 76],
  pillBg: [38, 40, 45], pillBorder: [66, 69, 76],
  eqBg: [33, 35, 39], eqBorder: [61, 64, 71],
  incomeBg: [46, 43, 35], incomeBorder: [130, 103, 45],
  barTrack: [29, 31, 35], barBorder: [56, 59, 65]
};

const W = 936;          // Properties card width (2x the reference card)
const M = 14;           // outer margin around the card
const PAD = 30;         // inner horizontal padding
const CW = W - PAD * 2; // content width (876)
const RADIUS = 26;

// Inventory card: 704px card + 16px margins (736px total). Discord shows
// images at roughly 550px wide in chat, so the card is authored close to that
// preview size: everything is drawn in the same pixels the reader sees, with
// 4-column material tiles, 2-column gear cards and 3-column perk tiles.
const INV_W = 704, INV_M = 16, INV_PAD = 28, INV_RADIUS = 24;
const INV_CW = INV_W - INV_PAD * 2; // content width (648)
const INV_DIMS = { w: INV_W, m: INV_M, radius: INV_RADIUS };
const PROPS_DIMS = { w: W, m: M, radius: RADIUS };

const MAX_GEAR_CARDS = 12; // axes + rods shown combined (4 rows of 3)
const MAX_BOOK_TILES = 48;

// ---------- glyphs the profile font does not define ----------
const EXTRA_GLYPHS = {
  '&': { w: 4.3, p: [[[4.6, 6], [0.3, 3.1], [0.6, 1], [1.7, 0], [2.8, 0.8], [2.9, 2.1], [0.2, 6.1], [4.3, 6.1], [4.8, 4.3]]] },
  '[': { w: 2, p: [[[1.8, 0], [0.5, 0], [0.5, 6], [1.8, 6]]] },
  ']': { w: 2, p: [[[0.2, 0], [1.5, 0], [1.5, 6], [0.2, 6]]] },
  '×': { w: 3.2, p: [[[0.3, 1.2], [2.9, 4.8]], [[2.9, 1.2], [0.3, 4.8]]] }
};

// ---------- text (stroke font, mixed case, condensed like the reference) ----------
function cleanText(str) {
  return String(str == null ? '' : str).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function layoutText(str, size, opts = {}) {
  const condense = opts.condense == null ? 0.64 : opts.condense;
  const tracking = opts.tracking || 0;
  const baseUnit = size / 6;
  const items = [];
  let width = 0;
  for (const ch of cleanText(str)) {
    const lower = ch >= 'a' && ch <= 'z';
    const key = lower ? ch.toUpperCase() : ch;
    const g = GLYPHS[key] || EXTRA_GLYPHS[key] || GLYPHS['?'];
    const sc = lower ? 0.78 : 1;
    items.push({ g, sc });
    width += (g.w * sc + 1.7) * baseUnit * condense + tracking;
  }
  if (items.length) width -= 1.7 * baseUnit * condense + tracking;
  return { items, width: Math.max(0, width), baseUnit, condense, tracking };
}

function measureText(str, size, opts = {}) {
  const lay = layoutText(str, size, opts);
  return opts.maxWidth && lay.width > opts.maxWidth ? opts.maxWidth : lay.width;
}

// Draw one line of text with the given top-left (or aligned) anchor.
// Returns the drawn width. `opts`: weight, condense, tracking, align,
// maxWidth, alpha.
function drawText(cv, str, x, y, size, color, opts = {}) {
  const lay = layoutText(str, size, opts);
  let scale = 1;
  if (opts.maxWidth && lay.width > opts.maxWidth) scale = opts.maxWidth / lay.width;
  const drawW = lay.width * scale;
  let cx = opts.align === 'center' ? x - drawW / 2 : opts.align === 'right' ? x - drawW : x;
  const weight = opts.weight == null ? 0.16 : opts.weight;
  const alpha = opts.alpha == null ? 1 : opts.alpha;
  const stroke = Math.max(1.05, size * weight * scale);
  const unitX = lay.baseUnit * scale * lay.condense;
  const unitY = lay.baseUnit * scale;
  for (const it of lay.items) {
    const g = it.g, sc = it.sc, top = (1 - sc) * 6 * unitY;
    for (const poly of g.p) {
      for (let i = 0; i + 1 < poly.length; i++) {
        const a = poly[i], b = poly[i + 1];
        cv.line(cx + a[0] * unitX * sc, y + top + a[1] * unitY * sc,
          cx + b[0] * unitX * sc, y + top + b[1] * unitY * sc, stroke, color, alpha);
      }
    }
    cx += (g.w * sc + 1.7) * unitX + lay.tracking * scale;
  }
  return drawW;
}

function wrapWords(text, size, maxWidth, opts = {}) {
  const words = cleanText(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && measureText(next, size, opts) > maxWidth) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

// ---------- icons ----------
const iconCache = new Map();
function loadIcon(name) {
  if (iconCache.has(name)) return iconCache.get(name);
  let img = null;
  try { img = decodePNG(fs.readFileSync(path.join(ICONS_DIR, name + '.png'))); } catch (_) { img = null; }
  iconCache.set(name, img);
  return img;
}

function blitIcon(cv, img, dx, dy, dw, dh, alpha = 1) {
  if (!img || alpha <= 0) return;
  const iw = img.width, ih = img.height, d = img.data;
  const x0 = Math.max(0, Math.floor(dx)), x1 = Math.min(cv.w - 1, Math.ceil(dx + dw) - 1);
  const y0 = Math.max(0, Math.floor(dy)), y1 = Math.min(cv.h - 1, Math.ceil(dy + dh) - 1);
  if (x0 > x1 || y0 > y1) return;
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const u = (px + 0.5 - dx) / dw * iw - 0.5, v = (py + 0.5 - dy) / dh * ih - 0.5;
    const u0 = Math.floor(u), v0 = Math.floor(v), fx = u - u0, fy = v - v0;
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < 2; j++) {
      const vv = v0 + j, wy = j === 0 ? 1 - fy : fy;
      const cvv = vv < 0 ? 0 : vv >= ih ? ih - 1 : vv;
      for (let i = 0; i < 2; i++) {
        const uu = u0 + i, wx = i === 0 ? 1 - fx : fx;
        const cu = uu < 0 ? 0 : uu >= iw ? iw - 1 : uu;
        const idx = (cvv * iw + cu) * 4, al = d[idx + 3];
        if (!al) continue;
        const k = wx * wy * al;
        r += d[idx] * k; g += d[idx + 1] * k; b += d[idx + 2] * k; a += k;
      }
    }
    if (a <= 0.5) continue;
    cv.blend(px, py, [r / a, g / a, b / a], (a / 255) * alpha);
  }
}

function drawIcon(cv, name, x, y, size, alpha = 1) {
  blitIcon(cv, loadIcon(name), x, y, size, size, alpha);
}

// ---------- primitives ----------
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

function drawCardBg(cv, x, y, w, h, radius = RADIUS) {
  cv.roundRect(x - 5, y + 3, w + 10, h + 6, radius + 5, [0, 0, 0], 0.16);
  cv.roundRect(x - 2, y + 1, w + 4, h + 2, radius + 2, [0, 0, 0], 0.28);
  const top = C.cardTop, bot = C.cardBot;
  cv.roundRect(x, y, w, h, radius, (px, py) => {
    const t = clamp01((py - y) / h);
    return [top[0] + (bot[0] - top[0]) * t, top[1] + (bot[1] - top[1]) * t, top[2] + (bot[2] - top[2]) * t];
  });
  cv.strokeRoundRect(x, y, w, h, radius, 1.8, C.cardBorder, 0.95);
}

function drawTile(cv, x, y, w, h, r = 16, opts = {}) {
  const top = opts.top || C.tileTop, bot = opts.bot || C.tileBot;
  cv.roundRect(x, y, w, h, r, (px, py) => {
    const t = clamp01((py - y) / h);
    return [top[0] + (bot[0] - top[0]) * t, top[1] + (bot[1] - top[1]) * t, top[2] + (bot[2] - top[2]) * t];
  });
  cv.strokeRoundRect(x, y, w, h, r, 1.5, opts.border || C.tileBorder, opts.borderAlpha == null ? 1 : opts.borderAlpha, 0.95);
}

function drawBar(cv, x, y, w, h, pct, color) {
  cv.roundRect(x, y, w, h, h / 2, C.barTrack);
  cv.strokeRoundRect(x, y, w, h, h / 2, 1.2, C.barBorder, 0.9);
  const p = clamp01(pct);
  if (p > 0) {
    const fw = Math.max(h, w * p);
    cv.roundRect(x, y, Math.min(w, fw), h, h / 2, color);
  }
}

function divider(cv, x0, x1, y) {
  cv.line(x0, y, x1, y, 1.3, C.divider, 0.75);
}

function sectionTitle(cv, text, x, y, size = 25) {
  return drawText(cv, text, x, y, size, C.white, { weight: 0.2, tracking: 1.2, condense: 0.68 });
}

function pad2(n) { return String(n).padStart(2, '0'); }

function fmtLeft(ms) {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60), rm = m % 60;
  if (h < 24) return rm ? `${h}h ${rm}m` : `${h}h`;
  const d = Math.floor(h / 24), rh = h % 24;
  return rh ? `${d}d ${rh}h` : `${d}d`;
}

const dollar = n => '$' + Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-US');

// ---------- shared header bits ----------
const TIER_LABEL = { wood: 'Wood', copper: 'Copper', iron: 'Iron', gold: 'Gold', diamond: 'Diamond', netherite: 'Netherite' };

function equippedItem(user, kind) {
  const inv = (user && user.inventory) || {};
  const list = Array.isArray(inv[kind + 's']) ? inv[kind + 's'] : [];
  const id = user && user.gear ? user.gear[kind] : null;
  return list.find(x => x && x.id === id) || null;
}

function doubleHaulChance(power) {
  // Mirrors gear.js powerDoubleChance (+5% per Power point, 80% cap).
  return Math.min(80, Math.max(0, Number(power) || 0) * 5);
}

// =====================================================================
// INVENTORY CARD
// =====================================================================
// Every material in u.inventory.materials (same order as db defaults / gear.MATERIALS):
// 12 mined ores + 7 fish. All have painted 128px icons in assets/cards/icons.
const MAT_TILES = [
  { key: 'stone', name: 'Stone', icon: 'stone' },
  { key: 'dirt', name: 'Dirt', icon: 'dirt' },
  { key: 'sand', name: 'Sand', icon: 'sand' },
  { key: 'gravel', name: 'Gravel', icon: 'gravel' },
  { key: 'coal', name: 'Coal', icon: 'coal' },
  { key: 'copper', name: 'Copper', icon: 'copper' },
  { key: 'iron', name: 'Iron', icon: 'iron' },
  { key: 'silver', name: 'Silver', icon: 'silver' },
  { key: 'gold', name: 'Gold', icon: 'gold' },
  { key: 'diamond', name: 'Diamond', icon: 'diamond' },
  { key: 'netherite', name: 'Netherite', icon: 'netherite' },
  { key: 'special', name: 'Special Ore', icon: 'special' },
  { key: 'fish', name: 'Fish', icon: 'fish' },
  { key: 'salmon', name: 'Salmon', icon: 'salmon' },
  { key: 'tuna', name: 'Tuna', icon: 'tuna' },
  { key: 'pufferfish', name: 'Pufferfish', icon: 'pufferfish' },
  { key: 'rarefish', name: 'Rare Fish', icon: 'rarefish' },
  { key: 'shark', name: 'Shark', icon: 'shark' },
  { key: 'goldenfish', name: 'Golden Fish', icon: 'goldenfish' }
];
const BOOK_TYPES = ['luck', 'durability', 'power', 'critical'];

// ---------- material metadata for the Discord dropdown / item inspector ----------
const MATERIAL_EMOJI = {
  stone: '🧱', dirt: '🟫', sand: '🟨', gravel: '🪨', coal: '⚫', copper: '🟠', iron: '⛓️',
  silver: '⚪', gold: '🟡', diamond: '💎', netherite: '🟣', special: '⭐',
  fish: '🐟', salmon: '🐠', tuna: '🍱', pufferfish: '🐡', rarefish: '💠', shark: '🦈', goldenfish: '🌟'
};
// Rarity is derived from the live sell value (config.materialValue), so it
// follows any price change automatically.
const RARITY_TIERS = [
  { name: 'Legendary', min: 10000, color: 0xf2c756 },
  { name: 'Epic', min: 3000, color: 0xb06bff },
  { name: 'Rare', min: 400, color: 0x3b9dff },
  { name: 'Uncommon', min: 100, color: 0x57f287 },
  { name: 'Common', min: 0, color: 0xb5bac1 }
];

function materialSellPrice(key) {
  return Math.max(0, Math.round(Number(config.materialValue && config.materialValue[key]) || 0));
}

function rarityOf(price) {
  for (const r of RARITY_TIERS) if (price >= r.min) return r;
  return RARITY_TIERS[RARITY_TIERS.length - 1];
}

function materialInfo(key) {
  const tile = MAT_TILES.find(m => m.key === key);
  const prod = !tile && CANNABIS_PRODUCTS.find(p => p.id === key);
  const price = materialSellPrice(key);
  const rarity = rarityOf(price);
  if (prod) {
    return {
      key, name: key, icon: key, emoji: prod.emoji,
      price, rarity: rarity.name, rarityColor: rarity.color
    };
  }
  if (!tile) return null;
  return {
    key, name: tile.name, icon: tile.icon, emoji: MATERIAL_EMOJI[key] || '📦',
    price, rarity: rarity.name, rarityColor: rarity.color
  };
}

// Owned materials (quantity > 0), in catalogue order — powers the select menu.
// Mined/fished items come first, then the 12 cannabis strains/concentrates.
function ownedMaterials(user) {
  const mats = ((user || {}).inventory || {}).materials || {};
  const out = [];
  const seen = new Set();
  for (const tile of MAT_TILES) {
    const count = Math.max(0, Math.floor(Number(mats[tile.key]) || 0));
    if (count > 0) { out.push({ ...materialInfo(tile.key), count }); seen.add(tile.key); }
  }
  for (const key of Object.keys(mats)) {
    if (seen.has(key) || !config.materialValue[key]) continue;
    const count = Math.max(0, Math.floor(Number(mats[key]) || 0));
    if (count > 0) out.push({ ...materialInfo(key), count });
  }
  return out;
}

function buildGearCard(kind, item, index) {
  const tier = String(item.tier || (kind === 'axe' ? 'copper' : 'wood')).toLowerCase();
  const Tier = TIER_LABEL[tier] || cap(tier);
  const power = Math.max(0, Math.floor(Number(item.power) || 0));
  const icon = `${kind}-${tier}`;
  if (kind === 'axe' && item.rented) {
    const uses = Math.max(0, Math.floor(Number(item.uses) || 0));
    const maxUses = Math.max(1, Number(config.axeRentMines) || 25);
    return {
      kind, index, icon, rented: true, tier,
      title: `[${index}] ${Tier} Axe (Rent)`,
      short: `${Tier} Axe (Rent)`,
      sub: `${uses} mines left`,
      durability: uses, maxDurability: maxUses, pills: []
    };
  }
  const table = kind === 'axe' ? config.axeDurability : config.rodDurability;
  const max = Math.max(1, Math.floor(Number(item.maxDurability) || (table && table[tier]) || 40));
  const cur = Math.max(0, Math.min(max, Math.round(Number(item.durability == null ? max : item.durability))));
  const e = item.enchants || {};
  const pills = [];
  const luck = Math.max(0, Math.floor(Number(e.luck) || 0));
  const pw = Math.max(0, Math.floor(Number(e.power) || 0));
  const crit = Math.max(0, Math.floor(Number(e.critical) || 0));
  if (luck > 0) pills.push(`Luck ${luck}`);
  if (pw > 0) pills.push(`Power ${pw} (${doubleHaulChance(pw)}% ×2 Double Haul)`);
  if (crit > 0) pills.push(`Critical ${crit}`);
  const label = kind === 'axe' ? 'Axe' : 'Rod';
  return {
    kind, index, icon, rented: false, tier,
    title: `[${index}] ${Tier} ${label} +${power}`,
    short: `${Tier} ${label} +${power}`,
    sub: `${cur}/${max}`,
    durability: cur, maxDurability: max, pills
  };
}

function buildInventoryModel(user, now = Date.now()) {
  const u = user || {};
  const inv = u.inventory || {};
  const mats = inv.materials || {};
  const materials = MAT_TILES.map(m => ({ ...m, count: Math.max(0, Math.floor(Number(mats[m.key]) || 0)) }));
  const seen = new Set(MAT_TILES.map(m => m.key));
  for (const pr of CANNABIS_PRODUCTS) {
    if (seen.has(pr.id)) continue;
    materials.push({ key: pr.id, name: pr.id, icon: pr.id, count: Math.max(0, Math.floor(Number(mats[pr.id]) || 0)) });
  }
  const rawAxes = Array.isArray(inv.axes) ? inv.axes : [];
  const rawRods = Array.isArray(inv.rods) ? inv.rods : [];
  const axes = rawAxes.map((a, i) => buildGearCard('axe', a || {}, i));
  const rods = rawRods.map((r, i) => buildGearCard('rod', r || {}, i));
  const rawBooks = Array.isArray(inv.books) ? inv.books : [];
  const books = rawBooks.map((b, i) => ({
    index: i,
    type: BOOK_TYPES.includes(b && b.type) ? b.type : 'luck',
    level: Math.max(1, Math.floor(Number(b && b.level) || 1))
  }));

  // items & perks
  const itemList = Array.isArray(inv.items) ? inv.items : [];
  const countItem = k => itemList.filter(x => String(x).toLowerCase() === k).length;
  const lootbox = countItem('lootbox');
  const key = countItem('key');
  const insLeft = Math.max(0, (Number(u.insuranceUntil) || 0) - now);
  const cooldowns = u.cooldowns || {};
  const bpLeft = Math.max(0, (Number(cooldowns.bankProtectUntil) || 0) - now);
  const perks = [
    { key: 'lootbox', label: 'Loot Box', icon: 'lootbox', count: lootbox, active: lootbox > 0 },
    { key: 'key', label: 'Golden Key', icon: 'key', count: key, active: key > 0 },
    { key: 'insurance', label: 'Insurance', icon: 'insurance', active: insLeft > 0, status: insLeft > 0 ? fmtLeft(insLeft) + ' left' : 'Inactive' },
    { key: 'bail', label: 'Bail Card', icon: 'bailcard', active: true, status: 'Instant bail', statusColor: C.muted },
    { key: 'bankprotect', label: 'Bank Protection', icon: 'bankprotection', active: bpLeft > 0, status: bpLeft > 0 ? fmtLeft(bpLeft) + ' left' : 'Inactive' }
  ];

  const eqAxe = equippedItem(u, 'axe'), eqRod = equippedItem(u, 'rod');
  const equipped = {
    axe: eqAxe ? buildGearCard('axe', eqAxe, 0) : null,
    rod: eqRod ? buildGearCard('rod', eqRod, 0) : null
  };
  return { materials, axes, rods, books, perks, equipped };
}

function gearCardHeight(card) {
  // header (icon + title + durability bar) = 84px, then one pill per enchant
  return card.pills.length ? 100 + card.pills.length * 28 + (card.pills.length - 1) * 6 + 14 : 130;
}

function drawGearCard(cv, x, y, w, h, card) {
  drawTile(cv, x, y, w, h, 16);
  drawIcon(cv, card.icon, x + 10, y + 12, 66, card.rented ? 0.85 : 1);
  const textX = x + 84, maxW = w - 84 - 10;
  drawText(cv, card.title, textX, y + 11, 23, C.white, { weight: 0.19, maxWidth: maxW });
  drawText(cv, card.sub, textX, y + 41, 18.5, C.muted, { weight: 0.17 });
  const pct = card.maxDurability > 0 ? card.durability / card.maxDurability : 0;
  const netherite = card.kind === 'axe' && card.tier === 'netherite';
  const durCol = card.rented ? [124, 156, 232]
    : pct >= 0.995 ? C.green
    : netherite ? [154, 112, 240]
    : pct >= 0.5 ? C.green : pct >= 0.25 ? C.amber : C.red;
  const barX = textX, barW = w - 84 - 12;
  drawBar(cv, barX, y + 68, barW, 10, pct, durCol);
  let py = y + 92;
  for (const text of card.pills) {
    const padX = 11, ph = 28, ph2 = 9;
    const avail = w - 24 - padX * 2;
    const tw = measureText(text, 19, { weight: 0.17 });
    const scale = tw > avail ? avail / tw : 1;
    const pw = Math.min(w - 24, tw * scale + padX * 2);
    cv.roundRect(x + 12, py, pw, ph, ph2, C.pillBg);
    cv.strokeRoundRect(x + 12, py, pw, ph, ph2, 1.3, C.pillBorder, 1);
    drawText(cv, text, x + 12 + padX, py + 5, 19, [224, 227, 232], { weight: 0.17, maxWidth: avail });
    py += ph + 6;
  }
}

function drawInventoryContent(cv, ox, oy, user, now, opts = {}) {
  const model = buildInventoryModel(user, now);
  const L = ox + INV_PAD, R = ox + INV_W - INV_PAD;
  const headerTop = oy + 24;

  // ===== Header =====
  drawIcon(cv, 'ui-inventory', L - 4, headerTop - 2, 70);
  drawText(cv, 'INVENTORY', L + 72, headerTop + 8, 42, C.white, { weight: 0.2, tracking: 1.4, condense: 0.64 });

  // EQUIPPED pill (right)
  {
    const entries = [
      model.equipped.axe
        ? { icon: model.equipped.axe.icon, text: model.equipped.axe.short, dim: false }
        : { icon: 'axe-copper', text: 'No axe', dim: true },
      model.equipped.rod
        ? { icon: model.equipped.rod.icon, text: model.equipped.rod.short, dim: false }
        : { icon: 'rod-wood', text: 'No rod', dim: true }
    ];
    const labelSize = 14, labelOpts = { weight: 0.2, tracking: 1.3, condense: 0.66 };
    const labelW = measureText('EQUIPPED', labelSize, labelOpts);
    const entSize = 20, entIcon = 28, entGap = 12, padX = 14;
    const measured = entries.map(en => ({ ...en, tw: measureText(en.text, entSize, { weight: 0.19 }) }));
    const rowW = measured.reduce((s, en) => s + entIcon + 6 + en.tw, 0) + entGap * (measured.length - 1);
    const pillW = Math.max(labelW, rowW) + padX * 2;
    const pillH = 70;
    const px = R - pillW, py = headerTop;
    cv.roundRect(px, py, pillW, pillH, 14, C.eqBg);
    cv.strokeRoundRect(px, py, pillW, pillH, 14, 1.5, C.eqBorder, 1);
    drawText(cv, 'EQUIPPED', px + padX, py + 9, labelSize, C.muted, labelOpts);
    let ex = px + padX;
    const ey = py + 34;
    for (const en of measured) {
      drawIcon(cv, en.icon, ex, ey, entIcon, en.dim ? 0.3 : 1);
      drawText(cv, en.text, ex + entIcon + 6, ey + (entIcon - entSize) / 2 + 1, entSize, en.dim ? C.muted : C.white, { weight: 0.19 });
      ex += entIcon + 6 + en.tw + entGap;
    }
  }

  const divY = headerTop + 70 + 10;
  divider(cv, L, R, divY);
  let y = divY + 18;

  // ===== MATERIALS =====
  sectionTitle(cv, 'MATERIALS', L, y, 29);
  y += 29 + 16;
  {
    // Default view: only owned materials as big tiles; the rest are listed in a
    // compact "Not owned" line so all 19 are still accounted for on one page.
    const cols = 4, gapX = 10, gapY = 10, mW = Math.floor((INV_CW - gapX * (cols - 1)) / cols), mH = 168;
    const showAll = !!opts.showAll;
    const visible = showAll ? model.materials : model.materials.filter(m => m.count > 0);
    const missing = showAll ? [] : model.materials.filter(m => m.count <= 0);
    if (!visible.length) {
      drawTile(cv, L, y, INV_CW, 88, 16);
      drawText(cv, 'No materials yet - mine with .mine or fish with .fish.', L + INV_CW / 2, y + 32, 22, C.muted, { weight: 0.17, align: 'center', maxWidth: INV_CW - 32 });
      y += 88 + 12;
    } else {
      visible.forEach((m, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const x = L + col * (mW + gapX), ty = y + row * (mH + gapY);
        const active = m.count > 0;
        drawTile(cv, x, ty, mW, mH, 18);
        drawIcon(cv, m.icon, x + (mW - 102) / 2, ty + 8, 102, active ? 1 : 0.42);
        drawText(cv, 'x' + m.count, x + mW - 10, ty + 10, 26, active ? C.white : C.dim, { weight: 0.2, align: 'right', maxWidth: mW - 56 });
        drawText(cv, m.name, x + mW / 2, ty + mH - 45, 29, active ? C.label : C.muted, { weight: 0.18, align: 'center', maxWidth: mW - 10 });
      });
      const rows = Math.ceil(visible.length / cols);
      y += rows * mH + (rows - 1) * gapY;
    }
    if (missing.length) {
      y += 14;
      const lines = wrapWords(`Not owned: ${missing.map(m => m.name).join(', ')}`, 21, INV_CW, { weight: 0.16 });
      lines.forEach((ln, li) => drawText(cv, ln, L, y + li * 27, 21, C.dim, { weight: 0.16 }));
      y += lines.length * 27;
    }
    y += 28;
  }

  // ===== AXES & RODS =====
  sectionTitle(cv, 'AXES & RODS', L, y, 29);
  y += 29 + 16;
  {
    const allGear = [...model.axes, ...model.rods];
    const cards = allGear.slice(0, MAX_GEAR_CARDS);
    const hidden = allGear.length - cards.length;
    const cols = 2, gap = 12, cardW = Math.floor((INV_CW - gap * (cols - 1)) / cols);
    if (!cards.length) {
      drawTile(cv, L, y, INV_CW, 88, 16);
      drawText(cv, 'No axes or rods yet - buy one from .shop and equip it.', L + INV_CW / 2, y + 32, 22, C.muted, { weight: 0.17, align: 'center', maxWidth: INV_CW - 32 });
      y += 88;
    } else {
      for (let r0 = 0; r0 < cards.length; r0 += cols) {
        const row = cards.slice(r0, r0 + cols);
        const rowH = Math.max(130, ...row.map(gearCardHeight));
        row.forEach((card, c) => drawGearCard(cv, L + c * (cardW + gap), y, cardW, rowH, card));
        y += rowH + gap;
      }
      y -= gap;
    }
    if (hidden > 0) { y += 14; drawText(cv, `+${hidden} more gear not shown`, L, y, 20, C.dim, { weight: 0.16 }); y += 20; }
    y += 28;
  }

  // ===== ENCHANTED BOOKS =====
  sectionTitle(cv, 'ENCHANTED BOOKS', L, y, 29);
  y += 29 + 16;
  {
    const cols = 3, gap = 10, gapY = 10, tileW = Math.floor((INV_CW - gap * (cols - 1)) / cols), tileH = 86;
    const shown = model.books.slice(0, MAX_BOOK_TILES);
    if (!shown.length) {
      drawText(cv, 'No enchanted books yet.', L, y + 4, 22, C.muted, { weight: 0.17 });
      y += 32;
    } else {
      shown.forEach((b, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const x = L + col * (tileW + gap), ty = y + row * (tileH + gapY);
        drawTile(cv, x, ty, tileW, tileH, 16);
        drawIcon(cv, 'book-' + b.type, x + 8, ty + 15, 56);
        drawText(cv, `[${b.index}] ${cap(b.type)}`, x + 70, ty + 14, 22, C.white, { weight: 0.19, maxWidth: tileW - 70 - 8 });
        drawText(cv, '+' + b.level, x + 70, ty + 44, 20, C.muted, { weight: 0.17 });
      });
      const rows = Math.ceil(shown.length / cols);
      y += rows * (tileH + gapY) - gapY;
      if (model.books.length > shown.length) {
        y += 14;
        drawText(cv, `+${model.books.length - shown.length} more books not shown`, L, y, 20, C.dim, { weight: 0.16 });
        y += 20;
      }
    }
    y += 28;
  }

  // ===== ITEMS & PERKS =====
  sectionTitle(cv, 'ITEMS & PERKS', L, y, 29);
  y += 29 + 16;
  {
    const cols = 3, gap = 10, gapY = 10, tileW = Math.floor((INV_CW - gap * (cols - 1)) / cols), tileH = 176;
    model.perks.forEach((p, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const x = L + col * (tileW + gap), ty = y + row * (tileH + gapY);
      const active = p.active;
      drawTile(cv, x, ty, tileW, tileH, 16);
      drawIcon(cv, p.icon, x + (tileW - 90) / 2, ty + 8, 90, active ? 1 : 0.4);
      if (p.count != null) drawText(cv, 'x' + p.count, x + tileW - 12, ty + 12, 23, p.count > 0 ? C.white : C.dim, { weight: 0.2, align: 'right' });
      const lines = wrapWords(p.label, 24, tileW - 16, { weight: 0.19 });
      const lineH = 28, blockTop = ty + 102 + Math.max(0, (32 - lines.length * lineH) / 2);
      lines.forEach((ln, li) => drawText(cv, ln, x + tileW / 2, blockTop + li * lineH, 24, active ? C.label : C.muted, { weight: 0.19, align: 'center', maxWidth: tileW - 14 }));
      if (p.status) {
        const statusY = Math.max(ty + tileH - 27, blockTop + lines.length * lineH + 7);
        drawText(cv, p.status, x + tileW / 2, statusY, 18, active ? (p.statusColor || C.green) : C.dim, { weight: 0.17, align: 'center', maxWidth: tileW - 14, condense: 0.6 });
      }
    });
    const rows = Math.ceil(model.perks.length / cols);
    y += rows * tileH + (rows - 1) * gapY + 26;
  }

  // ===== Footer =====
  const d = new Date(now);
  drawText(cv, `Today at ${pad2(d.getHours())}:${pad2(d.getMinutes())}`, L, y, 19, C.footer, { weight: 0.16 });
  y += 19 + 22;
  return y - oy;
}

// =====================================================================
// PROPERTIES & ASSETS CARD
// =====================================================================
const ASSET_ICONS = {
  business: {
    'lemon stand': 'biz-lemon', 'coffee shop': 'biz-coffee', 'diner': 'biz-diner', 'restaurant': 'biz-restaurant',
    'hotel': 'biz-hotel', 'mega mall': 'biz-megamall'
  },
  pet: {
    'wolf': 'pet-wolf', 'cat': 'pet-cat', 'fox': 'pet-fox', 'turtle': 'pet-turtle',
    'hawk': 'pet-hawk', 'dragon': 'pet-dragon', 'phoenix': 'pet-phoenix', 'griffin': 'pet-griffin'
  },
  house: {
    'cottage': 'house-cottage', 'townhouse': 'house-townhouse', 'villa': 'house-villa',
    'mansion': 'house-mansion', 'estate': 'house-estate'
  },
  farm: {
    'farm plot': 'farm-farmplot', 'hydroponic': 'farm-hydroponic', 'hydroponic garden': 'farm-hydroponic',
    'orchard': 'farm-orchard', 'ranch': 'farm-ranch'
  },
  property: {
    'studio apartment': 'prop-studio', 'corner cafe': 'prop-cornercafe', 'artisan bakery': 'prop-artisanbakery',
    'warehouse': 'prop-warehouse', 'grand hotel': 'prop-grandhotel', 'shopping mall': 'prop-shoppingmall',
    'luxury villa': 'prop-luxuryvilla', 'private island': 'prop-privateisland'
  }
};
const FARM_DISPLAY = { 'farm plot': 'Farm Plot', 'hydroponic': 'Hydroponic Garden', 'orchard': 'Orchard', 'ranch': 'Ranch' };
const FALLBACK_ICON = { business: 'biz-lemon', pet: 'pet-wolf', house: 'house-cottage', farm: 'farm-farmplot', property: 'prop-studio' };

function prettyAssetName(kind, raw) {
  const s = String(raw || '').trim().replace(/^(Business|Pet|House|Farm|Property)\s*:\s*/i, '').trim();
  if (kind === 'farm') return FARM_DISPLAY[s.toLowerCase()] || s;
  return s;
}

function assetIcon(kind, name) {
  const map = ASSET_ICONS[kind] || {};
  const k = String(name || '').trim().toLowerCase();
  if (map[k]) return map[k];
  const keys = Object.keys(map);
  const hit = keys.find(key => k.includes(key)) || keys.find(key => key.includes(k));
  return hit ? map[hit] : (FALLBACK_ICON[kind] || 'biz-lemon');
}

const ASSET_GROUPS = [
  { key: 'business', title: 'BUSINESSES', empty: 'businesses', cols: 3, gapX: 14, gapY: 14, icon: 66, iconX: 12, textDx: 90, nameSize: 19, topCount: true },
  { key: 'pet', title: 'PETS', empty: 'pets', cols: 5, gapX: 12, gapY: 12, icon: 52, iconX: 8, textDx: 64, nameSize: 18, topCount: false },
  { key: 'house', title: 'HOUSES', empty: 'houses', cols: 5, gapX: 12, gapY: 12, icon: 52, iconX: 8, textDx: 64, nameSize: 18, topCount: false },
  { key: 'farm', title: 'FARMS', empty: 'farms', cols: 4, gapX: 12, gapY: 12, icon: 58, iconX: 10, textDx: 74, nameSize: 18, topCount: false },
  { key: 'property', title: 'PROPERTIES & REAL ESTATE', empty: 'properties', cols: 4, gapX: 14, gapY: 14, icon: 56, iconX: 9, textDx: 70, nameSize: 18, topCount: false }
];
const ASSET_TILE_H = 100;

function buildPropertiesModel(user) {
  const u = user || {};
  const one = (kind, entry) => {
    const n = income.normalize(entry);
    if (!n) return null;
    return {
      kind, name: prettyAssetName(kind, n.name),
      rate: Math.max(0, Number(n.rate) || 0), level: Math.max(1, Math.floor(Number(n.level) || 1)),
      count: 1, icon: assetIcon(kind, n.name)
    };
  };
  const propRaw = Array.isArray(u.properties) ? u.properties : [];
  const properties = propRaw.map(p => one('property', p)).filter(Boolean);
  const groups = {
    business: u.business ? [one('business', u.business)].filter(Boolean) : [],
    pet: u.pet ? [one('pet', u.pet)].filter(Boolean) : [],
    house: u.house ? [one('house', u.house)].filter(Boolean) : [],
    farm: u.farm ? [one('farm', u.farm)].filter(Boolean) : [],
    property: properties
  };
  const hourly = Object.values(groups).reduce((s, arr) => s + arr.reduce((a, e) => a + e.rate, 0), 0);
  return { groups, hourly };
}

function drawAssetTile(cv, x, y, g, tileW, entry) {
  drawTile(cv, x, y, tileW, ASSET_TILE_H, 16);
  const isProp = g.key === 'property';
  const iy = y + (ASSET_TILE_H - g.icon) / 2;
  drawIcon(cv, entry.icon, x + g.iconX, iy, g.icon);
  const tx = x + g.textDx;
  const nameMax = tileW - g.textDx - (g.topCount ? 46 : 8);
  drawText(cv, entry.name, tx, y + 19, g.nameSize, C.white, { weight: 0.19, maxWidth: nameMax });
  drawText(cv, `+${dollar(entry.rate)}/h`, tx, y + 43, 16, C.green, { weight: 0.185, maxWidth: tileW - g.textDx - 8 });
  drawText(cv, isProp ? `Lv.${entry.level}` : `x${entry.count}`, tx, y + 64, 14, C.muted, { weight: 0.17 });
  if (g.topCount && !isProp) {
    drawText(cv, `x${entry.count}`, x + tileW - 12, y + 14, 17, C.white, { weight: 0.2, align: 'right' });
  }
}

function drawPropertiesContent(cv, ox, oy, user) {
  const model = buildPropertiesModel(user);
  const L = ox + PAD, R = ox + W - PAD;
  const headerTop = oy + 24;

  // ===== Header =====
  drawIcon(cv, 'ui-properties', L - 4, headerTop - 3, 70);
  const titleW = drawText(cv, 'PROPERTIES & ASSETS', L + 74, headerTop + 12, 38, C.white, { weight: 0.2, tracking: 1.4, condense: 0.66 });

  // PASSIVE INCOME pill (right)
  {
    const label = 'PASSIVE INCOME:', size = 16.5, gap = 8, padX = 16;
    const labelOpts = { weight: 0.2, tracking: 0.6, condense: 0.68 };
    const amount = `${model.hourly < 0 ? '-' : '+'}${dollar(model.hourly)}/hr`;
    const labelW = measureText(label, size, labelOpts);
    const amountW = measureText(amount, size, { weight: 0.2, condense: 0.68 });
    const maxAvail = R - (L + 74 + titleW + 20);
    let pillW = labelW + gap + amountW + padX * 2;
    let scale = 1;
    if (pillW > maxAvail) { scale = Math.max(0.6, (maxAvail - padX * 2 - gap) / (labelW + amountW)); pillW = Math.min(pillW, maxAvail); }
    const pillH = 46;
    const px = R - pillW, py = headerTop + 10;
    cv.roundRect(px, py, pillW, pillH, 12, C.incomeBg);
    cv.strokeRoundRect(px, py, pillW, pillH, 12, 1.6, C.incomeBorder, 1);
    // subtle gold inner glow on the top edge
    cv.line(px + 14, py + 1.6, px + pillW - 14, py + 1.6, 1.2, [255, 226, 150], 0.28);
    const textY = py + (pillH - size) / 2 + 1;
    const lw = drawText(cv, label, px + padX, textY, size, C.gold, { ...labelOpts, maxWidth: labelW * scale });
    drawText(cv, amount, px + padX + lw + gap * scale, textY, size, model.hourly > 0 ? C.green : C.muted, { weight: 0.2, condense: 0.68, maxWidth: amountW * scale });
  }

  const divY = headerTop + 66 + 12;
  divider(cv, L, R, divY);
  let y = divY + 22;

  for (const g of ASSET_GROUPS) {
    sectionTitle(cv, g.title, L, y);
    y += 25 + 14;
    const entries = model.groups[g.key] || [];
    const tileW = Math.floor((CW - g.gapX * (g.cols - 1)) / g.cols);
    if (!entries.length) {
      drawText(cv, `No ${g.empty} yet.`, L, y + 3, 16.5, C.muted, { weight: 0.17 });
      y += 24;
    } else {
      entries.forEach((entry, i) => {
        const col = i % g.cols, row = Math.floor(i / g.cols);
        drawAssetTile(cv, L + col * (tileW + g.gapX), y + row * (ASSET_TILE_H + g.gapY), g, tileW, entry);
      });
      const rows = Math.ceil(entries.length / g.cols);
      y += rows * ASSET_TILE_H + (rows - 1) * g.gapY;
    }
    y += 26;
  }
  y -= 26;
  y += 26;
  return y - oy;
}

// =====================================================================
// RENDER ENTRY POINTS
// =====================================================================
function renderWithCard(drawContent, user, opts, dims) {
  const now = opts && opts.now ? opts.now : Date.now();
  const d = dims || PROPS_DIMS;
  const probe = new CardCanvas(8, 8); // measuring pass (clipped drawing is a no-op)
  const cardH = drawContent(probe, 0, 0, user, now, opts || {});
  const totalH = Math.ceil(cardH) + d.m * 2;
  const cv = new CardCanvas(d.w + d.m * 2, totalH, C.page);
  drawCardBg(cv, d.m, d.m, d.w, cardH, d.radius);
  drawContent(cv, d.m, d.m, user, now, opts || {});
  return encodePNG(cv);
}

// opts: { now, showAll } — showAll=false hides x0 materials by default.
function renderInventoryCard(userData, opts = {}) {
  return renderWithCard(drawInventoryContent, userData || {}, opts, INV_DIMS);
}

function renderPropertiesCard(userData, opts = {}) {
  return renderWithCard(drawPropertiesContent, userData || {}, opts, PROPS_DIMS);
}

function renderCardsSideBySide(userData, opts = {}) {
  const now = opts.now || Date.now();
  const a = decodePNG(renderInventoryCard(userData, { ...opts, now }));
  const b = decodePNG(renderPropertiesCard(userData, { now }));
  if (!a || !b) throw new Error('card render failed');
  const w = a.width + b.width, h = Math.max(a.height, b.height);
  const cv = new CardCanvas(w, h, C.page);
  const imgW = a.width, imgH = a.height;
  for (let y = 0; y < imgH; y++) for (let x = 0; x < imgW; x++) {
    const si = (y * imgW + x) * 4, di = (y * w + x) * 3;
    cv.buf[di] = a.data[si]; cv.buf[di + 1] = a.data[si + 1]; cv.buf[di + 2] = a.data[si + 2];
  }
  for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) {
    const si = (y * b.width + x) * 4, di = (y * w + x + imgW) * 3;
    cv.buf[di] = b.data[si]; cv.buf[di + 1] = b.data[si + 1]; cv.buf[di + 2] = b.data[si + 2];
  }
  return encodePNG(cv);
}

module.exports = {
  renderInventoryCard, renderPropertiesCard, renderCardsSideBySide,
  buildInventoryModel, buildPropertiesModel,
  ownedMaterials, materialInfo, MATERIAL_EMOJI, MAT_TILES,
  INV_W, ICONS_DIR
};
