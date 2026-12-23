require('dotenv').config();

const minute = 60 * 1000;

// Only these Discord user IDs are allowed to perform admin actions (and open the panel).
// OWNER_IDS is a comma-separated list; placeholders/invalid values are ignored.
const DEFAULT_OWNER_ID = '1210232918841102337';
const envOwnerIds = (process.env.OWNER_IDS || '')
  .split(',')
  .map(s => s.trim())
  .filter(s => /^\d{5,25}$/.test(s));
const ownerIds = envOwnerIds.length ? envOwnerIds : [DEFAULT_OWNER_ID];

module.exports = {
  token: process.env.DISCORD_TOKEN,
  prefix: process.env.PREFIX || '.',
  generalChannelId: process.env.GENERAL_CHANNEL_ID,
  chatCleanupChannelId: process.env.CHAT_CLEANUP_CHANNEL_ID || '1476370453722300609',
  adminRoleId: process.env.ADMIN_ROLE_ID,
  ownerIds,
  ownerId: ownerIds[0],
  openaiKey: process.env.OPENAI_API_KEY || null,
  panelPassword: process.env.PANEL_PASSWORD || null,
  dbFile: process.env.DB_FILE || './data/economy.db',

  // Economy values (all agreed in the plan)
  startCash: 0,
  dailyMin: 700, dailyMax: 2000, dailyCooldown: 24 * minute * 60,
  workMin: 500, workMax: 1200, workCooldown: 60 * minute,
  begCooldown: 60 * minute,
  fishCooldown: 60 * minute,
  crimeCooldown: 60 * minute,
  robCooldown: 60 * minute,
  bankRobCooldown: 2 * 60 * minute,
  begMin: 50, begMax: 250,
  crimeMin: 400, crimeMax: 1200,
  crimeFailMin: 100, crimeFailMax: 300,
  robMinPct: 20, robMaxPct: 77,
  bankRobMinPct: 10, bankRobMaxPct: 50,
  bankRobChanceMin: 50, bankRobChanceMax: 50,
  bankProtectMs: 3 * 24 * minute * 60,
  robFailChance: 0.45,
  jailMs: 5 * minute,

  // Drops
  dropMinDelay: 1 * minute,
  dropMaxDelay: 2 * minute,
  dropClaimMs: 60 * 1000,
  pirateMin: 200, pirateMax: 900,
  flagMin: 300, flagMax: 1500,
  streakRequired: 5,
  streakBonusPct: 1.3,

  // Voice
  voice30: 300, voice60: 1000,

  // Gambling
  gambleMinBet: 100, gambleMaxBet: 100000,
  lotteryTicketPrice: 250,
  duelMinBet: 100, duelMaxBet: 5000,

  // Mining
  gameSpamCooldown: 2000,
  mineCooldown: 5000, // .mine anti-spam: one mine per 5s per player (+ notice on block)
  axeRentMines: 10,
  axePowerMax: 16,
  axeDurability: { copper: 40, iron: 80, gold: 100, diamond: 140, netherite: 220 },
  rodDurability: { wood: 40, iron: 80, gold: 100, diamond: 140, netherite: 220 },
  repairCost: { copper: 3, iron: 4, gold: 5, diamond: 5, netherite: 6 },
  craftCost: { diamond: 40, netherite: 80 },
  durabilityBoostAmount: 20,
  durabilityBoostCost: { copper: 2000, iron: 3500, gold: 3500, diamond: 25000, netherite: 40000 },
  weeklyPrize: 95000,
  weekendTaxMinBank: 10000,
  weekendTaxMode: 'percent',
  weekendTaxPercent: 5,
  weekendTaxFixed: 5000,
  miningEventDays: [4, 6],
  fishingEventDays: [4, 6],
  eventMultiplierDefault: 2,
  forceMiningEvent: process.env.FORCE_MINING_EVENT === undefined ? null : process.env.FORCE_MINING_EVENT === '1',

  // Casino-bankroll treasury (prize pool funded by losing bets; pays gambling wins + event prizes)
  treasurySeed: 1000000,
  bankOverdraftLimit: 100000,
  bankTargetReserve: 1000000,
  // A single bet's worst-case payout may cost at most this % of the treasury,
  // so no whale can zero the casino bankroll with one or two lucky bets.
  bankrollRiskPercent: 10,

  // Virtual weed farm game
  weed: {
    basePlots: 4,
    maxPlots: 12,
    plotUpgradeCost: 20000,
    lightMax: 5,
    lightCost: 15000,
    soilMax: 5,
    soilCost: 25000,
    strains: {
      bud: { name: 'Green Bud', seedPrice: 1000, growMs: 5 * minute, minYield: 2, maxYield: 4 },
      haze: { name: 'Purple Haze', seedPrice: 4000, growMs: 15 * minute, minYield: 2, maxYield: 4 },
      skunk: { name: 'Skunk', seedPrice: 12000, growMs: 30 * minute, minYield: 2, maxYield: 3 },
      kush: { name: 'OG Kush', seedPrice: 30000, growMs: 60 * minute, minYield: 1, maxYield: 3 }
    }
  },
  materialValue: {
    stone: 50, dirt: 20, sand: 30, gravel: 12, coal: 100,
    copper: 70, iron: 200, silver: 500, gold: 1200, diamond: 6000, netherite: 11000,
    special: 550,
    fish: 35, salmon: 60, tuna: 120, pufferfish: 250,
    rarefish: 400, shark: 900, goldenfish: 3000,
    bud: 600, haze: 2200, skunk: 5500, kush: 12000
  }
};

// Runtime event overrides set by the admin panel / .event command.
// { active: boolean, until: timestamp|null } — until=null means "no auto-expiry".
// Event kinds: mining & fishing follow the weekly schedule when not forced;
// income (passive .collect) and sell (all material sell prices) are off unless
// the admin forces them on.
const EVENT_KINDS = ['mining', 'fishing', 'income', 'sell'];
const runtimeEvents = { mining: null, fishing: null, income: null, sell: null };

function overrideValue(ov) {
  if (!ov) return null;
  if (ov.until && Date.now() >= ov.until) return null;
  return ov.active;
}

function setRuntimeEvent(kind, active, until = null, multiplier = null) {
  const cfg = module.exports;
  const next = active === null || active === undefined ? null : { active: !!active, until: until || null };
  for (const k of EVENT_KINDS) {
    if (kind === k || kind === 'all') runtimeEvents[k] = next;
  }
  if (multiplier !== null && multiplier !== undefined) cfg.eventMultiplier = Math.max(1, Number(multiplier) || cfg.eventMultiplierDefault);
  return module.exports;
}

function eventExpired() {
  const now = Date.now();
  let changed = false;
  for (const kind of EVENT_KINDS) {
    const ov = runtimeEvents[kind];
    if (ov && ov.until && now >= ov.until) {
      runtimeEvents[kind] = null;
      changed = true;
    }
  }
  return changed;
}

function isScheduledDay(kind) {
  const cfg = module.exports;
  const day = new Date().getDay();
  if (kind === 'mining') return cfg.miningEventDays.includes(day);
  if (kind === 'fishing') return cfg.fishingEventDays.includes(day);
  return false;
}

// Is an event kind currently active? (forced on/off, timer, or weekly schedule)
function isEventActive(kind) {
  if (!EVENT_KINDS.includes(kind)) return false;
  eventExpired();
  const cfg = module.exports;
  const ov = overrideValue(runtimeEvents[kind]);
  if (ov !== null) return ov;
  if ((kind === 'mining' || kind === 'fishing') && cfg.forceMiningEvent !== null) return cfg.forceMiningEvent;
  return isScheduledDay(kind);
}

function isMiningEvent() { return isEventActive('mining'); }
function isFishingEvent() { return isEventActive('fishing'); }

// Maps both the reward names ('mine'/'fish') and event kinds to an event kind.
const MULT_KIND = { mine: 'mining', mining: 'mining', fish: 'fishing', fishing: 'fishing', income: 'income', sell: 'sell' };
function eventMultiplier(kind) {
  const k = MULT_KIND[kind] || 'mining';
  const active = isEventActive(k);
  return active ? (Number(module.exports.eventMultiplier) || module.exports.eventMultiplierDefault) : 1;
}

function getRuntimeEvents() {
  eventExpired();
  const out = {};
  for (const kind of EVENT_KINDS) out[kind] = runtimeEvents[kind] ? { ...runtimeEvents[kind] } : null;
  return out;
}

module.exports.eventMultiplier = module.exports.eventMultiplierDefault;
module.exports.EVENT_KINDS = EVENT_KINDS;
module.exports.isMiningEvent = isMiningEvent;
module.exports.isFishingEvent = isFishingEvent;
module.exports.isEventActive = isEventActive;
module.exports.isScheduledDay = isScheduledDay;
module.exports.eventMultiplierFor = eventMultiplier;
module.exports.setRuntimeEvent = setRuntimeEvent;
module.exports.eventExpired = eventExpired;
module.exports.getRuntimeEvents = getRuntimeEvents;
