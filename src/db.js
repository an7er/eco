const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const ringAssets = require('./ring-assets');

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
const db = new Database(config.dbFile);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  cash INTEGER NOT NULL DEFAULT 1000,
  bank INTEGER NOT NULL DEFAULT 0,
  inventory TEXT NOT NULL,
  cooldowns TEXT NOT NULL,
  stats TEXT NOT NULL,
  gear TEXT NOT NULL,
  upgrades TEXT NOT NULL,
  voice TEXT NOT NULL,
  quests TEXT NOT NULL,
  business TEXT,
  pet TEXT,
  house TEXT,
  farm TEXT,
  title TEXT NOT NULL DEFAULT '',
  insuranceUntil INTEGER NOT NULL DEFAULT 0,
  jailUntil INTEGER NOT NULL DEFAULT 0,
  notify INTEGER NOT NULL DEFAULT 0,
  criminalLevel INTEGER NOT NULL DEFAULT 0, game_control TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user TEXT NOT NULL,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  note TEXT NOT NULL,
  time INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS shop_items (
  name TEXT PRIMARY KEY,
  price INTEGER NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lottery (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pool INTEGER NOT NULL DEFAULT 0,
  entries TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS duels (
  id TEXT PRIMARY KEY,
  challenger TEXT NOT NULL,
  target TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS treasury (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  amount INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO treasury (id, amount) VALUES (1, 0);
CREATE TABLE IF NOT EXISTS auctions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller TEXT NOT NULL,
  item TEXT NOT NULL,
  price INTEGER NOT NULL,
  highest INTEGER NOT NULL DEFAULT 0,
  highest_user TEXT,
  ends_at INTEGER NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  time INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  tag TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  bank INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  war_cooldown_until INTEGER NOT NULL DEFAULT 0,
  ambush_cooldown_until INTEGER NOT NULL DEFAULT 0,
  logo TEXT NOT NULL DEFAULT '',
  logo_changes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clan_members (
  user_id TEXT NOT NULL PRIMARY KEY,
  clan_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  contributes INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS marriages (
  user_id TEXT NOT NULL,
  spouse_id TEXT NOT NULL,
  married_at INTEGER NOT NULL,
  ring_tier TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, spouse_id)
);
CREATE TABLE IF NOT EXISTS rings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tier TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  icon_type TEXT NOT NULL DEFAULT 'emoji',
  icon TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#f0b232',
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS clan_wars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_a_id INTEGER NOT NULL,
  clan_b_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  started_at INTEGER NOT NULL DEFAULT 0,
  ended_at INTEGER NOT NULL DEFAULT 0,
  winner_clan_id INTEGER,
  loot INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS clan_xp_daily (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS wealth_role_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  tier INTEGER NOT NULL,
  role_id TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,
  claimed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wealth_offers_user ON wealth_role_offers(user_id, tier, id DESC);
CREATE TABLE IF NOT EXISTS clan_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_id INTEGER NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clan_ledger_clan_time ON clan_ledger(clan_id, time DESC);
CREATE TABLE IF NOT EXISTS clan_quests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week_key TEXT NOT NULL,
  clan_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  target INTEGER NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  reward_xp INTEGER NOT NULL DEFAULT 0,
  reward_bank INTEGER NOT NULL DEFAULT 0,
  claimed INTEGER NOT NULL DEFAULT 0,
  claimed_at INTEGER NOT NULL DEFAULT 0,
  cycle INTEGER NOT NULL DEFAULT 0,
  UNIQUE (week_key, clan_id)
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user_time ON activity(user, time DESC);
CREATE INDEX IF NOT EXISTS idx_activity_time ON activity(time DESC);
`);

try {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userCols.includes('properties')) db.exec('ALTER TABLE users ADD COLUMN properties TEXT');
  if (!userCols.includes('criminalLevel')) db.exec('ALTER TABLE users ADD COLUMN criminalLevel INTEGER NOT NULL DEFAULT 0');
  if (!userCols.includes('game_control')) db.exec("ALTER TABLE users ADD COLUMN game_control TEXT NOT NULL DEFAULT ''");
} catch (e) { console.error('[db] properties migration failed:', e.message); }

try {
  const clanCols = db.prepare('PRAGMA table_info(clans)').all().map(c => c.name);
  if (!clanCols.includes('ambush_cooldown_until')) db.exec('ALTER TABLE clans ADD COLUMN ambush_cooldown_until INTEGER NOT NULL DEFAULT 0');
  if (!clanCols.includes('logo')) db.exec("ALTER TABLE clans ADD COLUMN logo TEXT NOT NULL DEFAULT ''");
  if (!clanCols.includes('logo_changes')) db.exec('ALTER TABLE clans ADD COLUMN logo_changes INTEGER NOT NULL DEFAULT 0');
  try {
    const qCols = db.prepare('PRAGMA table_info(clan_quests)').all().map(c => c.name);
    if (!qCols.includes('claimed_at')) db.exec('ALTER TABLE clan_quests ADD COLUMN claimed_at INTEGER NOT NULL DEFAULT 0');
    if (!qCols.includes('cycle')) db.exec('ALTER TABLE clan_quests ADD COLUMN cycle INTEGER NOT NULL DEFAULT 0');
  } catch (e) { console.error('[db] clan_quests migration failed:', e.message); }
} catch (e) { console.error('[db] clans migration failed:', e.message); }

try {
  const marriageCols = db.prepare('PRAGMA table_info(marriages)').all().map(c => c.name);
  if (!marriageCols.includes('ring_tier')) db.exec("ALTER TABLE marriages ADD COLUMN ring_tier TEXT NOT NULL DEFAULT ''");
} catch (e) { console.error('[db] marriages migration failed:', e.message); }

// ---------- Wedding rings catalog ----------
// Exactly 8 rings from src/ring-assets.js — custom Discord emojis for the shop
// embed, cropped PNGs from assets/rings/ for the marriage profile card.
function ringRowOut(r) {
  if (!r) return null;
  return {
    id: r.id, tier: r.tier, name: r.name, price: Number(r.price) || 0,
    icon_type: r.icon_type || 'emoji', icon: r.icon || '',
    color: r.color || '#f0b232', description: r.description || '',
    active: r.active ? 1 : 0, sort: Number(r.sort) || 0, created_at: r.created_at || 0
  };
}

function seedDefaultRings() {
  try {
    // Insert any missing sheet rings without overwriting admin edits/prices
    // on rings that already exist in the database.
    const ins = db.prepare(`INSERT OR IGNORE INTO rings (tier, name, price, icon_type, icon, color, description, active, sort, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`);
    const now = Date.now();
    ringAssets.RING_DEFS.forEach((r, i) =>
      ins.run(r.tier, r.name, r.price, 'emoji', r.emoji, r.color, r.description, i, now));
  } catch (e) { console.error('[db] ring seed failed:', e.message); }
}

// One-time migration for databases seeded with the old default Unicode ring
// emojis: replace those with the custom emoji placeholders (unless an admin
// already pasted a real custom emoji `<:name:id>` for that tier).
function syncDefaultRingIcons() {
  try {
    const upd = db.prepare(`UPDATE rings SET icon = ?, icon_type = 'emoji'
      WHERE tier = ? AND (icon_type != 'emoji' OR icon NOT LIKE '<:%:[0-9]%' OR icon LIKE '%EMOJI_ID_HERE%')`);
    for (const r of ringAssets.RING_DEFS) upd.run(r.emoji, r.tier);
  } catch (e) { console.error('[db] ring icon sync failed:', e.message); }
}
seedDefaultRings();
syncDefaultRingIcons();

function getRings(includeInactive = false) {
  const sql = includeInactive
    ? 'SELECT * FROM rings ORDER BY sort ASC, id ASC'
    : 'SELECT * FROM rings WHERE active = 1 ORDER BY sort ASC, id ASC';
  return db.prepare(sql).all().map(ringRowOut);
}

function getRingById(id) {
  const n = Number(id);
  if (!Number.isFinite(n)) return null;
  return ringRowOut(db.prepare('SELECT * FROM rings WHERE id = ?').get(n));
}

function getRingByTier(tier) {
  const t = String(tier || '').trim();
  if (!t) return null;
  return ringRowOut(db.prepare('SELECT * FROM rings WHERE tier = ?').get(t))
    || ringRowOut(db.prepare('SELECT * FROM rings WHERE lower(tier) = lower(?)').get(t));
}

function makeRingTier(name, excludeId = null) {
  let base = String(name || '').replace(/^Wedding Ring:\s*/i, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
  if (!base) base = 'ring';
  let tier = base;
  let i = 2;
  for (;;) {
    const row = db.prepare('SELECT id FROM rings WHERE tier = ?').get(tier);
    if (!row || (excludeId !== null && row.id === Number(excludeId))) return tier;
    tier = `${base}-${i++}`;
  }
}

function createRing(d) {
  const now = Date.now();
  const name = String(d.name || '').replace(/^Wedding Ring:\s*/i, '').trim();
  const tier = makeRingTier(name);
  const nextSort = (db.prepare('SELECT COALESCE(MAX(sort), -1) AS m FROM rings').get().m || 0) + 1;
  const res = db.prepare(`INSERT INTO rings (tier, name, price, icon_type, icon, color, description, active, sort, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    tier, name, Math.floor(Number(d.price) || 0),
    d.icon_type || 'emoji', d.icon || '', d.color || '#f0b232',
    d.description || '', d.active ? 1 : 0, nextSort, now
  );
  return getRingById(res.lastInsertRowid);
}

function updateRing(id, d) {
  const cur = getRingById(id);
  if (!cur) return null;
  const name = d.name !== undefined ? String(d.name).replace(/^Wedding Ring:\s*/i, '').trim() : cur.name;
  db.prepare(`UPDATE rings SET name=?, price=?, icon_type=?, icon=?, color=?, description=?, active=?, sort=? WHERE id=?`).run(
    name,
    d.price !== undefined ? Math.floor(Number(d.price) || 0) : cur.price,
    d.icon_type !== undefined ? d.icon_type : cur.icon_type,
    d.icon !== undefined ? d.icon : cur.icon,
    d.color !== undefined ? d.color : cur.color,
    d.description !== undefined ? String(d.description) : cur.description,
    d.active !== undefined ? (d.active ? 1 : 0) : cur.active,
    d.sort !== undefined ? Math.floor(Number(d.sort) || 0) : cur.sort,
    cur.id
  );
  return getRingById(cur.id);
}

function deleteRing(id) {
  const cur = getRingById(id);
  if (!cur) return false;
  db.prepare('DELETE FROM rings WHERE id = ?').run(cur.id);
  return true;
}

// Full player activity log (.mine, .buy, .gamble, ...). Kept for 60 days.
try {
  db.prepare('DELETE FROM activity WHERE time < ?').run(Date.now() - 60 * 24 * 60 * 60 * 1000);
} catch (e) { console.error('[db] activity prune failed:', e.message); }

function defaults(id) {
  return {
    id,
    cash: config.startCash,
    bank: 0,
    inventory: {
      materials: {
        stone: 0, dirt: 0, sand: 0, gravel: 0, coal: 0,
        copper: 0, iron: 0, silver: 0, gold: 0, diamond: 0, netherite: 0,
        special: 0, fish: 0, salmon: 0, tuna: 0, pufferfish: 0,
        rarefish: 0, shark: 0, goldenfish: 0
      },
      axes: [], rods: [], books: [], items: []
    },
    cooldowns: {},
    stats: {
      earned: 0, spent: 0, won: 0, lost: 0,
      dropsClaimed: 0, streak: 0, streakTotal: 0,
      flagStreak: 0, flagStreakTotal: 0, boxStreak: 0, boxStreakTotal: 0,
      luckPity: 0,
      weekKey: '', weekMines: 0, weekFish: 0, weekValue: 0,
      robWins: 0, crimes: 0
    },
    gear: { axe: null, rod: null },
    upgrades: { axePower: 0, rodPower: 0 },
    voice: { seconds: 0, day: '', claimed30: false, claimed60: false },
    quests: {},
    business: null, pet: null, house: null, farm: null,
    properties: [],
    title: '', insuranceUntil: 0, jailUntil: 0, notify: 0, criminalLevel: 0
  };
}

const parse = v => { try { return JSON.parse(v); } catch { return {}; } };

function getUser(id) {
  let row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) {
    const u = defaults(id);
    db.prepare(`INSERT INTO users
      (id,cash,bank,inventory,cooldowns,stats,gear,upgrades,voice,quests,business,pet,house,farm,title,insuranceUntil,jailUntil,notify)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(u.id, u.cash, u.bank, JSON.stringify(u.inventory), JSON.stringify(u.cooldowns),
        JSON.stringify(u.stats), JSON.stringify(u.gear), JSON.stringify(u.upgrades),
        JSON.stringify(u.voice), JSON.stringify(u.quests), null, null, null, null, '', 0, 0, 0);
    row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  }
  return {
    id: row.id, cash: row.cash, bank: row.bank,
    inventory: parse(row.inventory), cooldowns: parse(row.cooldowns),
    stats: parse(row.stats), gear: parse(row.gear), upgrades: parse(row.upgrades),
    voice: parse(row.voice), quests: parse(row.quests),
    business: row.business ? parse(row.business) : null,
    pet: row.pet ? parse(row.pet) : null,
    house: row.house ? parse(row.house) : null,
    farm: row.farm ? parse(row.farm) : null,
    properties: row.properties ? parse(row.properties) : [],
    title: row.title, insuranceUntil: row.insuranceUntil,
    jailUntil: row.jailUntil, notify: row.notify,
    criminalLevel: row.criminalLevel || 0
  };
}

function saveUser(u) {
  db.prepare(`UPDATE users SET
    cash=?, bank=?, inventory=?, cooldowns=?, stats=?, gear=?, upgrades=?, voice=?,
    quests=?, business=?, pet=?, house=?, farm=?, properties=?, title=?, insuranceUntil=?, jailUntil=?, notify=?, criminalLevel=?
    WHERE id=?`).run(
    u.cash, u.bank, JSON.stringify(u.inventory), JSON.stringify(u.cooldowns),
    JSON.stringify(u.stats), JSON.stringify(u.gear), JSON.stringify(u.upgrades),
    JSON.stringify(u.voice), JSON.stringify(u.quests),
    u.business ? JSON.stringify(u.business) : null,
    u.pet ? JSON.stringify(u.pet) : null,
    u.house ? JSON.stringify(u.house) : null,
    u.farm ? JSON.stringify(u.farm) : null,
    JSON.stringify(Array.isArray(u.properties) ? u.properties : []),
    u.title, u.insuranceUntil, u.jailUntil, u.notify,
    Math.max(0, Math.min(5, Math.floor(Number(u.criminalLevel) || 0))), u.id
  );
}

function addTransaction(id, type, amount, note) {
  db.prepare('INSERT INTO transactions (user,type,amount,note,time) VALUES (?,?,?,?,?)')
    .run(id, type, amount, String(note), Date.now());
}

function getTransactions(id, limit = 10) {
  return db.prepare('SELECT * FROM transactions WHERE user=? ORDER BY id DESC LIMIT ?').all(id, limit);
}

function allUsers() {
  return db.prepare('SELECT id FROM users').all().map(r => r.id);
}

const SHOP_ITEMS = [
  ['Loot Box', 7500, 'lootbox', {}],
  ['Copper Axe (rent)', 1000, 'axe_rent', { tier: 'copper' }],
  ['Copper Axe', 9000, 'axe_buy', { tier: 'copper' }],
  ['Iron Axe (rent)', 2500, 'axe_rent', { tier: 'iron' }],
  ['Iron Axe', 22000, 'axe_buy', { tier: 'iron' }],
  ['Gold Axe', 35000, 'axe_buy', { tier: 'gold' }],
  ['Diamond Axe', 60000, 'axe_buy', { tier: 'diamond' }],
  ['Netherite Axe', 200000, 'axe_buy', { tier: 'netherite' }],
  ['Wood Rod', 5000, 'rod_buy', { tier: 'wood' }],
  ['Iron Rod', 18000, 'rod_buy', { tier: 'iron' }],
  ['Diamond Rod', 50000, 'rod_buy', { tier: 'diamond' }],
  ['Netherite Rod', 180000, 'rod_buy', { tier: 'netherite' }],
  ['Loot Box Key', 3000, 'key', {}],
  ['Enchant Book: Luck', 12000, 'book', { type: 'luck' }],
  ['Enchant Book: Durability', 12000, 'book', { type: 'durability' }],
  ['Enchant Book: Power', 15000, 'book', { type: 'power' }],
  ['Enchant Book: Critical', 15000, 'book', { type: 'critical' }],
  ['Insurance (1h)', 9000, 'insurance', {}],
  ['Bail Card', 7000, 'bail', {}],
  // Passive income buff (rateV 2): every passive base rate is 5x the original
  // values so payback is ~110-310h instead of ~550-1,540h.
  ['Business: Lemon Stand', 50000, 'business', { rate: 300 }],
  ['Business: Coffee Shop', 120000, 'business', { rate: 700 }],
  ['Business: Diner', 300000, 'business', { rate: 1650 }],
  ['Business: Restaurant', 700000, 'business', { rate: 3600 }],
  ['Business: Hotel', 1500000, 'business', { rate: 7250 }],
  ['Business: Mega Mall', 3500000, 'business', { rate: 15500 }],
  ['Pet: Wolf', 35000, 'pet', { rate: 200 }],
  ['Pet: Cat', 25000, 'pet', { rate: 150 }],
  ['Pet: Fox', 50000, 'pet', { rate: 325 }],
  ['Pet: Turtle', 60000, 'pet', { rate: 400 }],
  ['Pet: Hawk', 80000, 'pet', { rate: 500 }],
  ['Pet: Dragon', 150000, 'pet', { rate: 900 }],
  ['Pet: Phoenix', 400000, 'pet', { rate: 2250 }],
  ['Pet: Griffin', 800000, 'pet', { rate: 4000 }],
  ['House: Cottage', 80000, 'house', { rate: 450 }],
  ['House: Townhouse', 200000, 'house', { rate: 1150 }],
  ['House: Villa', 600000, 'house', { rate: 3250 }],
  ['House: Mansion', 1500000, 'house', { rate: 7500 }],
  ['House: Estate', 4000000, 'house', { rate: 19000 }],
  ['Farm Plot', 45000, 'farm', { rate: 375 }],
  ['Farm: Hydroponic', 150000, 'farm', { rate: 1300 }],
  ['Farm: Orchard', 400000, 'farm', { rate: 3500 }],
  ['Farm: Ranch', 1000000, 'farm', { rate: 8000 }],
  ['Property: Studio Apartment', 200000, 'property', { rate: 650 }],
  ['Property: Corner Cafe', 500000, 'property', { rate: 2000 }],
  ['Property: Artisan Bakery', 1000000, 'property', { rate: 4750 }],
  ['Property: Warehouse', 2000000, 'property', { rate: 11500 }],
  ['Property: Grand Hotel', 5000000, 'property', { rate: 32500 }],
  ['Property: Shopping Mall', 12000000, 'property', { rate: 90000 }],
  ['Property: Luxury Villa', 24000000, 'property', { rate: 200000 }],
  ['Property: Private Island', 60000000, 'property', { rate: 550000 }],
  ['Bank Protection (3d)', 10000, 'bankprotect', {}]
];

function getShop() {
  const order = new Map(SHOP_ITEMS.map((i, n) => [i[0], n]));
  const base = db.prepare('SELECT * FROM shop_items').all()
    .filter(r => r.type !== 'ring') // rings now come from the `rings` table
    .map(r => ({ ...r, data: parse(r.data) }))
    .sort((a, b) => (order.get(a.name) ?? 999) - (order.get(b.name) ?? 999));
  // Rings are exposed as shop items (type 'ring') at their old spot just
  // before Bank Protection so existing `.buy <number>` ordering stays stable.
  const ringItems = getRings(false).map(r => ({
    name: `Wedding Ring: ${r.name}`,
    price: r.price,
    type: 'ring',
    data: {
      ringId: r.id, tier: r.tier, value: r.price,
      iconType: r.icon_type, icon: r.icon, color: r.color, description: r.description
    },
    ring: r
  }));
  const bankIdx = base.findIndex(i => i.type === 'bankprotect');
  if (bankIdx >= 0) base.splice(bankIdx, 0, ...ringItems);
  else base.push(...ringItems);
  return base;
}

function setShopItem(name, price, type, data) {
  db.prepare(`INSERT INTO shop_items (name,price,type,data) VALUES (?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET price=excluded.price,type=excluded.type,data=excluded.data`)
    .run(name, price, type, JSON.stringify(data || {}));
}

function seedShop() {
  const names = SHOP_ITEMS.map(i => i[0]);
  const placeholders = names.map(() => '?').join(',');
  db.prepare(`DELETE FROM shop_items WHERE name NOT IN (${placeholders})`).run(...names);
  const stmt = db.prepare(`INSERT INTO shop_items (name,price,type,data) VALUES (?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET price=excluded.price,type=excluded.type,data=excluded.data`);
  SHOP_ITEMS.forEach(i => stmt.run(i[0], i[1], i[2], JSON.stringify(i[3])));
}

function getTreasury() {
  return db.prepare('SELECT amount FROM treasury WHERE id = 1').get().amount;
}

function addToTreasury(amount, note) {
  if (!amount) return;
  db.prepare('UPDATE treasury SET amount = amount + ? WHERE id = 1').run(amount);
  addTransaction('treasury', note || 'treasury', amount, note || 'treasury');
}

function takeFromTreasury(amount, note) {
  if (getTreasury() < amount) return false;
  db.prepare('UPDATE treasury SET amount = amount - ? WHERE id = 1').run(amount);
  addTransaction('treasury', note || 'treasury', -amount, note || 'treasury');
  return true;
}

function getSetting(key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value || null;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, String(value));
}

function deleteSetting(key) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}

function logAdmin(admin, action, details) {
  db.prepare('INSERT INTO admin_log (admin,action,details,time) VALUES (?,?,?,?)')
    .run(String(admin), String(action), String(details), Date.now());
}

function getAdminLog(limit = 100) {
  return db.prepare('SELECT * FROM admin_log ORDER BY id DESC LIMIT ?').all(limit);
}

// Player activity log: every command/action a player performs, plus notable
// game events (drops, grow actions). Never throws — logging must not break play.
function logActivity(user, action, detail = '') {
  try {
    db.prepare('INSERT INTO activity (user,action,detail,time) VALUES (?,?,?,?)')
      .run(String(user), String(action).slice(0, 60), String(detail || '').slice(0, 300), Date.now());
  } catch (_) { /* ignore */ }
}

// Wipe a single player back to a fresh account (used by the admin panel).
function resetUser(id) {
  saveUser(defaults(String(id)));
  // Grow House tables are created by grow-store.js (which requires this file),
  // so they may not exist in minimal contexts — ignore if absent.
  for (const tbl of ['grow_plots', 'grow_stock', 'grow_mastery', 'grow_orders']) {
    try { db.prepare(`DELETE FROM ${tbl} WHERE profile_id = ?`).run(String(id)); } catch (_) { /* table not created yet */ }
  }
  for (const tbl of ['grow_profiles', 'grow_players']) {
    try { db.prepare(`DELETE FROM ${tbl} WHERE ${tbl === 'grow_players' ? 'user_id' : 'id'} = ?`).run(String(id)); } catch (_) { /* ignore */ }
  }
  return getUser(String(id));
}

// One-time full economy reset. Guarded by a settings flag so it never re-runs.
function resetEconomy() {
  const ids = allUsers();
  const reset = db.transaction(() => {
    for (const id of ids) saveUser(defaults(id));
    db.prepare('DELETE FROM transactions').run();
    db.prepare('DELETE FROM auctions').run();
    db.prepare('DELETE FROM duels').run();
    db.prepare("INSERT INTO lottery (id,pool,entries) VALUES (1,0,'[]') ON CONFLICT(id) DO UPDATE SET pool=0, entries='[]'").run();
    db.prepare('UPDATE treasury SET amount = ? WHERE id = 1').run(config.treasurySeed);
    // Clear runtime event + config overrides so the fresh economy starts on defaults.
    db.prepare("DELETE FROM settings WHERE key LIKE 'event_%' OR key LIKE 'cfg_%' OR key = 'bank_mode'").run();
    setSetting('economy_reset_v1', '1');
  });
  reset();
  logAdmin('system', 'reset_economy', `zeroed ${ids.length} players, treasury=${config.treasurySeed}`);
}

seedShop();

if (!getSetting('economy_reset_v1')) {
  resetEconomy();
  console.log(`[db] Full economy reset applied: ${allUsers().length} accounts zeroed, treasury set to ${config.treasurySeed}$.`);
}

// One-time passive income buff migration: existing owned businesses, pets,
// houses, farms and properties keep their stored baseRate, so scale each old
// entry by 5x once and mark it rateV = 2. New entries are marked by
// income.newOwned() and already use the buffed shop rates.
const PASSIVE_BUFF = 5;
const PASSIVE_BUFF_V = 2;
const PASSIVE_COLUMNS = ['business', 'pet', 'house', 'farm'];
function migratePassiveRates() {
  try {
    const rows = db.prepare('SELECT id, business, pet, house, farm, properties FROM users').all();
    const upd = db.prepare('UPDATE users SET business=?, pet=?, house=?, farm=?, properties=? WHERE id=?');
    let changed = 0;
    const bump = raw => {
      try {
        const e = JSON.parse(raw);
        if (!e || typeof e !== 'object' || e.rateV === PASSIVE_BUFF_V) return { raw, dirty: false };
        const level = Math.max(1, Math.min(5, Math.floor(Number(e.level) || 1)));
        const mult = 1 + 0.4 * (level - 1);
        const oldBase = Number.isFinite(Number(e.baseRate)) ? Number(e.baseRate) : Math.round((Number(e.rate) || 0) / mult);
        e.baseRate = Math.round(oldBase * PASSIVE_BUFF);
        e.rate = Math.round(e.baseRate * mult);
        e.rateV = PASSIVE_BUFF_V;
        return { raw: JSON.stringify(e), dirty: true };
      } catch (err) { return { raw, dirty: false }; }
    };
    for (const row of rows) {
      let dirty = false;
      const out = {};
      for (const k of PASSIVE_COLUMNS) {
        if (!row[k]) { out[k] = row[k]; continue; }
        const r = bump(row[k]); out[k] = r.raw; if (r.dirty) dirty = true;
      }
      let props = row.properties;
      if (props) {
        try {
          const list = JSON.parse(props);
          if (Array.isArray(list)) {
            const next = list.map(p => { const r = bump(JSON.stringify(p)); if (r.dirty) dirty = true; return JSON.parse(r.raw); });
            props = JSON.stringify(next);
          }
        } catch (err) { /* leave malformed value untouched */ }
      }
      out.properties = props;
      if (dirty) { upd.run(out.business, out.pet, out.house, out.farm, out.properties, row.id); changed++; }
    }
    if (changed) console.log(`[db] Passive income 5x buff applied to ${changed} account(s).`);
  } catch (e) { console.error('[db] passive rate migration failed:', e.message); }
}
migratePassiveRates();

module.exports = {
  db, getUser, saveUser, addTransaction, getTransactions,
  allUsers, getShop, setShopItem,
  getTreasury, addToTreasury, takeFromTreasury,
  getSetting, setSetting, deleteSetting,
  logAdmin, getAdminLog, logActivity, resetUser, resetEconomy,
  getRings, getRingById, getRingByTier, createRing, updateRing, deleteRing
};
