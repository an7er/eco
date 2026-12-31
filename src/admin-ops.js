// Admin panel operations: full manual control over any player's account.
// Every function here is called from the owner-locked panel API (src/panel.js)
// and records what it did in admin_log. Money created/removed here is a real
// mint/burn (does not touch the casino treasury unless explicitly paying from it).
const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const income = require('./income');
const gear = require('./gear');
const ringAssets = require('./ring-assets');
const gameControl = require('./game-control');

const MATERIALS = Array.from(new Set([...gear.MATERIALS, ...Object.keys(config.materialValue)]));
const CONSUMABLES = [
  { id: 'lootbox', label: 'Loot Box' },
  { id: 'key', label: 'Loot Box Key' }
];
const ENCHANTS = ['luck', 'power', 'critical'];
const MAX_GEAR_QTY = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_BANK_PROTECT_DAYS = 3650; // 10 years

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)));
const clampLevel = v => Math.max(1, Math.min(income.MAX_LEVEL, Math.floor(Number(v) || 1)));
const refundOf = e => Math.max(0, Math.floor((Number(e.invested) || 0) * income.PROPERTY_REFUND));

// Everything the panel can hand out, grouped for the "give item" dropdown.
function catalog() {
  const shop = db.getShop();
  const passives = { business: [], pet: [], house: [], farm: [], property: [] };
  for (const i of shop) {
    if (!passives[i.type]) continue;
    passives[i.type].push({ name: i.name, price: i.price, rate: Number((i.data || {}).rate) || 0 });
  }
  return {
    materials: Object.keys(config.materialValue),
    consumables: CONSUMABLES,
    axes: gear.AXE_TIERS,
    rods: gear.ROD_TIERS,
    books: gear.BOOKS,
    enchants: ENCHANTS,
    passives,
    slots: income.SLOT_KEYS,
    maxLevel: income.MAX_LEVEL,
    maxProperties: income.MAX_PROPERTIES,
    // Rings live in their own table (custom rings from the Ring Shop tab).
    rings: db.getRings(true).map(r => ({
      tier: r.tier, name: r.name, price: r.price, active: r.active,
      icon_type: r.icon_type, icon: r.icon, color: r.color, description: r.description,
      image_url: ringAssets.ringImageUrl(r.tier)
    })),
    // How many days one Bank Protection purchase / perk grant adds.
    bankProtectDays: Math.round(((Number(config.bankProtectMs) || 0) / DAY_MS) * 100) / 100
  };
}

function serializePassive(e, extra = {}) {
  if (!e) return null;
  const n = income.normalize(e);
  if (!n) return null;
  return {
    ...extra,
    name: n.name,
    level: n.level,
    rate: n.rate,
    baseRate: n.baseRate,
    invested: n.invested,
    refund: refundOf(n)
  };
}

// Full editable snapshot of one player's account + recent logs.
function playerDetail(id) {
  const u = eco.get(id);
  const slots = {};
  for (const k of income.SLOT_KEYS) slots[k] = u[k] ? serializePassive(u[k]) : null;
  const properties = income.propertiesOf(u).map((e, index) => serializePassive(e, { index }));
  const materials = {};
  for (const [k, v] of Object.entries(u.inventory.materials || {})) if (Number(v) > 0) materials[k] = Number(v);
  const itemCounts = {};
  const ringCounts = {};
  for (const it of u.inventory.items || []) {
    if (it && typeof it === 'object' && it.type === 'ring') {
      const tier = String(it.tier || '');
      if (tier) ringCounts[tier] = (ringCounts[tier] || 0) + 1;
    } else if (typeof it === 'string' && it.startsWith('ring:')) {
      const tier = it.slice(5);
      if (tier) ringCounts[tier] = (ringCounts[tier] || 0) + 1;
    } else if (it && typeof it === 'object') {
      const key = String(it.type || it.name || 'item');
      itemCounts[key] = (itemCounts[key] || 0) + 1;
    } else if (it !== null && it !== undefined && it !== '') {
      const key = String(it);
      itemCounts[key] = (itemCounts[key] || 0) + 1;
    }
  }
  const ov = income.overview(u);
  let grow = null;
  try {
    const g = db.db.prepare('SELECT level, xp, heat, total_earned, total_sold FROM grow_profiles WHERE id = ?').get(id);
    if (g) grow = { level: g.level, xp: g.xp, heat: g.heat, totalEarned: g.total_earned, totalSold: g.total_sold };
  } catch (_) { /* grow tables not created yet */ }
  return {
    id,
    cash: u.cash,
    bank: u.bank,
    worth: eco.netWorth(u),
    hourly: ov.hourly,
    title: u.title || '',
    jailUntil: u.jailUntil || 0,
    insuranceUntil: u.insuranceUntil || 0,
    bankProtectUntil: (u.cooldowns && u.cooldowns.bankProtectUntil) || 0,
    notify: u.notify ? 1 : 0,
    gameControl: gameControl.getGameControl(id),
    cooldowns: u.cooldowns || {},
    stats: u.stats || {},
    gear: u.gear || {},
    inventory: {
      materials,
      axes: u.inventory.axes || [],
      rods: u.inventory.rods || [],
      books: u.inventory.books || [],
      items: itemCounts,
      rings: ringCounts
    },
    slots,
    properties,
    grow,
    transactions: db.db.prepare('SELECT * FROM transactions WHERE user = ? ORDER BY id DESC LIMIT 40').all(id),
    activity: db.db.prepare('SELECT * FROM activity WHERE user = ? ORDER BY id DESC LIMIT 80').all(id)
  };
}

// Keep the Grow House coin mirror in sync after a raw wallet edit.
function syncGrowMirror(id) {
  try {
    db.db.prepare('UPDATE grow_profiles SET coins = (SELECT cash + bank FROM users WHERE id = ?) WHERE id = ?').run(id, id);
  } catch (_) { /* grow tables not created yet */ }
}

// Give / take / set either the cash or bank part of a player's wallet.
// Giving mints money from nowhere, taking burns it, setting routes the difference.
function walletOp(userId, part, mode, amountRaw) {
  const amount = Math.floor(Number(amountRaw));
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: 'Amount must be 0 or more.' };
  const u = eco.get(userId);
  const current = part === 'bank' ? u.bank : u.cash;
  if (mode !== 'set' && amount <= 0) return { ok: false, error: 'Amount must be positive.' };
  let delta;
  if (mode === 'set') delta = amount - current;
  else if (mode === 'give') delta = amount;
  else delta = -amount;
  if (mode !== 'set' && part === 'cash' && delta < 0 && u.cash < -delta) {
    return { ok: false, error: `Player only has ${u.cash}$ cash.` };
  }
  if (mode !== 'set' && part === 'bank' && delta < 0 && u.bank < -delta) {
    return { ok: false, error: `Player only has ${u.bank}$ in the bank.` };
  }
  const label = part === 'bank' ? 'Bank' : 'Cash';
  if (delta === 0) {
    return { ok: true, cash: u.cash, bank: u.bank, changed: 0, message: `${label} is already ${current}$ — nothing to change.` };
  }
  if (delta > 0) {
    if (part === 'cash') {
      eco.mint(userId, delta, 'admin', `panel ${mode} cash`);
    } else {
      const v = eco.get(userId);
      v.bank += delta;
      v.stats.earned = (v.stats.earned || 0) + delta;
      eco.save(v);
      db.addTransaction(userId, 'admin', delta, `panel ${mode} bank`);
    }
  } else {
    const take = -delta;
    if (part === 'cash') {
      if (!eco.burn(userId, take, 'admin', `panel ${mode} cash`)) return { ok: false, error: 'Player does not have that much cash.' };
    } else {
      const v = eco.get(userId);
      if (v.bank < take) return { ok: false, error: 'Player does not have that much in the bank.' };
      v.bank -= take;
      v.stats.spent = (v.stats.spent || 0) + take;
      eco.save(v);
      db.addTransaction(userId, 'admin', -take, `panel ${mode} bank`);
    }
  }
  syncGrowMirror(userId);
  const fresh = eco.get(userId);
  const moved = Math.abs(delta);
  const message = mode === 'set'
    ? `${label} set to ${amount}$ (was ${current}$).`
    : mode === 'give'
      ? `Gave ${moved}$ to ${label.toLowerCase()} (${part === 'bank' ? fresh.bank : fresh.cash}$ now).`
      : `Took ${moved}$ from ${label.toLowerCase()} (${part === 'bank' ? fresh.bank : fresh.cash}$ left).`;
  return { ok: true, cash: fresh.cash, bank: fresh.bank, changed: delta, message };
}

// Set the player's net worth (cash + bank + asset resale) via the wallet.
// The asset part (property/passive resale) is fixed, so only cash + bank are
// moved: the target wallet is `target - assetWorth`.
function setNetWorthOp(userId, amountRaw, mode = 'set') {
  const amount = Math.floor(Number(amountRaw));
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: 'Amount must be 0 or more.' };
  if (mode !== 'set' && amount <= 0) return { ok: false, error: 'Amount must be positive.' };
  const u = eco.get(userId);
  const current = eco.netWorth(u);
  let target;
  if (mode === 'set') target = amount;
  else if (mode === 'give') target = current + amount;
  else target = current - amount;
  if (target < 0) return { ok: false, error: 'Net worth cannot go below the asset value.' };
  const base = current - u.cash - u.bank;
  const walletTarget = target - base;
  if (walletTarget < 0) return { ok: false, error: `Net worth cannot go below the asset value (${target} < ${base}).` };
  if (walletTarget === u.cash + u.bank) {
    return { ok: true, cash: u.cash, bank: u.bank, changed: 0, message: `Net worth unchanged (${target}$).` };
  }
  let result;
  if (walletTarget >= u.bank) {
    result = walletOp(userId, 'cash', 'set', walletTarget - u.bank);
  } else {
    result = walletOp(userId, 'bank', 'set', walletTarget);
    if (result.ok) result = walletOp(userId, 'cash', 'set', 0);
  }
  if (!result.ok) return result;
  result.message = `Net worth set to ${target}$ (cash ${result.cash}$, bank ${result.bank}$).`;
  return result;
}

function parseItemToken(token) {
  const raw = String(token || '');
  const idx = raw.indexOf(':');
  if (idx < 0) return { kind: raw, value: '' };
  return { kind: raw.slice(0, idx), value: raw.slice(idx + 1) };
}

function giveItem(userId, body = {}) {
  const u = eco.get(userId);
  const { kind, value } = parseItemToken(body.item);
  const qty = clampInt(body.qty, 1, 1000000000);
  if (!qty) return { ok: false, error: 'Quantity must be 1 or more.' };
  let msg = '';
  if (kind === 'mat') {
    if (!MATERIALS.includes(value)) return { ok: false, error: `Unknown material: ${value}` };
    u.inventory.materials[value] = (Number(u.inventory.materials[value]) || 0) + qty;
    msg = `+${qty} ${value}`;
  } else if (kind === 'item') {
    if (!CONSUMABLES.some(c => c.id === value)) return { ok: false, error: `Unknown item: ${value}` };
    for (let i = 0; i < qty; i++) u.inventory.items.push(value);
    msg = `+${qty} ${value}`;
  } else if (kind === 'ring') {
    // Wedding rings (including custom rings from the Ring Shop tab) are stored
    // as objects in inventory.items so `.marry` and the bot can show their icon.
    const ring = db.getRingByTier(value);
    if (!ring) return { ok: false, error: `Unknown ring: ${value || '(none)'}` };
    const n = Math.min(qty, 1000);
    const ringName = `Wedding Ring: ${ring.name}`;
    for (let i = 0; i < n; i++) {
      u.inventory.items.push({
        type: 'ring', tier: ring.tier, ringId: ring.id, name: ringName, value: ring.price,
        iconType: ring.icon_type || 'emoji', icon: ring.icon || '', color: ring.color || '#f0b232'
      });
    }
    msg = `+${n} ${ringName}`;
  } else if (kind === 'perk') {
    const now = Date.now();
    if (value === 'bankprotect') {
      const ms = Math.round((Number(config.bankProtectMs) || 0) * qty);
      if (ms <= 0) return { ok: false, error: 'Bank Protection duration is set to 0 days in Rob Settings.' };
      u.cooldowns = u.cooldowns || {};
      const base = Math.max(now, Number(u.cooldowns.bankProtectUntil) || 0);
      u.cooldowns.bankProtectUntil = base + ms;
      msg = `+${qty} × Bank Protection (${Math.round((u.cooldowns.bankProtectUntil - now) / 3600000 * 10) / 10}h total)`;
    } else if (value === 'insurance') {
      const ms = qty * 60 * 60 * 1000;
      u.insuranceUntil = Math.max(now, Number(u.insuranceUntil) || 0) + ms;
      msg = `+${qty}h Insurance`;
    } else {
      return { ok: false, error: `Unknown perk: ${value}` };
    }
  } else if (kind === 'axe' || kind === 'rod') {
    const tiers = kind === 'axe' ? gear.AXE_TIERS : gear.ROD_TIERS;
    if (!tiers.includes(value)) return { ok: false, error: `Unknown ${kind} tier: ${value}` };
    const n = Math.min(qty, MAX_GEAR_QTY);
    for (let i = 0; i < n; i++) {
      const item = kind === 'axe' ? gear.newAxe(value, false) : gear.newRod(value);
      u.inventory[kind + 's'].push(item);
      const current = u.inventory[kind + 's'].find(x => x.id === u.gear[kind]);
      if (!current) u.gear[kind] = item.id;
    }
    msg = `+${n} ${value} ${kind}`;
  } else if (kind === 'book') {
    if (!gear.BOOKS.includes(value)) return { ok: false, error: `Unknown book: ${value}` };
    const level = clampInt(body.level || 5, 1, 16);
    for (let i = 0; i < qty; i++) u.inventory.books.push({ ...gear.newBook(value), level });
    msg = `+${qty} ${value} book (+${level})`;
  } else {
    return { ok: false, error: 'Unknown item type. Use mat:<name>, item:<name>, ring:<tier>, perk:<name>, axe:<tier>, rod:<tier> or book:<type>.' };
  }
  eco.save(u);
  return { ok: true, message: msg };
}

function removeMatching(list, predicate, qty, onRemove) {
  let removed = 0;
  for (let i = list.length - 1; i >= 0 && removed < qty; i--) {
    if (predicate(list[i])) {
      const [item] = list.splice(i, 1);
      removed++;
      if (onRemove) onRemove(item);
    }
  }
  return removed;
}

function takeItem(userId, body = {}) {
  const u = eco.get(userId);
  const { kind, value } = parseItemToken(body.item);
  const qty = clampInt(body.qty, 1, 1000000000);
  const index = body.index === undefined || body.index === null || body.index === '' ? null : clampInt(body.index, 0, 100000);
  let removed = 0;
  if (kind === 'mat') {
    if (!MATERIALS.includes(value)) return { ok: false, error: `Unknown material: ${value}` };
    const have = Number(u.inventory.materials[value]) || 0;
    removed = Math.min(have, qty);
    if (removed <= 0) return { ok: false, error: `Player has no ${value}.` };
    u.inventory.materials[value] = have - removed;
  } else if (kind === 'item') {
    const consumable = CONSUMABLES.some(c => c.id === value);
    for (let i = u.inventory.items.length - 1; i >= 0 && removed < qty; i--) {
      const it = u.inventory.items[i];
      if (it === value || (it && typeof it === 'object' && it.type === value)) {
        u.inventory.items.splice(i, 1);
        removed++;
      }
    }
    if (!removed) return { ok: false, error: consumable ? `Player has no ${value}.` : `Unknown item: ${value}` };
  } else if (kind === 'ring') {
    const ring = value ? db.getRingByTier(value) : null;
    if (value && !ring) return { ok: false, error: `Unknown ring: ${value}` };
    const wanted = ring ? ring.tier.toLowerCase() : null;
    removed = removeMatching(u.inventory.items, it => {
      if (it && typeof it === 'object' && it.type === 'ring') {
        return !wanted || String(it.tier || '').toLowerCase() === wanted;
      }
      if (typeof it === 'string' && it.startsWith('ring:')) {
        return !wanted || it.slice(5).toLowerCase() === wanted;
      }
      return false;
    }, qty);
    if (!removed) return { ok: false, error: ring ? `Player has no Wedding Ring: ${ring.name}.` : 'Player has no rings.' };
  } else if (kind === 'perk') {
    const now = Date.now();
    if (value === 'bankprotect') {
      if (!((Number(u.cooldowns && u.cooldowns.bankProtectUntil) || 0) > now)) {
        return { ok: false, error: 'Player does not have active Bank Protection.' };
      }
      u.cooldowns.bankProtectUntil = 0;
      removed = 1;
    } else if (value === 'insurance') {
      if (!(Number(u.insuranceUntil) > now)) return { ok: false, error: 'Player does not have active Insurance.' };
      u.insuranceUntil = 0;
      removed = 1;
    } else {
      return { ok: false, error: `Unknown perk: ${value}` };
    }
  } else if (kind === 'axe' || kind === 'rod') {
    const key = kind + 's';
    const list = u.inventory[key];
    if (index !== null) {
      const item = list[index];
      if (!item || (value && item.tier !== value)) return { ok: false, error: 'Item not found at that index.' };
      const [gone] = list.splice(index, 1);
      removed = 1;
      if (u.gear[kind] === gone.id) u.gear[kind] = list[0] ? list[0].id : null;
    } else {
      if (!value) return { ok: false, error: 'Specify a tier or index.' };
      removed = removeMatching(list, x => x.tier === value, qty, gone => {
        if (u.gear[kind] === gone.id) u.gear[kind] = list[0] ? list[0].id : null;
      });
    }
    if (!removed) return { ok: false, error: `Player has no matching ${kind}.` };
  } else if (kind === 'book') {
    const list = u.inventory.books;
    if (index !== null) {
      const item = list[index];
      if (!item || (value && item.type !== value)) return { ok: false, error: 'Book not found at that index.' };
      list.splice(index, 1);
      removed = 1;
    } else {
      removed = removeMatching(list, x => !value || x.type === value, qty);
    }
    if (!removed) return { ok: false, error: 'Player has no matching book.' };
  } else {
    return { ok: false, error: 'Unknown item type.' };
  }
  eco.save(u);
  return { ok: true, removed };
}

function givePassive(userId, body = {}) {
  const kind = String(body.kind || '');
  const name = String(body.name || '');
  const level = clampLevel(body.level);
  const strip = s => String(s || '').replace(/^[A-Za-z]+:\s*/, '').trim().toLowerCase();
  const item = db.getShop().find(i => i.type === kind && (i.name === name || strip(i.name) === strip(name)));
  if (!item) return { ok: false, error: 'Pick a valid passive item for that slot.' };
  const u = eco.get(userId);
  if (kind === 'property') {
    const list = income.propertiesOf(u);
    if (list.length >= income.MAX_PROPERTIES) return { ok: false, error: `Player already owns the maximum of ${income.MAX_PROPERTIES} properties.` };
    const entry = income.newOwned(item);
    entry.level = level;
    list.push(income.normalize(entry));
  } else if (income.SLOT_KEYS.includes(kind)) {
    const entry = income.newOwned(item);
    entry.level = level;
    u[kind] = income.normalize(entry);
  } else {
    return { ok: false, error: 'Unknown passive slot.' };
  }
  eco.save(u);
  return { ok: true, message: `${name} (Lv ${level}) given` };
}

function removePassive(userId, body = {}) {
  const kind = String(body.kind || '');
  const u = eco.get(userId);
  if (kind === 'property') {
    const list = income.propertiesOf(u);
    const index = clampInt(body.index, 0, 1000);
    if (!list[index]) return { ok: false, error: 'Property index not found.' };
    const [gone] = list.splice(index, 1);
    eco.save(u);
    return { ok: true, message: `${gone.name} removed` };
  }
  if (income.SLOT_KEYS.includes(kind)) {
    if (!u[kind]) return { ok: false, error: `Player has no ${kind}.` };
    const gone = u[kind].name || kind;
    u[kind] = null;
    eco.save(u);
    return { ok: true, message: `${gone} removed` };
  }
  return { ok: false, error: 'Unknown passive slot.' };
}

function setPassiveLevel(userId, body = {}) {
  const kind = String(body.kind || '');
  const level = clampLevel(body.level);
  const u = eco.get(userId);
  let target = null;
  if (kind === 'property') {
    const list = income.propertiesOf(u);
    const index = clampInt(body.index, 0, 1000);
    target = list[index];
  } else if (income.SLOT_KEYS.includes(kind)) {
    target = u[kind];
  } else {
    return { ok: false, error: 'Unknown passive slot.' };
  }
  if (!target) return { ok: false, error: 'Passive item not found.' };
  const e = income.normalize(target);
  e.level = level;
  const next = income.normalize(e);
  if (kind === 'property') {
    const list = income.propertiesOf(u);
    list[clampInt(body.index, 0, 1000)] = next;
  } else {
    u[kind] = next;
  }
  eco.save(u);
  return { ok: true, level: next.level, rate: next.rate, message: `${next.name} set to Lv ${next.level} (${next.rate}$/h)` };
}

// Admin control over Bank Protection duration (u.cooldowns.bankProtectUntil).
// mode 'give' adds days on top of the current timer (or from now if expired);
// mode 'set' replaces it with exactly N days from now (0 removes it);
// mode 'clear' removes active protection.
function bankProtectOp(userId, mode, daysRaw) {
  const u = eco.get(userId);
  const now = Date.now();
  u.cooldowns = u.cooldowns || {};
  const current = Math.max(0, Number(u.cooldowns.bankProtectUntil) || 0);
  if (mode === 'clear') {
    const wasActive = current > now;
    u.cooldowns.bankProtectUntil = 0;
    eco.save(u);
    return { ok: true, bankProtectUntil: 0, message: wasActive ? 'Bank Protection removed.' : 'Bank Protection was already inactive.' };
  }
  const days = Number(daysRaw);
  if (!Number.isFinite(days) || days < 0) return { ok: false, error: 'Days must be 0 or more.' };
  if (mode === 'give' && days <= 0) return { ok: false, error: 'Days must be more than 0.' };
  if (days > MAX_BANK_PROTECT_DAYS) return { ok: false, error: `Days cannot exceed ${MAX_BANK_PROTECT_DAYS} (10 years).` };
  const ms = Math.round(days * DAY_MS);
  const base = Math.max(now, current);
  let next;
  if (mode === 'give') next = base + ms;
  else next = days > 0 ? now + ms : 0;
  if (next - now > MAX_BANK_PROTECT_DAYS * DAY_MS) {
    return { ok: false, error: `Bank Protection cannot exceed ${MAX_BANK_PROTECT_DAYS} days (10 years) from now.` };
  }
  u.cooldowns.bankProtectUntil = next;
  eco.save(u);
  if (next <= now) return { ok: true, bankProtectUntil: 0, message: 'Bank Protection removed.' };
  const leftDays = Math.round(((next - now) / DAY_MS) * 100) / 100;
  const added = mode === 'give' ? ` (+${days} day${days === 1 ? '' : 's'})` : '';
  return {
    ok: true, bankProtectUntil: next,
    message: `Bank Protection active for ${leftDays} day(s)${added} — until ${new Date(next).toISOString().replace('T', ' ').slice(0, 16)} UTC.`
  };
}

function setEnchant(userId, body = {}) {
  const kind = String(body.kind || '');
  if (!['axe', 'rod'].includes(kind)) return { ok: false, error: 'Kind must be axe or rod.' };
  const enchant = String(body.enchant || '');
  if (!ENCHANTS.includes(enchant)) return { ok: false, error: `Enchant must be one of: ${ENCHANTS.join(', ')}` };
  const level = clampInt(body.level, 0, 16);
  const u = eco.get(userId);
  const item = u.inventory[kind + 's'][clampInt(body.index, 0, 1000)];
  if (!item) return { ok: false, error: 'Item not found.' };
  item.enchants = item.enchants || {};
  if (level === 0) delete item.enchants[enchant];
  else item.enchants[enchant] = level;
  eco.save(u);
  return { ok: true, level, message: `${item.tier} ${kind}#${body.index}: ${enchant} ${level ? '+' + level : 'cleared'}` };
}

function equipItem(userId, body = {}) {
  const kind = String(body.kind || '');
  if (!['axe', 'rod'].includes(kind)) return { ok: false, error: 'Kind must be axe or rod.' };
  const u = eco.get(userId);
  const item = u.inventory[kind + 's'][clampInt(body.index, 0, 1000)];
  if (!item) return { ok: false, error: 'Item not found.' };
  u.gear[kind] = item.id;
  eco.save(u);
  return { ok: true, message: `Equipped ${item.tier} ${kind}` };
}

function setDurability(userId, body = {}) {
  const kind = String(body.kind || '');
  if (!['axe', 'rod'].includes(kind)) return { ok: false, error: 'Kind must be axe or rod.' };
  const u = eco.get(userId);
  const item = u.inventory[kind + 's'][clampInt(body.index, 0, 1000)];
  if (!item) return { ok: false, error: 'Item not found.' };
  if (item.rented) return { ok: false, error: 'Rented axes use uses, not durability.' };
  if (typeof item.maxDurability !== 'number') item.maxDurability = config.axeDurability[item.tier] || 40;
  const value = clampInt(body.value, 1, 100000);
  item.durability = Math.min(value, item.maxDurability);
  eco.save(u);
  return { ok: true, message: `${item.tier} ${kind}#${body.index} durability ${item.durability}/${item.maxDurability}` };
}

const FRESH_STATS = () => ({
  earned: 0, spent: 0, won: 0, lost: 0,
  dropsClaimed: 0, streak: 0, streakTotal: 0,
  flagStreak: 0, flagStreakTotal: 0, boxStreak: 0, boxStreakTotal: 0,
  luckPity: 0, weekKey: '', weekMines: 0, weekFish: 0, weekValue: 0,
  robWins: 0, crimes: 0
});

// Apply one admin action to a player. Returns { ok, error?, ...detail }.
function applyPlayerAction(userId, action, body = {}, admin = 'panel') {
  if (!userId || !/^\d{5,25}$/.test(String(userId))) return { ok: false, error: 'Invalid user ID.' };
  const id = String(userId);
  let result;
  const logDetail = extra => db.logAdmin(admin, 'player_' + action, `user=${id}${extra ? ' ' + extra : ''}`);
  const minutes = raw => clampInt(raw, 1, 60 * 24 * 365);

  switch (action) {
    case 'givecash': result = walletOp(id, 'cash', 'give', body.amount); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'takecash': result = walletOp(id, 'cash', 'take', body.amount); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'setcash': result = walletOp(id, 'cash', 'set', body.amount); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'givebank': result = walletOp(id, 'bank', 'give', body.amount); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'takebank': result = walletOp(id, 'bank', 'take', body.amount); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'setbank': result = walletOp(id, 'bank', 'set', body.amount); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'setworth': result = setNetWorthOp(id, body.amount, 'set'); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'giveworth': result = setNetWorthOp(id, body.amount, 'give'); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'takeworth': result = setNetWorthOp(id, body.amount, 'take'); logDetail(`amount=${Math.floor(Number(body.amount) || 0)}`); break;
    case 'reset': db.resetUser(id); result = { ok: true, message: 'Player fully reset to a fresh account.' }; logDetail('full reset'); break;
    case 'resetcooldowns': {
      const u = eco.get(id); u.cooldowns = {}; eco.save(u);
      result = { ok: true, message: 'Cooldowns cleared.' }; logDetail(''); break;
    }
    case 'setcooldown': {
      const key = String(body.key || '').trim();
      if (!key) return { ok: false, error: 'Cooldown key is required.' };
      // Accepts minutes (5) or seconds (0.5 for 30s); clamped to 2s..1min.
      let mins = Number(body.minutes);
      if (!Number.isFinite(mins) || mins < 1 / 60) return { ok: false, error: 'Enter a duration of at least 2 seconds.' };
      const totalMs = Math.round(mins * 60000);
      if (totalMs < 2000 || totalMs > 60000) return { ok: false, error: 'Duration must be between 2 seconds and 1 minute.' };
      const u = eco.get(id);
      u.cooldowns[key] = Date.now() + totalMs;
      eco.save(u);
      const msg = totalMs >= 60000
        ? `Cooldown "${key}" set for ${Math.round(totalMs / 60000)} minute(s).`
        : `Cooldown "${key}" set for ${totalMs / 1000} second(s).`;
      result = { ok: true, message: msg }; logDetail(`key=${key} mins=${mins}`);
      break;
    }
    case 'resetstats': {
      const u = eco.get(id); u.stats = FRESH_STATS(); eco.save(u);
      result = { ok: true, message: 'Stats reset.' }; logDetail(''); break;
    }
    case 'jail': {
      const m = minutes(body.minutes);
      const u = eco.get(id); u.jailUntil = Date.now() + m * 60000; eco.save(u);
      result = { ok: true, message: `Jailed for ${m} minute(s).` }; logDetail(`minutes=${m}`); break;
    }
    case 'unjail': {
      const u = eco.get(id); u.jailUntil = 0; eco.save(u);
      result = { ok: true, message: 'Released from jail.' }; logDetail(''); break;
    }
    case 'settitle': {
      const title = String(body.title || '').trim().slice(0, 60);
      const u = eco.get(id); u.title = title; eco.save(u);
      result = { ok: true, message: title ? `Title set to "${title}".` : 'Title cleared.' }; logDetail(`title=${title}`); break;
    }
    case 'setinsurance': {
      const m = Math.max(0, Math.floor(Number(body.minutes) || 0));
      const u = eco.get(id); u.insuranceUntil = m > 0 ? Date.now() + m * 60000 : 0; eco.save(u);
      result = { ok: true, message: m > 0 ? `Insurance active for ${m} minute(s).` : 'Insurance removed.' }; logDetail(`minutes=${m}`); break;
    }
    case 'givebankprotect':
      result = bankProtectOp(id, 'give', body.days);
      logDetail(`days=${body.days}`); break;
    case 'setbankprotect':
      result = bankProtectOp(id, 'set', body.days);
      logDetail(`days=${body.days}`); break;
    case 'clearbankprotect':
    case 'removebankprotect':
      result = bankProtectOp(id, 'clear');
      logDetail(''); break;
    case 'setgamecontrol': {
      result = { ok: true, gameControl: gameControl.setGameControl(id, body) };
      logDetail(`games=${(body.games || ['all']).join(',')} mode=${body.mode || 'percent'} winPct=${body.winPct ?? 'reset'}`);
      break;
    }
    case 'setnotify': {
      const u = eco.get(id); u.notify = body.value ? 1 : 0; eco.save(u);
      result = { ok: true, message: `Drop notifications ${u.notify ? 'enabled' : 'disabled'}.` }; logDetail(`value=${u.notify}`); break;
    }
    case 'giveitem': result = giveItem(id, body); logDetail(`item=${body.item} qty=${body.qty || 1}${body.level ? ` level=${body.level}` : ''}`); break;
    case 'takeitem': result = takeItem(id, body); logDetail(`item=${body.item} qty=${body.qty || 1}${body.index !== undefined ? ` index=${body.index}` : ''}`); break;
    case 'givepassive': result = givePassive(id, body); logDetail(`kind=${body.kind} name=${body.name} level=${body.level || 1}`); break;
    case 'removepassive': result = removePassive(id, body); logDetail(`kind=${body.kind}${body.index !== undefined ? ` index=${body.index}` : ''}`); break;
    case 'setpassivelevel': result = setPassiveLevel(id, body); logDetail(`kind=${body.kind}${body.index !== undefined ? ` index=${body.index}` : ''} level=${body.level}`); break;
    case 'setenchant': result = setEnchant(id, body); logDetail(`kind=${body.kind} index=${body.index} ${body.enchant}=${body.level}`); break;
    case 'equipitem': result = equipItem(id, body); logDetail(`kind=${body.kind} index=${body.index}`); break;
    case 'setdurability': result = setDurability(id, body); logDetail(`kind=${body.kind} index=${body.index} value=${body.value}`); break;
    default: return { ok: false, error: 'Unknown player action.' };
  }
  if (!result.ok) return result;
  return { ...result, ok: true, player: playerDetail(id) };
}

// Split an array into chunks (used for announcement pings).
function chunkList(list, size) {
  const out = [];
  const n = Math.max(1, Math.floor(size) || 1);
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

// Players whose wallet metric is above a threshold, used by the announce pinger.
const MENTION_METRICS = {
  bank: 'bank > ?',
  cash: 'cash > ?',
  worth: '(cash + bank) > ?'
};
function announceTargets(metric, min) {
  const where = MENTION_METRICS[metric] || MENTION_METRICS.bank;
  const threshold = Math.floor(Number(min) || 0);
  if (threshold <= 0) return [];
  return db.db.prepare(`SELECT id, cash, bank FROM users WHERE ${where} ORDER BY (cash + bank) DESC`).all(threshold);
}

module.exports = {
  MATERIALS, CONSUMABLES, ENCHANTS, MAX_BANK_PROTECT_DAYS,
  catalog, playerDetail, walletOp, syncGrowMirror, bankProtectOp,
  giveItem, takeItem, givePassive, removePassive, setPassiveLevel,
  setEnchant, equipItem, setDurability,
  applyPlayerAction, chunkList, announceTargets, MENTION_METRICS
};
