const config = require('./config');
const db = require('./db');

// Runtime-editable economy settings (persisted in the settings table).
const KEYS = {
  dailyMin: { min: 0, max: 1000000 },
  dailyMax: { min: 0, max: 1000000 },
  workMin: { min: 0, max: 1000000 },
  workMax: { min: 0, max: 1000000 },
  gambleMinBet: { min: 1, max: 100000000 },
  gambleMaxBet: { min: 1, max: 100000000 },
  weeklyPrize: { min: 0, max: 100000000 },
  weekendTaxMinBank: { min: 0, max: 1000000000 },
  bankOverdraftLimit: { min: 0, max: 1000000000 },
  bankTargetReserve: { min: 0, max: 1000000000 },
  eventMultiplierDefault: { min: 1, max: 20 }
};

function load() {
  for (const key of Object.keys(KEYS)) {
    const raw = db.getSetting('cfg_' + key);
    if (raw === null) continue;
    const n = Number(raw);
    if (Number.isFinite(n)) config[key] = n;
  }
}

function set(key, value) {
  if (!KEYS[key]) return { ok: false, error: `Unknown setting: ${key}` };
  const n = Number(value);
  if (!Number.isFinite(n) || n < KEYS[key].min || n > KEYS[key].max) {
    return { ok: false, error: `${key} must be between ${KEYS[key].min} and ${KEYS[key].max}` };
  }
  config[key] = Math.floor(n);
  db.setSetting('cfg_' + key, String(Math.floor(n)));
  return { ok: true, key, value: config[key] };
}

function describe() {
  const out = {};
  for (const key of Object.keys(KEYS)) out[key] = config[key];
  return out;
}

module.exports = { KEYS, load, set, describe };
