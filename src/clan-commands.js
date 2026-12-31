const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const clanProgress = require('./clan-progress');
const clanAmbush = require('./clan-ambush');
const clanCard = require('./clan-card');
const clanLogo = require('./clan-logo');
const ringAssets = require('./ring-assets');
const {
  money, mentionedId, isAdmin, baseEmbed, fmtDuration, clamp, randInt, bar
} = require('./utils');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');

const clanCommands = {};

const replies = {
  err: (msg, text) => msg.reply({ content: `❌ ${text}` }),
  ok: (msg, text) => msg.reply({ content: text }),
  embed: (msg, embed) => msg.reply({ embeds: [embed] })
};

// ---------- Clan Database Helpers ----------

function getClan(userId) {
  const row = db.db.prepare(`
    SELECT c.*, cm.role AS role, cm.contributes AS contributes FROM clans c
    JOIN clan_members cm ON cm.clan_id = c.id
    WHERE cm.user_id = ?
  `).get(userId);
  return row || null;
}

function getClanMembers(clanId) {
  return db.db.prepare(`
    SELECT cm.user_id, cm.role, cm.joined_at, cm.contributes, u.cash, u.bank
    FROM clan_members cm
    JOIN users u ON u.id = cm.user_id
    WHERE cm.clan_id = ?
    ORDER BY cm.role DESC, cm.contributes DESC
  `).all(clanId);
}

function getClanInfo(clanId) {
  return db.db.prepare('SELECT * FROM clans WHERE id = ?').get(clanId) || null;
}

// ---------- Clan Commands ----------

clanCommands.clan = async (msg, args) => {
  const rawAction = args.length ? String(args[0] || '').toLowerCase() : '';
  const bankAlias = { dep: 'bank', deposit: 'bank', wit: 'bank', withdraw: 'bank' };
  const action = bankAlias[rawAction] || rawAction;
  if (bankAlias[rawAction]) args = ['bank', rawAction, ...args.slice(1)];
  const u = eco.get(msg.author.id);
  const userClan = getClan(msg.author.id);

  switch (action) {
    case '':
    case 'hub': {
      return require('./clan-hub').startClanHub(msg);
    }

    case 'create': {
      if (userClan) return replies.err(msg, 'You are already in a clan!');
      const raw = args.slice(1).join(' ').trim();
      if (!raw) return replies.err(msg, 'Usage: .clan create <name> [tag]');
      const parts = raw.split(/\s+/);
      const last = parts[parts.length - 1];
      let name, tag;
      if (parts.length > 1 && /^[A-Za-z0-9]{2,6}$/.test(last)) {
        tag = last.toUpperCase();
        name = parts.slice(0, -1).join(' ');
      } else {
        name = raw;
        tag = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4);
      }
      if (name.length < 2) return replies.err(msg, 'Clan name must be at least 2 characters.');
      if (tag.length < 2) {
        return replies.err(msg, 'Clan tag must be 2–6 letters/numbers (e.g. `.clan create Moonlight MLE`).');
      }
      if (!eco.takeCash(msg.author.id, config.clanCreateCost, 'clan_create', name)) {
        return replies.err(msg, `Need **${money(config.clanCreateCost)}** to create a clan.`);
      }
      try {
        const result = db.db.prepare(
          `INSERT INTO clans (name, tag, owner_id, created_at) VALUES (?, ?, ?, ?)`
        ).run(name, tag, msg.author.id, Date.now());
        const clanId = result.lastInsertRowid;
        db.db.prepare(
          `INSERT INTO clan_members (user_id, clan_id, role, joined_at) VALUES (?, ?, 'owner', ?)`
        ).run(msg.author.id, clanId, Date.now());
        db.logAdmin(msg.author.id, 'clan_create', `${name} [${tag}] cost=${config.clanCreateCost}`);
        return replies.ok(msg, `🏛️ Clan **${name}** [${tag}] created successfully!`);
      } catch (e) {
        eco.mint(msg.author.id, config.clanCreateCost, 'refund', 'clan create failed');
        return replies.err(msg, 'Failed to create clan. Tag may already be taken.');
      }
    }

    case 'join': {
      const tag = args[1];
      if (!tag) return replies.err(msg, 'Usage: .clan join <tag>');
      if (userClan) return replies.err(msg, 'You are already in a clan!');
      const clan = db.db.prepare('SELECT * FROM clans WHERE tag = ?').get(tag.toUpperCase());
      if (!clan) return replies.err(msg, 'Clan not found.');
      const members = getClanMembers(clan.id);
      if (members.length >= config.clanMaxMembers) {
        return replies.err(msg, 'Clan is full.');
      }
      db.db.prepare(
        `INSERT INTO clan_members (user_id, clan_id, role, joined_at) VALUES (?, ?, 'member', ?)`
      ).run(msg.author.id, clan.id, Date.now());
      db.logAdmin(msg.author.id, 'clan_join', `joined ${clan.name} [${clan.tag}]`);
      return replies.ok(msg, `✅ You joined **${clan.name}** [${clan.tag}]!`);
    }

    case 'leave': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      if (userClan.owner_id === msg.author.id) {
        const members = getClanMembers(userClan.id);
        if (members.length > 1) {
          return replies.err(msg, 'Transfer clan ownership first with .clan transfer @user before leaving.');
        }
      }
      db.db.prepare('DELETE FROM clan_members WHERE user_id = ?').run(msg.author.id);
      if (userClan.owner_id === msg.author.id) {
        db.db.prepare('DELETE FROM clans WHERE id = ?').run(userClan.id);
        db.logAdmin(msg.author.id, 'clan_disband', `${userClan.name} [${userClan.tag}]`);
        return replies.ok(msg, `🏛️ Clan **${userClan.name}** disbanded.`);
      }
      db.logAdmin(msg.author.id, 'clan_leave', `left ${userClan.name} [${userClan.tag}]`);
      return replies.ok(msg, `✅ You left **${userClan.name}** [${userClan.tag}]!`);
    }

    case 'info': {
      if (!userClan) {
        return replies.err(msg, 'You are not in a clan. Use .clan create to start one.');
      }
      const members = getClanMembers(userClan.id);
      const perks = clanProgress.clanPerks(userClan.level);
      const quest = clanProgress.clanQuestInfo(userClan.id, userClan.level);
      const embed = new EmbedBuilder()
        .setTitle(`🏛️ ${userClan.name} [${userClan.tag}] — Clan Banner`)
        .setColor(0xF5A623)
        .setDescription(members.slice(0, 10).map(m => `<@${m.user_id}>`).join(', ') || '')
        .setFooter({ text: 'Use .clan help for commands' });
      try {
        let ownerUser = null;
        if (msg.client && msg.client.users && msg.client.users.fetch) {
          try { ownerUser = await msg.client.users.fetch(userClan.owner_id); } catch (_) { /* fallback */ }
        }
        const png = clanCard.renderClanCard({
          name: userClan.name, tag: userClan.tag,
          ownerName: (ownerUser && (ownerUser.displayName || ownerUser.username)) || `USER ${String(userClan.owner_id).slice(-4)}`,
          level: userClan.level, xp: userClan.xp, xpNeeded: clanProgress.xpForLevel(userClan.level),
          bank: userClan.bank, memberCount: members.length,
          power: Math.floor(Number(userClan.level) * 100 + (Number(userClan.bank) || 0) / 10000 + members.length * 20),
          warCooldownUntil: userClan.war_cooldown_until, warReady: !(Number(userClan.war_cooldown_until) > Date.now()),
          ambushCooldownUntil: userClan.ambush_cooldown_until, ambushReady: !(Number(userClan.ambush_cooldown_until) > Date.now()),
          perks, quest,
          logo: clanLogo.parseLogo(userClan),
          logoImage: clanLogo.loadUploadImage(userClan.id),
          members: members.map(m => ({ user_id: m.user_id, role: m.role, contributes: m.contributes,
            name: (msg.client && msg.client.users && msg.client.users.cache && msg.client.users.cache.get(m.user_id)
              && msg.client.users.cache.get(m.user_id).username) || null }))
        });
        const mentions = members.slice(0, 10).map(m => `<@${m.user_id}>`).join(', ');
        const token = require('./card-store').putCard(png);
        const url = token ? (require('./card-store').cardUrl(token) || `http://78.154.103.58:9329/cards/${token}.png`) : null;
        if (url) {
          embed.setImage(url);
          return replies.embed(msg, embed);
        }
        return msg.reply({
          content: `**${userClan.name} [${userClan.tag}]**${mentions ? ` · ${mentions}` : ''}`,
          files: [new AttachmentBuilder(png, { name: 'clan-card.png' })]
        });
      } catch (e) {
        console.error('clan card render failed:', e.message);
      }
      return replies.embed(msg, embed);
    }

    case 'bank': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      const clan = getClanInfo(userClan.id);
      const action2 = String(args[1] || 'status').toLowerCase();
      const isDeposit = action2 === 'dep' || action2 === 'deposit';
      const isWithdraw = action2 === 'wit' || action2 === 'withdraw';
      const rawAmt = String(args[2] || '').toLowerCase();
      if (isDeposit) {
        const amt = rawAmt === 'all' ? Math.floor(Number(u.cash) || 0) : parseInt(rawAmt, 10);
        if (!amt || amt <= 0 || amt > u.cash) {
          return replies.err(msg, `Usage: .clan dep <amount|all> (max ${money(u.cash)})`);
        }
        u.cash -= amt;
        eco.save(u);
        db.db.prepare('UPDATE clans SET bank = bank + ? WHERE id = ?').run(amt, userClan.id);
        clanProgress.logClanLedger(userClan.id, msg.author.id, 'deposit', amt, rawAmt === 'all' ? 'all' : '');
        db.logAdmin(msg.author.id, 'clan_bank_deposit', `clan=${userClan.id} amount=${amt}`);
        return replies.ok(msg, `💰 Deposited **${money(amt)}** into **${userClan.name}** bank!`);
      }
      if (isWithdraw) {
        const amt = rawAmt === 'all' ? Math.floor(Number(clan.bank) || 0) : parseInt(rawAmt, 10);
        if (!amt || amt <= 0) return replies.err(msg, 'Usage: .clan wit <amount|all>');
        if (clan.owner_id !== msg.author.id) return replies.err(msg, 'Only clan owner can withdraw.');
        if (amt > clan.bank) return replies.err(msg, 'Not enough in clan bank.');
        db.db.prepare('UPDATE clans SET bank = bank - ? WHERE id = ?').run(amt, userClan.id);
        eco.mint(msg.author.id, amt, 'clan_bank_withdraw', 'clan bank');
        clanProgress.logClanLedger(userClan.id, msg.author.id, 'withdraw', -amt, rawAmt === 'all' ? 'all' : '');
        db.logAdmin(msg.author.id, 'clan_bank_withdraw', `clan=${userClan.id} amount=${amt}`);
        return replies.ok(msg, `💸 Withdrew **${money(amt)}** from **${userClan.name}** bank!`);
      }
      return replies.embed(msg, new EmbedBuilder()
        .setTitle(`🏦 Clan Bank — ${userClan.name}`)
        .setColor(0xF5A623)
        .setDescription(`**Balance:** ${money(clan.bank)}\n\nUse \`.clan dep <amount|all>\` to add funds.\nOwner can withdraw with \`.clan wit <amount|all>\`.`)
      );
    }

    case 'transfer': {
      if (!userClan || userClan.owner_id !== msg.author.id) {
        return replies.err(msg, 'Only clan owner can transfer ownership.');
      }
      const id = mentionedId(args[1] || '');
      if (!id) return replies.err(msg, 'Usage: .clan transfer @user');
      if (id === msg.author.id) return replies.err(msg, 'Cannot transfer to yourself.');
      const member = getClanMembers(userClan.id).find(m => m.user_id === id);
      if (!member) return replies.err(msg, 'That user is not in your clan.');
      db.db.prepare(`UPDATE clans SET owner_id = ? WHERE id = ?`).run(id, userClan.id);
      db.db.prepare(`UPDATE clan_members SET role = 'owner' WHERE user_id = ? AND clan_id = ?`).run(id, userClan.id);
      db.db.prepare(`UPDATE clan_members SET role = 'member' WHERE user_id = ? AND clan_id = ?`).run(msg.author.id, userClan.id);
      db.logAdmin(msg.author.id, 'clan_transfer', `clan=${userClan.id} new_owner=${id}`);
      return replies.ok(msg, `👑 Clan ownership transferred to <@${id}>!`);
    }

    case 'kick': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      const isOwner = userClan.owner_id === msg.author.id;
      if (!isOwner && userClan.role !== 'officer') {
        return replies.err(msg, 'Only the clan owner or officers can kick members.');
      }
      const id = mentionedId(args[1] || '');
      if (!id) return replies.err(msg, 'Usage: .clan kick @user');
      if (id === msg.author.id) return replies.err(msg, 'You cannot kick yourself. Use .clan leave.');
      const member = getClanMembers(userClan.id).find(m => m.user_id === id);
      if (!member) return replies.err(msg, 'That user is not in your clan.');
      if (member.role === 'owner') return replies.err(msg, 'You cannot kick the clan owner.');
      if (member.role === 'officer' && !isOwner) return replies.err(msg, 'Only the clan owner can kick officers.');
      db.db.prepare('DELETE FROM clan_members WHERE user_id = ? AND clan_id = ?').run(id, userClan.id);
      db.logAdmin(msg.author.id, 'clan_kick', `clan=${userClan.id} kicked=${id}`);
      return replies.ok(msg, `👢 Kicked <@${id}> from **${userClan.name}**.`);
    }

    case 'officer': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      if (userClan.owner_id !== msg.author.id) {
        return replies.err(msg, 'Only the clan owner can promote or demote officers.');
      }
      const id = mentionedId(args[1] || '');
      if (!id) return replies.err(msg, 'Usage: .clan officer @user');
      const member = getClanMembers(userClan.id).find(m => m.user_id === id);
      if (!member) return replies.err(msg, 'That user is not in your clan.');
      if (member.role === 'owner') return replies.err(msg, 'The clan owner is already the leader.');
      const promote = member.role !== 'officer';
      db.db.prepare('UPDATE clan_members SET role = ? WHERE user_id = ? AND clan_id = ?')
        .run(promote ? 'officer' : 'member', id, userClan.id);
      db.logAdmin(msg.author.id, promote ? 'clan_officer_promote' : 'clan_officer_demote', `clan=${userClan.id} user=${id}`);
      return replies.ok(msg, promote
        ? `👮 <@${id}> is now an officer of **${userClan.name}**.`
        : `👤 <@${id}> is now a regular member of **${userClan.name}**.`);
    }

    case 'wars': {
      const sub = (args[1] || '').toLowerCase();
      if (!sub || sub === 'list') {
        const wars = userClan
          ? db.db.prepare(`SELECT w.*, a.name AS a_name, a.tag AS a_tag, b.name AS b_name, b.tag AS b_tag
              FROM clan_wars w JOIN clans a ON a.id = w.clan_a_id JOIN clans b ON b.id = w.clan_b_id
              WHERE (w.clan_a_id = ? OR w.clan_b_id = ?) AND w.status IN ('pending','active')
              ORDER BY w.id DESC LIMIT 15`).all(userClan.id, userClan.id)
          : db.db.prepare(`SELECT w.*, a.name AS a_name, a.tag AS a_tag, b.name AS b_name, b.tag AS b_tag
              FROM clan_wars w JOIN clans a ON a.id = w.clan_a_id JOIN clans b ON b.id = w.clan_b_id
              WHERE w.status IN ('pending','active') ORDER BY w.id DESC LIMIT 15`).all();
        const lines = wars.map(w =>
          `⚔️ **${w.a_name}** [${w.a_tag}] vs **${w.b_name}** [${w.b_tag}] — ${w.status} · since <t:${Math.floor((w.started_at || 0) / 1000)}:R>`);
        return replies.embed(msg, baseEmbed('⚔️ Clan Wars',
          lines.join('\n') || 'No active clan wars. Declare one with `.clan wars <clan tag>`.', 0xe74c3c));
      }
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      if (userClan.owner_id !== msg.author.id && userClan.role !== 'officer') {
        return replies.err(msg, 'Only the clan owner or officers can declare war.');
      }
      const targetClan = db.db.prepare('SELECT * FROM clans WHERE tag = ?').get(sub.toUpperCase());
      if (!targetClan) return replies.err(msg, 'Target clan not found.');
      if (targetClan.id === userClan.id) return replies.err(msg, 'Cannot declare war on your own clan.');
      const existing = db.db.prepare(`SELECT * FROM clan_wars
        WHERE status IN ('pending','active') AND ((clan_a_id = ? AND clan_b_id = ?) OR (clan_a_id = ? AND clan_b_id = ?))`)
        .get(userClan.id, targetClan.id, targetClan.id, userClan.id);
      if (existing) {
        const article = existing.status === 'active' ? 'an' : 'a';
        return replies.err(msg, `You already have ${article} ${existing.status} war with **${targetClan.name}**.`);
      }
      db.db.prepare(`INSERT INTO clan_wars (clan_a_id, clan_b_id, status, started_at) VALUES (?, ?, 'active', ?)`)
        .run(userClan.id, targetClan.id, Date.now());
      db.logAdmin(msg.author.id, 'clan_war_declare', `${userClan.tag} vs ${targetClan.tag}`);
      return replies.embed(msg, baseEmbed('⚔️ War Declared!',
        `**${userClan.name}** [${userClan.tag}] declared war on **${targetClan.name}** [${targetClan.tag}]!\nView wars with \`.clan wars list\`.`, 0xe74c3c));
    }

    case 'ambush': {
      return clanAmbush.startAmbush(msg, args[1]);
    }

    case 'edit': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      if (userClan.owner_id !== msg.author.id) return replies.err(msg, 'Only the clan owner can edit the clan.');
      const name = String(args[1] || '').trim().slice(0, 40);
      const tag = args[2] ? String(args[2]).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : userClan.tag;
      if (name.length < 2) return replies.err(msg, 'Usage: `.clan edit <name> [tag]` (name must be 2–40 characters).');
      if (tag.length < 2) return replies.err(msg, 'Clan tag must be 2–6 letters/numbers.');
      const dupName = db.db.prepare('SELECT id FROM clans WHERE lower(name) = lower(?) AND id != ?').get(name, userClan.id);
      if (dupName) return replies.err(msg, `A clan named "${name}" already exists.`);
      const dupTag = db.db.prepare('SELECT id FROM clans WHERE upper(tag) = ? AND id != ?').get(tag, userClan.id);
      if (dupTag) return replies.err(msg, `Tag [${tag}] is already taken.`);
      db.db.prepare('UPDATE clans SET name = ?, tag = ? WHERE id = ?').run(name, tag, userClan.id);
      db.logAdmin(msg.author.id, 'clan_edit', `clan=${userClan.id} ${userClan.name}[${userClan.tag}] -> ${name}[${tag}]`);
      return replies.ok(msg, `✏️ Clan updated to **${name}** [${tag}]! Type \`.clan\` to see your new banner.`);
    }

    case 'logo': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      const current = clanLogo.parseLogo(userClan);
      const first = Number(userClan.logo_changes) === 0;
      const cost = first ? 0 : clanLogo.LOGO_CHANGE_COST;
      const sub = String(args[1] || '').toLowerCase();
      if (!sub && !(msg.attachments && msg.attachments.size)) {
        return replies.embed(msg, new EmbedBuilder()
          .setTitle(`🖼️ Clan Crest — ${userClan.name} [${userClan.tag}]`)
          .setColor(0xf5a623)
          .setDescription(
            `**Current crest:** ${clanLogo.describeLogo(current)}\n` +
            `**Next change:** ${cost ? money(cost) : 'FREE (first logo)'}\n\n` +
            '**Owner only** — attach a PNG or use:\n' +
            '`.clan logo` (with PNG attached) · `.clan logo https://…/logo.png`\n' +
            '`.clan logo preset <ringTier> <letters> <#hex>` (e.g. `.clan logo preset diamond BH #9fe8ff`)\n' +
            '`.clan logo clear` — back to your level ring\n' +
            `Available ring tiers: ${ringAssets.RING_DEFS.map(r => r.tier).join(', ')}`
          )
        );
      }
      if (userClan.owner_id !== msg.author.id) {
        return replies.err(msg, 'Only the clan owner can change the clan crest.');
      }
      if (sub === 'clear') {
        if (!current) return replies.err(msg, 'Your clan is already using the default level ring.');
        if (cost > 0 && u.cash < cost) return replies.err(msg, `Need **${money(cost)}** to change your crest.`);
        if (cost > 0 && !eco.takeCash(msg.author.id, cost, 'clan_logo', 'clear logo')) return replies.err(msg, 'Not enough cash.');
        clanLogo.clearLogo(userClan.id);
        db.db.prepare('UPDATE clans SET logo_changes = logo_changes + 1 WHERE id = ?').run(userClan.id);
        db.logAdmin(msg.author.id, 'clan_logo_clear', `clan=${userClan.id} cost=${cost}`);
        return replies.ok(msg, `🖼️ Clan crest cleared — back to your level ring.${cost ? ` (${money(cost)})` : ' (free first change)'}`);
      }
      if (cost > 0 && u.cash < cost) return replies.err(msg, `Need **${money(cost)}** to change your crest (first logo is free).`);
      let logo = null;
      try {
        const att = msg.attachments && msg.attachments.first && msg.attachments.first();
        if (att) logo = await clanLogo.setLogoFromImage(userClan.id, att.url || att);
        else if (/^https?:\/\//i.test(sub)) logo = await clanLogo.setLogoFromImage(userClan.id, args[1]);
        else if (sub === 'preset') logo = clanLogo.setLogoPreset(userClan.id, {
          tier: args[2] || '', letters: args[3] || '', color: args[4] || '#e8bf6a'
        });
        else return replies.err(msg, 'Attach a PNG, paste an http(s) PNG URL, or use `preset <tier> <letters> <#hex>` / `clear`.');
      } catch (err) {
        return replies.err(msg, err.message);
      }
      if (cost > 0 && !eco.takeCash(msg.author.id, cost, 'clan_logo', 'change logo')) {
        return replies.err(msg, `Need **${money(cost)}** to change your crest.`);
      }
      db.db.prepare('UPDATE clans SET logo = ?, logo_changes = logo_changes + 1 WHERE id = ?')
        .run(JSON.stringify(logo), userClan.id);
      db.logAdmin(msg.author.id, 'clan_logo_set', `clan=${userClan.id} kind=${logo.kind} cost=${cost}`);
      return replies.ok(msg, `🖼️ Clan crest updated (${clanLogo.describeLogo(logo)})! ${cost ? `Paid ${money(cost)}.` : 'First logo was free — future changes cost 25,000$.'} Type \`.clan\` to see your new banner.`);
    }

    case 'quest': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      const quest = clanProgress.clanQuestInfo(userClan.id, userClan.level);
      if (!quest) return replies.err(msg, 'No weekly clan quest available.');
      const reward = `**+${quest.reward_xp} Clan XP** · **${money(quest.reward_bank)}** to clan bank`;
      return replies.embed(msg, new EmbedBuilder()
        .setTitle(`📋 Weekly Clan Quest — ${userClan.name} [${userClan.tag}]`)
        .setColor(quest.claimed ? 0x2ecc71 : 0x5865f2)
        .setDescription(
          `**Objective:** ${quest.kind.toUpperCase()} ${quest.progress}/${quest.target}\n` +
          bar(quest.progress, quest.target, 18) + '\n' +
          `**Reward:** ${reward}\n` +
          `**Status:** ${quest.claimed ? `✅ Completed · Next quest in **${fmtDuration(quest.next_in_ms)}**` : 'Active — next quest starts 24h after completion'}\n` +
          'Every member adds progress with `.clan work`, `.clan daily`, `.clan fish`, `.work`, `.quest`, `.daily`, `.mine`, `.fish`, `.crime`!'
        )
      );
    }

    case 'work':
    case 'daily': {
      if (!userClan) return replies.err(msg, 'You are not in a clan. Use `.clan create` or `.clan join`.');
      const isWork = action === 'work';
      const key = isWork ? 'clanwork' : 'clandaily';
      const cd = isWork ? config.workCooldown : config.dailyCooldown;
      const settings = clanProgress.clanRewardSettings();
      const amt = randInt(
        isWork ? settings.clanWorkMin : settings.clanDailyMin,
        isWork ? settings.clanWorkMax : settings.clanDailyMax
      );
      const left = eco.onCooldown(u, key, cd);
      if (left) return replies.embed(msg, baseEmbed(isWork ? '⏳ Clan Work Cooldown' : '⏳ Clan Daily Cooldown',
        `Wait **${fmtDuration(left)}** before your next \`.clan ${action}\`.`, 0xf5a623));
      eco.mint(msg.author.id, amt, 'clan_' + action, `${userClan.name} ${action}`);
      try { clanProgress.awardClanProgress(msg.author.id, isWork ? 'work' : 'daily', amt); } catch (_) { /* ignore */ }
      const fresh = eco.get(msg.author.id);
      eco.setCooldown(fresh, key);
      eco.save(fresh);
      return replies.embed(msg, baseEmbed(
        isWork ? '💼 Clan Work' : '☀️ Clan Daily',
        `You earned **${money(amt)}** for **${userClan.name}** [${userClan.tag}]!\n` +
        `Clan XP, contribution and shared bank bonus applied. Next \`.clan ${action}\` in **${fmtDuration(cd)}**.`,
        0xf5a623));
    }

    case 'fish': {
      if (!userClan) return replies.err(msg, 'You are not in a clan. Use `.clan create` or `.clan join`.');
      const left = eco.onCooldown(u, 'clanfish', 30 * 60 * 1000);
      if (left) return replies.embed(msg, baseEmbed('⏳ Clan Fish Cooldown', `Wait **${fmtDuration(left)}** before your next \`.clan fish\`.`, 0xf5a623));
      const settings = clanProgress.clanRewardSettings();
      const amt = randInt(settings.clanFishMin, settings.clanFishMax);
      eco.mint(msg.author.id, amt, 'clan_fish', `${userClan.name} fishing`);
      try { clanProgress.awardClanProgress(msg.author.id, 'fish', amt); } catch (_) { /* ignore */ }
      const fresh = eco.get(msg.author.id);
      eco.setCooldown(fresh, 'clanfish');
      eco.save(fresh);
      return replies.embed(msg, baseEmbed('🎣 Clan Fish',
        `You caught **${money(amt)}** worth of fish for **${userClan.name}** [${userClan.tag}]!\n` +
        `Clan XP, contribution, shared bank bonus and weekly quest progress applied. Next \`.clan fish\` in **30m**.`,
        0x5865f2));
    }

    case 'ledger': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      const rows = clanProgress.getClanLedger(userClan.id, 15);
      const lines = rows.map(r =>
        `${r.amount >= 0 ? '＋' : '－'}${money(Math.abs(r.amount))} · **${r.kind}**${r.user_id ? ` <@${r.user_id}>` : ''} · <t:${Math.floor(r.time / 1000)}:R>`
      );
      return replies.embed(msg, baseEmbed(`📜 ${userClan.name} Ledger`,
        lines.join('\n') || 'No clan income recorded yet — deposit, work, fish, rob or ambush to fill the ledger.',
        0xF5A623));
    }

    case 'help': {
      const embed = new EmbedBuilder()
        .setTitle('🏛️ Clan Commands')
        .setColor(0xf0b232)
        .setDescription(
          '.clan create <name> [tag] — Create a clan\n' +
          '.clan join <tag> — Join a clan\n' +
          '.clan leave — Leave your clan\n' +
          '.clan info — View clan details\n' +
          '.clan bank deposit <amt> — Deposit to clan bank\n' +
          '.clan bank withdraw <amt> — Owner: withdraw from clan bank\n' +
          '.clan transfer @user — Owner: transfer ownership\n' +
          '.clan kick @user — Officer/Owner: kick member\n' +
          '.clan officer @user — Owner: promote/demote officer\n' +
          '.clan wars — Declare war on another clan\n' +
          '.clan wars list — View active wars\n' +
          '.clan rob <tag> — Officer/Owner: rob another clan\n' +
          '.clan quest — View this week\'s clan quest\n' +
          '.clan work — Earn clan work reward (adds Clan XP)\n' +
          '.clan daily — Claim clan daily reward (adds Clan XP)\n' +
          '.clan fish — Catch fish for cash + Clan XP (30 min)\n' +
          '.clan dep <amt|all> — Deposit to clan bank · .clan wit <amt|all> — Owner withdraw\n' +
          '.clan ledger — View clan income & spend history\n' +
          '.clan logo [PNG|URL|preset|clear] — Owner: customise clan crest\n' +
          '.clan edit <name> [tag] — Owner: rename clan / change tag\n' +
          '.clan ambush [1|2|3] — Royal Caravan Ambush raid (2-5 raiders)\n'
        );
      return replies.embed(msg, embed);
    }

    case 'rob': {
      const tag = args[1];
      if (!tag) return replies.err(msg, 'Usage: .clan rob <tag>');
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      if (userClan.owner_id !== msg.author.id && userClan.role !== 'officer') {
        return replies.err(msg, 'Only clan owner or officers can rob other clans.');
      }

      const targetClan = db.db.prepare('SELECT * FROM clans WHERE tag = ?').get(tag.toUpperCase());
      if (!targetClan) return replies.err(msg, 'Target clan not found.');
      if (targetClan.id === userClan.id) return replies.err(msg, 'Cannot rob your own clan.');
      if (targetClan.bank <= 0) return replies.err(msg, 'Target clan has no banked money to rob.');

      // Check war cooldown
      const now = Date.now();
      if (userClan.war_cooldown_until > now) {
        return replies.err(msg, `Your clan is on cooldown. Try again in ${fmtDuration(userClan.war_cooldown_until - now)}.`);
      }

      // Calculate take amount (10-30% + level-scaled clan rob bonus)
      const perks = clanProgress.clanPerks(userClan.level);
      const robPct = Math.floor(randInt(10, 30) * (1 + perks.robBonusPct / 100));
      const takeAmt = Math.floor(targetClan.bank * robPct / 100);
      if (takeAmt <= 0) return replies.err(msg, 'Nothing to steal.');

      // Success chance (60% base)
      const successChance = 0.60;
      const success = Math.random() < successChance;

      // Set cooldown regardless of outcome
      db.db.prepare('UPDATE clans SET war_cooldown_until = ? WHERE id = ?')
        .run(now + config.clanWarCooldownMs, userClan.id);

      if (!success) {
        // Failed robbery - fine the attacking clan
        const fine = Math.floor(userClan.bank * 0.1);
        if (fine > 0) {
          db.db.prepare('UPDATE clans SET bank = bank - ? WHERE id = ?').run(fine, userClan.id);
          clanProgress.logClanLedger(userClan.id, msg.author.id, 'clan_rob_loss', -fine, targetClan.tag);
        }
        return replies.embed(msg, new EmbedBuilder()
          .setTitle('⚔️ Clan Robbery Failed!')
          .setColor(0xe74c3c)
          .setDescription(
            `Your clan attempted to rob **${targetClan.name}** [${targetClan.tag}] but failed!\n` +
            `Fine paid: ${money(fine)}\n` +
            `Clan war cooldown: 24 hours.`
          )
        );
      }

      // Successful robbery - transfer funds
      db.db.prepare('UPDATE clans SET bank = bank - ? WHERE id = ?').run(takeAmt, targetClan.id);
      db.db.prepare('UPDATE clans SET bank = bank + ? WHERE id = ?').run(takeAmt, userClan.id);

      db.logAdmin(msg.author.id, 'clan_rob', `robbed ${targetClan.id} for ${takeAmt}`);
      clanProgress.logClanLedger(userClan.id, msg.author.id, 'clan_rob_win', takeAmt, targetClan.tag);
      clanProgress.logClanLedger(targetClan.id, msg.author.id, 'clan_rob_loss', -takeAmt, userClan.tag);
      try { clanProgress.advanceQuest(userClan.id, 'clan_rob_win', 0, userClan.level); } catch (_) { /* ignore */ }

      return replies.embed(msg, new EmbedBuilder()
        .setTitle('⚔️ Clan Robbery Successful!')
        .setColor(0x2ecc71)
        .setDescription(
          `Your clan robbed **${targetClan.name}** [${targetClan.tag}]!\n` +
          `Loot stolen: **${money(takeAmt)}**\n` +
          `Cooldown: 24 hours before next clan war action.`
        )
      );
    }

    default:
      return replies.err(msg, 'Unknown clan action. Use .clan help.');
  }
};

// Alias
clanCommands.clans = clanCommands.clan;

module.exports = clanCommands;
