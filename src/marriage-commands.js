const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const {
  money, mentionedId
} = require('./utils');
const { EmbedBuilder } = require('discord.js');

const marriageCommands = {};

const replies = {
  err: (msg, text) => msg.reply({ content: `❌ ${text}` }),
  ok: (msg, text) => msg.reply({ content: text }),
  embed: (msg, embed) => msg.reply({ embeds: [embed] })
};

// Fallback metadata for the original built-in rings. New/custom rings live in
// the `rings` table and are managed from the admin panel → Ring Shop tab.
const FALLBACK_RINGS = {
  'simple':   { tier: 'simple',   name: 'Simple Band',   price: 50000,    iconType: 'emoji', icon: '💍', color: '#f0b232', description: '' },
  'silver':   { tier: 'silver',   name: 'Silver Band',   price: 100000,   iconType: 'emoji', icon: '🥈', color: '#c0c0c0', description: '' },
  'gold':     { tier: 'gold',     name: 'Gold Band',     price: 500000,   iconType: 'emoji', icon: '🏆', color: '#ffd700', description: '' },
  'diamond':  { tier: 'diamond',  name: 'Diamond Ring',  price: 2000000,  iconType: 'emoji', icon: '💎', color: '#7dd3fc', description: '' },
  'emerald':  { tier: 'emerald',  name: 'Emerald Ring',  price: 10000000, iconType: 'emoji', icon: '🟢', color: '#2ecc71', description: '' },
  'ruby':     { tier: 'ruby',     name: 'Ruby Ring',     price: 25000000, iconType: 'emoji', icon: '🔴', color: '#e74c3c', description: '' },
  'sapphire': { tier: 'sapphire', name: 'Sapphire Ring', price: 50000000, iconType: 'emoji', icon: '🔵', color: '#3b82f6', description: '' },
  'eternal':  { tier: 'eternal',  name: 'Eternal Ring',  price: 100000000, iconType: 'emoji', icon: '♾️', color: '#a78bfa', description: 'Forever and always.' }
};

function hexToInt(hex, fallback = 0xf0b232) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  return m ? parseInt(m[1], 16) : fallback;
}

function ringFromRow(row) {
  if (!row) return null;
  return {
    tier: row.tier, name: String(row.name || '').replace(/^Wedding Ring:\s*/i, ''),
    price: Number(row.price) || 0, iconType: row.icon_type || 'emoji',
    icon: row.icon || '💍', color: row.color || '#f0b232',
    description: row.description || ''
  };
}

// Resolve a ring from a shop/inventory item (object or legacy `ring:<tier>`
// string). Prefers the live `rings` table so edits in the admin panel show up
// immediately; falls back to the inventory snapshot or built-in defaults.
function ringFromItem(item) {
  if (!item) return null;
  let tier = '';
  let snap = null;
  if (typeof item === 'string') {
    const m = /^ring:(.+)$/.exec(item);
    tier = m ? m[1] : '';
  } else if (typeof item === 'object') {
    tier = String(item.tier || '');
    snap = item;
  }
  if (!tier) return null;
  const row = db.getRingByTier(tier);
  if (row) return ringFromRow(row);
  if (snap) {
    return {
      tier,
      name: String(snap.name || tier).replace(/^Wedding Ring:\s*/i, ''),
      price: Number(snap.value) || 0,
      iconType: snap.iconType || 'emoji',
      icon: snap.icon || '💍',
      color: snap.color || '#f0b232',
      description: ''
    };
  }
  return FALLBACK_RINGS[tier] || {
    tier, name: tier.replace(/[-_]+/g, ' '), price: 0,
    iconType: 'emoji', icon: '💍', color: '#f0b232', description: ''
  };
}

function isRingItem(item) {
  return (typeof item === 'object' && item && item.type === 'ring')
    || (typeof item === 'string' && item.startsWith('ring:'));
}

function ownedRingItem(u) {
  const items = (u.inventory && u.inventory.items) || [];
  return items.find(isRingItem) || null;
}

function ringIconText(ring) {
  const type = ring.iconType || 'emoji';
  if (type === 'image') return '🖼️';
  if (type === 'letter') return `[${ring.icon || '?'}]`;
  return ring.icon || '💍';
}

function ringMention(ring) {
  const icon = ringIconText(ring);
  const name = ring.name;
  if ((ring.iconType || 'emoji') === 'image' && /^https?:\/\//i.test(ring.icon || '')) {
    return `[${icon} ${name}](${ring.icon})`;
  }
  return `${icon} **${name}**`;
}

function ringImageUrl(ring) {
  return ((ring.iconType || 'emoji') === 'image' && /^https?:\/\//i.test(ring.icon || '')) ? ring.icon : null;
}

function getSpouse(userId) {
  return db.db.prepare('SELECT spouse_id FROM marriages WHERE user_id = ?').get(userId)?.spouse_id || null;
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
  const ringItem = ownedRingItem(u);
  if (!ringItem) {
    const catalog = db.getRings(false);
    const list = catalog.map(r => `${ringIconText(r)} ${r.name} ${money(r.price)}`).join(' · ');
    return replies.err(msg,
      `You need to buy a wedding ring first!\n` +
      `Open \`.rings\` (or \`.shop rings\`) and buy one with \`.buy <name|#>\`.\n` +
      (list ? `Rings: ${list}\n` : '') +
      `Then type .marry @user again.`
    );
  }

  const ring = ringFromItem(ringItem);
  const ringTier = ring.tier;

  if (u.cash < config.marriageCost) {
    return replies.err(msg, `Need **${money(config.marriageCost)}** to marry.`);
  }

  // Charge and consume the ring on the same fresh user object, then save once
  // (using a stale object after takeCash would silently refund the cost).
  const items = u.inventory.items || [];
  const idx = items.findIndex(it => (typeof it === 'object' && it && it.type === 'ring' && it.tier === ringTier)
    || (typeof it === 'string' && it === `ring:${ringTier}`));
  u.cash -= config.marriageCost;
  if (idx >= 0) items.splice(idx, 1);
  u.inventory.items = items;
  eco.save(u);

  try {
    const now = Date.now();
    db.db.prepare(`INSERT INTO marriages (user_id, spouse_id, married_at, ring_tier) VALUES (?, ?, ?, ?), (?, ?, ?, ?)`)
      .run(msg.author.id, id, now, ringTier, id, msg.author.id, now, ringTier);
    db.logAdmin(msg.author.id, 'marry', `married ${id} ring=${ringTier} cost=${config.marriageCost}`);
    const img = ringImageUrl(ring);
    if (img) {
      return replies.embed(msg, new EmbedBuilder()
        .setTitle('💍 Married!')
        .setColor(hexToInt(ring.color))
        .setDescription(`You married <@${id}> with ${ringMention(ring)}! Congratulations!`)
        .setThumbnail(img));
    }
    return replies.ok(msg, `💍 You married <@${id}> with ${ringMention(ring)}! Congratulations!`);
  } catch (e) {
    // Refund the cost and give the ring back if the marriage row could not be saved.
    u.cash += config.marriageCost;
    u.inventory.items = items.concat([{
      type: 'ring', tier: ringTier, name: `Wedding Ring: ${ring.name}`, value: ring.price,
      iconType: ring.iconType, icon: ring.icon, color: ring.color
    }]);
    eco.save(u);
    return replies.err(msg, 'Marriage failed.');
  }
};

marriageCommands.divorce = async (msg, args) => {
  const spouse = getSpouse(msg.author.id);
  if (!spouse) return replies.err(msg, 'You are not married.');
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
  const row = db.db.prepare('SELECT spouse_id, married_at, ring_tier FROM marriages WHERE user_id = ?').get(msg.author.id);
  const spouse = row?.spouse_id || null;
  if (!spouse) {
    return replies.err(msg, 'You are not married. Buy a ring from `.rings` (or `.shop rings`), then use .marry @user to propose.');
  }
  const target = eco.get(spouse);
  const netWorth = target.cash + target.bank;
  const ring = row.ring_tier ? ringFromItem(`ring:${row.ring_tier}`) : null;
  const img = ring ? ringImageUrl(ring) : null;
  const embed = new EmbedBuilder()
    .setTitle('💍 Your Spouse')
    .setColor(ring ? hexToInt(ring.color) : 0xf0b232)
    .addFields(
      { name: '👤 Spouse', value: `<@${spouse}>`, inline: true },
      { name: '💵 Cash', value: money(target.cash), inline: true },
      { name: '🏦 Bank', value: money(target.bank), inline: true },
      { name: '💰 Net Worth', value: money(netWorth), inline: true },
      { name: '💍 Ring', value: ring ? ringMention(ring) : 'Unknown ring', inline: true },
      { name: '⏳ Married', value: row.married_at ? `<t:${Math.floor(row.married_at / 1000)}:R>` : 'Since your wedding day', inline: true }
    );
  if (img) embed.setThumbnail(img);
  return replies.embed(msg, embed);
};

marriageCommands.marriages = marriageCommands.marry;
marriageCommands.divorces = marriageCommands.divorce;

module.exports = marriageCommands;
