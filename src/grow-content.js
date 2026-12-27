// HazeHouse — all game catalogues. Everything here is abstract, fictional game
// data (timers, coins, XP, database rows). No real-world instructions.

// 12-tier cannabis catalogue: classic & exotic flower strains (1-6),
// top-shelf flower & concentrates (7-12). Short lowercase IDs are the canonical
// item tags used in stash, dropdowns, orders, mastery and `.sell`.
const PRODUCTS = [
  { id: 'bud',      name: 'bud',      label: 'Reggie Bud',      emoji: '🌿', tier: 1,  unlock: 1,  cost: 150,   growMin: 2,   yieldMin: 1, yieldMax: 3, price: 600,     xp: 11,   heat: 0.4 },
  { id: 'haze',     name: 'haze',     label: 'Lemon Haze',      emoji: '🍋', tier: 2,  unlock: 3,  cost: 600,   growMin: 5,   yieldMin: 1, yieldMax: 3, price: 2200,    xp: 27,   heat: 0.6 },
  { id: 'skunk',    name: 'skunk',    label: 'Super Skunk',     emoji: '🧪', tier: 3,  unlock: 6,  cost: 1500,  growMin: 10,  yieldMin: 1, yieldMax: 3, price: 5500,    xp: 52,   heat: 0.9 },
  { id: 'kush',     name: 'kush',     label: 'OG Kush',         emoji: '🌲', tier: 4,  unlock: 10, cost: 3500,  growMin: 20,  yieldMin: 1, yieldMax: 3, price: 12000,   xp: 90,   heat: 1.2 },
  { id: 'diesel',   name: 'diesel',   label: 'Sour Diesel',     emoji: '⛽', tier: 5,  unlock: 15, cost: 7500,  growMin: 30,  yieldMin: 1, yieldMax: 3, price: 24000,   xp: 146,  heat: 1.6 },
  { id: 'gelato',   name: 'gelato',   label: 'Gelato #41',      emoji: '🍨', tier: 6,  unlock: 20, cost: 14000, growMin: 45,  yieldMin: 1, yieldMax: 3, price: 45000,   xp: 226,  heat: 2.0 },
  { id: 'widow',    name: 'widow',    label: 'White Widow',     emoji: '❄️', tier: 7,  unlock: 26, cost: 28000, growMin: 60,  yieldMin: 1, yieldMax: 3, price: 85000,   xp: 353,  heat: 2.4 },
  { id: 'runtz',    name: 'runtz',    label: 'Pink Runtz',      emoji: '🍬', tier: 8,  unlock: 32, cost: 50000, growMin: 80,  yieldMin: 1, yieldMax: 3, price: 150000,  xp: 525,  heat: 2.8 },
  { id: 'hash',     name: 'hash',     label: 'Moroccan Hash',   emoji: '🟤', tier: 9,  unlock: 38, cost: 90000, growMin: 105, yieldMin: 1, yieldMax: 3, price: 260000,  xp: 772,  heat: 3.2 },
  { id: 'wax',      name: 'wax',      label: 'Golden Shatter',  emoji: '🟡', tier: 10, unlock: 45, cost: 160000,growMin: 135, yieldMin: 1, yieldMax: 3, price: 450000,  xp: 1133, heat: 3.7 },
  { id: 'rosin',    name: 'rosin',    label: 'Live Rosin',      emoji: '🧈', tier: 11, unlock: 52, cost: 280000,growMin: 165, yieldMin: 1, yieldMax: 3, price: 780000,  xp: 1665, heat: 4.2 },
  { id: 'moonrock', name: 'moonrock', label: 'Caviar Moonrock', emoji: '🌙', tier: 12, unlock: 60, cost: 500000,growMin: 210, yieldMin: 1, yieldMax: 3, price: 1400000, xp: 2507, heat: 4.8 }
];
const PLOT_UNLOCK_LEVELS = [1, 5, 10, 18, 28, 38, 50, 60]; // 8 plots max
const MAX_LEVEL = 100;
const MASTERY_MAX = 10;

const CUSTOMERS = [
  'Mira the Bartender', 'Dev the DJ', 'Old Sal', 'Nico', 'Juno', 'Big T', 'Wren', 'Kaz',
  'Rook', 'Lena', 'Sable', 'Otis', 'Pax', 'Ivy', 'Dex', 'Moxie', 'Tally', 'Bram'
];

const COSMETICS = [
  // id, name, slot, price, bonusType, bonusValue, emoji
  { id: 'walls_brick',    name: 'Peeling Brick',     slot: 'walls',     price: 3000,   bonus: { type: 'sell', value: 0.02 }, emoji: '🧱' },
  { id: 'walls_neon',     name: 'Neon Panels',       slot: 'walls',     price: 25000,  bonus: { type: 'sell', value: 0.03 }, emoji: '🟪' },
  { id: 'walls_velvet',   name: 'Velvet Wallpaper',  slot: 'walls',     price: 80000,  bonus: { type: 'sell', value: 0.05 }, emoji: '🧵' },
  { id: 'walls_obsidian', name: 'Obsidian Planks',   slot: 'walls',     price: 250000, bonus: { type: 'sell', value: 0.07 }, emoji: '⬛' },
  { id: 'floor_concrete', name: 'Concrete Floor',    slot: 'floors',    price: 2000,   bonus: null,                          emoji: '⬜' },
  { id: 'floor_tile',     name: 'Checkered Tile',    slot: 'floors',    price: 12000,  bonus: { type: 'heat', value: 0.02 }, emoji: '🏁' },
  { id: 'floor_rugs',     name: 'Persian Rugs',      slot: 'floors',    price: 60000,  bonus: { type: 'heat', value: 0.04 }, emoji: '🧶' },
  { id: 'floor_mirror',   name: 'Mirror Floor',      slot: 'floors',    price: 180000, bonus: { type: 'heat', value: 0.06 }, emoji: '🪞' },
  { id: 'furn_table',     name: 'Card Table',        slot: 'furniture', price: 5000,   bonus: { type: 'grow', value: 0.02 }, emoji: '🃏' },
  { id: 'furn_screen',    name: 'Big Screen',        slot: 'furniture', price: 30000,  bonus: { type: 'grow', value: 0.03 }, emoji: '📺' },
  { id: 'furn_arcade',    name: 'Arcade Cabinets',   slot: 'furniture', price: 90000,  bonus: { type: 'grow', value: 0.05 }, emoji: '🕹️' },
  { id: 'furn_bar',       name: 'Chrome Bar',        slot: 'furniture', price: 220000, bonus: { type: 'grow', value: 0.07 }, emoji: '🍸' },
  { id: 'light_bulbs',    name: 'Warm Bulbs',        slot: 'lighting',  price: 4000,   bonus: { type: 'raid', value: 0.02 }, emoji: '💡' },
  { id: 'light_uv',       name: 'UV Lamps',          slot: 'lighting',  price: 20000,  bonus: { type: 'yield', value: 0.02 }, emoji: '🔆' },
  { id: 'light_laser',    name: 'Laser Rig',         slot: 'lighting',  price: 75000,  bonus: { type: 'yield', value: 0.04 }, emoji: '🔦' },
  { id: 'light_sunset',   name: 'Sunset Lamps',      slot: 'lighting',  price: 200000, bonus: { type: 'yield', value: 0.06 }, emoji: '🌇' },
  { id: 'theme_cozy',     name: 'Cozy Den',          slot: 'theme',     price: 15000,  bonus: { type: 'sell', value: 0.02 }, emoji: '🛋️' },
  { id: 'theme_neon',     name: 'Neon Underground',  slot: 'theme',     price: 60000,  bonus: { type: 'heat', value: 0.03 }, emoji: '🌃' },
  { id: 'theme_mansion',  name: 'Mansion Vault',     slot: 'theme',     price: 150000, bonus: { type: 'grow', value: 0.03 }, emoji: '🏛️' },
  { id: 'theme_empire',   name: 'Emerald Empire',    slot: 'theme',     price: 400000, bonus: { type: 'sell', value: 0.05 }, emoji: '💚' }
];
const BONUS_CAPS = { sell: 0.25, heat: 0.25, grow: 0.25, raid: 0.30, yield: 0.15 };

const ROUTES = [
  { id: 'riverside',       name: 'Riverside',       unlock: 1,  minutes: 10,   coins: 350,    xp: 40 },
  { id: 'old_town',        name: 'Old Town',        unlock: 4,  minutes: 30,   coins: 1000,   xp: 110 },
  { id: 'harbor',          name: 'Harbor Docks',    unlock: 8,  minutes: 60,   coins: 2400,   xp: 240 },
  { id: 'neon_district',   name: 'Neon District',   unlock: 13, minutes: 120,  coins: 5600,   xp: 480 },
  { id: 'desert_junction', name: 'Desert Junction', unlock: 19, minutes: 240,  coins: 12500,  xp: 900 },
  { id: 'mountain_pass',   name: 'Mountain Pass',   unlock: 26, minutes: 480,  coins: 29000,  xp: 1700 },
  { id: 'border_city',     name: 'Border City',     unlock: 35, minutes: 720,  coins: 62000,  xp: 3200 },
  { id: 'offshore_hub',    name: 'Offshore Hub',    unlock: 45, minutes: 1440, coins: 150000, xp: 6500 }
];

const CREW_RARITIES = {
  common:    { name: 'Common',    emoji: '⚪', weight: 60, perLevel: 0.010, levelCost: 400,  color: 0x95a5a6 },
  rare:      { name: 'Rare',      emoji: '🔵', weight: 27, perLevel: 0.014, levelCost: 700,  color: 0x3498db },
  epic:      { name: 'Epic',      emoji: '🟣', weight: 10, perLevel: 0.019, levelCost: 1400, color: 0x9b59b6 },
  legendary: { name: 'Legendary', emoji: '🟡', weight: 3,  perLevel: 0.026, levelCost: 2800, color: 0xf1c40f }
};

const CREW_ABILITIES = {
  grow:  { label: 'Faster grow time',   emoji: '⏱️' },
  yield: { label: 'More yield',          emoji: '📦' },
  heat:  { label: 'Lower heat gain',     emoji: '🧊' },
  raid:  { label: 'Lower raid chance',   emoji: '🛡️' },
  sell:  { label: 'Higher sell price',   emoji: '💰' },
  route: { label: 'Higher route payouts', emoji: '🚚' }
};

const CREW_ROLES = [
  { ability: 'heat',  names: ['Street Lookout', 'Rooftop Spotter', 'Signal Watcher', 'Ghost Eye'] },
  { ability: 'grow',  names: ['Backroom Chemist', 'Mix Master', 'Formula Chef', 'Grand Alchemist'] },
  { ability: 'raid',  names: ['Corner Enforcer', 'Muscle', 'Vault Guard', 'Iron Boss'] },
  { ability: 'route', names: ['Getaway Driver', 'Courier', 'Wheelman', 'Phantom Rider'] },
  { ability: 'sell',  names: ['Street Seller', 'Hustler', 'Broker', 'Kingpin\'s Voice'] },
  { ability: 'yield', names: ['Pack Runner', 'Stack Counter', 'Crate Boss', 'Warehouse Keeper'] }
];
const MAX_CREW = 12;
const CREW_LEVEL_CAP = 10;

const FRONTS = [
  { id: 'laundromat', name: 'Laundromat',     emoji: '🧺', unlock: 5,  cost: 15000,  rate: 120,   capHours: 6 },
  { id: 'car_wash',   name: 'Car Wash',        emoji: '🚗', unlock: 10, cost: 40000,  rate: 300,   capHours: 6 },
  { id: 'vape_shop',  name: 'Vape Shop',       emoji: '💨', unlock: 15, cost: 90000,  rate: 700,   capHours: 6 },
  { id: 'pawn_shop',  name: 'Pawn Shop',       emoji: '🏷️', unlock: 22, cost: 220000, rate: 1600,  capHours: 6 },
  { id: 'nightclub',  name: 'Nightclub',       emoji: '🪩', unlock: 30, cost: 550000, rate: 4000,  capHours: 6 },
  { id: 'casino',     name: 'Casino Lounge',   emoji: '🎰', unlock: 40, cost: 1400000, rate: 10000, capHours: 6 },
  { id: 'marina',     name: 'Marina',          emoji: '⛵', unlock: 50, cost: 3500000, rate: 26000, capHours: 6 }
];
const FRONT_MAX_LEVEL = 5;

// Seasonal pass — cosmetics & coins only (no pay-to-win).
const PASS_TIERS = 20;
const PASS_XP_PER_TIER = 150;
const PASS_PREMIUM_COST = 25000;
const PASS_FREE_COINS = tier => 300 + tier * 250;
const PASS_PREMIUM_COINS = tier => 600 + tier * 400;
const PASS_PREMIUM_TITLES = { 5: 'Haze Runner', 10: 'Neon Baron', 15: 'Shadow Tycoon', 20: 'Eclipse Kingpin' };

module.exports = {
  PRODUCTS, PLOT_UNLOCK_LEVELS, MAX_LEVEL, MASTERY_MAX, CUSTOMERS,
  COSMETICS, BONUS_CAPS, ROUTES, CREW_RARITIES, CREW_ABILITIES, CREW_ROLES,
  MAX_CREW, CREW_LEVEL_CAP, FRONTS, FRONT_MAX_LEVEL,
  PASS_TIERS, PASS_XP_PER_TIER, PASS_PREMIUM_COST, PASS_FREE_COINS, PASS_PREMIUM_COINS, PASS_PREMIUM_TITLES
};
