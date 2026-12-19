const config = require('./config');
const db = require('./db');

// Event overrides are stored per kind:
//   event_<kind>       '1' forced on, '0' forced off, absent = follow weekly schedule
//   event_<kind>_ends  timestamp in ms (optional auto-off)
//   event_multiplier   reward multiplier while an event is active (default 2)

const KINDS = ['mining', 'fishing'];

function readEnds(kind) {
  const v = parseInt(db.getSetting(`event_${kind}_ends`));
  return Number.isFinite(v) ? v : null;
}

function readMode(kind) {
  const v = db.getSetting(`event_${kind}`);
  if (v === '1') return 'forced-on';
  if (v === '0') return 'forced-off';
  return 'schedule';
}

function currentMultiplier() {
  const v = Number(config.eventMultiplier);
  return Number.isFinite(v) && v >= 1 ? v : config.eventMultiplierDefault;
}

function syncRuntime() {
  const mult = currentMultiplier();
  for (const kind of KINDS) {
    const mode = readMode(kind);
    const endsAt = readEnds(kind);
    if (mode === 'forced-on') config.setRuntimeEvent(kind, true, endsAt, mult);
    else if (mode === 'forced-off') config.setRuntimeEvent(kind, false, null, mult);
    else config.setRuntimeEvent(kind, null, null, mult);
  }
  config.eventMultiplier = mult;
}

function load() {
  const stored = parseInt(db.getSetting('event_multiplier'));
  if (Number.isFinite(stored) && stored >= 1) config.eventMultiplier = stored;
  syncRuntime();
  tick();
}

// Expire forced-on events whose timer ran out.
function tick() {
  const now = Date.now();
  let changed = false;
  for (const kind of KINDS) {
    if (readMode(kind) !== 'forced-on') continue;
    const endsAt = readEnds(kind);
    if (endsAt && now >= endsAt) {
      db.deleteSetting(`event_${kind}`);
      db.deleteSetting(`event_${kind}_ends`);
      changed = true;
    }
  }
  if (changed) syncRuntime();
  return changed;
}

// mode: 'on' | 'off' | 'auto'
function set(kind, mode, minutes = 0, multiplier = null) {
  const kinds = kind === 'all' ? KINDS : [kind];
  if (kinds.some(k => !KINDS.includes(k))) return { ok: false, error: 'Unknown event kind.' };
  if (!['on', 'off', 'auto'].includes(mode)) return { ok: false, error: 'Mode must be on, off or auto.' };

  if (multiplier !== null && multiplier !== undefined) {
    const n = Math.max(1, Math.floor(Number(multiplier) || 0));
    if (n >= 1) {
      db.setSetting('event_multiplier', String(n));
      config.eventMultiplier = n;
    }
  }

  for (const k of kinds) {
    if (mode === 'auto') {
      db.deleteSetting(`event_${k}`);
      db.deleteSetting(`event_${k}_ends`);
    } else if (mode === 'off') {
      db.setSetting(`event_${k}`, '0');
      db.deleteSetting(`event_${k}_ends`);
    } else {
      db.setSetting(`event_${k}`, '1');
      const mins = Math.max(0, Math.floor(Number(minutes) || 0));
      if (mins > 0) db.setSetting(`event_${k}_ends`, String(Date.now() + mins * 60000));
      else db.deleteSetting(`event_${k}_ends`);
    }
  }
  syncRuntime();
  return { ok: true, state: state() };
}

function state() {
  tick();
  const now = Date.now();
  const scheduled = day => (kind) => config[kind === 'mining' ? 'miningEventDays' : 'fishingEventDays'].includes(day);
  const day = new Date().getDay();
  const info = kind => {
    const mode = readMode(kind);
    const endsAt = readEnds(kind);
    return {
      active: kind === 'mining' ? config.isMiningEvent() : config.isFishingEvent(),
      mode,
      endsAt: endsAt && endsAt > now ? endsAt : null,
      scheduledToday: scheduled(day)(kind)
    };
  };
  return {
    mining: info('mining'),
    fishing: info('fishing'),
    multiplier: currentMultiplier()
  };
}

module.exports = { KINDS, load, tick, set, state };
