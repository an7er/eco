const crypto = require('crypto');
const db = require('./db');

// Fair, unpredictable casino rolls.
// - Every round uses crypto randomness (not Math.random) and an independent roll.
// - Per-player streaks are tracked so "win a couple of small bets then go all-in"
//   cannot ride a hot streak: consecutive wins lower the next win chance,
//   consecutive losses raise it slightly (still capped below break-even).
//   Streaks are stored in the settings table so they survive restarts.

const STREAK_KEY = id => 'fair_streak_' + id;

function getStreak(userId) {
  const raw = db.getSetting(STREAK_KEY(userId));
  if (raw) {
    try {
      const o = JSON.parse(raw);
      if (o && Number.isFinite(o.wins) && Number.isFinite(o.losses)) return { wins: o.wins, losses: o.losses };
    } catch { /* ignore */ }
  }
  return { wins: 0, losses: 0 };
}

// Random float in [0, 100) from the OS CSPRNG.
function rollPercent() {
  return crypto.randomInt(0, 1000000) / 10000;
}

// Returns the win chance (%) for this round. base range is [minPct, maxPct],
// then streak-adjusted and clamped to maxAllowedPct so EV stays below 1.
// `bonusPct` (from a timed `.pray` boost) is added on top, but the final chance
// is still clamped to min(maxPct, maxAllowedPct): pray raises low rolls up to
// the EV-safe cap, it never pushes the chance (and EV) past break-even.
function winChance(userId, minPct, maxPct, maxAllowedPct, bonusPct = 0) {
  const s = getStreak(userId);
  const base = crypto.randomInt(minPct, maxPct + 1);
  let adj = 0;
  if (s.wins >= 2) adj -= Math.min(12, (s.wins - 1) * 4);
  if (s.losses >= 2) adj += Math.min(6, (s.losses - 1) * 2);
  const bonus = Math.max(0, Number(bonusPct) || 0);
  const cap = Math.min(100, Math.min(maxPct, Number.isFinite(maxAllowedPct) ? maxAllowedPct : maxPct));
  return Math.max(5, Math.min(cap, base + adj + bonus));
}

// True if this round wins at the given chance (%).
function hit(chancePct) {
  return rollPercent() < chancePct;
}

function record(userId, won) {
  const s = getStreak(userId);
  if (won) { s.wins += 1; s.losses = 0; }
  else { s.losses += 1; s.wins = 0; }
  db.setSetting(STREAK_KEY(userId), JSON.stringify(s));
}

// ---------- `.pray` timed win-chance boost ----------
// Praying for a game grants +15% win chance in that game for 15 minutes.
// Boosts are stored per player in the settings table so they survive restarts
// and expire on their own (any read after `until` prunes them -> back to normal).
const PRAY_KEY = id => 'pray_boost_' + id;
const PRAY_DURATION_MS = 15 * 60 * 1000;
const PRAY_BONUS_PCT = 15;
const PRAY_GAMES = { gamble: '🎲 Gamble', dice: '🎲 Dice', slots: '🎰 Slots', coinflip: '🪙 Coinflip' };

function getPray(userId, now = Date.now()) {
  let o = {};
  try {
    const raw = db.getSetting(PRAY_KEY(userId));
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') o = parsed;
  } catch { o = {}; }
  let changed = false;
  for (const g of Object.keys(o)) {
    if (!(Number(o[g]) > now)) { delete o[g]; changed = true; }
  }
  if (changed) db.setSetting(PRAY_KEY(userId), JSON.stringify(o));
  return o;
}

function setPray(userId, game, untilMs) {
  const o = getPray(userId);
  o[game] = untilMs;
  db.setSetting(PRAY_KEY(userId), JSON.stringify(o));
  return o;
}

// Returns { bonus, until, left } for this game at `now`. Expired -> bonus 0.
function prayBoost(userId, game, now = Date.now()) {
  const until = Number((getPray(userId, now) || {})[game]) || 0;
  if (until > now) return { bonus: PRAY_BONUS_PCT, until, left: until - now };
  return { bonus: 0, until: 0, left: 0 };
}

module.exports = {
  winChance, hit, rollPercent, record, getStreak,
  getPray, setPray, prayBoost,
  PRAY_DURATION_MS, PRAY_BONUS_PCT, PRAY_GAMES
};
