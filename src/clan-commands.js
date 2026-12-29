const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const {
  money, mentionedId, isAdmin, baseEmbed, fmtDuration, clamp, randInt
} = require('./utils');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const clanCommands = {};

const replies = {
  err: (msg, text) => msg.reply({ content: `❌ ${text}` }),
  ok: (msg, text) => msg.reply({ content: text }),
  embed: (msg, embed) => msg.reply({ embeds: [embed] })
};

// ---------- Clan Database Helpers ----------

function getClan(userId) {
  const row = db.db.prepare(`
    SELECT c.* FROM clans c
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
  const action = args[0] || 'info';
  const u = eco.get(msg.author.id);
  const userClan = getClan(msg.author.id);

  switch (action) {
    case 'create': {
      if (userClan) return replies.err(msg, 'You are already in a clan!');
      const name = args[1];
      const tag = args[2] || name.slice(0, 4);
      if (!name) return replies.err(msg, 'Usage: .clan create <name> [tag]');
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
        eco.save(u);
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
      const embed = new EmbedBuilder()
        .setTitle(`🏛️ ${userClan.name} [${userClan.tag}]`)
        .setColor(0xf0b232)
        .addFields(
          { name: '👑 Owner', value: `<@${userClan.owner_id}>`, inline: true },
          { name: '🏦 Level', value: `${userClan.level}`, inline: true },
          { name: '💰 Bank', value: money(userClan.bank), inline: true },
          { name: '👥 Members', value: `${members.length}/${config.clanMaxMembers}`, inline: true },
          { name: '⭐ XP', value: `${userClan.xp}`, inline: true },
          { name: '🔥 War Cooldown', value: userClan.war_cooldown_until > Date.now()
            ? `ends in ${fmtDuration(userClan.war_cooldown_until - Date.now())}`
            : 'Ready', inline: true }
        )
        .setDescription(members.map(m =>
          `${m.role === 'owner' ? '👑' : m.role === 'officer' ? '👮' : '👤'} **<@${m.user_id}>**`
        ).join('\n'))
        .setFooter({ text: 'Use .clan help for commands' });
      return replies.embed(msg, embed);
    }

    case 'bank': {
      if (!userClan) return replies.err(msg, 'You are not in a clan.');
      const clan = getClanInfo(userClan.id);
      const action2 = args[1] || 'status';
      if (action2 === 'deposit') {
        const amt = parseInt(args[2]);
        if (!amt || amt <= 0 || amt > u.cash) {
          return replies.err(msg, `Usage: .clan bank deposit <amount> (max ${money(u.cash)})`);
        }
        u.cash -= amt;
        eco.save(u);
        db.db.prepare('UPDATE clans SET bank = bank + ? WHERE id = ?').run(amt, userClan.id);
        db.logAdmin(msg.author.id, 'clan_bank_deposit', `clan=${userClan.id} amount=${amt}`);
        return replies.ok(msg, `💰 Deposited **${money(amt)}** into clan bank!`);
      }
      if (action2 === 'withdraw') {
        const amt = parseInt(args[2]);
        if (!amt || amt <= 0) return replies.err(msg, 'Usage: .clan bank withdraw <amount>');
        if (clan.owner_id !== msg.author.id) return replies.err(msg, 'Only clan owner can withdraw.');
        if (amt > clan.bank) return replies.err(msg, 'Not enough in clan bank.');
        db.db.prepare('UPDATE clans SET bank = bank - ? WHERE id = ?').run(amt, userClan.id);
        eco.mint(msg.author.id, amt, 'clan_bank_withdraw', 'clan bank');
        db.logAdmin(msg.author.id, 'clan_bank_withdraw', `clan=${userClan.id} amount=${amt}`);
        return replies.ok(msg, `💸 Withdrew **${money(amt)}** from clan bank!`);
      }
      return replies.embed(msg, new EmbedBuilder()
        .setTitle(`🏦 Clan Bank — ${userClan.name}`)
        .setColor(0x5865f2)
        .setDescription(`**Balance:** ${money(clan.bank)}\n\nUse .clan bank deposit <amount> to add funds.\nOwner can withdraw with .clan bank withdraw <amount>.`)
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
          '.clan officer @user — Officer/Owner: promote to officer\n' +
          '.clan wars — Declare war on another clan\n' +
          '.clan wars list — View active wars\n' +
          '.clan rob @clan — Rob another clan (Owner only)\n'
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

      // Calculate take amount (10-30% + clan rob bonus)
      const robPct = Math.floor(randInt(10, 30) * (1 + config.clanRobBonusPct / 100));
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
