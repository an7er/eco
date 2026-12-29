const config = require('./config');
const db = require('./db');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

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

// Runtime-editable rob settings (persisted in the settings table). Values are
// stored in the same units config.js uses: milliseconds for durations, 0-1 for
// chances, whole percents for percentages. The panel converts to/from
// minutes/days so admins see friendly numbers.
const ROB_KEYS = {
  robCooldown: { min: 1 * MINUTE, max: 7 * DAY },
  bankRobCooldown: { min: 1 * MINUTE, max: 7 * DAY },
  robFailChance: { min: 0, max: 1, float: true },
  robMinPct: { min: 1, max: 99 },
  robMaxPct: { min: 1, max: 99 },
  bankRobMinPct: { min: 1, max: 99 },
  bankRobMaxPct: { min: 1, max: 99 },
  bankRobChanceMin: { min: 0, max: 100 },
  bankRobChanceMax: { min: 0, max: 100 },
  bankProtectMs: { min: 0, max: 365 * DAY },
  jailMs: { min: 0, max: 7 * DAY },
  safeFloorPct: { min: 0, max: 50 },
  crewRobCooldown: { min: 0, max: 7 * DAY },
  crewRobMultiplier: { min: 0.1, max: 5, float: true },
  crewRobOnlineReq: { min: 1, max: 10 },
  robPINCooldown: { min: 0, max: 1 * DAY },
  robPINMaxAttempts: { min: 1, max: 10 },
  protectionEffectivePct: { min: 0, max: 100 },
  cashProtectionItems: { list: true }
};

const ALL_KEYS = { ...KEYS, ...ROB_KEYS };

function isEnum(spec) {
  return Array.isArray(spec && spec.values);
}

function isFloat(spec) {
  return !!(spec && spec.float);
}

function isList(spec) {
  return !!(spec && spec.list);
}

function normalizeList(value) {
  let arr = value;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch (_) { arr = arr.split(','); }
  }
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const item of arr) {
    const v = String(item == null ? '' : item).trim().toLowerCase();
    if (v && !out.includes(v)) out.push(v);
  }
  if (out.length > 50 || out.some(v => v.length > 40)) return null;
  return out;
}

function load() {
  for (const key of Object.keys(ALL_KEYS)) {
    const spec = ALL_KEYS[key];
    const raw = db.getSetting('cfg_' + key);
    if (raw === null) continue;
    if (isEnum(spec)) {
      if (spec.values.includes(raw)) config[key] = raw;
      continue;
    }
    if (isList(spec)) {
      const list = normalizeList(raw);
      if (list) config[key] = list;
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    if (isFloat(spec)) {
      if (n >= spec.min && n <= spec.max) config[key] = n;
    } else if (n >= spec.min && n <= spec.max) {
      config[key] = Math.floor(n);
    }
  }
}

function set(key, value) {
  const spec = ALL_KEYS[key];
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
  if (isList(spec)) {
    const list = normalizeList(value);
    if (!list) return { ok: false, error: `${key} must be a list of item names.` };
    config[key] = list;
    db.setSetting('cfg_' + key, JSON.stringify(list));
    return { ok: true, key, value: list };
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < spec.min || n > spec.max) {
    return { ok: false, error: `${key} must be between ${spec.min} and ${spec.max}` };
  }
  const stored = isFloat(spec) ? n : Math.floor(n);
  config[key] = stored;
  db.setSetting('cfg_' + key, String(stored));
  return { ok: true, key, value: stored };
}

// Economy tab settings only (rob settings have their own endpoint/tab).
function describe() {
  const out = {};
  for (const key of Object.keys(KEYS)) out[key] = config[key];
  return out;
}

module.exports = { KEYS, ROB_KEYS, ALL_KEYS, load, set, describe };
