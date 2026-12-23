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
  weekendTaxMode: { values: ['percent', 'fixed'] },
  weekendTaxPercent: { min: 1, max: 50 },
  weekendTaxFixed: { min: 1, max: 1000000000 },
  bankOverdraftLimit: { min: 0, max: 1000000000 },
  bankTargetReserve: { min: 0, max: 1000000000 },
  bankrollRiskPercent: { min: 1, max: 50 },
  eventMultiplierDefault: { min: 1, max: 20 }
};

function isEnum(spec) {
  return Array.isArray(spec && spec.values);
}

function load() {
  for (const key of Object.keys(KEYS)) {
    const spec = KEYS[key];
    const raw = db.getSetting('cfg_' + key);
    if (raw === null) continue;
    if (isEnum(spec)) {
      if (spec.values.includes(raw)) config[key] = raw;
      continue;
    }
    const n = Number(raw);
    if (Number.isFinite(n)) config[key] = n;
  }
}

function set(key, value) {
  const spec = KEYS[key];
  if (!spec) return { ok: false, error: `Unknown setting: ${key}` };
  if (isEnum(spec)) {
    const v = String(value ?? '').trim().toLowerCase();
    if (!spec.values.includes(v)) {
      return { ok: false, error: `${key} must be one of: ${spec.values.join(', ')}` };
    }
    config[key] = v;
    db.setSetting('cfg_' + key, v);
    return { ok: true, key, value: v };
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < spec.min || n > spec.max) {
    return { ok: false, error: `${key} must be between ${spec.min} and ${spec.max}` };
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
