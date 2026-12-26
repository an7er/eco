const crypto = require('crypto');
const db = require('./grow-store');
const C = require('./grow-content');
const { randInt, pick, clamp, money, fmtDuration } = require('./utils');

// Heat & raid tuning for the Grow House tycoon.
const config = {
  heatDecayPerMinute: 0.65,
  raidMinHeat: 55,
  raidMaxChance: 0.32,
  raidStockLoss: 0.30,
  raidFinePct: 0.08
};

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

const productById = id => C.PRODUCTS.find(p => p.id === id) || null;
const routeById = id => C.ROUTES.find(r => r.id === id) || null;
const cosmeticById = id => C.COSMETICS.find(c => c.id === id) || null;
const frontById = id => C.FRONTS.find(f => f.id === id) || null;

// ---------- XP & levels ----------
function xpForLevel(level) {
  return Math.floor(80 * Math.pow(level, 1.55));
}

function addXp(p, amount) {
  const gained = Math.floor(amount);
  if (gained <= 0) return { gained: 0, levels: 0 };
  p.xp += gained;
  let levels = 0;
  while (p.level < C.MAX_LEVEL && p.xp >= xpForLevel(p.level)) {
    p.xp -= xpForLevel(p.level);
    p.level += 1;
    levels += 1;
  }
  return { gained, levels };
}

function seasonKey(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function ensureSeason(p) {
  const key = seasonKey();
  if (p.season !== key) {
    p.season = key;
    p.passXp = 0;
    p.passPremium = 0;
    p.freeClaimed = [];
    p.premiumClaimed = [];
  }
}

function addPassXp(p, amount) {
  ensureSeason(p);
  p.passXp += Math.max(0, Math.floor(amount));
}

function passTier(p) {
  return clamp(Math.floor(p.passXp / C.PASS_XP_PER_TIER), 0, C.PASS_TIERS);
}

// ---------- Notebook notices ----------
function pushNotice(p, text) {
  p.notices = [...(p.notices || []), { t: Date.now(), text: String(text).slice(0, 300) }].slice(-10);
}

// Returns pending notices (as text lines) and clears them.
function pullNotices(p) {
  const list = p.notices || [];
  p.notices = [];
  return list.map(n => n.text);
}

// ---------- Plots ----------
function maxPlots(p) {
  return C.PLOT_UNLOCK_LEVELS.filter(lvl => p.level >= lvl).length;
}

function getPlots(profileId) {
  return db.db.prepare('SELECT * FROM grow_plots WHERE profile_id = ? ORDER BY slot').all(profileId);
}

function freeSlots(p) {
  const used = new Set(getPlots(p.id).map(pl => pl.slot));
  const out = [];
  for (let i = 0; i < maxPlots(p); i++) if (!used.has(i)) out.push(i);
  return out;
}

// ---------- Bonuses (hideout cosmetics + crew) ----------
function crewBonusValue(member) {
  const rarity = C.CREW_RARITIES[member.rarity] || C.CREW_RARITIES.common;
  const level = clamp(Number(member.level) || 1, 1, C.CREW_LEVEL_CAP);
  return rarity.perLevel * level;
}

function hideoutBonus(hideout) {
  const out = { sell: 0, heat: 0, grow: 0, raid: 0, yield: 0, route: 0 };
  const owned = new Set((hideout && hideout.owned) || []);
  for (const item of C.COSMETICS) {
    if (!owned.has(item.id) || !item.bonus) continue;
    const t = item.bonus.type;
    if (out[t] !== undefined) out[t] += item.bonus.value;
  }
  return out;
}

// All passive bonuses as fractions (0.05 = +5%). Caps from content.BONUS_CAPS.
function bonuses(p) {
  const out = { sell: 0, heat: 0, grow: 0, raid: 0, yield: 0, route: 0 };
  const h = hideoutBonus(p.hideout);
  for (const k of Object.keys(out)) out[k] += h[k] || 0;
  for (const m of p.crew || []) {
    if (out[m.ability] !== undefined) out[m.ability] += crewBonusValue(m);
  }
  for (const k of Object.keys(out)) out[k] = Math.min(C.BONUS_CAPS[k] ?? 0.5, out[k]);
  return out;
}

function multipliers(p) {
  const b = bonuses(p);
  return {
    sell: 1 + b.sell,
    heat: Math.max(0.2, 1 - b.heat),
    grow: 1 + b.grow,
    raid: Math.max(0.1, 1 - b.raid),
    yield: 1 + b.yield,
    route: 1 + b.route,
    raw: b
  };
}

// ---------- Heat & raids ----------
function syncHeat(p, now = Date.now()) {
  if (!p.heatAt) p.heatAt = now;
  const mins = Math.max(0, (now - p.heatAt) / MIN);
  if (mins > 0 && p.heat > 0) {
    p.heat = Math.max(0, p.heat - mins * config.heatDecayPerMinute);
  }
  p.heatAt = now;
  return p.heat;
}

function addHeat(p, rawAmount) {
  syncHeat(p);
  const mult = multipliers(p).heat;
  p.heat = clamp(p.heat + rawAmount * mult, 0, 100);
  return p.heat;
}

function raidChance(p) {
  if (p.heat < config.raidMinHeat) return 0;
  const span = 100 - config.raidMinHeat;
  const base = clamp((p.heat - config.raidMinHeat) / span, 0, 1) * config.raidMaxChance;
  return base * multipliers(p).raid;
}

// Rolls a raid if heat is high. Mutates and saves the profile on a raid.
function maybeRaid(p, now = Date.now()) {
  syncHeat(p, now);
  const chance = raidChance(p);
  if (chance <= 0 || Math.random() >= chance) return null;
  const stock = db.getStock(p.id);
  let lostTotal = 0;
  const lostParts = [];
  for (const [pid, qty] of Object.entries(stock)) {
    const lose = clamp(Math.round(qty * config.raidStockLoss), 1, qty);
    if (lose <= 0) continue;
    db.takeStock(p.id, pid, lose);
    lostTotal += lose;
    const prod = productById(pid);
    lostParts.push(`${lose} ${prod ? prod.name + ' ' + money(prod.price) : pid}`);
  }
  const fine = Math.min(p.coins, Math.max(200, Math.floor(p.coins * config.raidFinePct + 100 * p.level)));
  p.coins -= fine;
  p.heat = 20;
  p.raidCount = (p.raidCount || 0) + 1;
  const text = `🚔 RAID! The crew swept your hideout — confiscated ${lostTotal ? lostParts.join(', ') : 'nothing'} and fined ${money(fine)}. Heat cooled to 20.`;
  pushNotice(p, text);
  db.saveProfile(p);
  return { lost: lostTotal, fine, text };
}

// ---------- Mastery / stock ----------
function stockValue(profileId) {
  const stock = db.getStock(profileId);
  let total = 0;
  for (const [pid, qty] of Object.entries(stock)) {
    const prod = productById(pid);
    if (prod) total += prod.price * qty;
  }
  return total;
}

function netWorth(p) {
  return Math.floor(p.coins + stockValue(p.id));
}

// ---------- Products / planting / harvesting ----------
function unlockedProducts(p) {
  return C.PRODUCTS.filter(pr => p.level >= pr.unlock);
}

// plant(p, productId, howMany) → { ok, planted:[...], cost } or { error }
function plant(p, productId, howMany = null) {
  const prod = productById(productId);
  if (!prod) return { error: 'Unknown product. Use `.products` to see the list.' };
  if (p.level < prod.unlock) return { error: `\`${prod.name}\` (${prod.label}) unlocks at level ${prod.unlock}.` };
  const slots = freeSlots(p);
  if (!slots.length) return { error: 'All grow plots are busy. Wait for a harvest or unlock more plots by leveling up.' };
  const count = Math.min(howMany || slots.length, slots.length);
  const totalCost = prod.cost * count;
  if (p.coins < totalCost) return { error: `You need ${money(totalCost)} for ${count} \`${prod.name}\` seed${count > 1 ? 's' : ''} (you have ${money(p.coins)}).` };
  const m = multipliers(p);
  const growMs = Math.max(15 * 1000, Math.round(prod.growMin * MIN / m.grow));
  const now = Date.now();
  const planted = [];
  for (let i = 0; i < count; i++) {
    const slot = slots[i];
    db.db.prepare('INSERT INTO grow_plots (profile_id, slot, product_id, planted_at, ready_at, qty) VALUES (?,?,?,?,?,?)')
      .run(p.id, slot, prod.id, now, now + growMs, 0);
    planted.push({ slot, readyAt: now + growMs });
  }
  p.coins -= totalCost;
  return { ok: true, planted, cost: totalCost, growMs, product: prod };
}

// Harvest every ready plot. Returns { items:[{product, qty, mastery}], xp, heat }.
function harvest(p) {
  const now = Date.now();
  const plots = db.db.prepare('SELECT * FROM grow_plots WHERE profile_id = ? ORDER BY slot').all(p.id);
  const ready = plots.filter(pl => pl.ready_at <= now);
  if (!ready.length) {
    const next = plots.map(pl => pl.ready_at).sort((a, b) => a - b)[0];
    return { error: plots.length ? `Nothing ready yet. Next plot is ready in ${fmtDuration(next - now)}.` : 'No plants growing. Use `.plant <product>` on `.products`.' };
  }
  const m = multipliers(p);
  const items = [];
  const byProduct = {};
  for (const pl of ready) {
    const prod = productById(pl.product_id);
    if (!prod) { db.db.prepare('DELETE FROM grow_plots WHERE id = ?').run(pl.id); continue; }
    const mastery = db.getMastery(p.id, prod.id);
    const base = randInt(prod.yieldMin, prod.yieldMax);
    const qty = Math.max(1, Math.floor(base * m.yield * (1 + 0.02 * mastery.level) * (1 + 0.01 * Math.max(0, p.level - 1))));
    db.db.prepare('DELETE FROM grow_plots WHERE id = ?').run(pl.id);
    db.addStock(p.id, prod.id, qty);
    const before = mastery.level;
    const mres = db.addMastery(p.id, prod.id, 6);
    byProduct[prod.id] = (byProduct[prod.id] || 0) + qty;
    items.push({ product: prod, qty, masteryLevel: mres.after.level, leveled: mres.after.level > before });
  }
  let heatAdded = 0;
  for (const [pid, qty] of Object.entries(byProduct)) {
    const prod = productById(pid);
    heatAdded += addHeat(p, prod.heat * 0.4 * Math.min(qty, 10) * 0.5);
  }
  addPassXp(p, ready.length * 4);
  return { ok: true, items, heat: heatAdded, raid: maybeRaid(p) };
}

// Sell stock at market price. `productId` or 'all'; quantity optional (default all of it).
function sell(p, productId, qty = null) {
  const stock = db.getStock(p.id);
  const m = multipliers(p);
  const now = Date.now();
  let sold = [];
  let totalCoins = 0, totalXp = 0, totalHeat = 0;

  const sellOne = (pid, amount) => {
    const prod = productById(pid);
    if (!prod) return false;
    const have = stock[pid] || 0;
    const q = Math.min(have, amount);
    if (q <= 0) return false;
    if (!db.takeStock(p.id, pid, q)) return false;
    stock[pid] = have - q;
    const mastery = db.getMastery(p.id, pid);
    const priceMult = m.sell * (1 + 0.02 * mastery.level);
    const coins = Math.floor(prod.price * q * priceMult);
    // Level XP scales with sell price (sqrt curve) so every tier unlocks the next.
    const xp = Math.floor(prod.xp * q * 0.5);
    const heat = addHeat(p, prod.heat * q * 0.35 * (q > 1 ? 0.85 : 1));
    addXp(p, xp);
    addPassXp(p, Math.max(1, Math.floor(xp / 6)));
    const mres = db.addMastery(p.id, pid, q * 2);
    p.coins += coins;
    p.totalSold += q;
    p.totalEarned += coins;
    totalCoins += coins;
    totalXp += xp;
    totalHeat += heat;
    sold.push({ product: prod, qty: q, coins, xp, masteryLevel: mres.after.level, leveled: mres.after.level > mastery.level });
    return true;
  };

  if (productId === 'all') {
    for (const pid of Object.keys(stock)) sellOne(pid, qty === null ? stock[pid] : qty);
  } else {
    if (!stock[productId]) return { error: 'You have none of that in stock. Check `.stock`.' };
    sellOne(productId, qty === null ? stock[productId] : qty);
  }
  if (!sold.length) return { error: 'Nothing sold — you have nothing in stock.' };
  return { ok: true, sold, coins: totalCoins, xp: totalXp, heat: totalHeat, raid: maybeRaid(p) };
}

// ---------- Customer orders ----------
function ensureOrders(p, now = Date.now()) {
  db.db.prepare('DELETE FROM grow_orders WHERE profile_id = ? AND expires_at <= ?').run(p.id, now);
  let rows = db.db.prepare('SELECT * FROM grow_orders WHERE profile_id = ? ORDER BY id').all(p.id);
  const unlocked = unlockedProducts(p);
  while (rows.length < 3 && unlocked.length) {
    // Favour higher tiers a bit so orders feel varied.
    const prod = Math.random() < 0.55 ? pick(unlocked.slice(-Math.min(8, unlocked.length))) : pick(unlocked);
    const maxQty = prod.tier >= 12 ? 2 : prod.tier >= 6 ? 3 : 5;
    const qty = randInt(1, maxQty);
    const mult = Math.round((1.15 + Math.random() * 0.75) * 100) / 100;
    const expiresAt = now + randInt(35, 70) * MIN;
    db.db.prepare('INSERT INTO grow_orders (profile_id, customer, product_id, qty, mult, expires_at, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(p.id, pick(C.CUSTOMERS), prod.id, qty, mult, expiresAt, now);
    rows = db.db.prepare('SELECT * FROM grow_orders WHERE profile_id = ? ORDER BY id').all(p.id);
  }
  return rows;
}

function serveOrder(p, index) {
  const orders = ensureOrders(p);
  const order = orders[index];
  if (!order) return { error: 'No order with that number. Use `.orders`.' };
  const prod = productById(order.product_id);
  if (!prod) return { error: 'That order is invalid and was removed.' };
  if (!db.takeStock(p.id, prod.id, order.qty)) {
    const have = db.getStock(p.id)[prod.id] || 0;
    return { error: `This customer wants ${order.qty} ${prod.emoji} ${prod.name} ${money(prod.price)} — you only have ${have} in stock.` };
  }
  const m = multipliers(p);
  const mastery = db.getMastery(p.id, prod.id);
  const coins = Math.floor(prod.price * order.qty * order.mult * m.sell * (1 + 0.02 * mastery.level));
  const xp = Math.floor(prod.xp * order.qty * 0.6);
  addXp(p, xp);
  addPassXp(p, Math.max(1, Math.floor(xp / 5)));
  const heat = addHeat(p, prod.heat * order.qty * 0.2);
  const mres = db.addMastery(p.id, prod.id, order.qty * 3);
  p.coins += coins;
  p.totalSold += order.qty;
  p.totalEarned += coins;
  db.db.prepare('DELETE FROM grow_orders WHERE id = ?').run(order.id);
  return {
    ok: true, order, product: prod, coins, xp, heat, masteryLevel: mres.after.level,
    raid: maybeRaid(p)
  };
}

// ---------- Hideout cosmetics ----------
function buyCosmetic(p, itemId) {
  const item = cosmeticById(itemId);
  if (!item) return { error: 'Unknown hideout item.' };
  p.hideout.owned = p.hideout.owned || [];
  if (p.hideout.owned.includes(item.id)) return { error: `${item.name} is already owned.` };
  if (p.coins < item.price) return { error: `Need ${money(item.price)} for ${item.emoji} ${item.name}.` };
  p.coins -= item.price;
  p.hideout.owned.push(item.id);
  p.hideout.equipped = p.hideout.equipped || {};
  p.hideout.equipped[item.slot] = item.id;
  return { ok: true, item };
}

function equipCosmetic(p, itemId) {
  const item = cosmeticById(itemId);
  if (!item) return { error: 'Unknown hideout item.' };
  if (!(p.hideout.owned || []).includes(item.id)) return { error: `You do not own ${item.name}. Buy it in \`.shop hideout\`.` };
  p.hideout.equipped = p.hideout.equipped || {};
  p.hideout.equipped[item.slot] = item.id;
  return { ok: true, item };
}

// ---------- Delivery routes ----------
function maxDeliveries(p) {
  return clamp(1 + Math.floor(p.level / 15), 1, 4);
}

function activeDeliveries(p, now = Date.now()) {
  p.deliveries = (p.deliveries || []).filter(d => routeById(d.routeId));
  return p.deliveries;
}

function dispatchRoute(p, routeQuery) {
  const route = typeof routeQuery === 'object' && routeQuery ? routeQuery : routeById(String(routeQuery || '').toLowerCase());
  if (!route) return { error: 'Unknown route. Use `.routes`.' };
  if (p.level < route.unlock) return { error: `${route.name} unlocks at level ${route.unlock}.` };
  p.deliveries = activeDeliveries(p);
  if (p.deliveries.length >= maxDeliveries(p)) {
    return { error: `All courier slots are busy (${p.deliveries.length}/${maxDeliveries(p)}). Claim finished ones with \`.deliveries\`, or level up for more slots.` };
  }
  const now = Date.now();
  p.deliveries.push({ routeId: route.id, startedAt: now, endsAt: now + route.minutes * MIN });
  return { ok: true, route };
}

function claimDeliveries(p, now = Date.now()) {
  p.deliveries = activeDeliveries(p);
  const m = multipliers(p);
  const claimed = [];
  const keep = [];
  for (const d of p.deliveries) {
    if (d.endsAt > now) { keep.push(d); continue; }
    const route = routeById(d.routeId);
    const coins = Math.floor(route.coins * m.route);
    const xp = route.xp;
    addXp(p, xp);
    addPassXp(p, Math.max(2, Math.floor(xp / 12)));
    p.coins += coins;
    p.totalEarned += coins;
    claimed.push({ route, coins, xp });
  }
  p.deliveries = keep;
  return claimed;
}

// ---------- Crew ----------
function recruitCost(p) {
  return Math.round(1800 * Math.pow(1.12, (p.crew || []).length));
}

function randomCrewMember() {
  const rarities = Object.entries(C.CREW_RARITIES);
  const totalWeight = rarities.reduce((s, [, r]) => s + r.weight, 0);
  let roll = Math.random() * totalWeight;
  let rarityKey = 'common';
  for (const [key, r] of rarities) {
    if (roll < r.weight) { rarityKey = key; break; }
    roll -= r.weight;
  }
  const role = pick(C.CREW_ROLES);
  const rarityRank = { common: 0, rare: 1, epic: 2, legendary: 3 }[rarityKey];
  return {
    id: crypto.randomBytes(4).toString('hex'),
    ability: role.ability,
    rarity: rarityKey,
    name: role.names[rarityRank] || role.names[0],
    level: 1
  };
}

function recruit(p) {
  p.crew = p.crew || [];
  if (p.crew.length >= C.MAX_CREW) return { error: `Your crew is full (${C.MAX_CREW}).` };
  const cost = recruitCost(p);
  if (p.coins < cost) return { error: `Recruiting costs ${money(cost)} — you have ${money(p.coins)}.` };
  p.coins -= cost;
  const member = randomCrewMember();
  p.crew.push(member);
  return { ok: true, member, cost };
}

function crewLevelCost(member) {
  const rarity = C.CREW_RARITIES[member.rarity] || C.CREW_RARITIES.common;
  return Math.round(rarity.levelCost * member.level);
}

function levelCrew(p, index) {
  const member = (p.crew || [])[index];
  if (!member) return { error: 'Crew member not found. Use `.crew` to see your roster.' };
  if (member.level >= C.CREW_LEVEL_CAP) return { error: `${member.name} is already at max level ${C.CREW_LEVEL_CAP}.` };
  const cost = crewLevelCost(member);
  if (p.coins < cost) return { error: `Training costs ${money(cost)} — you have ${money(p.coins)}.` };
  p.coins -= cost;
  member.level += 1;
  return { ok: true, member, cost };
}

// ---------- Front businesses ----------
function frontEntry(p, def) {
  return (p.fronts && p.fronts[def.id]) || null;
}

function frontStats(entry, def) {
  const level = clamp(entry.level || 1, 1, C.FRONT_MAX_LEVEL);
  return {
    level,
    rate: Math.round(def.rate * (1 + 0.5 * (level - 1))),
    capHours: def.capHours + 2 * (level - 1)
  };
}

function frontUpgradeCost(entry, def) {
  const level = clamp(entry.level || 1, 1, C.FRONT_MAX_LEVEL);
  if (level >= C.FRONT_MAX_LEVEL) return null;
  return Math.round(def.cost * 0.8 * level);
}

function buyFront(p, frontId) {
  const def = frontById(frontId);
  if (!def) return { error: 'Unknown front business.' };
  if (p.level < def.unlock) return { error: `${def.name} unlocks at level ${def.unlock}.` };
  p.fronts = p.fronts || {};
  if (p.fronts[def.id]) return { error: `You already own ${def.name}.` };
  if (p.coins < def.cost) return { error: `Need ${money(def.cost)} for ${def.name}.` };
  p.coins -= def.cost;
  p.fronts[def.id] = { level: 1, last: Date.now() };
  return { ok: true, def };
}

function upgradeFront(p, frontId) {
  const def = frontById(frontId);
  if (!def) return { error: 'Unknown front business.' };
  const entry = frontEntry(p, def);
  if (!entry) return { error: `You do not own ${def.name}. Buy it first.` };
  const cost = frontUpgradeCost(entry, def);
  if (cost === null) return { error: `${def.name} is already max level ${C.FRONT_MAX_LEVEL}.` };
  if (p.coins < cost) return { error: `Upgrade costs ${money(cost)} — you have ${money(p.coins)}.` };
  p.coins -= cost;
  entry.level += 1;
  return { ok: true, def, level: entry.level, cost };
}

function frontPending(entry, def, now = Date.now()) {
  const st = frontStats(entry, def);
  const hours = Math.min(Math.max(0, (now - (entry.last || now)) / HOUR), st.capHours);
  return { ...st, hours, ready: Math.floor(hours * st.rate) };
}

function collectFronts(p, now = Date.now()) {
  p.fronts = p.fronts || {};
  let total = 0;
  const items = [];
  for (const def of C.FRONTS) {
    const entry = p.fronts[def.id];
    if (!entry) continue;
    const info = frontPending(entry, def, now);
    if (info.ready <= 0) continue;
    entry.last = now;
    total += info.ready;
    items.push({ def, amount: info.ready, hours: info.hours });
  }
  if (total > 0) {
    p.coins += total;
    p.totalEarned += total;
    addPassXp(p, Math.max(2, Math.floor(total / 500)));
  }
  return { total, items };
}

// ---------- Daily reward ----------
function claimDaily(p, now = Date.now()) {
  const elapsed = now - (p.lastDaily || 0);
  if (elapsed < 24 * HOUR) return { error: `Daily already claimed. Next in ${fmtDuration(24 * HOUR - elapsed)}.` };
  const streak = elapsed > 48 * HOUR ? 1 : Math.min(7, (p.dailyStreak || 0) + 1);
  const base = 500 + p.level * 120;
  const coins = Math.floor(base * (1 + 0.1 * Math.min(streak, 7)));
  p.coins += coins;
  p.totalEarned += coins;
  p.lastDaily = now;
  p.dailyStreak = streak;
  addPassXp(p, 60);
  return { ok: true, coins, streak };
}

// ---------- Seasonal pass ----------
function buyPremiumPass(p) {
  ensureSeason(p);
  if (p.passPremium) return { error: 'Premium pass is already active this season.' };
  if (p.coins < C.PASS_PREMIUM_COST) return { error: `Need ${money(C.PASS_PREMIUM_COST)} to unlock the premium track.` };
  p.coins -= C.PASS_PREMIUM_COST;
  p.passPremium = 1;
  return { ok: true };
}

function claimPass(p) {
  ensureSeason(p);
  const tier = passTier(p);
  const freeClaimed = new Set(p.freeClaimed || []);
  const premiumClaimed = new Set(p.premiumClaimed || []);
  let coins = 0, freeCount = 0, premiumCount = 0;
  const titles = [];
  for (let t = 1; t <= tier; t++) {
    if (!freeClaimed.has(t)) {
      const reward = C.PASS_FREE_COINS(t);
      coins += reward;
      freeClaimed.add(t);
      freeCount++;
    }
    if (p.passPremium && !premiumClaimed.has(t)) {
      coins += C.PASS_PREMIUM_COINS(t);
      premiumClaimed.add(t);
      premiumCount++;
    }
  }
  // Apply the highest cosmetic title unlocked so far (not just the first one claimed).
  if (p.passPremium) {
    const titleTiers = Object.keys(C.PASS_PREMIUM_TITLES).map(Number).filter(t => premiumClaimed.has(t)).sort((a, b) => b - a);
    if (titleTiers.length && p.title !== C.PASS_PREMIUM_TITLES[titleTiers[0]]) {
      p.title = C.PASS_PREMIUM_TITLES[titleTiers[0]];
      titles.push(p.title);
    }
  }
  p.freeClaimed = [...freeClaimed];
  p.premiumClaimed = [...premiumClaimed];
  if (coins > 0) {
    p.coins += coins;
    p.totalEarned += coins;
  }
  return { ok: true, tier, coins, freeCount, premiumCount, titles };
}

// ---------- Co-op ----------
function mergeIntoLeader(leader, partner) {
  leader.coins += partner.coins;
  leader.totalSold += partner.totalSold;
  leader.totalEarned += partner.totalEarned;
  addXp(leader, partner.xp + partner.totalEarned * 0); // xp progress carried over
  leader.passXp += partner.passXp;
  // stock
  for (const [pid, qty] of Object.entries(db.getStock(partner.id))) db.addStock(leader.id, pid, qty);
  // hideout
  leader.hideout = leader.hideout || { owned: [], equipped: {} };
  leader.hideout.owned = [...new Set([...(leader.hideout.owned || []), ...((partner.hideout && partner.hideout.owned) || [])])];
  leader.hideout.equipped = { ...(partner.hideout && partner.hideout.equipped), ...(leader.hideout.equipped || {}) };
  // crew
  leader.crew = [...(leader.crew || []), ...(partner.crew || [])].slice(0, C.MAX_CREW);
  // fronts: keep the higher level and the earlier last-collect so nothing is lost
  leader.fronts = leader.fronts || {};
  for (const [fid, entry] of Object.entries(partner.fronts || {})) {
    const cur = leader.fronts[fid];
    if (!cur) leader.fronts[fid] = { ...entry };
    else leader.fronts[fid] = { level: Math.max(cur.level, entry.level), last: Math.min(cur.last, entry.last) };
  }
  // deliveries
  leader.deliveries = [...(leader.deliveries || []), ...(partner.deliveries || [])];
  // plots: move growing plants into free leader slots
  const free = freeSlots(leader);
  for (const pl of getPlots(partner.id)) {
    if (!free.length) break;
    const slot = free.shift();
    db.db.prepare('INSERT OR REPLACE INTO grow_plots (profile_id, slot, product_id, planted_at, ready_at, qty) VALUES (?,?,?,?,?,?)')
      .run(leader.id, slot, pl.product_id, pl.planted_at, pl.ready_at, pl.qty);
    db.db.prepare('DELETE FROM grow_plots WHERE id = ?').run(pl.id);
  }
  // clear partner stock / plots so the merged profile does not double count
  for (const pid of Object.keys(db.getStock(partner.id))) db.takeStock(partner.id, pid, db.getStock(partner.id)[pid]);
  // orders: drop partner's (will regenerate)
  db.db.prepare('DELETE FROM grow_orders WHERE profile_id = ?').run(partner.id);
}

module.exports = {
  HOUR, MIN, productById, routeById, cosmeticById, frontById,
  xpForLevel, addXp, seasonKey, ensureSeason, addPassXp, passTier,
  pushNotice, pullNotices, maxPlots, getPlots, freeSlots,
  crewBonusValue, hideoutBonus, bonuses, multipliers,
  syncHeat, addHeat, raidChance, maybeRaid, stockValue, netWorth, unlockedProducts,
  plant, harvest, sell, ensureOrders, serveOrder,
  buyCosmetic, equipCosmetic, maxDeliveries, activeDeliveries, dispatchRoute, claimDeliveries,
  recruitCost, randomCrewMember, recruit, crewLevelCost, levelCrew,
  frontEntry, frontStats, frontUpgradeCost, buyFront, upgradeFront, frontPending, collectFronts,
  claimDaily, buyPremiumPass, claimPass, mergeIntoLeader
};
