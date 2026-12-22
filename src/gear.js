const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const { randInt, pick } = require('./utils');

const AXE_TIERS = ['copper', 'iron', 'gold', 'diamond', 'netherite'];
const ROD_TIERS = ['wood', 'iron', 'diamond', 'netherite'];
// Higher tiers are naturally stronger and luckier, even with no upgrades.
const TIER_POWER = { wood: 0, copper: 0, iron: 2, gold: 5, diamond: 9, netherite: 14 };
// Base ore yield per roll — each tier strictly beats the one before it.
const TIER_YIELD = {
  wood: [1, 2], copper: [1, 2], iron: [2, 3],
  gold: [3, 5], diamond: [5, 8], netherite: [8, 10]
};
function luckyRolls(luck, perfect) {
  return perfect ? 2 + Math.floor(luck / 4) : 1 + Math.floor(luck / 8);
}

// Ore drop bands (probability per roll). Rarer ores sit at the top; blocks are
// the leftover bulk. Diamond is deliberately more common than netherite.
const NORMAL_ORE_BANDS = [
  ['netherite', 0.005], ['diamond', 0.020], ['gold', 0.075],
  ['iron', 0.150], ['silver', 0.150], ['copper', 0.200], ['coal', 0.150],
  ['blocks', 0.250]
];
// During a mining event the rare bands widen and `special` is unlocked.
const EVENT_ORE_BANDS = [
  ['special', 0.150], ['netherite', 0.040], ['diamond', 0.100],
  ['gold', 0.090], ['iron', 0.140], ['silver', 0.140], ['copper', 0.160],
  ['coal', 0.110], ['blocks', 0.070]
];
const EVENT_RARE_BONUS = 0.04;
// How much of the rarity bonus reaches each rare ore. Diamond gets the larger
// share so netherite always stays the rarer ore. With a Netherite Axe (tier 14)
// and a maxed Power +16 the total bonus is 12 points:
//   netherite 0.5% + 12 × 0.375 = 5.0%
//   diamond   2.0% + 12 × 0.875 = 12.5%
const NETHERITE_BONUS_SHARE = 0.375;
const DIAMOND_BONUS_SHARE = 0.875;
// During an event, a player is guaranteed a special ore at least every
// SPECIAL_PITY event mines (the counter resets whenever one drops).
const SPECIAL_PITY = 4;

function axeRollBonus(axe, ev) {
  const luck = axe?.enchants?.luck || 0;
  const tierBonus = TIER_POWER[axe?.tier] || 0;
  const power = axe ? enchantPower(axe) + luck * 2 + tierBonus : 0;
  return power * 0.004 + luck * 0.002 + (ev ? EVENT_RARE_BONUS : 0);
}

// Full probability list for every ore band (including `blocks`), summing to 1.
// The rarity bonus goes to netherite/diamond; any overflow is taken from the
// common end (blocks first) so the table always remains a valid distribution.
function oreBands(axe, ev) {
  const bonus = axe ? axeRollBonus(axe, ev) : (ev ? EVENT_RARE_BONUS : 0);
  const bands = (ev ? EVENT_ORE_BANDS : NORMAL_ORE_BANDS).map(([mat, p]) => [mat, p]);
  for (const band of bands) {
    if (band[0] === 'netherite') band[1] += bonus * NETHERITE_BONUS_SHARE;
    else if (band[0] === 'diamond') band[1] += bonus * DIAMOND_BONUS_SHARE;
  }
  let overflow = bands.reduce((s, b) => s + b[1], 0) - 1;
  for (let i = bands.length - 1; i >= 0 && overflow > 1e-12; i--) {
    const mat = bands[i][0];
    if (mat === 'netherite' || mat === 'diamond') continue;
    const take = Math.min(bands[i][1], overflow);
    bands[i][1] -= take;
    overflow -= take;
  }
  return bands;
}

function pickOre(roll, ev, axe) {
  let acc = 0;
  for (const [mat, p] of oreBands(axe, ev)) {
    acc += p;
    if (p > 0 && roll < acc) return mat === 'blocks' ? pick(['stone', 'dirt', 'sand', 'gravel']) : mat;
  }
  return pick(['stone', 'dirt', 'sand', 'gravel']);
}

// Per-roll probabilities (0..1) for every ore, used by the `.mine` UI.
function miningRates(u) {
  const axe = u ? getEquipped(u, 'axe') : null;
  const ev = config.isMiningEvent();
  const out = {};
  for (const [mat, p] of oreBands(axe, ev)) {
    out[mat] = (out[mat] || 0) + p;
  }
  return out;
}
const BOOKS = ['luck', 'durability', 'power', 'critical'];
// Power book "Double Haul": +5% chance per Power point to double the whole
// mine or fishing catch (enchant cap +16 -> 80% max).
const POWER_DOUBLE_PER_LEVEL = 5;
const POWER_DOUBLE_MAX = 80;
function powerDoubleChance(item) {
  return Math.min(POWER_DOUBLE_MAX, (item?.enchants?.power || 0) * POWER_DOUBLE_PER_LEVEL);
}
const MATERIALS = ['stone', 'dirt', 'sand', 'gravel', 'coal', 'copper', 'iron', 'silver', 'gold', 'diamond', 'netherite', 'special', 'fish', 'salmon', 'tuna', 'pufferfish', 'rarefish', 'shark', 'goldenfish'];
const FISH = ['fish', 'salmon', 'tuna', 'pufferfish', 'rarefish', 'shark', 'goldenfish'];

function newAxe(tier, rented = false) {
  const max = config.axeDurability[tier] || 40;
  return {
    id: Math.random().toString(36).slice(2, 9),
    kind: 'axe', tier, rented,
    uses: rented ? config.axeRentMines : null,
    durability: rented ? config.axeRentMines : max,
    maxDurability: max,
    power: 0,
    enchants: {}
  };
}

function newRod(tier = 'wood') {
  const max = config.rodDurability[tier] || config.axeDurability[tier] || 40;
  return {
    id: Math.random().toString(36).slice(2, 9),
    kind: 'rod', tier, power: 0,
    durability: max, maxDurability: max,
    enchants: {}
  };
}

function newBook(type) {
  return {
    id: Math.random().toString(36).slice(2, 9),
    kind: 'book', type, level: randInt(1, 5)
  };
}

function getEquipped(u, kind) {
  const list = u.inventory[kind + 's'];
  const id = u.gear[kind];
  return list.find(x => x.id === id) || null;
}

function equip(u, kind, id) {
  const list = u.inventory[kind + 's'];
  const item = list.find(x => x.id === id);
  if (!item) return null;
  u.gear[kind] = id;
  return item;
}

function enchantPower(item) {
  return (item.power || 0) + (item.enchants?.power || 0);
}

function miningYield(u, perfect) {
  const axe = getEquipped(u, 'axe');
  if (!axe) return { error: 'You need an equipped axe! Use `.shop` to buy or rent one.' };
  if (axe.rented) {
    if (axe.uses <= 0) return { error: 'Your rented axe is broken! Rent or buy a new one.' };
    axe.uses--;
    axe.durability = axe.uses;
    if (axe.uses <= 0) {
      u.inventory.axes = u.inventory.axes.filter(a => a.id !== axe.id);
      u.gear.axe = null;
    }
  } else {
    const wear = perfect ? 2 : 3;
    axe.durability -= wear;
    if (axe.durability <= 0) {
      u.inventory.axes = u.inventory.axes.filter(a => a.id !== axe.id);
      u.gear.axe = null;
      return { broken: true, loot: {} };
    }
  }

  const luck = axe.enchants?.luck || 0;
  const [minYield, maxYield] = TIER_YIELD[axe.tier] || [1, 2];
  const ev = config.isMiningEvent();
  const eventMult = config.eventMultiplierFor('mine');
  // Total per mine stays inside the tier range. Events double it; luck adds a little.
  const total = (perfect ? maxYield : randInt(minYield, maxYield)) + Math.floor(luck / 5);
  const rolls = Math.min(total, luckyRolls(luck, perfect));
  const loot = {};
  const chosen = new Set();
  const mats = [];
  const pickMaterial = () => pickOre(Math.random(), ev, axe);
  // During a mining event, guarantee a special ore once the pity counter hits.
  const forceSpecial = ev && (u.stats.specialPity || 0) >= SPECIAL_PITY - 1;
  for (let i = 0; i < rolls; i++) {
    let mat = null;
    if (i === 0 && forceSpecial) {
      mat = 'special';
    } else {
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = pickMaterial();
        mat = candidate;
        if (!chosen.has(candidate) || attempt === 5) break;
      }
    }
    chosen.add(mat);
    mats.push(mat);
  }
  if (ev) {
    u.stats.specialPity = chosen.has('special') ? 0 : (u.stats.specialPity || 0) + 1;
  }
  const share = Math.floor(total / rolls);
  const extra = total - share * rolls;
  for (let i = 0; i < rolls; i++) {
    const amount = share + (i < extra ? 1 : 0);
    loot[mats[i]] = (loot[mats[i]] || 0) + amount * eventMult;
  }
  if (luck > 0) {
    const bigHit = (loot.diamond || 0) > 1 || (loot.netherite || 0) > 1;
    u.stats.luckPity = (u.stats.luckPity || 0) + 1;
    const pityAt = Math.max(3, 10 - Math.floor(luck / 3));
    if (bigHit || u.stats.luckPity >= pityAt) {
      if (!bigHit) {
        const mat = Math.random() < 0.3 ? 'netherite' : 'diamond';
        loot[mat] = (loot[mat] || 0) + 2 * eventMult;
      }
      u.stats.luckPity = 0;
    }
  }
  // Double Haul (Power book): each Power point gives a 5% chance to double
  // the entire harvest (ores, rare finds, events and all).
  const doubleChance = Math.min(POWER_DOUBLE_MAX, (axe.enchants?.power || 0) * POWER_DOUBLE_PER_LEVEL);
  const doubled = doubleChance > 0 && Math.random() * 100 < doubleChance;
  for (const [k, v] of Object.entries(loot)) {
    const gain = doubled ? v * 2 : v;
    loot[k] = gain;
    u.inventory.materials[k] = (u.inventory.materials[k] || 0) + gain;
    u.stats.weekValue = (u.stats.weekValue || 0) + (config.materialValue[k] || 0) * gain;
  }
  return { loot, doubled, doubleChance };
}

function fishingYield(u, perfect) {
  const rod = getEquipped(u, 'rod');
  if (!rod) return { error: 'You need an equipped fishing rod! Use `.shop` to buy one.' };
  // Rods have durability like axes: PERFECT wears 2, a miss wears 3.
  if (typeof rod.maxDurability !== 'number') {
    rod.maxDurability = config.rodDurability[rod.tier] || config.axeDurability[rod.tier] || 40;
  }
  if (typeof rod.durability !== 'number') rod.durability = rod.maxDurability;
  rod.durability -= perfect ? 2 : 3;
  if (rod.durability <= 0) {
    u.inventory.rods = u.inventory.rods.filter(r => r.id !== rod.id);
    if (u.gear.rod === rod.id) u.gear.rod = null;
    return { broken: true, loot: {} };
  }
  const luck = rod.enchants?.luck || 0;
  const tierBonus = TIER_POWER[rod.tier] || 0;
  const power = enchantPower(rod) + luck * 2 + tierBonus;
  const roll = Math.random() + power * 0.006 + luck * 0.006 + tierBonus * 0.01 + (perfect ? 0.12 : 0);
  let key;
  if (roll > 0.995) key = 'goldenfish';
  else if (roll > 0.975) key = 'shark';
  else if (roll > 0.93) key = 'rarefish';
  else if (roll > 0.85) key = 'pufferfish';
  else if (roll > 0.65) key = 'tuna';
  else if (roll > 0.38) key = 'salmon';
  else key = 'fish';
  const count = ((key === 'goldenfish' || key === 'shark') ? 1 : (perfect ? randInt(2, 4) : randInt(1, 2))) * config.eventMultiplierFor('fish');
  // Double Haul (Power book): each Power point gives a 5% chance to double the
  // whole catch (same species).
  const doubleChance = Math.min(POWER_DOUBLE_MAX, (rod.enchants?.power || 0) * POWER_DOUBLE_PER_LEVEL);
  const doubled = doubleChance > 0 && Math.random() * 100 < doubleChance;
  const gain = doubled ? count * 2 : count;
  u.inventory.materials[key] = (u.inventory.materials[key] || 0) + gain;
  return { loot: { [key]: gain }, doubled, doubleChance };
}

function repairAxe(u, index, kind = 'axe') {
  const item = u.inventory[kind + 's'][index];
  if (!item) return { error: 'Item not found.' };
  if (item.rented) return { error: 'Rented axes cannot be repaired — they break after 10 mines.' };
  if (typeof item.maxDurability !== 'number') return { error: 'Item has no durability.' };
  const cost = config.repairCost[item.tier] || 4;
  const mat = item.tier;
  if ((u.inventory.materials[mat] || 0) < cost) {
    return { error: `You need ${cost} ${mat} to repair this ${item.tier} ${kind}.` };
  }
  u.inventory.materials[mat] -= cost;
  item.durability = item.maxDurability;
  return { ok: true, cost, mat };
}

function combineAxes(u, i, j) {
  const a = u.inventory.axes[i], b = u.inventory.axes[j];
  if (!a || !b || i === j) return { error: 'Need two different axes.' };
  if (a.rented || b.rented) return { error: 'Rented axes cannot be combined.' };
  if (a.tier !== b.tier) return { error: 'Both axes must be the same tier.' };
  const result = {
    ...a,
    power: Math.max(a.power, b.power),
    durability: a.maxDurability,
    enchants: { ...a.enchants }
  };
  const removed = new Set([i, j].sort((x, y) => y - x));
  removed.forEach(idx => u.inventory.axes.splice(idx, 1));
  u.inventory.axes.push(result);
  u.gear.axe = result.id;
  return { ok: true, axe: result };
}

function upgradePower(u, kind, index) {
  const list = u.inventory[kind + 's'];
  const item = list[index];
  if (!item) return { error: 'Item not found.' };
  const key = kind + 'Power';
  if ((u.upgrades[key] || 0) >= config.axePowerMax) return { error: 'Already at maximum +16 power.' };
  const cost = 800 + (item.power + 1) * 450;
  if (u.cash < cost) return { error: `Need $${cost} to upgrade.` };
  u.cash -= cost;
  u.stats.spent = (u.stats.spent || 0) + cost;
  item.power += 1;
  u.upgrades[key] = item.power;
  // Upgrade cost is a sink (burned) — it does not fund the prize pool.
  db.addTransaction(u.id, 'upgrade', -cost, `${kind} power +1`);
  return { ok: true, cost, power: item.power };
}

function enchantItem(u, kind, itemIndex, bookIndex) {
  const item = u.inventory[kind + 's'][itemIndex];
  const book = u.inventory.books[bookIndex];
  if (!item || !book) return { error: 'Item or book not found.' };
  if (book.type === 'durability') {
    if (typeof item.maxDurability !== 'number') return { error: 'This item has no durability.' };
    item.maxDurability += config.durabilityBoostAmount;
    item.durability = item.maxDurability;
    u.inventory.books.splice(bookIndex, 1);
    return { ok: true, type: 'durability', restored: item.maxDurability };
  }
  item.enchants = item.enchants || {};
  const current = item.enchants[book.type] || 0;
  if (current >= 16) {
    return { error: `This ${item.kind || 'item'} is already at **${book.type} +16** (max level) — it cannot be enchanted further, your **${book.type} book** was not used.` };
  }
  item.enchants[book.type] = Math.min(16, current + book.level);
  u.inventory.books.splice(bookIndex, 1);
  return { ok: true, type: book.type, level: item.enchants[book.type], capped: current + book.level > 16 };
}

function lootBoxReward(u) {
  const rewards = [];
  const roll = Math.random();
  if (roll < 0.30) {
    const axe = newAxe(pick(AXE_TIERS));
    u.inventory.axes.push(axe);
    rewards.push(`${axe.tier} axe`);
  } else if (roll < 0.55) {
    const rod = newRod(pick(ROD_TIERS));
    u.inventory.rods.push(rod);
    rewards.push(`${rod.tier} rod`);
  } else if (roll < 0.75) {
    const book = newBook(pick(BOOKS));
    u.inventory.books.push(book);
    rewards.push(`${book.type} book (+${book.level})`);
  } else if (roll < 0.90) {
    const book = newBook(pick(BOOKS));
    u.inventory.books.push(book);
    rewards.push(`${book.type} book (+${book.level})`);
  } else {
    // Cash reward is minted; the loot box price itself was burned (sink).
    const amount = randInt(300, 1500);
    u.cash += amount;
    u.stats.earned += amount;
    db.addTransaction(u.id, 'lootbox', amount, 'cash reward');
    rewards.push(`$${amount}`);
  }
  return rewards;
}

function materialPrice(mat) {
  const kind = FISH.includes(mat) ? 'fish' : 'mine';
  // Mining/fishing events multiply their own materials; the separate "sell"
  // event multiplies every material and fish price (the two stack).
  const eventMult = config.eventMultiplierFor(kind) * Math.max(1, Number(config.eventMultiplierFor('sell')) || 1);
  // Selling mints the payout — it is not deducted from the treasury, so the
  // price depends only on the base value and any active event.
  return Math.max(1, Math.round((config.materialValue[mat] || 0) * eventMult));
}

function sellValue(u) {
  let total = 0;
  for (const [k, v] of Object.entries(u.inventory.materials)) {
    total += materialPrice(k) * v;
  }
  return total;
}

// Zeros the materials and returns what the bank should pay. Callers pay via eco.payEssential.
function sellAll(u) {
  const total = sellValue(u);
  if (total <= 0) return 0;
  for (const k of Object.keys(u.inventory.materials)) u.inventory.materials[k] = 0;
  return total;
}

module.exports = {
  AXE_TIERS, ROD_TIERS, BOOKS, MATERIALS, FISH, SPECIAL_PITY,
  oreBands, pickOre,
  POWER_DOUBLE_PER_LEVEL, POWER_DOUBLE_MAX, powerDoubleChance,
  newAxe, newRod, newBook, getEquipped, equip,
  enchantPower, miningYield, miningRates, fishingYield, repairAxe, combineAxes,
  upgradePower, enchantItem, lootBoxReward, materialPrice, sellValue, sellAll
};
