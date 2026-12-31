// Royal Caravan Ambush — multiplayer clan raid lobby & resolution.
// `.clan ambush [1|2|3]` (default Tier 1). Dark-gold lobby embed with Join /
// Start Early buttons, 3-minute countdown, 2-5 raiders, tier odds/rewards,
// victory loot split (20% clan bank / 80% members), defeat fines + .rob injury.
const crypto = require('crypto');
const db = require('./db');
const eco = require('./economy');
const clanProgress = require('./clan-progress');
const { money, randInt, fmtDuration } = require('./utils');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');

const GOLD = 0xF5A623;
const LOBBY_MS = 3 * 60 * 1000;
const COOLDOWN_MS = 4 * 60 * 60 * 1000;
const MIN_JOIN = 2;
const MAX_JOIN = 5;

const TIERS = {
  1: {
    tier: 1, name: 'Merchant Wagon', reqLevel: 1, baseChance: 65,
    minReward: 5000, maxReward: 12000, xp: 25,
    fine: 0, injuryMs: 30 * 60 * 1000
  },
  2: {
    tier: 2, name: 'Noble Treasury Coach', reqLevel: 2, baseChance: 45,
    minReward: 15000, maxReward: 30000, xp: 50,
    fine: 1000, injuryMs: 60 * 60 * 1000
  },
  3: {
    tier: 3, name: 'Royal Gold Convoy', reqLevel: 4, baseChance: 30,
    minReward: 40000, maxReward: 75000, xp: 100,
    fine: 3000, injuryMs: 2 * 60 * 60 * 1000
  }
};

// Total Win Chance = Base + ((Joined - 1) * 7%) + floor(Clan Rob Bonus / 4), cap 90%.
function oddsFor(tier, joinedCount, level) {
  const perks = clanProgress.clanPerks(level);
  return Math.min(90, tier.baseChance + (Math.max(1, joinedCount) - 1) * 7 + Math.floor(perks.robBonusPct / 4));
}

function getClan(clanId) {
  return db.db.prepare('SELECT * FROM clans WHERE id = ?').get(clanId);
}
function isMember(clanId, userId) {
  return !!db.db.prepare('SELECT 1 FROM clan_members WHERE clan_id = ? AND user_id = ?').get(clanId, String(userId));
}

function lobbyEmbed(s, clan) {
  const chance = oddsFor(s.tier, s.joined.length, clan.level);
  const perks = clanProgress.clanPerks(clan.level);
  const raiders = s.joined.map(id => `<@${id}>`).join(', ') || 'None yet';
  const canStart = s.joined.length >= MIN_JOIN;
  return new EmbedBuilder()
    .setTitle(`🏴‍☠️ Royal Caravan Ambush — ${s.tier.name}`)
    .setColor(GOLD)
    .setDescription(
      `**${clan.name}** [${clan.tag}] is assembling a raiding party!\n` +
      `Tap **Join Ambush** to ride out before the caravan escapes.\n` +
      `⏳ Lobby closes <t:${Math.floor(s.endsAt / 1000)}:R> (3 minutes)`
    )
    .addFields(
      { name: '🐎 Caravan Tier', value: `Tier ${s.tier.tier} — ${s.tier.name} (Clan Lv ${s.tier.reqLevel}+)`, inline: true },
      { name: '⚔️ Raiders', value: `${s.joined.length}/${MAX_JOIN} (min ${MIN_JOIN}/${MAX_JOIN})\n${raiders}`, inline: true },
      { name: '🎯 Success Odds', value: `**${chance}%**`, inline: true },
      { name: '💰 Victory Reward', value: `${money(s.tier.minReward)}–${money(s.tier.maxReward)} + ${s.tier.xp} Clan XP`, inline: true },
      { name: '🩸 Defeat Penalty', value: s.tier.fine > 0
        ? `${money(s.tier.fine)} fine + ${fmtDuration(s.tier.injuryMs)} .rob injury`
        : `${fmtDuration(s.tier.injuryMs)} .rob injury`, inline: true },
      { name: '🏛️ Clan Bonus', value: `Rob +${perks.robBonusPct}% · War loot +${perks.lootBonusPct}%`, inline: true }
    )
    .setFooter({ text: canStart
      ? `Starter <@${s.starterId}> or clan leader can Start Early`
      : `Need at least ${MIN_JOIN} raiders or the ambush is cancelled` })
    .setTimestamp();
}

function lobbyComponents(s) {
  const full = s.joined.length >= MAX_JOIN;
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ambush_join:${s.nonce}`)
      .setLabel(full ? 'Party Full (5/5)' : 'Join Ambush')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(full),
    new ButtonBuilder()
      .setCustomId(`ambush_start:${s.nonce}`)
      .setLabel('Start Early')
      .setStyle(ButtonStyle.Success)
      .setDisabled(s.joined.length < MIN_JOIN)
  )];
}

function summaryEmbed(s, result) {
  const e = new EmbedBuilder().setColor(result.win ? 0x2ecc71 : 0xe74c3c).setTimestamp();
  if (result.cancelled) {
    return e.setTitle('🏴‍☠️ Ambush Cancelled')
      .setColor(0x9ca3af)
      .setDescription(`Not enough raiders joined **${s.tier.name}** (${s.joined.length}/${MIN_JOIN} minimum). No ambush cooldown was applied.`);
  }
  const names = s.joined.map(id => `<@${id}>`).join(', ');
  if (result.win) {
    return e.setTitle(`🏆 Ambush Victory — ${s.tier.name}`)
      .setDescription(
        `**${s.clanName}** [${s.clanTag}] ambushed the **${s.tier.name}** and took the gold!\n` +
        `**Odds:** ${result.odds}% · **Raiders:** ${names}`
      )
      .addFields(
        { name: '💰 Total Loot', value: money(result.total), inline: true },
        { name: '🏛️ Clan Bank (20%)', value: money(result.bankCut), inline: true },
        { name: '🪙 Each Raider (80%)', value: money(result.share), inline: true },
        { name: '⭐ Clan XP', value: `+${s.tier.xp}${result.leveled ? ` · **Level ${result.level}!**` : ''}`, inline: true },
        { name: '⏳ Next Ambush', value: `<t:${Math.floor(result.cooldownUntil / 1000)}:R>`, inline: true }
      );
  }
  return e.setTitle(`💀 Ambush Defeat — ${s.tier.name}`)
    .setDescription(
      `The **${s.tier.name}** guards repelled **${s.clanName}** [${s.clanTag}]!\n` +
      `**Odds:** ${result.odds}% · **Raiders:** ${names}`
    )
    .addFields(
      { name: '💸 Fine', value: s.tier.fine > 0 ? `${money(s.tier.fine)} per raider (clamped to wallet)` : 'None', inline: true },
      { name: '🩸 Injury', value: `${fmtDuration(s.tier.injuryMs)} .rob cooldown`, inline: true },
      { name: '⏳ Next Ambush', value: `<t:${Math.floor(result.cooldownUntil / 1000)}:R>`, inline: true }
    );
}

const sessions = new Map();

function resolveAmbush(s) {
  if (s.closed) return;
  s.closed = true;
  sessions.delete(s.nonce);
  const clan = getClan(s.clanId);
  const perks = clanProgress.clanPerks(clan ? clan.level : 1);
  const odds = oddsFor(s.tier, s.joined.length, clan ? clan.level : 1);
  const cooldownUntil = Date.now() + COOLDOWN_MS;

  if (s.joined.length < MIN_JOIN) {
    return s.message.edit({ embeds: [summaryEmbed(s, { cancelled: true })], components: [] }).catch(() => {});
  }

  const win = Math.random() * 100 < odds;
  let result;
  if (win) {
    const gold = randInt(s.tier.minReward, s.tier.maxReward);
    const total = Math.floor(gold * (1 + perks.lootBonusPct / 100));
    const bankCut = Math.floor(total * 0.2);
    const pool = total - bankCut;
    const share = Math.floor(pool / s.joined.length);
    const leftover = pool - share * s.joined.length;
    for (const id of s.joined) eco.mint(id, share, 'clan_ambush', `${s.tier.name} victory`);
    const xp = clanProgress.applyXp(s.clanId, s.tier.xp, bankCut + leftover);
    try { clanProgress.advanceQuest(s.clanId, 'clan_rob_win', 0, xp ? xp.level : 1); } catch (_) { /* ignore */ }
    db.db.prepare('UPDATE clans SET ambush_cooldown_until = ? WHERE id = ?').run(cooldownUntil, s.clanId);
    clanProgress.logClanLedger(s.clanId, s.starterId, 'ambush_win', bankCut + leftover, `tier=${s.tier.tier}`);
    db.logAdmin('system', 'clan_ambush_win',
      `clan=${s.clanId} tier=${s.tier.tier} raiders=${s.joined.join(',')} total=${total} bank=${bankCut + leftover} share=${share} odds=${odds}`);
    result = { win: true, odds, total, bankCut: bankCut + leftover, share, cooldownUntil, level: xp && xp.level, leveled: xp && xp.leveled > 0 };
  } else {
    for (const id of s.joined) {
      const u = eco.get(id);
      const fine = Math.min(s.tier.fine, Math.max(0, Number(u.cash) || 0));
      if (fine > 0) { u.cash -= fine; u.stats.spent = (u.stats.spent || 0) + fine; }
      u.cooldowns = u.cooldowns || {};
      u.cooldowns.robInjuryUntil = Date.now() + s.tier.injuryMs;
      eco.save(u);
    }
    db.db.prepare('UPDATE clans SET ambush_cooldown_until = ? WHERE id = ?').run(cooldownUntil, s.clanId);
    const totalFine = s.joined.reduce((sum, id) => sum + Math.min(s.tier.fine, Math.max(0, Number(eco.get(id).cash) || 0)), 0);
    if (totalFine > 0) clanProgress.logClanLedger(s.clanId, s.starterId, 'ambush_loss', -totalFine, `tier=${s.tier.tier}`);
    db.logAdmin('system', 'clan_ambush_fail',
      `clan=${s.clanId} tier=${s.tier.tier} raiders=${s.joined.join(',')} fine=${s.tier.fine} odds=${odds}`);
    result = { win: false, odds, cooldownUntil };
  }
  return s.message.edit({ embeds: [summaryEmbed(s, result)], components: [] }).catch(() => {});
}

async function startAmbush(msg, tierRaw) {
  const tierNum = Number(tierRaw == null || tierRaw === '' ? 1 : tierRaw);
  const tier = TIERS[tierNum];
  if (!tier) return msg.reply({ content: '❌ Usage: `.clan ambush [1|2|3]`' });
  const membership = db.db.prepare(`
    SELECT c.*, cm.role FROM clans c JOIN clan_members cm ON cm.clan_id = c.id
    WHERE cm.user_id = ?`).get(msg.author.id);
  if (!membership) return msg.reply({ content: '❌ You are not in a clan.' });
  if (membership.level < tier.reqLevel) {
    return msg.reply({ content: `❌ ${tier.name} requires Clan Level ${tier.reqLevel}+ (your clan is Lv ${membership.level}). Work, quest and complete weekly clan quests to level up.` });
  }
  const now = Date.now();
  if (Number(membership.ambush_cooldown_until) > now) {
    return msg.reply({ content: `❌ Your clan is on ambush cooldown. Ready <t:${Math.floor(membership.ambush_cooldown_until / 1000)}:R>.` });
  }
  const nonce = crypto.randomBytes(5).toString('hex');
  const s = {
    nonce, tier, clanId: membership.id, clanName: membership.name, clanTag: membership.tag,
    starterId: msg.author.id, leaderId: membership.owner_id,
    joined: [msg.author.id], endsAt: now + LOBBY_MS, closed: false, message: null, collector: null
  };
  const embed = lobbyEmbed(s, membership);
  const sent = await msg.reply({ embeds: [embed], components: lobbyComponents(s) });
  s.message = sent;
  const filter = inter =>
    (inter.customId === `ambush_join:${nonce}` || inter.customId === `ambush_start:${nonce}`);
  const collector = sent.createMessageComponentCollector({ filter, time: LOBBY_MS });
  s.collector = collector;
  sessions.set(nonce, s);

  const refresh = () => {
    const clan = getClan(s.clanId);
    if (!clan) return Promise.resolve();
    return sent.edit({ embeds: [lobbyEmbed(s, clan)], components: lobbyComponents(s) }).catch(() => {});
  };

  collector.on('collect', async inter => {
    if (s.closed) return;
    const userId = inter.user && inter.user.id;
    if (!isMember(s.clanId, userId)) {
      return inter.reply({ content: `❌ Only members of **${s.clanName}** [${s.clanTag}] can join this ambush.`, ephemeral: true }).catch(() => {});
    }
    if (inter.customId === `ambush_join:${nonce}`) {
      if (s.joined.includes(userId)) {
        return inter.reply({ content: '❌ You already joined this ambush.', ephemeral: true }).catch(() => {});
      }
      if (s.joined.length >= MAX_JOIN) {
        return inter.reply({ content: '❌ The raiding party is full (5/5).', ephemeral: true }).catch(() => {});
      }
      s.joined.push(userId);
      await inter.deferUpdate().catch(() => {});
      return refresh();
    }
    if (inter.customId === `ambush_start:${nonce}`) {
      const clan = getClan(s.clanId);
      if (userId !== s.starterId && !(clan && clan.owner_id === userId)) {
        return inter.reply({ content: '❌ Only the ambush starter or clan leader can start early.', ephemeral: true }).catch(() => {});
      }
      if (s.joined.length < MIN_JOIN) {
        return inter.reply({ content: `❌ Need at least ${MIN_JOIN} raiders before starting.`, ephemeral: true }).catch(() => {});
      }
      await inter.deferUpdate().catch(() => {});
      collector.stop('early');
      return;
    }
  });

  collector.on('end', () => resolveAmbush(s));
  return sent;
}

module.exports = { TIERS, LOBBY_MS, COOLDOWN_MS, MIN_JOIN, MAX_JOIN, oddsFor, startAmbush, sessions };
