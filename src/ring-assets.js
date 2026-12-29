// All 24 wedding rings from the ring sheet, cropped one-by-one into
// assets/rings/. The `.shop rings` / `.rings` shop shows 8 per page (51-74).
//
// The first 8 are the exact originally specified rings (51-58) with their
// exact names, prices, descriptions and local PNG filenames. Replace every
// `EMOJI_ID_HERE` with the real Discord custom emoji ID for your server, e.g.
// `<:simple_band:1234567890123456789>`. No default Unicode ring emojis.
const fs = require('fs');
const path = require('path');

const RING_DEFS = [
  // 51-58 — exact 8-ring spec
  {
    tier: 'simple', name: 'Simple Band', price: 50000,
    description: 'A classic band for your first promise.',
    file: 'assets/rings/simple_band.png',
    emoji: '<:simple_band:1587620387993157766>',
    color: '#d08b6c'
  },
  {
    tier: 'silver', name: 'Silver Band', price: 100000,
    description: '',
    file: 'assets/rings/silver_band.png',
    emoji: '<:silver_band:1587620390937563309>',
    color: '#c0c8d0'
  },
  {
    tier: 'gold', name: 'Gold Band', price: 500000,
    description: '',
    file: 'assets/rings/gold_band.png',
    emoji: '<:gold_band:1587620393932292218>',
    color: '#f5c451'
  },
  {
    tier: 'diamond', name: 'Diamond Ring', price: 2000000,
    description: '',
    file: 'assets/rings/diamond_ring.png',
    emoji: '<:diamond_ring:1587620397145137378>',
    color: '#9fe8ff'
  },
  {
    tier: 'emerald', name: 'Emerald Ring', price: 10000000,
    description: '',
    file: 'assets/rings/emerald_ring.png',
    emoji: '<:emerald_ring:1587620400244854784>',
    color: '#2ecc71'
  },
  {
    tier: 'ruby', name: 'Ruby Ring', price: 25000000,
    description: '',
    file: 'assets/rings/ruby_ring.png',
    emoji: '<:ruby_ring:1587620403239587890>',
    color: '#e74c3c'
  },
  {
    tier: 'sapphire', name: 'Sapphire Ring', price: 50000000,
    description: '',
    file: 'assets/rings/sapphire_ring.png',
    emoji: '<:sapphire_ring:1587620406163021934>',
    color: '#3b82f6'
  },
  {
    tier: 'eternal', name: 'Eternal Ring', price: 100000000,
    description: 'Forever and always.',
    file: 'assets/rings/eternal_ring.png',
    emoji: '<:eternal_ring:1587620409178587338>',
    color: '#e8c66a'
  },
  // 59-74 — remaining 16 designs from the sheet (prices editable in the admin panel)
  {
    tier: 'platinum-signet', name: 'Platinum Signet', price: 750000,
    description: '',
    file: 'assets/rings/platinum_signet.png',
    emoji: '<:platinum_signet:1587620412106211478>',
    color: '#d8e2ec'
  },
  {
    tier: 'bronze-band', name: 'Bronze Band', price: 25000,
    description: '',
    file: 'assets/rings/bronze_band.png',
    emoji: '<:bronze_band:1587620416904503476>',
    color: '#b97a45'
  },
  {
    tier: 'rose-gold', name: 'Rose Gold', price: 300000,
    description: '',
    file: 'assets/rings/rose_gold.png',
    emoji: '<:rose_gold:1587620420046028984>',
    color: '#e6a08f'
  },
  {
    tier: 'garnet-ring', name: 'Garnet Ring', price: 3500000,
    description: '',
    file: 'assets/rings/garnet_ring.png',
    emoji: '<:garnet_ring:1587620423091101756>',
    color: '#c92a3b'
  },
  {
    tier: 'topaz-ring', name: 'Topaz Ring', price: 5000000,
    description: '',
    file: 'assets/rings/topaz_ring.png',
    emoji: '<:topaz_ring:1587620426228703304>',
    color: '#f2a93b'
  },
  {
    tier: 'amethyst-ring', name: 'Amethyst Ring', price: 7500000,
    description: '',
    file: 'assets/rings/amethyst_ring.png',
    emoji: '<:amethyst_ring:1587620429332480150>',
    color: '#a855f7'
  },
  {
    tier: 'dragons-eye', name: "Dragon's Eye", price: 15000000,
    description: '',
    file: 'assets/rings/dragons_eye.png',
    emoji: '<:dragons_eye:1587620432117239972>',
    color: '#65d94b'
  },
  {
    tier: 'moonstone-band', name: 'Moonstone Band', price: 20000000,
    description: '',
    file: 'assets/rings/moonstone_band.png',
    emoji: '<:moonstone_band:1587620435267297372>',
    color: '#dfe9f5'
  },
  {
    tier: 'void-stone', name: 'Void Stone', price: 30000000,
    description: '',
    file: 'assets/rings/void_stone.png',
    emoji: '<:void_stone:1587620438052179968>',
    color: '#7c4dff'
  },
  {
    tier: 'phoenix-band', name: 'Phoenix Band', price: 40000000,
    description: '',
    file: 'assets/rings/phoenix_band.png',
    emoji: '<:phoenix_band:1587620441151897600>',
    color: '#f59e0b'
  },
  {
    tier: 'chrono-band', name: 'Chrono Band', price: 60000000,
    description: '',
    file: 'assets/rings/chrono_band.png',
    emoji: '<:chrono_band:1587620444213612697>',
    color: '#d4a656'
  },
  {
    tier: 'lich-ring', name: 'Lich Ring', price: 75000000,
    description: '',
    file: 'assets/rings/lich_ring.png',
    emoji: '<:lich_ring:1587620447099420783>',
    color: '#a855f7'
  },
  {
    tier: 'sun-god-band', name: 'Sun-God Band', price: 120000000,
    description: '',
    file: 'assets/rings/sun_god_band.png',
    emoji: '<:sun_god_band:1587620449955872810>',
    color: '#ffbd3d'
  },
  {
    tier: 'tempest-ring', name: 'Tempest Ring', price: 150000000,
    description: '',
    file: 'assets/rings/tempest_ring.png',
    emoji: '<:tempest_ring:1587620452480721080>',
    color: '#60a5fa'
  },
  {
    tier: 'serpents-coil', name: "Serpent's Coil", price: 200000000,
    description: '',
    file: 'assets/rings/serpents_coil.png',
    emoji: '<:serpents_coil:1587620455806664825>',
    color: '#3fbf6a'
  },
  {
    tier: 'cosmic-ring', name: 'Cosmic Ring', price: 300000000,
    description: '',
    file: 'assets/rings/cosmic_ring.png',
    emoji: '<:cosmic_ring:1587620458428367100>',
    color: '#6366f1'
  }
];

const RING_BY_TIER = new Map(RING_DEFS.map(r => [r.tier, r]));
const ASSETS_DIR = path.join(__dirname, '..', 'assets');

function ringImagePath(tier) {
  const def = RING_BY_TIER.get(String(tier || '').toLowerCase());
  return def ? path.join(ASSETS_DIR, def.file.replace(/^assets\//, '')) : null;
}

// Public URL for the panel's Ring Shop table / player editor chips.
function ringImageUrl(tier) {
  const def = RING_BY_TIER.get(String(tier || '').toLowerCase());
  if (!def) return null;
  const name = path.basename(def.file);
  return fs.existsSync(path.join(ASSETS_DIR, 'rings', name)) ? `/assets/rings/${name}` : null;
}

// Absolute http(s) URL for Discord embed author icons (Discord cannot load
// relative paths). Override with RING_PUBLIC_URL / PANEL_PUBLIC_URL / CARD_PUBLIC_URL.
function ringPublicUrl(tier) {
  const rel = ringImageUrl(tier);
  if (!rel) return null;
  const raw = process.env.RING_PUBLIC_URL || process.env.PANEL_PUBLIC_URL || process.env.CARD_PUBLIC_URL || 'http://78.154.103.58:9329';
  const root = String(raw).trim().replace(/\/+$/, '');
  return (/^https?:\/\//i.test(root) ? root : 'https://' + root) + rel;
}

function ringEmoji(tier) {
  const def = RING_BY_TIER.get(String(tier || '').toLowerCase());
  return def ? def.emoji : '';
}

// Prefer a real custom emoji already uploaded to this bot's app/server whose
// name matches the cropped PNG (e.g. `simple_band`), so Discord renders the
// small ring PNG inline at the start of each shop line.
function resolveRingEmoji(tier, client) {
  const def = RING_BY_TIER.get(String(tier || '').toLowerCase());
  if (def && client && client.emojis && client.emojis.cache) {
    const name = path.basename(def.file, '.png');
    const found = client.emojis.cache.find(e => e.name === name);
    if (found) return `<${found.animated ? 'a' : ''}:${found.name}:${found.id}>`;
  }
  return ringEmoji(tier);
}

function isCustomEmoji(str) {
  return /^<a?:[a-z0-9_]+:\d+>$/i.test(String(str || ''));
}

function ringAsset(tier) {
  return RING_BY_TIER.get(String(tier || '').toLowerCase()) || null;
}

module.exports = {
  RING_DEFS, RING_BY_TIER, ASSETS_DIR, ringImagePath, ringImageUrl, ringPublicUrl,
  ringEmoji, resolveRingEmoji, isCustomEmoji, ringAsset
};
