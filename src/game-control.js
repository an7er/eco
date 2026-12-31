// Admin-controlled per-user casino outcomes for dice, gamble, roulette, slots.
// Stored in users.game_control as JSON:
//   { dice: { mode: 'percent', winPct: 100 }, ... }
// winPct 100 => always win, 0 => always lose; 'normal' uses the bot's fair RNG.
const db = require('./db');

const GAMES = ['dice', 'gamble', 'roulette', 'slots'];

function getGameControl(userId) {
  const out = {};
  for (const g of GAMES) out[g] = { mode: 'normal', winPct: null };
  try {
    const row = db.db.prepare('SELECT game_control FROM users WHERE id = ?').get(String(userId));
    if (row && row.game_control) {
      const parsed = JSON.parse(row.game_control);
      for (const g of GAMES) {
        const c = parsed && parsed[g];
        if (!c) continue;
        const pct = Number(c.winPct);
        if (c.mode === 'percent' && Number.isFinite(pct)) {
          out[g] = { mode: 'percent', winPct: Math.max(0, Math.min(100, pct)) };
        }
      }
    }
  } catch (_) { /* fall back to normal odds */ }
  return out;
}

function setGameControl(userId, payload = {}) {
  const raw = getGameControl(userId);
  // Per-game map form: { values: { dice: 100, roulette: 0, slots: 'reset' } }
  if (payload.values && typeof payload.values === 'object') {
    let touched = [];
    for (const [g, v] of Object.entries(payload.values)) {
      if (!GAMES.includes(g)) continue;
      if (v === null || v === '' || v === 'reset') raw[g] = { mode: 'normal', winPct: null };
      else {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('Win percentage must be between 0 and 100.');
        raw[g] = { mode: 'percent', winPct: Math.max(0, Math.min(100, n)) };
      }
      touched.push(g);
    }
    db.db.prepare('UPDATE users SET game_control = ? WHERE id = ?').run(JSON.stringify(raw), String(userId));
    db.logAdmin('panel', 'game_control_set', `user=${userId} values=${JSON.stringify(payload.values)}`);
    return raw;
  }
  const games = Array.isArray(payload.games) && payload.games.length ? payload.games.filter(g => GAMES.includes(g)) : GAMES;
  const mode = String(payload.mode || 'percent').toLowerCase();
  if (mode === 'reset' || mode === 'normal') {
    for (const g of games) raw[g] = { mode: 'normal', winPct: null };
  } else {
    let pct = Number(payload.winPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new Error('Win percentage must be between 0 and 100.');
    pct = Math.max(0, Math.min(100, pct));
    for (const g of games) raw[g] = { mode: 'percent', winPct: pct };
  }
  db.db.prepare('UPDATE users SET game_control = ? WHERE id = ?').run(JSON.stringify(raw), String(userId));
  db.logAdmin('panel', 'game_control_set', `user=${userId} games=${games.join(',')} mode=${mode} winPct=${payload.winPct ?? 'reset'}`);
  return raw;
}

// Returns true/false when an admin override is active, otherwise null so the
// normal fair RNG decides.
function outcome(userId, game, defaultWin = null) {
  const c = getGameControl(userId)[game];
  if (!c || c.mode !== 'percent' || c.winPct === null || c.winPct === undefined) return defaultWin;
  return Math.random() * 100 < c.winPct;
}

// Pick a roulette spin honouring an active admin override (or random if normal).
function rouletteSpin(userId, choice, isNumber, randIntFn) {
  const isWin = outcome(userId, 'roulette', null);
  if (isWin === null) return randIntFn(0, 36);
  // Must match games.js roulette colour rule (red = 1-10 or 19-28).
  const isRed = n => (n >= 1 && n <= 10) || (n >= 19 && n <= 28);
  const match = spin => {
    if (isNumber) return spin === Number(choice);
    if (spin === 0) return false;
    return choice === 'red' ? isRed(spin) : !isRed(spin);
  };
  const pool = [];
  for (let n = 0; n <= 36; n++) {
    if (match(n) === isWin) pool.push(n);
  }
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : randIntFn(0, 36);
}

module.exports = { GAMES, getGameControl, setGameControl, outcome, rouletteSpin };
