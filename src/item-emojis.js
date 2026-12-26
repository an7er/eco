// Custom Discord item emojis (application emojis owned by the bot).
//
// Every painted inventory icon in assets/cards/icons is uploaded once as a
// Discord application emoji (e.g. `coal`, `diamond_axe`, `golden_fish`). The
// bot then references them as `<:coal:ID>` inside embeds, which gives native
// Discord behaviour: crisp icons in chat and a hover tooltip with the item
// name. Application emojis work in every server the bot is in and do not use
// the server's own emoji slots.
//
// IDs are cached in assets/cards/emoji-ids.json (committed after the first
// upload) and refreshed/auto-uploaded on startup so a fresh environment heals
// itself.

'use strict';

const fs = require('fs');
const path = require('path');
const { PRODUCTS: CANNABIS_PRODUCTS } = require('./grow-content');

const ICONS_DIR = path.join(__dirname, '..', 'assets', 'cards', 'icons');
const IDS_FILE = path.join(__dirname, '..', 'assets', 'cards', 'emoji-ids.json');

// icon base name (assets/cards/icons/<key>.png) -> Discord emoji name + Unicode
// fallback used only if a custom emoji is ever unavailable.
const ITEM_EMOJIS = {
  // materials
  stone: { name: 'stone', fallback: '🧱' },
  dirt: { name: 'dirt', fallback: '🟫' },
  sand: { name: 'sand', fallback: '🟨' },
  gravel: { name: 'gravel', fallback: '🪨' },
  coal: { name: 'coal', fallback: '⚫' },
  copper: { name: 'copper', fallback: '🟠' },
  iron: { name: 'iron', fallback: '⛓️' },
  silver: { name: 'silver', fallback: '⚪' },
  gold: { name: 'gold', fallback: '🟡' },
  diamond: { name: 'diamond', fallback: '💎' },
  netherite: { name: 'netherite', fallback: '🟣' },
  special: { name: 'special_ore', fallback: '⭐' },
  fish: { name: 'fish', fallback: '🐟' },
  salmon: { name: 'salmon', fallback: '🐠' },
  tuna: { name: 'tuna', fallback: '🍱' },
  pufferfish: { name: 'pufferfish', fallback: '🐡' },
  rarefish: { name: 'rare_fish', fallback: '💠' },
  shark: { name: 'shark', fallback: '🦈' },
  goldenfish: { name: 'golden_fish', fallback: '🌟' },
  // axes
  'axe-copper': { name: 'copper_axe', fallback: '🪓' },
  'axe-iron': { name: 'iron_axe', fallback: '🪓' },
  'axe-gold': { name: 'gold_axe', fallback: '🪓' },
  'axe-diamond': { name: 'diamond_axe', fallback: '🪓' },
  'axe-netherite': { name: 'netherite_axe', fallback: '🪓' },
  // rods
  'rod-wood': { name: 'wood_rod', fallback: '🎣' },
  'rod-iron': { name: 'iron_rod', fallback: '🎣' },
  'rod-diamond': { name: 'diamond_rod', fallback: '🎣' },
  'rod-netherite': { name: 'netherite_rod', fallback: '🎣' },
  // enchanted books
  'book-luck': { name: 'luck_book', fallback: '📗' },
  'book-durability': { name: 'durability_book', fallback: '📘' },
  'book-power': { name: 'power_book', fallback: '📕' },
  'book-critical': { name: 'critical_book', fallback: '📙' },
  // items & perks
  lootbox: { name: 'loot_box', fallback: '📦' },
  key: { name: 'golden_key', fallback: '🗝️' },
  insurance: { name: 'insurance', fallback: '🛡️' },
  bailcard: { name: 'bail_card', fallback: '🎫' },
  bankprotection: { name: 'bank_protection', fallback: '🔒' }
};
// Cannabis strains & concentrates — Unicode fallbacks (no custom icon PNGs).
for (const pr of CANNABIS_PRODUCTS) ITEM_EMOJIS[pr.id] = { name: '', fallback: pr.emoji };

// icon key -> emoji id (filled from emoji-ids.json, updated by syncItemEmojis)
const ids = {};
try {
  const stored = JSON.parse(fs.readFileSync(IDS_FILE, 'utf8'));
  for (const [key, id] of Object.entries(stored || {})) {
    if (ITEM_EMOJIS[key] && /^\d{5,25}$/.test(String(id))) ids[key] = String(id);
  }
} catch (_) { /* first run: syncItemEmojis uploads them */ }

function saveIds() {
  try {
    const out = {};
    for (const key of Object.keys(ITEM_EMOJIS)) if (ids[key]) out[key] = ids[key];
    fs.writeFileSync(IDS_FILE, JSON.stringify(out, null, 2) + '\n');
  } catch (err) {
    console.error('[emojis] could not save emoji ids:', err.message);
  }
}

function emojiId(iconKey) {
  return ids[iconKey] || '';
}

// `<:name:id>` when the custom emoji is known, otherwise the Unicode fallback.
function itemEmoji(iconKey) {
  const def = ITEM_EMOJIS[iconKey];
  if (!def) return '📦';
  const id = ids[iconKey];
  return id ? `<:${def.name}:${id}>` : def.fallback;
}

// Raw `<:name:id>` markup for helpers that only have an icon key.
function emojiName(iconKey) {
  return (ITEM_EMOJIS[iconKey] || {}).name || '';
}

// CDN URL for use as an embed thumbnail (custom emoji artwork, no attachment).
function itemEmojiUrl(iconKey) {
  const id = ids[iconKey];
  return id ? `https://cdn.discordapp.com/emojis/${id}.png` : null;
}

// Value for StringSelectMenu option `emoji:` — a custom emoji object when the
// item emoji is known, otherwise its Unicode fallback.
function itemEmojiOption(iconKey) {
  const def = ITEM_EMOJIS[iconKey];
  const id = ids[iconKey];
  if (def && id) return { id, name: def.name };
  return (def && def.fallback) || '📦';
}

// Refresh the id cache from Discord and upload any missing icons.
// `client` is a discord.js Client (uses client.application.emojis).
async function syncItemEmojis(client) {
  try {
    const app = client && client.application;
    if (!app || !app.emojis) return false;
    const existing = await app.emojis.fetch();
    const byName = new Map();
    for (const em of existing.values()) byName.set(em.name, em.id);
    let changed = false;
    let uploaded = 0;
    for (const [key, def] of Object.entries(ITEM_EMOJIS)) {
      if (!def.name) continue; // Unicode-only (cannabis strain)
      const id = byName.get(def.name);
      if (id) {
        if (ids[key] !== id) { ids[key] = id; changed = true; }
        continue;
      }
      const file = path.join(ICONS_DIR, key + '.png');
      if (!fs.existsSync(file)) { console.error('[emojis] missing icon file for', key); continue; }
      try {
        const created = await app.emojis.create({ name: def.name, attachment: file });
        ids[key] = created.id;
        byName.set(created.name, created.id);
        changed = true;
        uploaded++;
      } catch (err) {
        console.error(`[emojis] upload failed for ${def.name}:`, err.message);
      }
    }
    if (changed) saveIds();
    console.log(`[emojis] ${Object.keys(ids).length}/${Object.keys(ITEM_EMOJIS).length} item emojis ready` + (uploaded ? ` (uploaded ${uploaded} new)` : ''));
    return true;
  } catch (err) {
    console.error('[emojis] sync failed:', err.message);
    return false;
  }
}

module.exports = {
  ITEM_EMOJIS, IDS_FILE, ICONS_DIR,
  itemEmoji, itemEmojiUrl, itemEmojiOption, emojiName, emojiId, syncItemEmojis
};
