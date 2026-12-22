const MAX_LEVEL = 5;
const LEVEL_STEP = 0.4;        // +40% of base rate per level above 1
const UPGRADE_COST_FACTOR = 0.6; // each level costs 60% of base price × current level
const MAX_PROPERTIES = 8;
const PROPERTY_REFUND = 0.55;  // sell back for 55% of everything invested
const SLOT_KEYS = ['business', 'pet', 'house', 'farm'];
const SLOT_LABELS = { business: 'Business', pet: 'Pet', house: 'House', farm: 'Farm' };
const HOUR = 60 * 60 * 1000;

const clampLevel = l => Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(l) || 1)));

function levelMult(level) {
  return 1 + LEVEL_STEP * (clampLevel(level) - 1);
}

// Normalize a stored passive entry (handles legacy { name, rate, last } objects).
function normalize(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const level = clampLevel(entry.level);
  const baseRate = Number.isFinite(Number(entry.baseRate))
    ? Number(entry.baseRate)
    : Math.round((Number(entry.rate) || 0) / levelMult(level));
  const basePrice = Number.isFinite(Number(entry.basePrice)) && Number(entry.basePrice) > 0
    ? Number(entry.basePrice)
    : Math.round(baseRate * 800);
  const invested = Number.isFinite(Number(entry.invested))
    ? Number(entry.invested)
    : basePrice;
  return {
    ...entry,
    level,
    baseRate,
    rate: Math.round(baseRate * levelMult(level)),
    basePrice,
    invested,
    last: Number.isFinite(Number(entry.last)) ? Number(entry.last) : Date.now()
  };
}

// Build a fresh owned entry from a shop item (type business/pet/house/farm/property).
function newOwned(item, now = Date.now()) {
  const d = item.data || {};
  const rate = Math.max(0, Math.floor(Number(d.rate) || 0));
  return normalize({
    name: item.name,
    baseRate: rate,
    basePrice: Math.floor(item.price),
    invested: Math.floor(item.price),
    level: 1,
    last: now,
    // Marks entries created after the 5x passive income buff (see db.js
    // migratePassiveRates) so the startup migration never scales them twice.
    rateV: 2
  });
}

function propertiesOf(u) {
  if (!Array.isArray(u.properties)) u.properties = [];
  // Normalize in place (keep the same array identity so callers holding a
  // reference see upgrades/removals).
  for (let i = u.properties.length - 1; i >= 0; i--) {
    const n = normalize(u.properties[i]);
    if (n) u.properties[i] = n;
    else u.properties.splice(i, 1);
  }
  return u.properties;
}

function addProperty(u, item, now = Date.now()) {
  const list = propertiesOf(u);
  if (list.length >= MAX_PROPERTIES) {
    return { ok: false, error: `You can own at most ${MAX_PROPERTIES} properties. Sell one with \`.sellproperty\` first.` };
  }
  list.push(newOwned(item, now));
  return { ok: true, entry: list[list.length - 1] };
}

function upgradeCost(entry) {
  const e = normalize(entry);
  if (!e || e.level >= MAX_LEVEL) return null;
  return Math.round(e.basePrice * UPGRADE_COST_FACTOR * e.level);
}

function findProperty(u, query) {
  const list = propertiesOf(u);
  const q = String(query || '').trim().toLowerCase();
  if (!q) return -1;
  if (/^\d+$/.test(q)) {
    const idx = parseInt(q, 10) - 1;
    return idx >= 0 && idx < list.length ? idx : -1;
  }
  let idx = list.findIndex(p => p.name.toLowerCase() === q);
  if (idx >= 0) return idx;
  idx = list.findIndex(p => p.name.toLowerCase().includes(q));
  return idx;
}

// Upgrade a single-slot passive (business/pet/house/farm) or a property.
// Returns { ok, name, level, cost, rate } or { error }.
function payUpgrade(entry, options) {
  if (entry.level >= MAX_LEVEL) return { error: `${entry.name} is already at max level ${MAX_LEVEL}.` };
  const cost = upgradeCost(entry);
  if (options && typeof options.pay === 'function' && !options.pay(cost)) {
    return { error: `Need ${cost}$ to upgrade.`, cost };
  }
  entry.level += 1;
  entry.invested += cost;
  return { ok: true, cost };
}

// Upgrade a single-slot passive (business/pet/house/farm) or a property.
// options.pay(cost) must return true when the money was taken (burned).
// Returns { ok, name, level, cost, rate } or { error }.
function upgrade(u, kind, query, options = {}) {
  if (SLOT_KEYS.includes(kind)) {
    if (!u[kind]) return { error: `You do not own a ${kind} yet. Buy one from \`.shop\`.` };
    const e = normalize(u[kind]);
    const res = payUpgrade(e, options);
    if (res.error) return res;
    u[kind] = normalize(e);
    return { ok: true, name: u[kind].name, level: u[kind].level, cost: res.cost, rate: u[kind].rate };
  }
  if (kind === 'property' || kind === 'properties' || kind === 'prop') {
    const list = propertiesOf(u);
    const idx = findProperty(u, query);
    if (idx < 0) return { error: 'Property not found. Check `.properties`.' };
    const e = list[idx];
    const res = payUpgrade(e, options);
    if (res.error) return res;
    list[idx] = normalize(e);
    return { ok: true, name: list[idx].name, level: list[idx].level, cost: res.cost, rate: list[idx].rate };
  }
  return { error: 'Unknown upgrade type.' };
}

// Sell an owned passive slot (business/pet/house/farm) or `all` for 55% of
// everything invested, matching the property sell-back rate.
// Returns { ok, sold: [{ key, name, refund }], total } or { error }.
function sellPassive(u, kind) {
  const keys = kind === 'all' ? SLOT_KEYS.slice() : [kind];
  if (!keys.every(k => SLOT_KEYS.includes(k))) return { error: 'Unknown passive type.' };
  const sold = [];
  for (const k of keys) {
    if (!u[k]) continue;
    const e = normalize(u[k]);
    if (!e) { u[k] = null; continue; }
    const refund = Math.max(0, Math.floor(e.invested * PROPERTY_REFUND));
    u[k] = null;
    sold.push({ key: k, name: e.name, refund });
  }
  if (!sold.length) {
    return {
      error: kind === 'all'
        ? 'You do not own any businesses, pets, houses or farms to sell. Buy one from `.shop` first.'
        : `You do not own a ${kind} to sell. Buy one from \`.shop\` first.`
    };
  }
  return { ok: true, sold, total: sold.reduce((s, i) => s + i.refund, 0) };
}

function sellProperty(u, query) {
  const list = propertiesOf(u);
  const idx = findProperty(u, query);
  if (idx < 0) return { error: 'Property not found. Check `.properties`.' };
  const [entry] = list.splice(idx, 1);
  const refund = Math.max(0, Math.floor(entry.invested * PROPERTY_REFUND));
  return { ok: true, name: entry.name, refund };
}

// Event multiplier for passive income (admin panel → Events → Passive income).
// Returns 1 when no income event is active.
function incomeEventMultiplier() {
  try { return Math.max(1, Number(require('./config').eventMultiplierFor('income')) || 1); } catch (_) { return 1; }
}

// Compute and collect all due passive income (full hours only). Updates `last`
// on everything that pays out; returns a breakdown. While the admin panel's
// passive income event is ON, every payout is multiplied by the event multiplier.
function collectAll(u, now = Date.now()) {
  const items = [];
  let total = 0;
  const eventMult = incomeEventMultiplier();
  for (const key of SLOT_KEYS) {
    if (!u[key]) continue;
    const e = normalize(u[key]);
    u[key] = e;
    const hours = Math.floor((now - e.last) / HOUR);
    if (hours <= 0) continue;
    const amount = e.rate * hours * eventMult;
    e.last = now;
    total += amount;
    items.push({ key, label: e.name, rate: e.rate, hours, amount, mult: eventMult });
  }
  for (const e of propertiesOf(u)) {
    const hours = Math.floor((now - e.last) / HOUR);
    if (hours <= 0) continue;
    const amount = e.rate * hours * eventMult;
    e.last = now;
    total += amount;
    items.push({ key: 'property', label: e.name, rate: e.rate, hours, amount, mult: eventMult });
  }
  return { total, items, eventMult };
}

// Read-only overview for `.income` / `.properties` (does not collect).
function overview(u, now = Date.now()) {
  const items = [];
  for (const key of SLOT_KEYS) {
    if (!u[key]) continue;
    const e = normalize(u[key]);
    const hours = Math.floor((now - e.last) / HOUR);
    items.push({
      key, name: e.name, level: e.level, rate: e.rate,
      hoursReady: hours, ready: e.rate * hours,
      nextInMs: hours > 0 ? 0 : HOUR - ((now - e.last) % HOUR),
      upgradeCost: upgradeCost(e)
    });
  }
  for (const e of propertiesOf(u)) {
    const hours = Math.floor((now - e.last) / HOUR);
    items.push({
      key: 'property', name: e.name, level: e.level, rate: e.rate,
      hoursReady: hours, ready: e.rate * hours,
      nextInMs: hours > 0 ? 0 : HOUR - ((now - e.last) % HOUR),
      upgradeCost: upgradeCost(e), refund: Math.floor(e.invested * PROPERTY_REFUND)
    });
  }
  return {
    items,
    hourly: items.reduce((s, i) => s + i.rate, 0),
    ready: items.reduce((s, i) => s + i.ready, 0)
  };
}

module.exports = {
  MAX_LEVEL, LEVEL_STEP, MAX_PROPERTIES, PROPERTY_REFUND, SLOT_KEYS, SLOT_LABELS, HOUR,
  normalize, newOwned, propertiesOf, addProperty, upgradeCost, findProperty,
  upgrade, sellProperty, sellPassive, collectAll, overview, incomeEventMultiplier
};
