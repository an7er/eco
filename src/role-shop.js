// Allowlist for `.buyrole @role`. Default-deny: nobody can buy any role until
// the owner explicitly adds role IDs in the admin panel. Even allowlisted roles
// with moderation/admin permissions or integration-managed roles are blocked.
const db = require('./db');

const IDS_KEY = 'cfg_buyrole_ids';
const PRICE_KEY = 'cfg_buyrole_price';
const DEFAULT_PRICE = 5000;
const MAX_ROLES = 50;

// Permissions that must never be purchasable with cash.
const DANGEROUS_PERMS = [
  'Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels',
  'ManageWebhooks', 'BanMembers', 'KickMembers', 'ModerateMembers',
  'ManageMessages', 'ManageNicknames', 'MentionEveryone', 'ManageThreads',
  'ManageExpressions', 'ManageApplications'
];

function getAllowedIds() {
  const raw = db.getSetting(IDS_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return [...new Set(arr.map(x => String(x || '').trim()).filter(x => /^\d{5,25}$/.test(x)))];
  } catch (_) { return []; }
}

function setAllowedIds(ids) {
  const clean = [...new Set((Array.isArray(ids) ? ids : String(ids || '').split(/[\s,;]+/))
    .map(x => String(x || '').replace(/^<@&(\d+)>$/, '$1').trim())
    .filter(x => /^\d{5,25}$/.test(x)))];
  if (clean.length > MAX_ROLES) throw new Error(`At most ${MAX_ROLES} roles can be allowed.`);
  db.setSetting(IDS_KEY, JSON.stringify(clean));
  db.logAdmin('panel', 'buyrole_allowlist', `roles=${clean.join(',') || '(none)'}`);
  return clean;
}

function getPrice() {
  const n = Math.floor(Number(db.getSetting(PRICE_KEY)));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_PRICE;
}

function setPrice(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 1e12) throw new Error('Price must be 0 or a positive whole number.');
  db.setSetting(PRICE_KEY, String(n));
  db.logAdmin('panel', 'buyrole_price', `price=${n}`);
  return n;
}

// Role names that indicate staff, ownership, or moderation even when their
// Discord permission bits happen to be 0.
const BLOCKED_NAME_WORDS = [
  'admin', 'staff', 'moderator', 'founder', 'owner', 'council',
  'muted', 'quarantine', 'restricter', 'unverified', 'verifier',
  'security', 'prison guard', '@everyone'
];

function isSafeRole(role) {
  if (!role || role.managed) return false;
  const name = String(role.name || '').toLowerCase();
  if (BLOCKED_NAME_WORDS.some(w => name.includes(w))) return false;
  if (!role.permissions) return true;
  const has = role.permissions.has ? p => role.permissions.has(p) : () => false;
  return !DANGEROUS_PERMS.some(has);
}

function findRole(client, id) {
  if (!client || !client.guilds || !client.guilds.cache) return null;
  for (const guild of client.guilds.cache.values()) {
    if (guild.roles && guild.roles.cache && guild.roles.cache.has(String(id))) {
      return guild.roles.cache.get(String(id));
    }
  }
  return null;
}

module.exports = {
  IDS_KEY, PRICE_KEY, DEFAULT_PRICE, MAX_ROLES, DANGEROUS_PERMS, BLOCKED_NAME_WORDS,
  getAllowedIds, setAllowedIds, getPrice, setPrice, isSafeRole, findRole
};
