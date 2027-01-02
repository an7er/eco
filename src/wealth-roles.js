// Wealth Milestone Role Shop: when a member crosses a net-worth threshold,
// a themed permission-less role becomes BUYABLE for a short window (default
// 2 minutes). They must buy it with .buyrole (or the offer button) before it
// expires — roles are never auto-equipped.
const db = require('./db');
const eco = require('./economy');
const config = require('./config');
const roleShop = require('./role-shop');
const { money } = require('./utils');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const ROLES_KEY = 'cfg_wealthRoles';
const WINDOW_KEY = 'cfg_wealthRoleWindowMs';
const ENABLED_KEY = 'cfg_wealthRolesEnabled';
const REOFFER_KEY = 'cfg_wealthRoleReofferMs';
const OFFER_BUTTON_PREFIX = 'wealthbuy:';

// Set B — BrotherHood / Moonlight Lore (10M -> 1B, room for >1B later)
const DEFAULT_TIERS = [
  { tier: 1, min: 10000000,  name: 'Moonlit Coin',   color: '#C0C0C0', price: 1000000,  roleId: '' },
  { tier: 2, min: 25000000,  name: 'Guild Patron',   color: '#D4AF37', price: 2500000,  roleId: '' },
  { tier: 3, min: 50000000,  name: 'Silver Crescent',color: '#E8E8F0', price: 5000000,  roleId: '' },
  { tier: 4, min: 100000000, name: 'Golden Sigil',   color: '#FFD700', price: 10000000, roleId: '' },
  { tier: 5, min: 250000000, name: 'Obsidian Knight',color: '#4B3B6B', price: 25000000, roleId: '' },
  { tier: 6, min: 500000000, name: 'Crimson Regent', color: '#C0392B', price: 50000000, roleId: '' },
  { tier: 7, min: 800000000, name: 'Eclipse Monarch',color: '#8E44AD', price: 80000000, roleId: '' },
  { tier: 8, min: 1000000000,name: 'Eternal Throne', color: '#F5C451', price: 100000000,roleId: '' }
];

function getSettings() {
  let tiers = DEFAULT_TIERS.map(t => ({ ...t }));
  try {
    const raw = db.getSetting(ROLES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        tiers = tiers.map(def => {
          const hit = parsed.find(x => Number(x.tier) === def.tier);
          return hit ? {
            ...def,
            min: Number.isFinite(Number(hit.min)) && Number(hit.min) > 0 ? Math.floor(Number(hit.min)) : def.min,
            price: Number.isFinite(Number(hit.price)) && Number(hit.price) >= 0 ? Math.floor(Number(hit.price)) : def.price,
            roleId: /^\d{5,25}$/.test(String(hit.roleId || '')) ? String(hit.roleId) : '',
            name: String(hit.name || def.name).slice(0, 40),
            color: /^#[0-9a-f]{6}$/i.test(String(hit.color || '')) ? hit.color : def.color
          } : def;
        });
      }
    }
  } catch (_) { /* defaults */ }
  const win = Number(db.getSetting(WINDOW_KEY));
  const re = Number(db.getSetting(REOFFER_KEY));
  return {
    enabled: db.getSetting(ENABLED_KEY) !== '0',
    windowMs: Number.isFinite(win) && win >= 30000 && win <= 86400000 ? win : 2 * 60 * 1000,
    reofferMs: Number.isFinite(re) && re >= 0 && re <= 86400000 ? re : 30 * 60 * 1000,
    tiers
  };
}

function saveSettings(payload = {}) {
  const s = getSettings();
  if (payload.enabled !== undefined) db.setSetting(ENABLED_KEY, payload.enabled ? '1' : '0');
  if (payload.windowMs !== undefined) {
    const n = Math.floor(Number(payload.windowMs));
    if (!Number.isFinite(n) || n < 30000 || n > 86400000) throw new Error('Buy window must be between 30 seconds and 24 hours.');
    db.setSetting(WINDOW_KEY, String(n));
  }
  if (payload.reofferMs !== undefined) {
    const n = Math.floor(Number(payload.reofferMs));
    if (!Number.isFinite(n) || n < 0 || n > 86400000) throw new Error('Re-offer delay must be between 0 and 24 hours.');
    db.setSetting(REOFFER_KEY, String(n));
  }
  if (Array.isArray(payload.tiers)) {
    for (const t of payload.tiers) {
      const def = s.tiers.find(x => x.tier === Number(t.tier));
      if (!def) continue;
      if (t.roleId !== undefined) {
        const id = String(t.roleId || '').replace(/^<@&(\d+)>$/, '$1').trim();
        if (id && !/^\d{5,25}$/.test(id)) throw new Error(`Invalid role ID for tier ${def.tier}.`);
        def.roleId = id;
      }
      if (t.min !== undefined) {
        const n = Math.floor(Number(t.min));
        if (!Number.isFinite(n) || n < 1000) throw new Error(`Invalid threshold for tier ${def.tier}.`);
        def.min = n;
      }
      if (t.price !== undefined) {
        const n = Math.floor(Number(t.price));
        if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid price for tier ${def.tier}.`);
        def.price = n;
      }
      if (t.name !== undefined) def.name = String(t.name).trim().slice(0, 40) || def.name;
      if (t.color !== undefined && /^#[0-9a-f]{6}$/i.test(String(t.color))) def.color = t.color;
    }
    db.setSetting(ROLES_KEY, JSON.stringify(s.tiers));
  }
  db.logAdmin('panel', 'wealth_roles_settings', `enabled=${s.enabled} window=${s.windowMs}`);
  return getSettings();
}

function getOffers(userId, activeOnly = true) {
  const now = Date.now();
  const sql = activeOnly
    ? 'SELECT * FROM wealth_role_offers WHERE user_id = ? AND claimed = 0 AND expires_at > ? ORDER BY id DESC'
    : 'SELECT * FROM wealth_role_offers WHERE user_id = ? ORDER BY id DESC LIMIT 30';
  return db.db.prepare(sql).all(String(userId), activeOnly ? now : 0)
    .map(o => ({ ...o, tierInfo: getSettings().tiers.find(t => t.tier === o.tier) || null }));
}

function memberHasRole(client, userId, roleId) {
  if (!client || !client.guilds || !client.guilds.cache) return false;
  for (const guild of client.guilds.cache.values()) {
    const m = guild.members && guild.members.cache && guild.members.cache.get(String(userId));
    if (m && m.roles && m.roles.cache && m.roles.cache.has(String(roleId))) return true;
  }
  return false;
}

// Called periodically and on activity: opens a short buy window for each
// newly-qualified tier the member doesn't own yet.
function checkOffers(userId, netWorth, client = null) {
  const s = getSettings();
  if (!s.enabled) return [];
  const now = Date.now();
  const opened = [];
  for (const t of s.tiers) {
    if (!t.roleId || netWorth < t.min) continue;
    if (client && memberHasRole(client, userId, t.roleId)) continue;
    const recent = db.db.prepare('SELECT * FROM wealth_role_offers WHERE user_id = ? AND tier = ? ORDER BY id DESC LIMIT 1')
      .get(String(userId), t.tier);
    if (recent && (recent.claimed || (recent.expires_at > now) || (now - recent.created_at < s.reofferMs))) continue;
    const expires = now + s.windowMs;
    db.db.prepare(`INSERT INTO wealth_role_offers (user_id, tier, role_id, price, expires_at, claimed, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)`).run(String(userId), t.tier, t.roleId, t.price, expires, now);
    opened.push({ user_id: String(userId), tier: t.tier, role_id: t.roleId, price: t.price, expires_at: expires, tierInfo: t });
  }
  return opened;
}

function offerEmbed(o, guild = null) {
  const r = guild && guild.roles && guild.roles.cache.get(o.role_id);
  const roleLabel = r ? `<@&${o.role_id}>` : `**${o.tierInfo ? o.tierInfo.name : 'Wealth Role'}**`;
  return new EmbedBuilder()
    .setTitle('💎 Wealth Milestone — Limited Role Offer')
    .setColor(0xF5A623)
    .setDescription(
      `<@${o.user_id}> reached **${money(o.tierInfo ? o.tierInfo.min : 0)}** net worth!\n` +
      `${roleLabel} is now available to **buy** for **${money(o.price)}**.\n` +
      `⏳ Offer expires <t:${Math.floor(o.expires_at / 1000)}:R> (${Math.round((o.expires_at - Date.now()) / 60000)} min) — use \`.buyrole @${r ? r.name : (o.tierInfo && o.tierInfo.name) || 'role'}\` before it disappears!`
    )
    .setFooter({ text: 'Roles are never auto-given — you must buy this one in time.' })
    .setTimestamp();
}

function offerPayload(o, guild = null) {
  return {
    embeds: [offerEmbed(o, guild)],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${OFFER_BUTTON_PREFIX}${o.user_id}:${o.id}`)
        .setLabel(`Buy ${o.tierInfo ? o.tierInfo.name : 'Role'} — ${money(o.price)}`)
        .setStyle(ButtonStyle.Success)
    )]
  };
}

async function purchaseOffer(userId, roleId, client = null, member = null) {
  const offer = db.db.prepare(`SELECT * FROM wealth_role_offers
    WHERE user_id = ? AND role_id = ? AND claimed = 0 AND expires_at > ? ORDER BY id DESC LIMIT 1`)
    .get(String(userId), String(roleId), Date.now());
  if (!offer) return { ok: false, error: 'That wealth role offer has expired or you do not have one.' };
  if (!eco.takeCash(userId, offer.price, 'wealth_role', `milestone tier ${offer.tier}`)) {
    return { ok: false, error: `Need **${money(offer.price)}** cash to buy this role.` };
  }
  try {
    let targetMember = member;
    if (!targetMember && client && client.guilds && client.guilds.cache) {
      for (const guild of client.guilds.cache.values()) {
        targetMember = await guild.members.fetch(String(userId)).catch(() => null);
        if (targetMember) break;
      }
    }
    if (!targetMember) throw new Error('Could not find your Discord member.');
    if (targetMember.roles.cache.has(String(roleId))) throw new Error('You already have that role.');
    await targetMember.roles.add(String(roleId));
    db.db.prepare('UPDATE wealth_role_offers SET claimed = 1 WHERE id = ?').run(offer.id);
    db.logAdmin(userId, 'wealth_role_buy', `tier=${offer.tier} role=${roleId} price=${offer.price}`);
    return { ok: true, offer, roleId };
  } catch (err) {
    eco.mint(userId, offer.price, 'refund', 'wealth role purchase failed');
    return { ok: false, error: err.message || 'I could not give that role. Make sure my role is above it.' };
  }
}

async function tick(client) {
  try {
    const s = getSettings();
    if (!s.enabled || !s.tiers.some(t => t.roleId)) return;
    const channel = client && client.channels && config.generalChannelId
      ? await client.channels.fetch(config.generalChannelId).catch(() => null) : null;
    for (const id of db.allUsers()) {
      try {
        const opened = checkOffers(id, eco.netWorth(id), client);
        for (const o of opened) {
          db.logAdmin('system', 'wealth_role_offer', `user=${id} tier=${o.tier} price=${o.price}`);
          if (channel && typeof channel.send === 'function') {
            await channel.send(offerPayload(o, channel.guild)).catch(() => {});
          }
        }
      } catch (_) { /* per-user failures never break the tick */ }
    }
  } catch (err) {
    console.error('[wealth-roles] tick failed:', err.message);
  }
}

module.exports = {
  DEFAULT_TIERS, OFFER_BUTTON_PREFIX,
  getSettings, saveSettings, getOffers, checkOffers,
  offerEmbed, offerPayload, purchaseOffer, tick
};
