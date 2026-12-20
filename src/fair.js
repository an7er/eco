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
function winChance(userId, minPct, maxPct, maxAllowedPct) {
  const s = getStreak(userId);
  const base = crypto.randomInt(minPct, maxPct + 1);
  let adj = 0;
  if (s.wins >= 2) adj -= Math.min(12, (s.wins - 1) * 4);
  if (s.losses >= 2) adj += Math.min(6, (s.losses - 1) * 2);
  const cap = Math.min(maxPct, Number.isFinite(maxAllowedPct) ? maxAllowedPct : maxPct);
  return Math.max(5, Math.min(cap, base + adj));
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

module.exports = { winChance, hit, rollPercent, record, getStreak };
