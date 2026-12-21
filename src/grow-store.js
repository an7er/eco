// Grow House store — HazeHouse tycoon tables inside the economy bot's SQLite DB.
// Currency is the economy bot's wallet TOTAL — `users.cash` + `users.bank`:
// every profile's `coins` mirrors that total, and saveProfile() syncs the
// difference through eco.mint / spendWallet (cash first, then bank) so rewards
// are minted, sinks are burned and the casino treasury is never touched.
// Depositing cash into the bank never changes the total, so Grow House money
// never shows 0$ after `.deposit all`.
const eco = require('./economy');
const edb = require('./db');

const db = edb.db;

db.exec(`
CREATE TABLE IF NOT EXISTS grow_players (
  user_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  guild_id TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS grow_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  coins INTEGER NOT NULL DEFAULT 0,
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  total_sold INTEGER NOT NULL DEFAULT 0,
  total_earned INTEGER NOT NULL DEFAULT 0,
  heat REAL NOT NULL DEFAULT 0,
  heat_at INTEGER NOT NULL DEFAULT 0,
  last_daily INTEGER NOT NULL DEFAULT 0,
  daily_streak INTEGER NOT NULL DEFAULT 0,
  pass_xp INTEGER NOT NULL DEFAULT 0,
  pass_premium INTEGER NOT NULL DEFAULT 0,
  season TEXT NOT NULL DEFAULT '',
  free_claimed TEXT NOT NULL DEFAULT '[]',
  premium_claimed TEXT NOT NULL DEFAULT '[]',
  hideout TEXT NOT NULL DEFAULT '{"owned":[],"equipped":{}}',
  crew TEXT NOT NULL DEFAULT '[]',
  fronts TEXT NOT NULL DEFAULT '{}',
  deliveries TEXT NOT NULL DEFAULT '[]',
  coop TEXT NOT NULL DEFAULT '',
  notices TEXT NOT NULL DEFAULT '[]',
  title TEXT NOT NULL DEFAULT '',
  raid_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS grow_plots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL,
  slot INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  planted_at INTEGER NOT NULL,
  ready_at INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  UNIQUE(profile_id, slot)
);
CREATE TABLE IF NOT EXISTS grow_stock (
  profile_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (profile_id, product_id)
);
CREATE TABLE IF NOT EXISTS grow_mastery (
  profile_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (profile_id, product_id)
);
CREATE TABLE IF NOT EXISTS grow_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL,
  customer TEXT NOT NULL,
  product_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  mult REAL NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS grow_coops (
  leader_profile TEXT PRIMARY KEY,
  leader_user TEXT NOT NULL,
  partner_user TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS grow_coop_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  leader_user TEXT NOT NULL,
  target_user TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(leader_user, target_user)
);
`);

const parse = (v, fallback) => {
  try {
    const out = JSON.parse(v);
    return out === null || out === undefined ? fallback : out;
  } catch { return fallback; }
};

function profileDefaults(id, name = '') {
  const now = Date.now();
  return {
    id, name, coins: 0, xp: 0, level: 1, totalSold: 0, totalEarned: 0,
    heat: 0, heatAt: now, lastDaily: 0, dailyStreak: 0,
    passXp: 0, passPremium: 0, season: '', freeClaimed: [], premiumClaimed: [],
    hideout: { owned: [], equipped: {} }, crew: [], fronts: {}, deliveries: [],
    coop: '', notices: [], title: '', raidCount: 0, createdAt: now
  };
}

// The Grow House wallet is the player's whole economy wallet: unbanked cash
// PLUS money in the bank. Players `.deposit all` constantly, and the grow
// profile's `coins` must not drop to 0$ just because the money moved to bank.
// `_baseCoins` remembers the wallet TOTAL (cash + bank) that `p.coins` was
// synced from.
function attachWallet(p, total) {
  Object.defineProperty(p, '_baseCoins', { value: total, writable: true, enumerable: false, configurable: true });
  p.coins = total;
  return p;
}

function rowToProfile(row) {
  const p = {
    id: row.id, name: row.name, coins: 0, xp: row.xp, level: row.level,
    totalSold: row.total_sold, totalEarned: row.total_earned,
    heat: row.heat, heatAt: row.heat_at,
    lastDaily: row.last_daily, dailyStreak: row.daily_streak,
    passXp: row.pass_xp, passPremium: row.pass_premium, season: row.season,
    freeClaimed: parse(row.free_claimed, []), premiumClaimed: parse(row.premium_claimed, []),
    hideout: parse(row.hideout, { owned: [], equipped: {} }),
    crew: parse(row.crew, []), fronts: parse(row.fronts, {}),
    deliveries: parse(row.deliveries, []), coop: row.coop || '',
    notices: parse(row.notices, []), title: row.title, raidCount: row.raid_count || 0,
    createdAt: row.created_at
  };
  return attachWallet(p, walletCash(row.id));
}

function walletCash(id) {
  try {
    const u = eco.get(id);
    return Math.max(0, (Number(u.cash) || 0) + (Number(u.bank) || 0));
  } catch { return 0; }
}

// Spend `amount` from the wallet total: cash first, then bank. Used for grow
// expenses so a player whose money is banked can still plant/upgrade, and the
// banked money is never silently ignored.
function spendWallet(id, amount, type = 'growhouse', note = 'grow house expense') {
  amount = Math.floor(Number(amount) || 0);
  if (amount <= 0) return 0;
  let left = amount;
  const u = eco.get(id);
  const fromCash = Math.min(Math.max(0, u.cash), left);
  if (fromCash > 0 && eco.burn(id, fromCash, type, note)) left -= fromCash;
  if (left > 0) {
    const v = eco.get(id);
    const fromBank = Math.min(Math.max(0, v.bank), left);
    if (fromBank > 0) {
      v.bank -= fromBank;
      v.stats.spent += fromBank;
      eco.save(v);
      edb.addTransaction(id, type, -fromBank, note);
      left -= fromBank;
    }
  }
  return amount - left;
}

function createProfile(id, name = '') {
  const p = profileDefaults(id, name);
  db.prepare(`INSERT OR REPLACE INTO grow_profiles
    (id,name,coins,xp,level,total_sold,total_earned,heat,heat_at,last_daily,daily_streak,pass_xp,pass_premium,
     season,free_claimed,premium_claimed,hideout,crew,fronts,deliveries,coop,notices,title,raid_count,created_at)
    VALUES (@id,@name,@coins,@xp,@level,@totalSold,@totalEarned,@heat,@heatAt,@lastDaily,@dailyStreak,@passXp,@passPremium,
     @season,@freeClaimed,@premiumClaimed,@hideout,@crew,@fronts,@deliveries,@coop,@notices,@title,@raidCount,@createdAt)`).run({
    ...p, coins: 0,
    freeClaimed: JSON.stringify(p.freeClaimed), premiumClaimed: JSON.stringify(p.premiumClaimed),
    hideout: JSON.stringify(p.hideout), crew: JSON.stringify(p.crew), fronts: JSON.stringify(p.fronts),
    deliveries: JSON.stringify(p.deliveries), notices: JSON.stringify(p.notices)
  });
  return attachWallet(p, walletCash(id));
}

// Persist the grow profile and sync its coin balance with the economy wallet.
function saveProfile(p) {
  const id = p.id;
  const nowCash = walletCash(id);
  const base = p._baseCoins === undefined ? nowCash : p._baseCoins;
  const target = Math.max(0, Math.floor(Number(p.coins) || 0));
  const delta = target - base;
  // Wallet may have been changed elsewhere while this object was alive (e.g. a
  // deposit moves cash to bank — the total stays the same); apply the delta on
  // top of the current total and re-anchor.
  if (delta > 0) eco.mint(id, delta, 'growhouse', 'grow house income');
  else if (delta < 0) spendWallet(id, Math.min(-delta, walletCash(id)), 'growhouse', 'grow house expense');
  p._baseCoins = walletCash(id);
  p.coins = p._baseCoins;
  db.prepare(`UPDATE grow_profiles SET
    name=@name, coins=@coins, xp=@xp, level=@level, total_sold=@totalSold, total_earned=@totalEarned,
    heat=@heat, heat_at=@heatAt, last_daily=@lastDaily, daily_streak=@dailyStreak,
    pass_xp=@passXp, pass_premium=@passPremium, season=@season,
    free_claimed=@freeClaimed, premium_claimed=@premiumClaimed, hideout=@hideout, crew=@crew,
    fronts=@fronts, deliveries=@deliveries, coop=@coop, notices=@notices, title=@title, raid_count=@raidCount
    WHERE id=@id`).run({
    id, name: p.name || '', coins: p.coins, xp: Math.floor(p.xp) || 0, level: p.level || 1,
    totalSold: Math.floor(p.totalSold) || 0, totalEarned: Math.floor(p.totalEarned) || 0,
    heat: Math.max(0, Number(p.heat) || 0), heatAt: p.heatAt || Date.now(),
    lastDaily: p.lastDaily || 0, dailyStreak: p.dailyStreak || 0,
    passXp: Math.floor(p.passXp) || 0, passPremium: p.passPremium ? 1 : 0, season: p.season || '',
    freeClaimed: JSON.stringify(p.freeClaimed || []), premiumClaimed: JSON.stringify(p.premiumClaimed || []),
    hideout: JSON.stringify(p.hideout || { owned: [], equipped: {} }),
    crew: JSON.stringify(p.crew || []), fronts: JSON.stringify(p.fronts || {}),
    deliveries: JSON.stringify(p.deliveries || []), coop: p.coop || '',
    notices: JSON.stringify((p.notices || []).slice(-10)), title: p.title || '',
    raidCount: Math.floor(p.raidCount) || 0
  });
}

function getProfile(id) {
  const row = db.prepare('SELECT * FROM grow_profiles WHERE id = ?').get(id);
  return row ? rowToProfile(row) : null;
}

// Get or create the player's grow-house profile. Updates guild/name.
function getPlayer(userId, name = '', guildId = '') {
  let player = db.prepare('SELECT * FROM grow_players WHERE user_id = ?').get(userId);
  const now = Date.now();
  if (!player) {
    if (!getProfile(userId)) createProfile(userId, name);
    db.prepare('INSERT INTO grow_players (user_id,profile_id,name,guild_id,updated_at) VALUES (?,?,?,?,?)')
      .run(userId, userId, name, guildId, now);
    player = { user_id: userId, profile_id: userId, name, guild_id: guildId };
  } else {
    db.prepare('UPDATE grow_players SET name=?, guild_id=?, updated_at=? WHERE user_id=?')
      .run(name || player.name, guildId || player.guild_id, now, userId);
  }
  let profile = getProfile(player.profile_id);
  if (!profile) {
    createProfile(player.profile_id, name);
    profile = getProfile(player.profile_id);
  }
  if (name && profile.name !== name) {
    profile.name = name;
    saveProfile(profile);
  }
  return profile;
}

function setPlayerProfile(userId, profileId) {
  db.prepare('UPDATE grow_players SET profile_id=? WHERE user_id=?').run(profileId, userId);
  if (!getProfile(profileId)) createProfile(profileId, '');
}

function playerOf(userId) {
  return db.prepare('SELECT * FROM grow_players WHERE user_id = ?').get(userId);
}

// ---------- stock ----------
function getStock(profileId) {
  const rows = db.prepare('SELECT product_id, qty FROM grow_stock WHERE profile_id = ? AND qty > 0').all(profileId);
  return Object.fromEntries(rows.map(r => [r.product_id, r.qty]));
}
function addStock(profileId, productId, qty) {
  if (qty <= 0) return;
  db.prepare(`INSERT INTO grow_stock (profile_id, product_id, qty) VALUES (?,?,?)
    ON CONFLICT(profile_id, product_id) DO UPDATE SET qty = qty + excluded.qty`).run(profileId, productId, qty);
}
function takeStock(profileId, productId, qty) {
  const row = db.prepare('SELECT qty FROM grow_stock WHERE profile_id = ? AND product_id = ?').get(profileId, productId);
  if (!row || row.qty < qty) return false;
  db.prepare('UPDATE grow_stock SET qty = qty - ? WHERE profile_id = ? AND product_id = ?').run(qty, profileId, productId);
  return true;
}

// ---------- mastery ----------
function getMastery(profileId, productId) {
  const row = db.prepare('SELECT xp FROM grow_mastery WHERE profile_id = ? AND product_id = ?').get(profileId, productId);
  return masteryInfo(row ? row.xp : 0);
}
// Mastery: each level needs 100 * level xp (use-based). +2% yield/price per level.
function masteryInfo(xp) {
  let level = 0, remaining = xp, need = 100;
  while (level < 10 && remaining >= need) { remaining -= need; level++; need = 100 * (level + 1); }
  return { xp, level, progress: level >= 10 ? 0 : remaining, need: level >= 10 ? 0 : need };
}
function addMastery(profileId, productId, xp) {
  const row = db.prepare('SELECT xp FROM grow_mastery WHERE profile_id = ? AND product_id = ?').get(profileId, productId);
  const before = masteryInfo(row ? row.xp : 0);
  const next = (row ? row.xp : 0) + xp;
  db.prepare(`INSERT INTO grow_mastery (profile_id, product_id, xp) VALUES (?,?,?)
    ON CONFLICT(profile_id, product_id) DO UPDATE SET xp = excluded.xp`).run(profileId, productId, next);
  const after = masteryInfo(next);
  return { xp: next, before, after, leveled: after.level > before.level };
}

module.exports = {
  db, profileDefaults, createProfile, getProfile, saveProfile, getPlayer, setPlayerProfile, playerOf, walletCash, spendWallet,
  getStock, addStock, takeStock, getMastery, masteryInfo, addMastery
};
