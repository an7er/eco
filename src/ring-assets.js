// The ONLY 8 wedding rings in the bot.
//
// Replace every `EMOJI_ID_HERE` with the real Discord custom emoji ID for your
// server, e.g. `<:simple_band:1234567890123456789>`. Do not swap these for
// default Unicode ring emojis: the shop embed and marriage card use these exact
// PNG files and custom emoji strings.
//
// Card artwork: assets/rings/<file> (cropped one-by-one from the ring sheet).
const fs = require('fs');
const path = require('path');

const RING_DEFS = [
  {
    tier: 'simple', name: 'Simple Band', price: 50000,
    description: 'A classic band for your first promise.',
    file: 'assets/rings/simple_band.png',
    emoji: '<:simple_band:EMOJI_ID_HERE>',
    color: '#d08b6c'
  },
  {
    tier: 'silver', name: 'Silver Band', price: 100000,
    description: '',
    file: 'assets/rings/silver_band.png',
    emoji: '<:silver_band:EMOJI_ID_HERE>',
    color: '#c0c8d0'
  },
  {
    tier: 'gold', name: 'Gold Band', price: 500000,
    description: '',
    file: 'assets/rings/gold_band.png',
    emoji: '<:gold_band:EMOJI_ID_HERE>',
    color: '#f5c451'
  },
  {
    tier: 'diamond', name: 'Diamond Ring', price: 2000000,
    description: '',
    file: 'assets/rings/diamond_ring.png',
    emoji: '<:diamond_ring:EMOJI_ID_HERE>',
    color: '#9fe8ff'
  },
  {
    tier: 'emerald', name: 'Emerald Ring', price: 10000000,
    description: '',
    file: 'assets/rings/emerald_ring.png',
    emoji: '<:emerald_ring:EMOJI_ID_HERE>',
    color: '#2ecc71'
  },
  {
    tier: 'ruby', name: 'Ruby Ring', price: 25000000,
    description: '',
    file: 'assets/rings/ruby_ring.png',
    emoji: '<:ruby_ring:EMOJI_ID_HERE>',
    color: '#e74c3c'
  },
  {
    tier: 'sapphire', name: 'Sapphire Ring', price: 50000000,
    description: '',
    file: 'assets/rings/sapphire_ring.png',
    emoji: '<:sapphire_ring:EMOJI_ID_HERE>',
    color: '#3b82f6'
  },
  {
    tier: 'eternal', name: 'Eternal Ring', price: 100000000,
    description: 'Forever and always.',
    file: 'assets/rings/eternal_ring.png',
    emoji: '<:eternal_ring:EMOJI_ID_HERE>',
    color: '#e8c66a'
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

function ringEmoji(tier) {
  const def = RING_BY_TIER.get(String(tier || '').toLowerCase());
  return def ? def.emoji : '';
}

function ringAsset(tier) {
  return RING_BY_TIER.get(String(tier || '').toLowerCase()) || null;
}

module.exports = { RING_DEFS, RING_BY_TIER, ASSETS_DIR, ringImagePath, ringImageUrl, ringEmoji, ringAsset };
