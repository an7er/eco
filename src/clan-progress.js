// Clan progression: turns normal member activity (work, quest, daily, mine,
// fish, crime, clan rob wins) into Clan XP, shared bank funds and weekly team
// quests. Reuses the existing `clans.xp`, `clans.level`,
// `clan_members.contributes` columns plus small `clan_xp_daily` /
// `clan_quests` tables. All calls are wrapped by callers so they can never
// break core economy commands.
const db = require('./db');

const DAY_MS = 86400000;
const DAILY_XP_CAP = 40; // per member per day, prevents alt/macro farming
const QUEST_KINDS = ['work', 'quest', 'daily', 'mine', 'fish', 'earn', 'rob'];

function dayKey(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10);
}

// ISO week key (Monday-based UTC), e.g. "2026-W01".
function weekKey(ts = Date.now()) {
  const d = new Date(ts);
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const day = d.getUTCDay() || 7;
  const thursday = new Date(utc + (4 - day) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.ceil(((thursday.getTime() - jan1) / DAY_MS + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

function daysLeftInWeek(ts = Date.now()) {
  const d = new Date(ts);
  const day = d.getUTCDay() || 7; // Mon=1..Sun=7
  return 8 - day;
}

// Admin-editable clan work / daily cash rewards (persisted in settings table).
const DEFAULT_CLAN_REWARDS = {
  clanWorkMin: 2000, clanWorkMax: 5000,
  clanDailyMin: 3000, clanDailyMax: 8000,
  clanFishMin: 1500, clanFishMax: 4000
};

function logClanLedger(clanId, userId, kind, amount = 0, detail = '') {
  try {
    db.db.prepare('INSERT INTO clan_ledger (clan_id, user_id, kind, amount, detail, time) VALUES (?, ?, ?, ?, ?, ?)')
      .run(Number(clanId) || 0, String(userId || ''), String(kind || ''), Math.round(Number(amount) || 0), String(detail || '').slice(0, 200), Date.now());
  } catch (_) { /* never breaks gameplay */ }
}
function getClanLedger(clanId, limit = 20) {
  try {
    return db.db.prepare('SELECT * FROM clan_ledger WHERE clan_id = ? ORDER BY id DESC LIMIT ?')
      .all(Number(clanId), Math.max(1, Math.min(100, Number(limit) || 20)));
  } catch (_) { return []; }
}
function clanRewardSettings() {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_CLAN_REWARDS)) {
    const raw = db.getSetting('cfg_' + k);
    const n = raw === null || raw === undefined || String(raw).trim() === '' ? NaN : Math.floor(Number(raw));
    out[k] = Number.isFinite(n) && n >= 0 ? n : def;
  }
  if (out.clanWorkMax < out.clanWorkMin) out.clanWorkMax = out.clanWorkMin;
  if (out.clanDailyMax < out.clanDailyMin) out.clanDailyMax = out.clanDailyMin;
  return out;
}

function xpForLevel(level) {
  return 100 * Math.max(1, Number(level) || 1);
}

// Tangible clan power perks unlocked by leveling.
function clanPerks(levelRaw) {
  const level = Math.max(1, Math.floor(Number(levelRaw) || 1));
  return {
    robBonusPct: Math.min(100, 50 + 2 * level),
    lootBonusPct: 3 * level,
    maxMembers: Math.min(30, 20 + Math.floor(level / 2)),
    bankSharePct: Math.min(20, 10 + level)
  };
}

function applyXp(clanId, xpAdd = 0, bankAdd = 0) {
  const clan = db.db.prepare('SELECT id, level, xp, bank FROM clans WHERE id = ?').get(clanId);
  if (!clan) return null;
  let level = Math.max(1, Number(clan.level) || 1);
  let xp = Math.max(0, Number(clan.xp) || 0) + Math.max(0, Math.floor(xpAdd));
  const bank = Math.max(0, Number(clan.bank) || 0) + Math.max(0, Math.floor(bankAdd));
  let leveled = 0;
  while (xp >= xpForLevel(level) && level < 100) {
    xp -= xpForLevel(level);
    level++;
    leveled++;
  }
  db.db.prepare('UPDATE clans SET level = ?, xp = ?, bank = ? WHERE id = ?').run(level, xp, bank, clanId);
  if (leveled) {
    db.logAdmin('system', 'clan_level_up', `clan=${clanId} level=${level} (+${leveled})`);
  }
  return { level, xp, bank, leveled };
}

// Regular player commands feed Clan XP + shared bank.
const ACTION_RULES = {
  work:  { xp: 2,  share: 0.10, contributes: 1 },
  quest: { xp: 10, share: 0.10, contributes: 5 },
  daily: { xp: 3,  share: 0,    contributes: 1 },
  mine:  { xp: 1,  share: 0,    contributes: 1 },
  fish:  { xp: 1,  share: 0,    contributes: 1 },
  crime: { xp: 1,  share: 0,    contributes: 1 }
};

function dailyXpUsed(userId, day) {
  const row = db.db.prepare('SELECT xp FROM clan_xp_daily WHERE user_id = ? AND day = ?').get(String(userId), day);
  return row ? Number(row.xp) || 0 : 0;
}

function takeDailyXp(userId, day, amount) {
  if (amount <= 0) return 0;
  db.db.prepare(`INSERT INTO clan_xp_daily (user_id, day, xp) VALUES (?, ?, ?)
    ON CONFLICT(user_id, day) DO UPDATE SET xp = xp + excluded.xp`).run(String(userId), day, amount);
  return amount;
}

const QUEST_COOLDOWN_MS = 24 * 60 * 60 * 1000; // refresh 24h after completion

function questSpec(clanId, level, cycleKey) {
  let h = 2166136261;
  for (const ch of `${clanId}:${cycleKey}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const kind = QUEST_KINDS[h % QUEST_KINDS.length];
  const targets = { work: 40, quest: 8, daily: 15, mine: 60, fish: 30, earn: 2000000, rob: 1 };
  return {
    kind,
    target: targets[kind],
    reward_xp: 60 + level * 10,
    reward_bank: 250000 + level * 50000
  };
}

// One quest at a time per clan. After it is claimed, the next quest starts
// automatically 24 hours later (cycle key keeps each quest row unique).
function ensureClanQuest(clanId, level = 1) {
  const now = Date.now();
  const row = db.db.prepare('SELECT * FROM clan_quests WHERE clan_id = ? ORDER BY id DESC LIMIT 1').get(clanId);
  if (row) {
    const claimedAt = Number(row.claimed_at) || 0;
    if (!row.claimed || (claimedAt && claimedAt + QUEST_COOLDOWN_MS > now)) return row;
  }
  const cycle = row ? (Number(row.cycle) || 0) + 1 : 0;
  const cycleKey = `${dayKey(now)}-c${cycle}`;
  const spec = questSpec(clanId, level, cycleKey);
  db.db.prepare(`INSERT OR IGNORE INTO clan_quests
    (week_key, clan_id, kind, target, progress, reward_xp, reward_bank, claimed, claimed_at, cycle)
    VALUES (?, ?, ?, ?, 0, ?, ?, 0, 0, ?)`)
    .run(cycleKey, clanId, spec.kind, spec.target, spec.reward_xp, spec.reward_bank, cycle);
  return db.db.prepare('SELECT * FROM clan_quests WHERE clan_id = ? ORDER BY id DESC LIMIT 1').get(clanId) || null;
}

function advanceQuest(clanId, action, earned, level) {
  const quest = ensureClanQuest(clanId, level);
  if (!quest || quest.claimed) return null;
  let delta = 0;
  if (quest.kind === 'earn') delta = Math.max(0, Math.floor(Number(earned) || 0));
  else if (quest.kind === 'rob') { if (action === 'clan_rob_win') delta = 1; }
  else if (quest.kind === action) delta = 1;
  if (delta <= 0) return null;
  const safeProgress = Math.min(quest.target, (Number(quest.progress) || 0) + delta);
  db.db.prepare('UPDATE clan_quests SET progress = ? WHERE id = ?').run(safeProgress, quest.id);
  if (safeProgress >= quest.target) {
    const doneAt = Date.now();
    db.db.prepare('UPDATE clan_quests SET claimed = 1, claimed_at = ? WHERE id = ?').run(doneAt, quest.id);
    const res = applyXp(clanId, quest.reward_xp, quest.reward_bank);
    db.logAdmin('system', 'clan_quest_complete',
      `clan=${clanId} kind=${quest.kind} xp=${quest.reward_xp} bank=${quest.reward_bank}`);
    return { completed: true, quest: { ...quest, progress: safeProgress, claimed: 1, claimed_at: doneAt }, result: res };
  }
  return { completed: false, quest: { ...quest, progress: safeProgress } };
}

function awardClanProgress(userId, action, earned = 0) {
  const rule = ACTION_RULES[action];
  if (!rule) return null;
  const membership = db.db.prepare(`
    SELECT cm.user_id, cm.clan_id, c.level, c.bank
    FROM clan_members cm JOIN clans c ON c.id = cm.clan_id
    WHERE cm.user_id = ?
  `).get(String(userId));
  if (!membership) return null;
  const day = dayKey();
  const used = dailyXpUsed(userId, day);
  const grantedXp = takeDailyXp(userId, day, Math.max(0, Math.min(rule.xp, DAILY_XP_CAP - used)));
  if (rule.contributes) {
    db.db.prepare('UPDATE clan_members SET contributes = contributes + ? WHERE user_id = ?')
      .run(rule.contributes, String(userId));
  }
  const perks = clanPerks(membership.level);
  const share = rule.share > 0 && earned > 0
    ? Math.floor(earned * Math.min(0.25, rule.share + (perks.bankSharePct - 10) / 100))
    : 0;
  const result = applyXp(membership.clan_id, grantedXp, share);
  if (share > 0) logClanLedger(membership.clan_id, userId, 'bank_share', share, action);
  const quest = advanceQuest(membership.clan_id, action, earned, result ? result.level : membership.level);
  if (quest && quest.completed) {
    logClanLedger(membership.clan_id, '', 'quest_reward', quest.quest.reward_bank, quest.quest.kind);
  }
  return { clanId: membership.clan_id, xp: grantedXp, bank: share, level: result && result.level, quest };
}

function clanQuestInfo(clanId, level = 1) {
  const quest = ensureClanQuest(clanId, level);
  if (!quest) return null;
  const claimedAt = Number(quest.claimed_at) || 0;
  const nextInMs = quest.claimed && claimedAt
    ? Math.max(0, claimedAt + QUEST_COOLDOWN_MS - Date.now()) : 0;
  return {
    kind: quest.kind, target: quest.target, progress: quest.progress,
    reward_xp: quest.reward_xp, reward_bank: quest.reward_bank,
    claimed: !!quest.claimed, week: quest.week_key,
    claimed_at: claimedAt, next_in_ms: nextInMs, days_left: 0
  };
}

// Prune old daily XP rows (keeps only recent days).
try {
  const cutoff = dayKey(Date.now() - 4 * DAY_MS);
  db.db.prepare('DELETE FROM clan_xp_daily WHERE day < ?').run(cutoff);
} catch (_) { /* ignore */ }

module.exports = {
  DAY_MS, DAILY_XP_CAP, QUEST_COOLDOWN_MS, QUEST_KINDS, DEFAULT_CLAN_REWARDS, clanRewardSettings,
  logClanLedger, getClanLedger,
  dayKey, weekKey, daysLeftInWeek, xpForLevel, clanPerks,
  applyXp, awardClanProgress, advanceQuest, ensureClanQuest, clanQuestInfo
};
