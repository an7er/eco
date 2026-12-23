const config = require('./config');
const db = require('./db');
const { money } = require('./utils');
const income = require('./income');

function get(id) { return db.getUser(id); }
function save(u) { db.saveUser(u); }

// ---------- Treasury / central bank settings ----------
function getBankMode() {
  const mode = db.getSetting('bank_mode');
  return ['hybrid', 'strict', 'overdraft'].includes(mode) ? mode : 'hybrid';
}

function setBankMode(mode) {
  if (!['hybrid', 'strict', 'overdraft'].includes(mode)) return false;
  db.setSetting('bank_mode', mode);
  return true;
}

function getOverdraftLimit() {
  const v = parseInt(db.getSetting('cfg_bankOverdraftLimit'));
  return Number.isFinite(v) ? v : config.bankOverdraftLimit;
}

function getTargetReserve() {
  const v = parseInt(db.getSetting('cfg_bankTargetReserve'));
  return Number.isFinite(v) ? v : config.bankTargetReserve;
}

// ---------- Raw wallet operations (no treasury movement) ----------
function credit(id, amount, type = 'earn', note = '') {
  const u = get(id);
  u.cash += amount;
  if (amount > 0) u.stats.earned += amount;
  else u.stats.spent += Math.abs(amount);
  save(u);
  db.addTransaction(id, type, amount, note);
  return u.cash;
}

function debit(id, amount, type = 'spend', note = '') {
  const u = get(id);
  if (u.cash < amount) return false;
  u.cash -= amount;
  u.stats.spent += amount;
  save(u);
  db.addTransaction(id, type, -amount, note);
  return true;
}

// ---------- Can the bank pay? ----------
function canPay(amount, essential = false) {
  if (amount <= 0) return true;
  const mode = getBankMode();
  const reserve = db.getTreasury();
  if (reserve >= amount) return true;
  const limit = getOverdraftLimit();
  if (mode === 'overdraft') return reserve - amount >= -limit;
  if (mode === 'hybrid' && essential) return reserve - amount >= -limit;
  return false;
}

// Pay a user FROM the treasury. Returns { ok, paid, reason }.
function pay(id, amount, type = 'earn', note = '', opts = {}) {
  amount = Math.floor(Number(amount) || 0);
  if (amount <= 0) return { ok: true, paid: 0 };
  const essential = !!opts.essential;
  if (!canPay(amount, essential)) return { ok: false, paid: 0, reason: 'reserve' };
  db.addToTreasury(-amount, `payout:${type}${note ? ':' + note : ''}`);
  credit(id, amount, type, note);
  return { ok: true, paid: amount };
}

function payEssential(id, amount, type = 'earn', note = '') {
  return pay(id, amount, type, note, { essential: true });
}

// Mint money straight to a player without touching the treasury (used for
// normal rewards like daily/work/mining/selling/drops so they never drain the prize pool).
function mint(id, amount, type = 'earn', note = '') {
  amount = Math.floor(Number(amount) || 0);
  if (amount <= 0) return { ok: true, paid: 0 };
  credit(id, amount, type, note);
  return { ok: true, paid: amount };
}

// Pay as much as the bank can safely afford (never overdrafts for non-essential).
function payCapped(id, amount, type = 'earn', note = '', opts = {}) {
  amount = Math.floor(Number(amount) || 0);
  if (amount <= 0) return { ok: true, paid: 0 };
  if (canPay(amount, !!opts.essential)) return pay(id, amount, type, note, opts);
  const mode = getBankMode();
  const reserve = db.getTreasury();
  const limit = getOverdraftLimit();
  let available;
  if (mode === 'overdraft' || (mode === 'hybrid' && opts.essential)) {
    available = Math.max(0, reserve + limit);
  } else {
    available = Math.max(0, reserve);
  }
  const paid = Math.min(amount, available);
  if (paid <= 0) return { ok: false, paid: 0, reason: 'reserve' };
  return pay(id, paid, type, note, opts);
}

// Take money FROM a user and move it TO the treasury.
function collect(id, amount, type = 'spend', note = '') {
  amount = Math.floor(Number(amount) || 0);
  if (amount <= 0) return true;
  const u = get(id);
  if (u.cash < amount) return false;
  u.cash -= amount;
  u.stats.spent += amount;
  save(u);
  db.addToTreasury(amount, `collect:${type}${note ? ':' + note : ''}`);
  db.addTransaction(id, type, -amount, note);
  return true;
}

// Remove money from a player without paying it into the treasury. Used for
// shop purchases, upgrades, taxes and fines — only losing bets/gambles should
// add to the treasury / prize pool.
function burn(id, amount, type = 'spend', note = '') {
  amount = Math.floor(Number(amount) || 0);
  if (amount <= 0) return true;
  const u = get(id);
  if (u.cash < amount) return false;
  u.cash -= amount;
  u.stats.spent += amount;
  save(u);
  db.addTransaction(id, type, -amount, note);
  return true;
}

// Backwards-compatible wrappers.
function addCash(id, amount, type = 'earn', note = '') {
  const res = pay(id, amount, type, note);
  return res.ok ? get(id).cash : false;
}

function takeCash(id, amount, type = 'spend', note = '') {
  return burn(id, amount, type, note);
}

// Player-to-player transfer — neutral for the money supply.
function transfer(from, to, amount) {
  if (!amount || amount <= 0) return false;
  const a = get(from);
  if (a.cash < amount) return false;
  a.cash -= amount;
  save(a);
  const b = get(to);
  b.cash += amount;
  b.stats.earned += amount;
  save(b);
  db.addTransaction(from, 'donate', -amount, `to ${to}`);
  db.addTransaction(to, 'donate', amount, `from ${from}`);
  return true;
}

function deposit(id, amount) {
  const u = get(id);
  if (u.cash < amount) return false;
  u.cash -= amount;
  u.bank += amount;
  save(u);
  db.addTransaction(id, 'deposit', -amount, 'cash -> bank');
  return true;
}

function withdraw(id, amount) {
  const u = get(id);
  if (u.bank < amount) return false;
  u.bank -= amount;
  u.cash += amount;
  save(u);
  db.addTransaction(id, 'withdraw', amount, 'bank -> cash');
  return true;
}

function onCooldown(u, key, duration) {
  const last = u.cooldowns[key] || 0;
  const left = duration - (Date.now() - last);
  return left > 0 ? left : 0;
}

function setCooldown(u, key) {
  u.cooldowns[key] = Date.now();
}

// Total asset value of owned properties and passive slots at their sell-back
// rate (55% of everything invested), matching `.sellproperty`/`.sellpassive`.
function assetWorth(u) {
  let total = 0;
  for (const key of income.SLOT_KEYS) {
    if (!u[key]) continue;
    const e = income.normalize(u[key]);
    if (e) total += Math.max(0, Math.floor(e.invested * income.PROPERTY_REFUND));
  }
  for (const p of income.propertiesOf(u)) {
    total += Math.max(0, Math.floor((p.invested || 0) * income.PROPERTY_REFUND));
  }
  return total;
}
function netWorth(u) { return u.cash + u.bank + assetWorth(u); }

function leaderboard(limit = 10, weekly = false) {
  if (weekly) {
    const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return db.db.prepare(
      'SELECT user AS id, SUM(amount) AS worth FROM transactions WHERE time >= ? AND amount > 0 GROUP BY user ORDER BY worth DESC LIMIT ?'
    ).all(since, limit);
  }
  const users = db.allUsers().map(id => {
    const u = get(id);
    return { id, worth: netWorth(u), cash: u.cash, bank: u.bank };
  });
  return users.sort((a, b) => b.worth - a.worth).slice(0, limit);
}

function taxAll(percent) {
  let total = 0;
  for (const id of db.allUsers()) {
    const u = get(id);
    const tax = Math.floor(u.cash * percent / 100);
    if (tax > 0) {
      u.cash -= tax;
      save(u);
      db.addTransaction(id, 'tax', -tax, `${percent}% tax`);
      total += tax;
    }
  }
  return total;
}

function getTreasury() { return db.getTreasury(); }
function addToTreasury(amount, note) { db.addToTreasury(amount, note); }
function takeFromTreasury(amount, note) { return db.takeFromTreasury(amount, note); }

function moneySupply() {
  const row = db.db.prepare('SELECT COALESCE(SUM(cash),0) AS cash, COALESCE(SUM(bank),0) AS bank, COUNT(*) AS players FROM users').get();
  return {
    treasury: getTreasury(),
    cash: row.cash,
    bank: row.bank,
    players: row.players,
    total: getTreasury() + row.cash + row.bank
  };
}

// Dynamic sell price: 100% at/above target reserve, down to 50% when the bank is empty.
function sellMultiplier() {
  const target = getTargetReserve();
  if (!target || target <= 0) return 1;
  const reserve = getTreasury();
  return Math.max(0.5, Math.min(1, 0.5 + 0.5 * (reserve / target)));
}

// How much of the treasury one bet's worst-case payout may risk (1–50%, default 10%).
function getBankrollRiskPct() {
  const v = Math.round(Number(config.bankrollRiskPercent));
  return Number.isFinite(v) ? Math.max(1, Math.min(50, v)) : 10;
}

// Betting guard: the bank must be able to cover the maximum possible win AND
// that single payout may cost at most `bankrollRiskPercent` % of the treasury
// (so one lucky whale bet can never wipe the casino bankroll).
function canCoverBet(bet, maxMult) {
  if (getBankMode() === 'overdraft') return true;
  const risk = Math.floor(getTreasury() * getBankrollRiskPct() / 100);
  return bet * (maxMult - 1) <= risk + 1e-9;
}

// Largest bet the treasury can take right now for a game with maxMult payout.
function maxBet(maxMult) {
  if (getBankMode() === 'overdraft') return Infinity;
  const t = getTreasury();
  if (t <= 0) return 0;
  const risk = Math.floor(t * getBankrollRiskPct() / 100);
  return Math.floor(risk / Math.max(0.01, maxMult - 1) + 1e-9);
}

// Admin "set balance": route the difference through the treasury so the money supply stays honest.
function adminSetCash(id, amount) {
  const target = Math.max(0, Math.floor(Number(amount) || 0));
  const u = get(id);
  const diff = target - u.cash;
  if (diff === 0) return { ok: true };
  if (diff > 0) return pay(id, diff, 'admin', 'admin set');
  return burn(id, -diff, 'admin', 'admin set') ? { ok: true } : { ok: false };
}

function inJail(u) { return u.jailUntil > Date.now(); }

function jail(u, ms) {
  u.jailUntil = Date.now() + ms;
  save(u);
}

function hasInsurance(u) { return u.insuranceUntil > Date.now(); }

module.exports = {
  get, save, credit, debit, addCash, takeCash, burn, pay, payEssential, payCapped, mint, collect,
  canPay, canCoverBet, maxBet, transfer, deposit, withdraw,
  onCooldown, setCooldown, netWorth, leaderboard, taxAll,
  getTreasury, addToTreasury, takeFromTreasury, moneySupply, sellMultiplier,
  getBankMode, setBankMode, getOverdraftLimit, getTargetReserve, getBankrollRiskPct, adminSetCash,
  inJail, jail, hasInsurance, money
};
