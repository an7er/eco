const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const {
  money, mentionedId, fmtDuration
} = require('./utils');
const { EmbedBuilder } = require('discord.js');

const marriageCommands = {};

const replies = {
  err: (msg, text) => msg.reply({ content: `❌ ${text}` }),
  ok: (msg, text) => msg.reply({ content: text }),
  embed: (msg, embed) => msg.reply({ embeds: [embed] })
};

// Ring tiers and prices (matches shop items in db.js)
const RING_TIERS = {
  'simple':   { name: 'Simple Band', price: 50000,   emoji: '💍' },
  'silver':   { name: 'Silver Band', price: 100000,  emoji: '🥈' },
  'gold':     { name: 'Gold Band',   price: 500000,  emoji: '🏆' },
  'diamond':  { name: 'Diamond Ring', price: 2000000, emoji: '💎' },
  'emerald':  { name: 'Emerald Ring', price: 10000000, emoji: '🟢' },
  'ruby':     { name: 'Ruby Ring',   price: 25000000, emoji: '🔴' },
  'sapphire': { name: 'Sapphire Ring', price: 50000000, emoji: '🔵' },
  'eternal':  { name: 'Eternal Ring', price: 100000000, emoji: '♾️' }
};

function getSpouse(userId) {
  return db.db.prepare('SELECT spouse_id FROM marriages WHERE user_id = ?').get(userId)?.spouse_id || null;
}

function hasRing(u) {
  const items = u.inventory && u.inventory.items ? u.inventory.items : [];
  return items.some(item => typeof item === 'object' && item.type === 'ring') ||
    items.some(item => typeof item === 'string' && item.startsWith('ring:'));
}

function getRingTier(u) {
  const items = u.inventory && u.inventory.items ? u.inventory.items : [];
  for (const item of items) {
    if (typeof item === 'object' && item.type === 'ring' && item.tier) return item.tier;
    if (typeof item === 'string') {
      const m = /^ring:(.+)$/.exec(item);
      if (m) return m[1];
    }
  }
  return null;
}

marriageCommands.marry = async (msg, args) => {
  const id = mentionedId(args[0] || '');
  if (!id) return replies.err(msg, 'Usage: .marry @user');
  if (id === msg.author.id) return replies.err(msg, 'You cannot marry yourself.');
  const u = eco.get(msg.author.id);
  const spouse = getSpouse(msg.author.id);
  if (spouse) return replies.err(msg, `You are already married to <@${spouse}>. Use .divorce first.`);
  const targetSpouse = getSpouse(id);
  if (targetSpouse) return replies.err(msg, `That user is already married to <@${targetSpouse}>.`);

  // Require a ring item in inventory
  if (!hasRing(u)) {
    return replies.err(msg,
      `You need to buy a wedding ring first from .shop!\n` +
      `Rings: Simple 50k · Silver 100k · Gold 500k · Diamond 2M · Emerald 10M · Ruby 25M · Sapphire 50M · Eternal 100M\n` +
      `Then type .marry @user again.`
    );
  }

  const ringTier = getRingTier(u) || 'simple';
  const ring = RING_TIERS[ringTier] || RING_TIERS.simple;

  if (u.cash < config.marriageCost) {
    return replies.err(msg, `Need **${money(config.marriageCost)}** to marry.`);
  }

  // Charge and consume the ring on the same fresh user object, then save once
  // (using a stale object after takeCash would silently refund the cost).
  u.cash -= config.marriageCost;
  u.inventory.items = u.inventory.items.filter(item => {
    if (typeof item === 'object' && item.type === 'ring' && item.tier === ringTier) return false;
    if (typeof item === 'string' && item === `ring:${ringTier}`) return false;
    return true;
  });
  eco.save(u);

  try {
    db.db.prepare(`INSERT INTO marriages (user_id, spouse_id, married_at) VALUES (?, ?, ?), (?, ?, ?)`)
      .run(msg.author.id, id, Date.now(), id, msg.author.id, Date.now());
    db.logAdmin(msg.author.id, 'marry', `married ${id} ring=${ringTier} cost=${config.marriageCost}`);
    return replies.ok(msg, `💍 You married <@${id}> with a ${ring.emoji} **${ring.name}**! Congratulations!`);
  } catch (e) {
    // Refund the cost and give the ring back if the marriage row could not be saved.
    u.cash += config.marriageCost;
    u.inventory.items.push({ type: 'ring', tier: ringTier, name: ring.name, value: ring.price });
    eco.save(u);
    return replies.err(msg, 'Marriage failed.');
  }
};

marriageCommands.divorce = async (msg, args) => {
  const spouse = getSpouse(msg.author.id);
  if (!spouse) return replies.err(msg, 'You are not married.');
  const u = eco.get(msg.author.id);
  const confirm = args[0] === 'confirm';
  if (!confirm) {
    return replies.embed(msg, new EmbedBuilder()
      .setTitle('💔 Divorce Confirmation')
      .setColor(0xe74c3c)
      .setDescription(
        `Are you sure you want to divorce <@${spouse}>?\n` +
        `This will cost **${money(config.marriageDivorceCost)}**.\n` +
        `Type .divorce confirm to proceed.`
      )
    );
  }
  if (!eco.takeCash(msg.author.id, config.marriageDivorceCost, 'divorce', `from ${spouse}`)) {
    return replies.err(msg, `Need **${money(config.marriageDivorceCost)}** to divorce.`);
  }
  db.db.prepare('DELETE FROM marriages WHERE user_id = ? OR spouse_id = ?')
    .run(msg.author.id, msg.author.id);
  db.logAdmin(msg.author.id, 'divorce', `divorced ${spouse} cost=${config.marriageDivorceCost}`);
  return replies.ok(msg, `💔 You divorced <@${spouse}>.`);
};

marriageCommands.spouse = async (msg, args) => {
  const spouse = getSpouse(msg.author.id);
  if (!spouse) {
    return replies.err(msg, 'You are not married. Buy a ring from .shop, then use .marry @user to propose.');
  }
  const target = eco.get(spouse);
  const netWorth = target.cash + target.bank;
  const embed = new EmbedBuilder()
    .setTitle(`💍 Your Spouse`)
    .setColor(0xf0b232)
    .addFields(
      { name: '👤 Spouse', value: `<@${spouse}>`, inline: true },
      { name: '💵 Cash', value: money(target.cash), inline: true },
      { name: '🏦 Bank', value: money(target.bank), inline: true },
      { name: '💰 Net Worth', value: money(netWorth), inline: true },
      { name: '⏳ Married', value: 'Since your wedding day', inline: true }
    );
  return replies.embed(msg, embed);
};

marriageCommands.marriages = marriageCommands.marry;
marriageCommands.divorces = marriageCommands.divorce;

module.exports = marriageCommands;
