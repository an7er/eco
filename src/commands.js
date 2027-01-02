const fs = require('fs');
const path = require('path');
const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const gear = require('./gear');
const drops = require('./drops');
const minigames = require('./minigames');
const games = require('./games');
const events = require('./events');
const runtime = require('./runtime');
const fair = require('./fair');
const income = require('./income');
const profileCard = require('./profile-card');
const marriageCard = require('./marriage-card');
const ringAssets = require('./ring-assets');
const clanProgress = require('./clan-progress');
const gameControl = require('./game-control');
const roleShop = require('./role-shop');
const wealthRoles = require('./wealth-roles');
const cardRender = require('./card-render');
const itemEmojis = require('./item-emojis');
const {
  randInt, money, mentionedId, isAdmin, baseEmbed, bar, fmtDuration, clamp
} = require('./utils');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');

const PASSIVE_ICONS = { business: '🏪', pet: '🐾', house: '🏠', farm: '🌾', property: '🏢' };

const RANK_EMOJIS = {
  Copper:   '🥉',
  Bronze:   '🥈',
  Silver:   '🥇',
  Gold:     '🏅',
  Emerald:  '💎',
  Diamond:  '💠',
  Netherite:'💠'
};

function getWealthRank(netWorth) {
  let rank = config.wealthRanks[0];
  let level = 1;
  for (let i = 0; i < config.wealthRanks.length; i++) {
    const r = config.wealthRanks[i];
    if (netWorth >= r.min) {
      rank = r;
      level = i + 1;
    }
  }
  // Return a copy so callers can never mutate the shared config entries.
  return { ...rank, emoji: RANK_EMOJIS[rank.name] || '🏅', level };
}

// Daily/work rank bonus: +rankBonusPercent per rank level (Copper +5% … Netherite +35%).
function rankBonusMult(u) {
  try {
    const rank = getWealthRank(eco.netWorth(u));
    return 1 + (Number(config.rankBonusPercent) || 0) * rank.level / 100;
  } catch (_) {
    return 1;
  }
}

function nextInLabel(ms) {
  const mins = Math.max(1, Math.ceil(Number(ms || 0) / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

const replies = {
  err: (msg, text) => msg.reply({ content: `❌ ${text}` }),
  ok: (msg, text) => msg.reply({ content: text }),
  embed: (msg, embed) => msg.reply({ embeds: [embed] })
};

function betLimitMsg(maxMult) {
  const max = eco.maxBet(maxMult);
  if (!Number.isFinite(max)) return 'The bank cannot cover that bet right now.';
  if (max < 100) return 'The bank treasury is out of funds right now. Try again later.';
  return `That bet is over the bankroll limit right now. Max bet is **${money(max)}**.`;
}

const TEMP_MS = 5000;
async function tempReply(msg, options) {
  if (typeof msg.delete === 'function') msg.delete().catch(() => {});
  const reply = await msg.reply(options).catch(() => null);
  if (reply) setTimeout(() => reply.delete().catch(() => {}), TEMP_MS).unref();
  return reply;
}

function cooldownReply(msg, left, name) {
  return replies.err(msg, `${name} is on cooldown. Wait **${fmtDuration(left)}**.`);
}

function tempCooldownReply(msg, left, name) {
  return tempReply(msg, { content: `❌ ${name} is on cooldown. Wait **${fmtDuration(left)}**.` });
}

function adapter(msg) {
  return { reply: o => msg.reply(o), user: msg.author, channel: msg.channel };
}

function findItemIndex(list, raw) {
  if (!raw) return -1;
  if (/^\d+$/.test(raw)) {
    const n = parseInt(raw, 10);
    return n >= 0 && n < list.length ? n : -1;
  }
  const q = raw.toLowerCase();
  return list.findIndex(i =>
    (i.name || '').toLowerCase().includes(q) ||
    (i.tier || '').toLowerCase() === q ||
    (i.role || '').toLowerCase() === q ||
    `${i.tier || ''} ${i.kind || ''}`.toLowerCase().includes(q)
  );
}

const commands = {};

const CLAN_HELP_TEXT =
  '`.clan` — big clan banner + clickable button menu\n' +
  '`.clan create <name> [tag]` — create a clan (50,000$)\n' +
  '`.clan join <tag>` — join a clan with room\n' +
  '`.clan leave` — leave your clan (or disband if sole member)\n' +
  '`.clan info` — view the big clan banner\n' +
  '`.clan edit <name> [tag]` — owner: rename clan / change tag\n' +
  '`.clan logo [PNG|URL|preset|clear]` — owner: customise clan crest (first free, then 25,000$)\n' +
  '`.clan work` — clan work payout + Clan XP (hourly)\n' +
  '`.clan daily` — clan daily payout + Clan XP (24h)\n' +
  '`.clan fish` — clan fishing payout + Clan XP (30 min)\n' +
  '`.clan quest` — view this week\'s clan quest\n' +
  '`.clan dep <amt|all>` — deposit into clan bank · `.clan wit <amt|all>` — owner withdraw\n' +
  '`.clan bank deposit|withdraw <amt>` — shared clan treasury\n' +
  '`.clan ledger` — view clan income & spend history\n' +
  '`.clan transfer @user` — owner: transfer leadership\n' +
  '`.clan officer @user` — promote/demote officer\n' +
  '`.clan kick @user` — remove a member\n' +
  '`.clan wars [tag|list]` — declare or view clan wars\n' +
  '`.clan rob <tag>` — officer/owner: raid another clan bank\n' +
  '`.clan ambush [1|2|3]` — Royal Caravan Ambush raid (2-5 raiders)';

commands.help = async (msg, args = []) => {
  if (String(args[0] || '').toLowerCase() === 'clan') {
    return replies.embed(msg, baseEmbed('🏛️ Clan Commands', CLAN_HELP_TEXT, 0xF5A623));
  }
  const e = baseEmbed('📖 Economy Bot Commands',
    `**Core:** \`.balance\`/\`.bal\` [@user] (text + banner) \`.profile\` [@user] (rendered card) \`.inventory\` \`.properties\` (rendered cards) \`.daily\` \`.work\` \`.donate @user amt\` \`.leaderboard\`/\`.lb\` \`.stats\` \`.history\`\n` +
    `**Earn:** \`.beg\` \`.fish\` \`.mine\` \`.crime\` \`.rob @user\` \`.bankrob @user\` \`.quest\` \`.streak flag|box\` \`.voice\`\n` +
    `**Gamble:** \`.coinflip amt\` \`.gamble amt|all\` (100$+) \`.dice amt\` \`.slots amt\` \`.roulette red|black|num amt\` \`.pray gamble|dice|slots|coinflip\` (+15% win chance 15 min) \`.duel @user amt\` \`.lottery buy\`\n` +
    `**Bank:** \`.dep\`/\`.deposit\` amt|all, \`.wit\`/\`.withdraw\` amt|all, \`.treasury\`\n` +
    `**Info:** \`.bank\` \`.event\` \`.econ\` \`.econ prices\` (view only — all admin actions are panel-only at \`/admin\`)\n` +
    `**Shop:** \`.shop [category|#]\` (category pages: loot, axes, rods, books, protection, businesses, pets, houses, farms, properties, rings) \`.rings\` \`.buy name|#\` \`.buyproperty name|#\` \`.craft diamond|netherite\` \`.sell mat amt\` \`.sellall\` \`.inventory\` \`.buyrole @role\`\n` +
    `**Gear:** \`.equip axe|rod name|#\` \`.repair name|#\` \`.durability axe|rod name|#\` \`.combine # #\` \`.upgrade axe|rod name|#\` \`.enchant kind item book\` \`.open\` \`.inv\`\n` +
    `**Passive:** \`.income\` \`.collect\` \`.properties\` \`.sellproperty name|#\` \`.sellpassive all\` \`.upgrade business|pet|house|farm\` \`.upgrade property name|#\` \`.title text\` \`.nickname text\` \`.gift @user amt\` \`.give @user money|material|item amt\`\n` +
    `**Grow House:** \`.grow\` \`.hood\` (basement + 🔄 Refresh button) \`.hideout\` \`.products\` \`.plant name [n]\` \`.plots\` \`.harvest\` \`.stock\` \`.sellstock name|all [qty]\` \`.orders\` \`.serve #\` \`.cosmetics\` \`.buycosmetic id|#\` \`.equipcos id|#\` \`.design\` \`.routes\` \`.dispatch name|#\` \`.deliveries\` \`.crew\` \`.recruit\` \`.train #\` \`.fronts\` \`.buyfront name|#\` \`.upgradefront name|#\` \`.collectfronts\` \`.heat\` \`.notices\` \`.coop\` \`.glb\` \`.slb\` \`.pass\` \`.guide [1-8]\` (full guide)\n` +
    `**Games:** \`.slots amt\` \`.dice amt\` \`.roulette red|black|num amt\` \`.rps @user move amt\` \`.flagquiz\` \`.treasure\` \`.raid\` \`.petbattle @user amt\` \`.minelb\`\n` +
    `**Weekly:** \`.tournament\` · **Auction:** \`.auction kind # price\` \`.auctions\` \`.bid # amount\`\n` +
    `**Clan:** \`.clan\` (banner + buttons) \`.clan create <name> [tag]\` \`.clan join <tag>\` \`.clan leave\` \`.clan info\` \`.clan edit <name> [tag]\` \`.clan logo [PNG|URL|preset|clear]\` \`.clan work\` \`.clan daily\` \`.clan fish\` \`.clan dep <amt|all>\` \`.clan wit <amt|all>\` \`.clan ledger\` \`.clan quest\` \`.clan bank deposit|withdraw <amt>\` \`.clan transfer @user\` \`.clan officer @user\` \`.clan kick @user\` \`.clan wars [tag|list]\` \`.clan rob <tag>\` \`.clan ambush [1|2|3]\` (\`.help clan\` for details)\n` +
    `**Other:** \`.ask question\` \`.notify\` \`.help\``,
    0x5865f2);
  replies.embed(msg, e);
};

async function profileBasics(msg, args = []) {
  const mentioned = mentionedId(args[0] || '');
  const targetId = mentioned || msg.author.id;
  const u = eco.get(targetId);
  const net = eco.netWorth(u);
  const propList = income.propertiesOf(u);
  const propWorth = propList.reduce((s, p) => s + Math.max(0, Math.floor((p.invested || 0) * income.PROPERTY_REFUND)), 0);
  const passive = income.SLOT_KEYS.filter(k => u[k])
    .map(k => ({ key: k, entry: income.normalize(u[k]) }))
    .filter(i => i.entry);
  const passiveWorth = passive.reduce((s, i) => s + Math.max(0, Math.floor((i.entry.invested || 0) * income.PROPERTY_REFUND)), 0);
  const ov = income.overview(u);
  return { mentioned, targetId, u, net, propList, propWorth, passive, passiveWorth, ov };
}

commands.balance = async (msg, args = []) => {
  const { mentioned, targetId, u, net, propList, propWorth, passive, passiveWorth, ov } = await profileBasics(msg, args);
  const liquid = u.cash + u.bank;
  const lines = [
    mentioned ? `👤 <@${targetId}>` : '👤 **Your profile**',
    '',
    `💵 **Cash** · ${money(u.cash)}`,
    `🏦 **Bank** · ${money(u.bank)}`,
    `⭐ **Net worth** · **${money(net)}**`,
    `🏠 **Properties** · ${propList.length} · resale ${money(propWorth)}`,
    `🏪 **Passive income** · ${passive.length} · resale ${money(passiveWorth)}`,
    `📈 **Hourly income** · ${money(ov.hourly)}/h`
  ];
  if (u.title) lines.push(`🎭 **Title** · ${u.title}`);
  if ((u.cooldowns.bankProtectUntil || 0) > Date.now()) {
    lines.push(`🛡️ **Bank protected** · ${fmtDuration(u.cooldowns.bankProtectUntil - Date.now())} left`);
  }

  const embed = new EmbedBuilder()
    .setTitle(mentioned ? '💰 Player Profile' : '💰 Your Profile')
    .setColor(0xf0b232)
    .setDescription(lines.join('\n'))
    .addFields(
      { name: '🏦 Liquid (cash + bank)', value: money(liquid), inline: true },
      { name: '🏠 Property resale', value: money(propWorth), inline: true },
      { name: '🏪 Passive resale', value: money(passiveWorth), inline: true }
    )
    .setFooter({ text: 'Net worth = cash + bank + property resale + passive resale (55% each)' })
    .setTimestamp();

  const payload = { embeds: [embed] };
  try {
    // Animated night-island pixel-art banner asset (assets/bal-banner.gif);
    // falls back to the static frame-0 PNG if the GIF asset is missing/unreadable.
    const banner = profileCard.renderProfileBanner();
    embed.setImage('attachment://profile-banner.gif');
    payload.files = [new AttachmentBuilder(banner, { name: 'profile-banner.gif' })];
  } catch (e) {
    console.error('profile banner GIF render failed, using static PNG:', e.message);
    try {
      const png = profileCard.renderProfileBannerPNG();
      embed.setImage('attachment://profile-banner.png');
      payload.files = [new AttachmentBuilder(png, { name: 'profile-banner.png' })];
    } catch (e2) {
      console.error('profile banner PNG render failed:', e2.message);
    }
  }
  return msg.reply(payload);
};
commands.bal = commands.balance;

function getMarriageRow(userId) {
  try {
    return db.db.prepare('SELECT spouse_id, married_at, ring_tier FROM marriages WHERE user_id = ?').get(userId) || null;
  } catch (_) { return null; }
}

// `.profile [@user]` — rendered card (big avatar + name on top, tiles below).
// Married users get the dark-fantasy Marriage Profile Card with their exact
// cropped ring PNG from assets/rings/. Use `.bal` for the classic text breakdown.
commands.profile = async (msg, args = []) => {
  const { mentioned, targetId, u, net, propList, propWorth, passive, passiveWorth, ov } = await profileBasics(msg, args);

  // Resolve the target user (for avatar + display name).
  let user = msg.author;
  if (mentioned) {
    const mu = msg.mentions && msg.mentions.users && msg.mentions.users.first && msg.mentions.users.first();
    if (mu && mu.id === targetId) user = mu;
    else if (msg.client && msg.client.users && msg.client.users.fetch) {
      try { user = await msg.client.users.fetch(targetId); } catch { user = null; }
    } else user = null;
  }

  // Avatar PNG (static, 256px) → RGBA; falls back to initials if unavailable.
  let avatar = null;
  try {
    if (user && typeof user.displayAvatarURL === 'function') {
      const url = user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (res.ok) avatar = profileCard.decodePNG(Buffer.from(await res.arrayBuffer()));
    }
  } catch (e) { avatar = null; }

  // Global rank by net worth.
  let rank = '-';
  try {
    const lb = eco.leaderboard(100000);
    const idx = lb.findIndex(x => x.id === targetId);
    rank = idx >= 0 ? idx + 1 : lb.length + 1;
  } catch (e) { rank = '-'; }

  // Weekly activity: positive transaction totals for the last 7 days.
  let weekly = [];
  try {
    const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const today = dayStart(Date.now());
    const labels = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const t = today - i * 86400000;
      days.push({ t, label: labels[new Date(t).getDay()], value: 0 });
    }
    const rows = db.db.prepare('SELECT time, amount FROM transactions WHERE user = ? AND time >= ? AND amount > 0')
      .all(targetId, today - 6 * 86400000);
    for (const r of rows) {
      const day = days.find(d => d.t === dayStart(r.time));
      if (day) day.value += r.amount;
    }
    weekly = days;
  } catch (e) { weekly = []; }

  // Married users get the dark-fantasy marriage profile card instead.
  const marriage = getMarriageRow(targetId);
  if (marriage) {
    let spouseUser = null;
    if (msg.client && msg.client.users && msg.client.users.fetch) {
      try { spouseUser = await msg.client.users.fetch(marriage.spouse_id); } catch (_) { /* fallback below */ }
    }
    const spouseName = (spouseUser && (spouseUser.displayName || spouseUser.username))
      || `USER ${String(marriage.spouse_id).slice(-4)}`;
    const sp = eco.get(marriage.spouse_id);
    const mutualVault = (Number(u.cash) || 0) + (Number(u.bank) || 0) + (Number(sp.cash) || 0) + (Number(sp.bank) || 0);
    const marriedAt = Number(marriage.married_at) || Date.now();
    const marriageDays = Math.max(0, Math.floor((Date.now() - marriedAt) / 86400000));
    const loveLevel = marriageCard.loveLevelFor(marriageDays, marriage.ring_tier, mutualVault);
    const equippedRing = db.getRingByTier(marriage.ring_tier) || ringAssets.ringAsset(marriage.ring_tier);
    const ownedTiers = [...new Set((u.inventory.items || []).map(it => {
      if (typeof it === 'string') { const m = /^ring:(.+)$/.exec(it); return m ? m[1] : null; }
      return it && it.type === 'ring' ? it.tier : null;
    }).filter(Boolean))];
    const ownedRings = [];
    for (const r of [equippedRing, ...ownedTiers.map(t => db.getRingByTier(t) || ringAssets.ringAsset(t))]) {
      if (r && r.tier && !ownedRings.some(x => x.tier === r.tier)) ownedRings.push(r);
    }
    let marriageCardPng = null;
    try {
      marriageCardPng = marriageCard.renderMarriageProfileCard({
        username: (user && (user.displayName || user.username)) || 'Player',
        title: u.title || '',
        spouseName,
        avatar,
        marriedDate: new Date(marriedAt).toISOString().slice(0, 10),
        marriageDays,
        loveLevel,
        mutualVaultLabel: money(mutualVault),
        equippedRing,
        ownedRings
      });
    } catch (e) {
      console.error('marriage profile card render failed:', e.message);
    }
    if (marriageCardPng) {
      const membed = new EmbedBuilder()
        .setTitle(mentioned ? 'Marriage Profile Card' : 'Your Marriage Profile Card')
        .setColor(0xe8bf6a)
        .setFooter({ text: `Married to ${spouseName} · ${marriageDays} days · Love Level ${loveLevel}` })
        .setTimestamp()
        .setImage('attachment://marriage-profile-card.png');
      const payload = { embeds: [membed], files: [new AttachmentBuilder(marriageCardPng, { name: 'marriage-profile-card.png' })] };
      if (mentioned) payload.content = `<@${targetId}>`;
      return msg.reply(payload);
    }
  }

  let card = null;
  try {
    card = profileCard.renderProfileCard({
      username: (user && user.username) || 'Player',
      title: u.title || '',
      avatar,
      cashLabel: money(u.cash),
      bankLabel: money(u.bank),
      netLabel: money(net),
      propertyCount: propList.length,
      propertyResaleLabel: money(propWorth),
      passiveCount: passive.length,
      passiveResaleLabel: money(passiveWorth),
      hourlyLabel: money(ov.hourly),
      rank,
      totalEarnedLabel: money(u.stats.earned || 0),
      weekly
    });
  } catch (e) {
    console.error('profile card render failed:', e.message);
  }

  const embed = new EmbedBuilder()
    .setTitle(mentioned ? '💰 Player Card' : '💰 Your Profile Card')
    .setColor(0xf0b232)
    .setTimestamp();

  if (card) {
    embed.setImage('attachment://profile-card.png');
    embed.setFooter({ text: 'Net worth = cash + bank + property resale + passive resale (55% each)' });
    const payload = { embeds: [embed], files: [new AttachmentBuilder(card, { name: 'profile-card.png' })] };
    if (mentioned) payload.content = `<@${targetId}>`;
    return msg.reply(payload);
  }

  // Text fallback if rendering ever fails.
  const lines = [
    mentioned ? `👤 <@${targetId}>` : '👤 **Your profile**',
    `💵 **Cash** · ${money(u.cash)}`,
    `🏦 **Bank** · ${money(u.bank)}`,
    `⭐ **Net worth** · **${money(net)}**`,
    `🏠 **Properties** · ${propList.length} · resale ${money(propWorth)}`,
    `🏪 **Passive income** · ${passive.length} · resale ${money(passiveWorth)}`,
    `📈 **Hourly income** · ${money(ov.hourly)}/h`
  ];
  if (u.title) lines.push(`🎭 **Title** · ${u.title}`);
  if ((u.cooldowns.bankProtectUntil || 0) > Date.now()) {
    lines.push(`🛡️ **Bank protected** · ${fmtDuration(u.cooldowns.bankProtectUntil - Date.now())} left`);
  }
  embed.setDescription(lines.join('\n'));
  return msg.reply({ embeds: [embed] });
};

// Clan XP / shared bank / weekly quest progress; never breaks the core command.
function progressClan(userId, action, earned = 0) {
  try { clanProgress.awardClanProgress(userId, action, earned); }
  catch (e) { console.error('[clan] progress failed:', e.message); }
}

commands.daily = async (msg) => {
  const u = eco.get(msg.author.id);
  const left = eco.onCooldown(u, 'daily', config.dailyCooldown);
  if (left) return tempCooldownReply(msg, left, '.daily');
  const rank = getWealthRank(eco.netWorth(u));
  const rankPct = (Number(config.rankBonusPercent) || 0) * rank.level;
  const amt = Math.round(randInt(config.dailyMin, config.dailyMax) * (1 + rankPct / 100));
  eco.mint(msg.author.id, amt, 'daily', 'daily claim');
  progressClan(msg.author.id, 'daily', amt);
  const fresh = eco.get(msg.author.id);
  eco.setCooldown(fresh, 'daily');
  eco.save(fresh);
  await tempReply(msg, { content: `✅ You claimed **${money(amt)}** from \`.daily\`! (${rank.emoji} ${rank.name} rank bonus +${rankPct}%) Come back in 24h.` });
};

commands.work = async (msg) => {
  const u = eco.get(msg.author.id);
  const left = eco.onCooldown(u, 'work', config.workCooldown);
  if (left) return tempCooldownReply(msg, left, '.work');
  const rank = getWealthRank(eco.netWorth(u));
  const rankPct = (Number(config.rankBonusPercent) || 0) * rank.level;
  const amt = Math.round(randInt(config.workMin, config.workMax) * (1 + rankPct / 100));
  eco.mint(msg.author.id, amt, 'work', 'work claim');
  progressClan(msg.author.id, 'work', amt);
  const fresh = eco.get(msg.author.id);
  eco.setCooldown(fresh, 'work');
  eco.save(fresh);
  await tempReply(msg, { content: `🔨 You earned **${money(amt)}** from \`.work\`! (${rank.emoji} ${rank.name} rank bonus +${rankPct}%)` });
};

commands.donate = async (msg, args) => {
  const id = mentionedId(args[0] || '');
  const amt = parseInt(args[1]);
  if (!id || !amt || amt <= 0) return replies.err(msg, 'Usage: `.donate @user amount`');
  if (id === msg.author.id) return replies.err(msg, 'You cannot donate to yourself.');
  if (!eco.transfer(msg.author.id, id, amt)) return replies.err(msg, 'Not enough cash.');
  replies.ok(msg, `💸 You donated **${money(amt)}** to <@${id}>!`);
};

commands.leaderboard = async (msg, args) => {
  const weekly = args[0] === 'weekly';
  const list = eco.leaderboard(10, weekly);
  const text = list.map((p, i) => `**${i + 1}.** <@${p.id}> — ${money(p.worth)}`).join('\n');
  replies.embed(msg, baseEmbed(weekly ? '🏆 Weekly Leaderboard' : '🏆 Richest Players', text || 'No players yet.', 0xf0b232));
};
commands.lb = commands.leaderboard;

commands.admin = async (msg) => {
  return replies.err(msg, 'Admin actions are only available in the admin panel: /admin → Players tab.');
};

commands.say = async (msg) => {
  return replies.err(msg, 'Sending messages as the bot is only available in the admin panel: /admin → Announce tab.');
};
commands.send = commands.say;

commands.beg = async (msg) => {
  const u = eco.get(msg.author.id);
  const left = eco.onCooldown(u, 'beg', config.begCooldown);
  if (left) return cooldownReply(msg, left, '.beg');
  const amt = randInt(config.begMin, config.begMax);
  eco.mint(msg.author.id, amt, 'beg', 'begging');
  const fresh = eco.get(msg.author.id);
  eco.setCooldown(fresh, 'beg'); eco.save(fresh);
  replies.ok(msg, `🥺 Someone took pity on you and gave **${money(amt)}**.`);
};

// One open timing bar per player per minigame: without this, spamming
// `.mine`/`.fish` opens several bars at once (different phases = easy sweet-spot hit).
const openBars = new Set();

commands.fish = async (msg) => {
  const uid = msg.author.id;
  const u = eco.get(uid);
  if (!gear.getEquipped(u, 'rod')) return replies.err(msg, 'You need an equipped rod! Use `.shop` to buy one.');
  if (eco.onCooldown(u, 'spam_fish', config.gameSpamCooldown) || openBars.has(`${uid}:fish`)) return;
  openBars.add(`${uid}:fish`);
  eco.setCooldown(u, 'spam_fish'); eco.save(u);
  try {
    await minigames.runTiming(adapter(msg), {
      title: '🎣 Fishing!',
      description: 'Catch the sweet spot for a big fish!',
      color: 0x5865f2,
      onResult: async (perfect) => {
        const uu = eco.get(msg.author.id);
        const res = gear.fishingYield(uu, perfect);
        if (res.error) return msg.reply(`❌ ${res.error}`);
        eco.save(uu);
        if (res.broken) return msg.reply('🎣 Your rod broke! No catch this time.');
        games.trackAction(msg.author.id, 'fish');
        progressClan(msg.author.id, 'fish', 0);
        const text = Object.entries(res.loot).map(([k, v]) => `${k}: ${v}`).join(', ');
        const haul = res.doubled ? ` ✨ **DOUBLE HAUL ×2!**${res.doubleChance ? ` (${res.doubleChance}% Power chance)` : ''}` : '';
        msg.reply(`🎣 You caught: **${text}**${perfect ? ' (PERFECT!)' : ''}${haul}`);
      }
    });
  } finally {
    openBars.delete(`${uid}:fish`);
  }
};

const ORE_ICON = {
  special: '⭐ ', diamond: '💎 ', netherite: '🟣 ', gold: '🟡 ',
  silver: '⚪ ', iron: '⛓️ ', copper: '🟠 ', coal: '⚫ '
};

// The "on cooldown" notice is sent at most once per cooldown window, so a
// spammer gets one clear reply ("wait 4s") instead of a wall of bot messages.
const mineNoticeAt = new Map();
function mineBlockedReply(msg, left, text) {
  const now = Date.now();
  if (now - (mineNoticeAt.get(msg.author.id) || 0) < config.mineCooldown) return;
  mineNoticeAt.set(msg.author.id, now);
  if (mineNoticeAt.size > 2000) {
    for (const [id, t] of mineNoticeAt) if (now - t >= config.mineCooldown) mineNoticeAt.delete(id);
  }
  if (text) return replies.err(msg, text);
  return cooldownReply(msg, left, '.mine');
}

commands.mine = async (msg) => {
  const uid = msg.author.id;
  const u = eco.get(uid);
  const left = eco.onCooldown(u, 'spam_mine', config.mineCooldown);
  if (left) return mineBlockedReply(msg, left);
  if (openBars.has(`${uid}:mine`)) return mineBlockedReply(msg, 0, 'Finish your current ⛏️ mining bar first — press **⏹ HIT!** on it before starting another.');
  openBars.add(`${uid}:mine`);
  eco.setCooldown(u, 'spam_mine'); eco.save(u);
  try {
    const eventOn = config.isMiningEvent();
    const eventMult = config.eventMultiplierFor('mine');
    const rates = gear.miningRates(u);
    const pct = k => `${((rates[k] || 0) * 100).toFixed(1)}%`;
    const specialIn = Math.max(1, gear.SPECIAL_PITY - (u.stats.specialPity || 0));
    const rareOdds = `✨ Rare odds per roll: 💎 Diamond **${pct('diamond')}** · 🟣 Netherite **${pct('netherite')}**` +
      (eventOn ? ` · ⭐ Special **${pct('special')}** (guaranteed ${specialIn === 1 ? 'this mine' : `within ${specialIn} mines`})` : '') +
      ` · 🟡 Gold **${pct('gold')}**`;
    const description = eventOn
      ? `🎉 ${eventMult > 1 ? `MINING EVENT ×${eventMult}! Everything mined and sold is multiplied by ${eventMult}! ` : 'MINING EVENT! '}Special ore unlocked + rare ore chance boosted!\n${rareOdds}`
      : `Hit the sweet spot for better ore!\n${rareOdds}`;
    await minigames.runTiming(adapter(msg), {
      title: '⛏️ Mining!',
      description,
      color: 0xf0b232,
      onResult: async (perfect) => {
        const uu = eco.get(msg.author.id);
        const res = gear.miningYield(uu, perfect);
        if (res.error) return msg.reply(`❌ ${res.error}`);
        eco.save(uu);
        uu.quests.mines = (uu.quests.mines || 0) + 1;
        eco.save(uu);
        games.trackAction(msg.author.id, 'mine');
        progressClan(msg.author.id, 'mine', 0);
        const text = Object.entries(res.loot).map(([k, v]) => `${ORE_ICON[k] || ''}${k}: ${v}`).join(', ');
        const rareNote = res.loot.special ? ' ⭐ SPECIAL ORE!' : ((res.loot.diamond || res.loot.netherite) ? ' ✨ Rare find!' : '');
        const specialLine = res.loot.special ? `\n⭐ **SPECIAL ORE FOUND!** You mined **${res.loot.special} special**!` : '';
        const haul = res.doubled ? ` ✨ **DOUBLE HAUL ×2!**${res.doubleChance ? ` (${res.doubleChance}% Power chance)` : ''}` : '';
        msg.reply(`⛏️ You mined: **${text || 'nothing'}**${rareNote}${haul}${specialLine}${res.broken ? '\n💥 Your axe broke!' : ''}${perfect ? ' (PERFECT!)' : ''}`);
      }
    });
  } finally {
    openBars.delete(`${uid}:mine`);
  }
};

commands.crime = async (msg) => {
  const u = eco.get(msg.author.id);
  const left = eco.onCooldown(u, 'crime', config.crimeCooldown);
  if (left) return cooldownReply(msg, left, '.crime');
  eco.setCooldown(u, 'crime');
  u.stats.crimes++;
  let text;
  let reward = 0;
  if (Math.random() < 0.55) {
    reward = randInt(config.crimeMin, config.crimeMax);
    text = `You got **${money(reward)}**.`;
  } else {
    const fine = randInt(config.crimeFailMin, config.crimeFailMax);
    if (eco.hasInsurance(u)) {
      text = `🚔 You got caught, but insurance covered the **${money(fine)}** fine!`;
    } else {
      const before = u.cash;
      u.cash = Math.max(0, u.cash - fine);
      const paid = before - u.cash;
      u.jailUntil = Date.now() + config.jailMs;
      text = `🚔 You got caught! Fined **${money(paid)}** and jailed for 5 minutes.`;
    }
  }
  eco.save(u);
  if (reward > 0) eco.mint(msg.author.id, reward, 'crime', 'success');
  if (reward > 0) progressClan(msg.author.id, 'crime', reward);
  replies.ok(msg, text);
};

// ---------- Robbery helpers ----------
// Item types/ids/names that count as "cash protection" for a robbery target.
// Works for both string inventory items and object items (rings, etc.).
function hasCashProtection(u) {
  const wanted = (config.cashProtectionItems || []).map(x => String(x).toLowerCase()).filter(Boolean);
  if (!wanted.length) return false;
  const items = (u.inventory && Array.isArray(u.inventory.items)) ? u.inventory.items : [];
  for (const item of items) {
    if (!item) continue;
    if (typeof item === 'string') {
      if (wanted.includes(item.toLowerCase())) return true;
      continue;
    }
    if (typeof item === 'object') {
      for (const field of [item.type, item.id, item.name]) {
        if (field && wanted.includes(String(field).toLowerCase())) return true;
      }
    }
  }
  return false;
}

// Criminal level (0-5) makes repeat offenders more likely to fail and stay
// jailed longer. Resets to 0 after a successful robbery.
function criminalPenalty(u) {
  const lvl = Math.max(0, Math.min(5, Math.floor(Number(u.criminalLevel) || 0)));
  const table = config.criminalLevelPenalties || {};
  const p = table[lvl] || {};
  return {
    level: lvl,
    extraFailChance: Math.max(0, Number(p.extraFailChance) || 0),
    extraJailMult: Math.max(0.1, Number(p.extraJailMult) || 1)
  };
}

// ---------- Bank robbery keypad (PIN step) ----------
// `.bankrob @user` opens an interactive 4-digit vault keypad (buttons) that
// only the attacker can press. The code must be entered within 60 seconds;
// wrong entries use up a try, and too many wrong tries lock bank robbery for
// `robPINCooldown`. Sessions live in memory only (a restart expires keypads).
const bankRobSessions = new Map();   // nonce -> session
const bankRobActive = new Map();     // attackerId -> latest nonce
const BANKROB_CODE_TTL = 60 * 1000;

function bankRobMaxAttempts() {
  return Math.max(1, Math.floor(Number(config.robPINMaxAttempts) || 3));
}

let bankRobNonceSeq = 0;
function newBankRobNonce() {
  bankRobNonceSeq = (bankRobNonceSeq + 1) % 1000000;
  return Math.random().toString(36).slice(2, 8) + bankRobNonceSeq.toString(36);
}

function bankRobOddsText() {
  const cMin = Math.max(0, Math.floor(Number(config.bankRobChanceMin) || 0));
  const cMax = Math.max(cMin, Math.floor(Number(config.bankRobChanceMax) || 0));
  const pMin = Math.max(1, Math.floor(Number(config.bankRobMinPct) || 1));
  const pMax = Math.max(pMin, Math.floor(Number(config.bankRobMaxPct) || 1));
  return `${cMin === cMax ? cMin : `${cMin}–${cMax}`}% chance · steals ${pMin}–${pMax}%`;
}

function bankRobKeypadRows(nonce, disabled = false) {
  const mk = (label, action, style) => {
    const b = new ButtonBuilder().setCustomId(`bankpin:${nonce}:${action}`).setLabel(label).setStyle(style);
    if (disabled) b.setDisabled(true);
    return b;
  };
  const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons);
  return [
    row(mk('1', '1', ButtonStyle.Secondary), mk('2', '2', ButtonStyle.Secondary), mk('3', '3', ButtonStyle.Secondary)),
    row(mk('4', '4', ButtonStyle.Secondary), mk('5', '5', ButtonStyle.Secondary), mk('6', '6', ButtonStyle.Secondary)),
    row(mk('7', '7', ButtonStyle.Secondary), mk('8', '8', ButtonStyle.Secondary), mk('9', '9', ButtonStyle.Secondary)),
    row(mk('⌫ Clear', 'clear', ButtonStyle.Danger), mk('0', '0', ButtonStyle.Secondary), mk('✔ Confirm', 'ok', ButtonStyle.Success))
  ];
}

function bankRobKeypadEmbed(session, opts = {}) {
  const codeShown = session.code.split('').join(' ');
  const dots = Array.from({ length: session.maxAttempts }, (_, i) => (i < session.maxAttempts - session.attempts ? '🟢' : '🔴')).join(' ');
  const lines = [
    `🎯 **Target:** <@${session.targetId}>`,
    `🏦 **Vault:** ${money(session.vaultAtPrompt)}`,
    '',
    '**Enter this code on the keypad below:**',
    `\`\`\`\n${codeShown}\n\`\`\``,
    'Tap the 4 digits, then press **✔ Confirm**.'
  ];
  if (opts.error) lines.push('', `> ❌ ${opts.error}`);
  return new EmbedBuilder()
    .setTitle('🔐 Bank Heist — Vault Keypad')
    .setColor(opts.error ? 0xed4245 : 0xe74c3c)
    .setDescription(lines.join('\n'))
    .addFields(
      { name: '⏳ Time', value: `${Math.round(BANKROB_CODE_TTL / 1000)}s`, inline: true },
      { name: '🎯 Tries', value: dots, inline: true },
      { name: '⚖️ Odds', value: bankRobOddsText(), inline: true }
    )
    .setFooter({ text: `Only you can use this keypad · Criminal Lv ${session.criminalAtStart}/5` });
}

function bankRobExpiredEmbed(session, text) {
  return new EmbedBuilder()
    .setTitle('⌛ Vault Keypad Expired')
    .setColor(0x95a5a6)
    .setDescription(text || `The keypad for <@${session.targetId}> timed out. Run \`.bankrob @user\` again to get a new code.`);
}

function endBankRobSession(session) {
  session.finalized = true;
  bankRobSessions.delete(session.nonce);
  if (bankRobActive.get(session.attackerId) === session.nonce) bankRobActive.delete(session.attackerId);
  try { if (session.collector) session.collector.stop('done'); } catch (_) { /* ignore */ }
}

async function finishBankRobLockout(interaction, session) {
  const attackerId = session.attackerId;
  endBankRobSession(session);
  const u = eco.get(attackerId);
  const lock = Math.max(1000, Number(config.robPINCooldown) || 60000);
  u.cooldowns = u.cooldowns || {};
  u.cooldowns.bankrobLockUntil = Date.now() + lock;
  eco.save(u);
  db.logAdmin(attackerId, 'bankrob_fail', `target=${session.targetId} reason=wrong_pin lock=${lock}`);
  const embed = new EmbedBuilder()
    .setTitle('🚨 Vault Locked Out')
    .setColor(0xed4245)
    .setDescription(
      `Too many wrong codes at <@${session.targetId}>'s vault.\n` +
      `The keypad locked for **${fmtDuration(lock)}** — bank robbery is on hold until then.`
    )
    .setFooter({ text: 'Alarm tripped · try again after the lockout' });
  return interaction.update({ embeds: [embed], components: bankRobKeypadRows(session.nonce, true) });
}

async function finishBankRobAttempt(interaction, session) {
  const attackerId = session.attackerId;
  const id = session.targetId;
  endBankRobSession(session);

  const u = eco.get(attackerId);
  const target = eco.get(id);
  if (eco.inJail(u)) {
    return interaction.update({
      embeds: [new EmbedBuilder()
        .setTitle('🚔 Attempt Cancelled')
        .setColor(0xed4245)
        .setDescription('You got jailed before the vault opened — the attempt was cancelled.')],
      components: bankRobKeypadRows(session.nonce, true)
    });
  }
  // The target may have activated Bank Protection (or emptied/moved their bank)
  // between the keypad opening and the code being confirmed. In that case the
  // attempt is simply cancelled — no cooldown, no fine, no alarm.
  const wasProtected = (Number(target.cooldowns && target.cooldowns.bankProtectUntil) || 0) > Date.now();
  if (wasProtected || target.bank <= 0) {
    return interaction.update({
      embeds: [new EmbedBuilder()
        .setTitle('🛡️ Vault Secured')
        .setColor(0x3498db)
        .setDescription(wasProtected
          ? `<@${id}>'s bank is now protected by Bank Protection — the attempt was cancelled (no cooldown, no fine).`
          : `<@${id}> has no money left in the bank — the attempt was cancelled (no cooldown, no fine).`)],
      components: bankRobKeypadRows(session.nonce, true)
    });
  }
  eco.setCooldown(u, 'bankrob');
  eco.save(u);

  const chance = randInt(config.bankRobChanceMin, config.bankRobChanceMax);
  if (Math.random() * 100 >= chance) {
    const fine = eco.hasInsurance(u) ? 0 : Math.floor(u.cash * 0.1);
    const jail = fine > 0 ? Math.max(1000, Number(config.jailMs) || 0) : 0;
    if (fine > 0) {
      u.cash -= fine;
      u.jailUntil = Date.now() + jail;
      eco.save(u);
    }
    db.logAdmin(attackerId, 'bankrob_fail', `target=${id} chance=${chance} fine=${fine} jail=${jail}`);
    const embed = new EmbedBuilder()
      .setTitle('🚨 Alarm Tripped!')
      .setColor(0xed4245)
      .setDescription(`You entered the right code, but the vault alarm caught you at <@${id}>'s bank (${chance}% chance).`)
      .addFields(
        { name: '💸 Fine', value: fine > 0 ? money(fine) : 'Covered by insurance', inline: true },
        { name: '⛓️ Jail', value: fine > 0 ? fmtDuration(jail) : 'None (insured)', inline: true }
      )
      .setFooter({ text: 'Bank robbery failed' });
    return interaction.update({ embeds: [embed], components: bankRobKeypadRows(session.nonce, true) });
  }

  const safeFloor = Math.floor(target.bank * (config.safeFloorPct / 100));
  const stealable = Math.max(0, target.bank - safeFloor);
  const pct = randInt(config.bankRobMinPct, config.bankRobMaxPct);
  const amt = Math.min(stealable, Math.floor(target.bank * pct / 100));
  if (amt <= 0) {
    return interaction.update({
      embeds: [new EmbedBuilder()
        .setTitle('🛡️ Vault Too Protected')
        .setColor(0xe74c3c)
        .setDescription(`<@${id}>'s bank is protected by the ${config.safeFloorPct}% safe floor — nothing to steal.`)],
      components: bankRobKeypadRows(session.nonce, true)
    });
  }
  target.bank -= amt;
  eco.save(target);
  u.cash += amt;
  u.stats.robWins = (Number(u.stats.robWins) || 0) + 1;
  u.criminalLevel = 0;
  eco.save(u);
  db.addTransaction(id, 'bank_robbed', -amt, `bank robbed by ${attackerId}`);
  db.addTransaction(attackerId, 'bankrob', amt, `bank robbed ${id}`);
  db.logAdmin(attackerId, 'bankrob', `target=${id} amount=${amt} pct=${pct} chance=${chance}`);
  const embed = new EmbedBuilder()
    .setTitle('🏦 Vault Cracked!')
    .setColor(0x2ecc71)
    .setDescription(`You cracked <@${id}>'s vault and stole **${money(amt)}** (${pct}% of their bank).`)
    .addFields(
      { name: '💰 Stolen', value: money(amt), inline: true },
      { name: '🎲 Chance', value: `${chance}%`, inline: true },
      { name: '🏦 Their bank left', value: money(target.bank), inline: true }
    )
    .setFooter({ text: 'Criminal Lv reset to 0/5' });
  return interaction.update({ embeds: [embed], components: bankRobKeypadRows(session.nonce, true) });
}

async function handleBankRobKeypad(interaction, session) {
  if (!interaction || !interaction.user || interaction.user.id !== session.attackerId) {
    return interaction.reply({
      content: '❌ This keypad belongs to someone else — run `.bankrob @user` to open your own.',
      ephemeral: true
    }).catch(() => {});
  }
  if (session.finalized) return interaction.deferUpdate().catch(() => {});
  const action = String(interaction.customId || '').split(':')[2] || '';
  if (/^\d$/.test(action)) {
    if (session.entered.length < 4) session.entered += action;
    // Digits are acknowledged silently (no message edit per tap). Editing the
    // whole embed + 12 buttons on every tap caused Discord rate-limit queues
    // and made the keypad feel laggy; now only Confirm edits the message.
    return interaction.deferUpdate().catch(() => {});
  }
  if (action === 'clear') {
    const had = session.entered.length > 0;
    session.entered = '';
    if (!had) return interaction.deferUpdate().catch(() => {});
    return interaction.reply({
      content: '⌫ Cleared — tap the 4 digits again, then press **✔ Confirm**.',
      ephemeral: true
    }).catch(() => {});
  }
  if (action === 'ok') {
    if (session.entered.length < 4) {
      return interaction.reply({
        content: `You've tapped **${session.entered.length}/4** digits — enter all 4, then press **✔ Confirm**.`,
        ephemeral: true
      }).catch(() => {});
    }
    if (session.entered !== session.code) {
      session.attempts += 1;
      session.entered = '';
      if (session.attempts >= session.maxAttempts) return finishBankRobLockout(interaction, session);
      const left = session.maxAttempts - session.attempts;
      return interaction.update({
        embeds: [bankRobKeypadEmbed(session, { error: `Wrong code — **${left}** ${left === 1 ? 'try' : 'tries'} left.` })],
        components: bankRobKeypadRows(session.nonce)
      });
    }
    return finishBankRobAttempt(interaction, session);
  }
}

commands.rob = async (msg, args) => {
  const id = mentionedId(args[0] || '');
  if (!id) return replies.err(msg, 'Usage: `.rob @user`');
  if (id === msg.author.id) return replies.err(msg, 'You cannot rob yourself.');
  const u = eco.get(msg.author.id);
  const cooldownKey = 'rob:' + id;
  const left = eco.onCooldown(u, cooldownKey, config.robCooldown);
  if (left) return cooldownReply(msg, left, `.rob @${id}`);
  const injured = Number(u.cooldowns && u.cooldowns.robInjuryUntil) || 0;
  if (injured > Date.now()) {
    return replies.err(msg, `You're injured from a failed caravan ambush. Recover in **${fmtDuration(injured - Date.now())}**.`);
  }
  if (eco.inJail(u)) return replies.err(msg, 'You are in jail! Wait for your release.');

  const target = eco.get(id);
  if (target.cash <= 0) return replies.err(msg, 'That user has no unbanked cash to rob. Use `.bankrob` for their bank.');

  // Safe floor: this % of the target's cash can never be stolen.
  const safeFloor = Math.floor(target.cash * (config.safeFloorPct / 100));
  const stealable = target.cash - safeFloor;
  if (stealable <= 0) {
    return replies.err(msg, `🛡️ <@${id}>'s cash is protected by the ${config.safeFloorPct}% safe floor.`);
  }

  eco.setCooldown(u, cooldownKey);
  eco.save(u);

  const penalty = criminalPenalty(u);
  const failChance = Math.min(0.95, Math.max(0, Number(config.robFailChance) + penalty.extraFailChance));

  if (Math.random() < failChance) {
    // Failed robbery: criminal level goes up, fine + jail unless insured.
    u.criminalLevel = Math.min(5, penalty.level + 1);
    let text;
    let fine = 0;
    if (eco.hasInsurance(u)) {
      text = `🚔 Robbery failed! Insurance covered the fine. Criminal level: **${u.criminalLevel}/5**.`;
    } else {
      fine = Math.floor(u.cash * 0.1);
      u.cash -= fine;
      const jail = Math.round(config.jailMs * penalty.extraJailMult);
      u.jailUntil = Date.now() + Math.max(1000, jail);
      text = `🚔 Robbery failed! Fined **${money(fine)}** and jailed for **${fmtDuration(Math.max(1000, jail))}**. Criminal level: **${u.criminalLevel}/5**.`;
    }
    eco.save(u);
    db.logAdmin(msg.author.id, 'rob_fail', `target=${id} fine=${fine} criminal=${u.criminalLevel}`);
    return replies.ok(msg, text);
  }

  // Successful robbery. A target with a protection item, or one who was
  // robbed in the last `cashProtectionDuration`, only loses a reduced cut.
  const protectedByItem = hasCashProtection(target);
  const recentlyRobbed = (Number(target.cooldowns && target.cooldowns.robProtectionUntil) || 0) > Date.now();
  const protectedTarget = protectedByItem || recentlyRobbed;
  let pct = randInt(config.robMinPct, config.robMaxPct);
  if (protectedTarget) pct = Math.max(1, Math.round(pct * (Number(config.protectionEffectivePct) / 100)));
  const amt = Math.min(stealable, Math.floor(target.cash * pct / 100));
  if (amt <= 0) return replies.err(msg, 'Nothing to steal.');

  target.cash -= amt;
  target.cooldowns = target.cooldowns || {};
  target.cooldowns.robProtectionUntil = Date.now() + config.cashProtectionDuration;
  eco.save(target);

  u.cash += amt;
  u.stats.robWins = (Number(u.stats.robWins) || 0) + 1;
  u.criminalLevel = 0;
  eco.save(u);
  db.addTransaction(id, 'robbed', -amt, `robbed by ${msg.author.id}`);
  db.addTransaction(msg.author.id, 'rob', amt, `robbed ${id}`);
  db.logAdmin(msg.author.id, 'rob', `target=${id} amount=${amt} pct=${pct}${protectedTarget ? (protectedByItem ? ' protected=item' : ' protected=recent') : ''}`);

  const protNote = protectedTarget
    ? `\n🛡️ Target ${protectedByItem ? 'had a cash protection item' : 'was recently robbed'} — reduced take (${pct}%).`
    : '';
  return replies.ok(msg, `🦹 Robbery successful! You stole **${money(amt)}** (${pct}%) from <@${id}>'s unbanked cash!${protNote}`);
};

commands.bankrob = async (msg, args) => {
  const id = mentionedId(args[0] || '');
  if (!id) return replies.err(msg, 'Usage: `.bankrob @user`');
  if (id === msg.author.id) return replies.err(msg, 'You cannot rob yourself.');
  const u = eco.get(msg.author.id);
  const lockLeft = (Number(u.cooldowns && u.cooldowns.bankrobLockUntil) || 0) - Date.now();
  if (lockLeft > 0) {
    return replies.err(msg, `❌ Too many wrong bank robbery codes earlier — try again in **${fmtDuration(lockLeft)}**.`);
  }
  const left = eco.onCooldown(u, 'bankrob', config.bankRobCooldown);
  if (left) return cooldownReply(msg, left, '.bankrob');
  if (eco.inJail(u)) return replies.err(msg, 'You are in jail! Wait for your release.');

  const target = eco.get(id);
  if (target.bank <= 0) return replies.err(msg, 'That user has no banked money.');
  if ((Number(target.cooldowns && target.cooldowns.bankProtectUntil) || 0) > Date.now()) {
    const protLeft = target.cooldowns.bankProtectUntil - Date.now();
    return replies.err(msg, `🛡️ That bank is protected for another **${fmtDuration(protLeft)}**!`);
  }

  // Safe floor: this % of the target's bank can never be stolen.
  const safeFloor = Math.floor(target.bank * (config.safeFloorPct / 100));
  if (target.bank - safeFloor <= 0) {
    return replies.err(msg, `🛡️ <@${id}>'s bank is protected by the ${config.safeFloorPct}% safe floor.`);
  }

  // Disable any keypad this player still has open before opening a new one.
  const oldNonce = bankRobActive.get(msg.author.id);
  if (oldNonce) {
    const old = bankRobSessions.get(oldNonce);
    bankRobActive.delete(msg.author.id);
    if (old && !old.finalized) {
      old.finalized = true;
      bankRobSessions.delete(oldNonce);
      try { if (old.collector) old.collector.stop('replaced'); } catch (_) { /* ignore */ }
      try {
        if (old.message && typeof old.message.edit === 'function') {
          await old.message.edit({
            embeds: [bankRobExpiredEmbed(old, 'A newer `.bankrob` opened — this keypad is no longer active.')],
            components: bankRobKeypadRows(oldNonce, true)
          });
        }
      } catch (_) { /* message may have been deleted */ }
    }
  }

  const session = {
    nonce: newBankRobNonce(),
    attackerId: msg.author.id,
    targetId: id,
    code: String(randInt(1000, 9999)),
    entered: '',
    attempts: 0,
    maxAttempts: bankRobMaxAttempts(),
    vaultAtPrompt: target.bank,
    criminalAtStart: Math.max(0, Math.min(5, Number(u.criminalLevel) || 0)),
    expiresAt: Date.now() + BANKROB_CODE_TTL,
    finalized: false,
    message: null,
    collector: null
  };
  bankRobSessions.set(session.nonce, session);
  bankRobActive.set(msg.author.id, session.nonce);

  let sent;
  try {
    sent = await msg.reply({ embeds: [bankRobKeypadEmbed(session)], components: bankRobKeypadRows(session.nonce) });
  } catch (err) {
    bankRobSessions.delete(session.nonce);
    if (bankRobActive.get(msg.author.id) === session.nonce) bankRobActive.delete(msg.author.id);
    throw err;
  }
  session.message = sent;
  if (!sent || typeof sent.createMessageComponentCollector !== 'function') return sent;

  const nonce = session.nonce;
  const collector = sent.createMessageComponentCollector({ time: BANKROB_CODE_TTL });
  session.collector = collector;
  collector.on('collect', interaction => {
    const cid = String((interaction && interaction.customId) || '');
    if (!cid.startsWith(`bankpin:${nonce}:`)) {
      // Button from an older/other keypad — acknowledge so Discord doesn't
      // show "This interaction failed".
      if (cid.startsWith('bankpin:') && interaction && typeof interaction.deferUpdate === 'function') {
        interaction.deferUpdate().catch(() => {});
      }
      return;
    }
    handleBankRobKeypad(interaction, session).catch(err => {
      console.error('[bankrob] keypad error:', err && err.message ? err.message : err);
      if (interaction && !interaction.replied && !interaction.deferred) {
        interaction.reply({ content: '❌ Keypad error — run `.bankrob @user` again.', ephemeral: true }).catch(() => {});
      }
    });
  });
  collector.on('end', () => {
    if (session.finalized) return;
    session.finalized = true;
    bankRobSessions.delete(nonce);
    if (bankRobActive.get(session.attackerId) === nonce) bankRobActive.delete(session.attackerId);
    if (session.message && typeof session.message.edit === 'function') {
      session.message.edit({
        embeds: [bankRobExpiredEmbed(session)],
        components: bankRobKeypadRows(nonce, true)
      }).catch(() => {});
    }
  });
  return sent;
};

commands.quest = async (msg) => {
  const u = eco.get(msg.author.id);
  const today = new Date().toDateString();
  if (u.quests.day !== today) { u.quests = { day: today, mines: 0, claim: false }; eco.save(u); }
  const progress = Math.min(5, u.quests.mines || 0);
  if (progress >= 5 && !u.quests.claim) {
    u.quests.claim = true;
    eco.save(u);
    eco.mint(msg.author.id, 800, 'quest', 'daily quest');
    progressClan(msg.author.id, 'quest', 800);
    return replies.ok(msg, `✅ Quest complete! Reward: **${money(800)}**`);
  }
  replies.ok(msg, `📋 Daily quest: Mine 5 times today. Progress: **${progress}/5**`);
};

commands.streak = async (msg, args) => {
  const kind = (args[0] || '').toLowerCase();
  if (kind && !['flag', 'box', 'loot'].includes(kind)) {
    return replies.err(msg, 'Usage: `.streak` / `.streak flag` / `.streak box`');
  }
  const u = eco.get(msg.author.id);
  const line = (label, key, totalKey) =>
    `**${label}:** ${u.stats[key] || 0}/${config.streakRequired} (won ${money(u.stats[totalKey] || 0)})`;
  if (!kind) {
    return replies.ok(msg,
      `🔥 ${line('Flag', 'flagStreak', 'flagStreakTotal')}\n` +
      `🔥 ${line('Box', 'boxStreak', 'boxStreakTotal')}\n` +
      `Cash in at 5 with \`.streak flag\` or \`.streak box\`.`);
  }
  const isFlag = kind === 'flag';
  const label = isFlag ? 'Flag' : 'Box';
  const streakKey = isFlag ? 'flagStreak' : 'boxStreak';
  const totalKey = isFlag ? 'flagStreakTotal' : 'boxStreakTotal';
  const s = u.stats[streakKey] || 0;
  if (s < config.streakRequired) {
    return replies.ok(msg, `🔥 ${label} streak: **${s}/${config.streakRequired}**. Be first to claim ${isFlag ? 'flag' : 'box'} drops to build it!`);
  }
  const bonus = Math.floor((u.stats[totalKey] || 0) * config.streakBonusPct / 100);
  u.stats[streakKey] = 0; u.stats[totalKey] = 0;
  eco.save(u);
  eco.mint(msg.author.id, bonus, 'streak', `${label.toLowerCase()} streak bonus`);
  replies.ok(msg, `🔥 ${label} streak bonus paid: **${money(bonus)}** (1.3% of your 5-drop total). Streak reset!`);
};

commands.coinflip = async (msg, args) => {
  const amt = parseInt(args[0]);
  if (!amt || amt < 100) return replies.err(msg, 'Usage: `.coinflip amount` (min $100)');
  if (!eco.canCoverBet(amt, 1.9)) return replies.err(msg, betLimitMsg(1.9));
  if (!eco.collect(msg.author.id, amt, 'bet', 'coinflip')) return replies.err(msg, 'Not enough cash.');
  // Each flip gets its own crypto-random win chance (45–52%, capped for EV<1).
  // Consecutive wins lower the next chance (anti hot-streak), losses raise it slightly.
  const pray = fair.prayBoost(msg.author.id, 'coinflip');
  const winChance = fair.winChance(msg.author.id, 45, 52, 52, pray.bonus);
  const bless = pray.bonus ? `\n🙏 Pray boost: +${pray.bonus}% win chance — ${fmtDuration(pray.left)} left` : '';
  if (fair.hit(winChance)) {
    fair.record(msg.author.id, true);
    const win = Math.floor(amt * 1.9);
    eco.payEssential(msg.author.id, win, 'win', 'coinflip win');
    replies.ok(msg, `🪙 Heads! You won **${money(win)}**!${bless}`);
  } else {
    fair.record(msg.author.id, false);
    replies.ok(msg, `🪙 Tails! You lost **${money(amt)}** to the server treasury.${bless}`);
  }
};

commands.gamble = async (msg, args) => {
  const raw = (args[0] || '').toLowerCase();
  const isAll = raw === 'all';
  const amt = isAll ? eco.get(msg.author.id).cash : parseInt(raw);
  if (!amt || amt < config.gambleMinBet) {
    return replies.err(msg, `Usage: \`.gamble amount|all\` (${money(config.gambleMinBet)}–${money(config.gambleMaxBet)})`);
  }
  if (!eco.canCoverBet(amt, 2.5)) return replies.err(msg, betLimitMsg(2.5));
  if (!eco.collect(msg.author.id, amt, 'bet', 'gamble')) return replies.err(msg, 'Not enough cash.');
  // Per-round crypto-random win chance (40–55%) with streak guard; on a win the
  // payout tier is rolled too, so odds and multiplier are never the same twice.
  const pray = fair.prayBoost(msg.author.id, 'gamble');
  const winChance = fair.winChance(msg.author.id, 40, 55, 58, pray.bonus);
  let mult = 0;
  const ctrl = gameControl.outcome(msg.author.id, 'gamble', null);
  if (ctrl === null ? fair.hit(winChance) : ctrl) {
    const tier = fair.rollPercent();
    mult = tier < 45 ? 1.2 : tier < 80 ? 1.6 : 2.5;
  }
  fair.record(msg.author.id, mult > 0);
  const bless = pray.bonus ? `\n🙏 Pray boost: +${pray.bonus}% win chance — ${fmtDuration(pray.left)} left` : '';
  if (mult === 0) {
    return replies.ok(msg, `🎲 You lost **${money(amt)}** to the server treasury.${bless}`);
  }
  const win = Math.floor(amt * mult);
  eco.payEssential(msg.author.id, win, 'win', 'gamble win');
  replies.ok(msg, `🎲 You won **${money(win)}** (×${mult})!${bless}`);
};

commands.duel = async (msg, args) => {
  const id = mentionedId(args[0] || '');
  const amt = parseInt(args[1]);
  if (!id || !amt) {
    const pending = db.db.prepare('SELECT * FROM duels WHERE target=? AND status=?').all(msg.author.id, 'pending');
    if (!pending.length) return replies.err(msg, 'Usage: `.duel @user amount` or `.duel` to see challenges.');
    const d = pending[0];
    if (!eco.collect(msg.author.id, d.amount, 'bet', 'duel')) {
      eco.payEssential(d.challenger, d.amount, 'refund', 'duel cancelled');
      db.db.prepare('UPDATE duels SET status=? WHERE id=?').run('done', d.id);
      return replies.err(msg, 'Not enough cash to accept. Challenger was refunded.');
    }
    // Both bets are in the treasury now; the winner takes the whole 2x pot.
    const winner = Math.random() < 0.5 ? msg.author.id : d.challenger;
    const pot = d.amount * 2;
    eco.payEssential(winner, pot, 'duel', 'pot');
    db.db.prepare('UPDATE duels SET status=? WHERE id=?').run('done', d.id);
    return replies.ok(msg, `⚔️ Duel winner: <@${winner}> wins **${money(pot)}**!`);
  }
  if (id === msg.author.id) return replies.err(msg, 'Cannot duel yourself.');
  if (amt < config.duelMinBet || amt > config.duelMaxBet) return replies.err(msg, `Bet must be ${money(config.duelMinBet)}–${money(config.duelMaxBet)}.`);
  if (!eco.collect(msg.author.id, amt, 'bet', 'duel challenge')) return replies.err(msg, 'Not enough cash.');
  const did = Math.random().toString(36).slice(2, 10);
  db.db.prepare('INSERT INTO duels (id,challenger,target,amount,status) VALUES (?,?,?,?,?)')
    .run(did, msg.author.id, id, amt, 'pending');
  replies.ok(msg, `⚔️ <@${id}> you were challenged for **${money(amt)}**! Type \`.duel\` to accept. (ID: ${did})`);
};

commands.lottery = async (msg, args) => {
  const action = args[0] || 'buy';
  const row = db.db.prepare('SELECT * FROM lottery WHERE id=1').get() || { pool: 0, entries: '[]' };
  let entries;
  try { entries = JSON.parse(row.entries); } catch { entries = []; }
  if (action === 'buy') {
    if (!eco.collect(msg.author.id, config.lotteryTicketPrice, 'lottery', 'ticket')) return replies.err(msg, 'Not enough cash.');
    entries.push(msg.author.id);
    db.db.prepare('INSERT INTO lottery (id,pool,entries) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET pool=excluded.pool,entries=excluded.entries')
      .run(row.pool + config.lotteryTicketPrice, JSON.stringify(entries));
    return replies.ok(msg, `🎟️ You bought a lottery ticket! Pool: **${money(row.pool + config.lotteryTicketPrice)}**`);
  }
  if (action === 'draw') {
    return replies.err(msg, 'Lottery draws are only available in the admin panel: /admin → Treasury tab.');
  }
  replies.ok(msg, `🎟️ Lottery pool: **${money(row.pool)}** — ${entries.length} tickets. \`.lottery buy\` to enter.`);
};

commands.deposit = async (msg, args) => {
  const raw = (args[0] || '').toLowerCase();
  const u = eco.get(msg.author.id);
  if (raw === 'all' && u.cash <= 0) return replies.err(msg, 'You have no cash to deposit.');
  const amt = raw === 'all' ? u.cash : parseInt(raw);
  if (!amt || amt <= 0) return replies.err(msg, 'Usage: `.deposit amount|all`');
  if (!eco.deposit(msg.author.id, amt)) return replies.err(msg, 'Not enough cash.');
  replies.ok(msg, `🏦 Deposited **${money(amt)}** into your bank.`);
};
commands.dep = commands.deposit;

commands.withdraw = async (msg, args) => {
  const raw = (args[0] || '').toLowerCase();
  const u = eco.get(msg.author.id);
  if (raw === 'all' && u.bank <= 0) return replies.err(msg, 'You have no banked money to withdraw.');
  const amt = raw === 'all' ? u.bank : parseInt(raw);
  if (!amt || amt <= 0) return replies.err(msg, 'Usage: `.withdraw amount|all`');
  if (!eco.withdraw(msg.author.id, amt)) return replies.err(msg, 'Not enough banked money.');
  replies.ok(msg, `🏦 Withdrew **${money(amt)}** from your bank.`);
};
commands.wit = commands.withdraw;

commands.tax = async (msg) => {
  return replies.err(msg, 'Taxes are only available in the admin panel: /admin → Treasury tab.');
};

commands.treasury = async (msg, args) => {
  const total = eco.getTreasury();
  const action = (args[0] || '').toLowerCase();
  if (action === 'give' || action === 'pay') {
    return replies.err(msg, 'Treasury payouts are only available in the admin panel: /admin → Treasury tab.');
  }
  const embed = () => baseEmbed('🏛️ Server Treasury',
    `**Balance:** ${money(total)}\n` +
    `This is the **prize pool**: losing bets/gambles fill it, and it pays gambling wins plus event prizes (like the weekly mining leaderboard).\n` +
    `Mining, selling, daily, work and other normal rewards are created separately and do **not** reduce this pool.`,
    0xf0b232);
  return replies.embed(msg, embed());
};

commands.event = async (msg, args) => {
  const action = (args[0] || 'status').toLowerCase();
  if (action === 'status') {
    const s = events.state();
    const line = (label, info) => {
      const until = info.endsAt ? ` · ends in ${fmtDuration(info.endsAt - Date.now())}` : '';
      const modeText = info.mode === 'forced-on' ? 'FORCED ON' : info.mode === 'forced-off' ? 'FORCED OFF' : (info.scheduled ? 'auto schedule' : 'off (manual only)');
      return `**${label}:** ${info.active ? '🟢 ON' : '⚪ OFF'} (${modeText}${until})${info.mode === 'schedule' && info.scheduledToday ? ' · scheduled today' : ''}`;
    };
    const lines = events.KINDS.map(k => line(`${s[k].emoji} ${s[k].label}`, s[k])).join('\n');
    return replies.embed(msg, baseEmbed('🎉 Events',
      `${lines}\n**Multiplier:** ×${s.multiplier}\n` +
      `**Mining bonus:** ${s.mining.active ? '⭐ Special ore unlocked + rare ore odds boosted (base per roll: 💎 ~10%, 🟣 ~4%, ⭐ ~15% — higher with axe tier/Luck; special guaranteed at least every 4 event mines)' : 'normal rates'}\n` +
      `**Passive income event:** ${s.income.active ? `every .collect payout ×${s.multiplier}` : 'off'}\n` +
      `**Sell price event:** ${s.sell.active ? `every material & fish sell price ×${s.multiplier}` : 'off'}\n\n` +
      `Events are controlled in the admin panel: \`/admin\` → Events tab.`,
      0xf0b232));
  }
  return replies.err(msg, 'Events are only controlled in the admin panel: /admin → Events tab.');
};

commands.bank = async (msg, args) => {
  const action = (args[0] || 'status').toLowerCase();
  if (!args.length || action === 'status') {
    const ms = eco.moneySupply();
    return replies.embed(msg, baseEmbed('🏦 Central Bank',
      `**Treasury:** ${money(ms.treasury)}\n**Players cash:** ${money(ms.cash)}\n**Players bank:** ${money(ms.bank)}\n**Money supply:** ${money(ms.total)}\n` +
      `**Mode:** ${eco.getBankMode()} · **Overdraft limit:** ${money(eco.getOverdraftLimit())} · **Target reserve:** ${money(eco.getTargetReserve())}\n` +
      `**Treasury role:** casino bankroll — bets/gambles are paid from it. Mining, selling and other rewards are minted and never reduce it.\n\n` +
      `Bank settings and payouts are only available in the admin panel: \`/admin\` → Treasury tab.`,
      0x5865f2));
  }
  return replies.err(msg, 'Bank settings and payouts are only available in the admin panel: /admin → Treasury tab.');
};

commands.econ = async (msg, args) => {
  const admin = isAdmin(msg, config.ownerIds);
  const action = (args[0] || '').toLowerCase();
  if (action === 'prices') {
    const minable = new Set(gear.MATERIALS);
    const rows = Object.entries(config.materialValue).map(([k]) => {
      const eventTag = gear.FISH.includes(k) ? ' 🎣' : (k === 'special' ? ' ⭐' : (minable.has(k) ? ' ⛏️' : ' 🌿'));
      return `${k}: ${money(gear.materialPrice(k))}${eventTag}`;
    });
    return replies.embed(msg, baseEmbed('💱 Current Sell Prices', rows.join('\n'), 0x5865f2));
  }
  if (action === 'set') {
    return replies.err(msg, 'Economy settings are only available in the admin panel: /admin → Economy tab.');
  }
  const s = runtime.describe();
  const ms = eco.moneySupply();
  const lines = [
    `**Treasury:** ${money(ms.treasury)} · **Money supply:** ${money(ms.total)} · **Mode:** ${eco.getBankMode()}`,
    `**Sells:** minted (not deducted from the treasury) · **Events:** ×${s.eventMultiplierDefault} ore & sell`,
    `**Daily:** ${money(s.dailyMin)}–${money(s.dailyMax)} · **Work:** ${money(s.workMin)}–${money(s.workMax)}`,
    `**Weekly prize:** ${money(s.weeklyPrize)} · **Weekend tax:** ${s.weekendTaxMode === 'fixed' ? `${money(s.weekendTaxFixed)} per bank` : `${s.weekendTaxPercent}% of bank`} over ${money(s.weekendTaxMinBank)}`,
    `**Overdraft limit:** ${money(s.bankOverdraftLimit)} · **Target reserve:** ${money(s.bankTargetReserve)}`,
    `**Event multiplier default:** ×${s.eventMultiplierDefault}`,
    admin ? '\nUse `.econ prices` to see sell prices.\nEditing settings is panel-only: `/admin` → Economy tab.' : '\nUse `.econ prices` to see sell prices.'
  ];
  return replies.embed(msg, baseEmbed('📊 Economy', lines.join('\n'), 0x5865f2));
};

// ---------- Shop: category pages (each category is its own page/embed) ----------
// Every shop item from `db.getShop()` belongs to exactly one category. Numbers
// stay the global shop index so `.buy <#>` and `.buy <name>` work everywhere.
const SHOP_CATEGORIES = [
  { id: 'loot', emoji: '🎁', name: 'Loot & Keys', desc: 'Loot boxes and keys', types: ['lootbox', 'key'] },
  { id: 'axes', emoji: '⛏️', name: 'Axes', desc: 'Rent or buy mining axes', types: ['axe_rent', 'axe_buy'] },
  { id: 'rods', emoji: '🎣', name: 'Fishing Rods', desc: 'Fishing rods for .fish', types: ['rod_buy'] },
  { id: 'books', emoji: '📚', name: 'Enchant Books', desc: 'Luck, Durability, Power, Critical', types: ['book'] },
  { id: 'protection', emoji: '🛡️', name: 'Protection & Perks', desc: 'Insurance, Bail Card, Bank Protection', types: ['insurance', 'bail', 'bankprotect'] },
  { id: 'businesses', emoji: '🏪', name: 'Businesses', desc: 'Passive income businesses', types: ['business'] },
  { id: 'pets', emoji: '🐾', name: 'Pets', desc: 'Passive income pets', types: ['pet'] },
  { id: 'houses', emoji: '🏠', name: 'Houses', desc: 'Passive income houses', types: ['house'] },
  { id: 'farms', emoji: '🌾', name: 'Farms', desc: 'Passive income farms', types: ['farm'] },
  { id: 'properties', emoji: '🏢', name: 'Properties', desc: 'Upgradable properties (own up to 8)', types: ['property'] },
  { id: 'rings', emoji: '', name: 'Wedding Rings', desc: 'All 24 rings — 4 pages of 6, with ring pictures', types: ['ring'] }
];
const SHOP_PAGE_SIZE = 6;
const RING_PAGE_SIZE = 6; // 24 rings -> 4 pages
// Every shop component id is bound to the player who opened it, e.g.
// `shop_category:<userId>`, `shop_page:<userId>:<cat>:<page>`,
// `shop_back:<userId>`. Other players clicking someone else's shop get a
// private hint to type `.shop` for their own copy — they never edit it.
const SHOP_SELECT_PREFIX = 'shop_category:';

function shopSelectId(ownerId) { return SHOP_SELECT_PREFIX + ownerId; }
function shopOwnedId(prefix, ownerId) { return `${prefix}:${ownerId}`; }
function shopOwnerOf(cid, prefix) {
  // Legacy ids created before owner-locking had no `:<userId>` suffix.
  const rest = String(cid).slice(prefix.length);
  return rest || null;
}
async function shopOwnerGuard(interaction, ownerId) {
  const uid = interaction.user && interaction.user.id;
  if (!ownerId || (uid && uid !== ownerId)) {
    const hint = ownerId
      ? '🛒 This shop menu belongs to someone else — type `.shop` to open your own.'
      : '🛒 This shop menu is outdated — type `.shop` to open a fresh one.';
    await interaction.reply({ content: hint, ephemeral: true }).catch(() => {});
    return false;
  }
  return true;
}

function shopEntries() {
  return db.getShop().map((item, idx) => ({ item, num: idx + 1 }));
}
function shopCategoryItems(cat) {
  return shopEntries().filter(({ item }) => cat.types.includes(item.type));
}
// Visual badge for a ring in the ring-shop listing. The 8 default rings use
// custom Discord emoji strings like `<:simple_band:EMOJI_ID_HERE>` — no default
// Unicode ring emojis are ever substituted in.
function ringIconText(d) {
  const type = (d && d.iconType) || 'emoji';
  if (type === 'image') return '';
  if (type === 'letter') return `[${(d && d.icon) || '?'}]`;
  const icon = (d && d.icon) || '';
  // An unresolved custom-emoji placeholder must never print raw `<:name:...>`
  // text in Discord — the rendered shop card shows the cropped PNG instead.
  if (/EMOJI_ID_HERE/i.test(icon) || /^<:[a-z0-9_]+:\D+>$/i.test(icon)) return '';
  return icon;
}
function shopItemLine({ item, num, client }) {
  const d = item.data || {};
  if (item.type === 'ring') {
    const label = String(item.name).replace(/^Wedding Ring:\s*/, '');
    const desc = d.description ? ` · ${String(d.description).replace(/\s+/g, ' ').slice(0, 90)}` : '';
    // Small ring PNG (custom Discord emoji) at the start of the line, then
    // " - Name of the ring". No big card image, no raw placeholder text.
    let icon = ringAssets.resolveRingEmoji(d.tier, client);
    if (!ringAssets.isCustomEmoji(icon) && ringAssets.isCustomEmoji(d.icon)) icon = d.icon;
    if (!ringAssets.isCustomEmoji(icon)) icon = '';
    return `**${num}.** ${icon ? `${icon} - ` : ''}**${label}** — **${money(item.price)}**${desc}`;
  }
  const rate = d.rate ? ` · ${money(d.rate)}/h` : '';
  const label = String(item.name).replace(/^(Business|Property|House|Farm|Pet):\s*/, '');
  return `**${num}.** ${label} — **${money(item.price)}**${rate}`;
}
function shopSelectRow(ownerId) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(shopSelectId(ownerId))
      .setPlaceholder('🗂️ Choose a category…')
      .addOptions(SHOP_CATEGORIES.map((c, i) => ({
        label: `${i + 1}. ${c.name}`,
        value: c.id,
        ...(c.emoji ? { emoji: c.emoji } : {}),
        description: `${shopCategoryItems(c).length} items`
      })))
  );
}
function shopCategoriesPayload(ownerId) {
  const total = shopEntries().length;
  const lines = SHOP_CATEGORIES.map((c, i) => {
    const n = shopCategoryItems(c).length;
    return `**${i + 1}.** ${c.emoji ? c.emoji + ' ' : ''}**${c.name}** — ${n} item${n === 1 ? '' : 's'} · ${c.desc}`;
  });
  const e = baseEmbed('🛒 Bot Store — Categories',
    lines.join('\n') + `\n\n**${total} items** in **${SHOP_CATEGORIES.length} categories**.\n` +
    `Pick a category from the menu below or type \`.shop <category|#>\` (e.g. \`.shop books\`, \`.shop 10\`).\n` +
    `Buy anything with \`.buy <name|#>\` — the numbers match the full shop list.`,
    0x5865f2);
  e.setFooter({ text: `Page 1/1 · ${SHOP_CATEGORIES.length} categories · ${total} items` });
  return { embeds: [e], components: [shopSelectRow(ownerId)] };
}
function shopCategoryPayload(cat, page = 1, ownerId, client = null) {
  const all = shopCategoryItems(cat);
  const pageSize = cat.id === 'rings' ? RING_PAGE_SIZE : SHOP_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(all.length / pageSize));
  const p = clamp(parseInt(page, 10) || 1, 1, pages);
  const slice = all.slice((p - 1) * pageSize, p * pageSize);
  const catIdx = SHOP_CATEGORIES.findIndex(c => c.id === cat.id);
  const lines = slice.map(x => shopItemLine({ ...x, client }));
  const e = baseEmbed(`${cat.emoji ? cat.emoji + ' ' : ''}${cat.name} — Shop`,
    lines.join('\n') + `\n\nBuy with \`.buy <number|name>\` (e.g. \`.buy ${slice[0] ? slice[0].num : 1}\`).\n` +
    `\`.shop\` to go back to all categories.`,
    0x5865f2);
  e.setFooter({ text: `Page ${p}/${pages} · Category ${catIdx + 1}/${SHOP_CATEGORIES.length} · ${all.length} items` });
  const nav = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`shop_page:${ownerId}:${cat.id}:${p - 1}`)
      .setLabel('◀ Previous')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(p <= 1),
    new ButtonBuilder()
      .setCustomId(`shop_page:${ownerId}:${cat.id}:${p + 1}`)
      .setLabel('Next ▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(p >= pages),
    new ButtonBuilder()
      .setCustomId(shopOwnedId('shop_back', ownerId))
      .setLabel('🗂️ Categories')
      .setStyle(ButtonStyle.Primary)
  );
  return { embeds: [e], components: [nav, shopSelectRow(ownerId)] };
}
function findShopCategory(raw) {
  const q = String(raw || '').trim().toLowerCase();
  if (!q) return null;
  if (/^\d+$/.test(q)) return SHOP_CATEGORIES[parseInt(q, 10) - 1] || null;
  return SHOP_CATEGORIES.find(c => c.id === q)
    || SHOP_CATEGORIES.find(c => c.name.toLowerCase() === q)
    || SHOP_CATEGORIES.find(c => c.name.toLowerCase().startsWith(q))
    || SHOP_CATEGORIES.find(c => c.name.toLowerCase().includes(q))
    || SHOP_CATEGORIES.find(c => c.desc.toLowerCase().includes(q))
    || null;
}

commands.shop = async (msg, args = []) => {
  const ownerId = msg.author.id;
  const raw = args.join(' ').trim();
  if (!raw || /^(categories|cats|cat|category|menu|all)$/i.test(raw)) {
    return msg.reply(shopCategoriesPayload(ownerId));
  }
  // `.shop <category> [page]` — last numeric arg is the page if there are 2+ args
  let catRaw = raw;
  let page = 1;
  if (args.length > 1 && /^\d+$/.test(args[args.length - 1])) {
    page = parseInt(args[args.length - 1], 10);
    catRaw = args.slice(0, -1).join(' ').trim();
  }
  const cat = findShopCategory(catRaw);
  if (!cat) {
    return replies.err(msg, `Unknown category. Type \`.shop\` to see the category list (or \`.shop <name|#>\`).`);
  }
  return msg.reply(shopCategoryPayload(cat, page, ownerId, msg.client));
};

// `.rings` — quick shortcut to the wedding ring shop page.
commands.rings = async (msg, args = []) => {
  const cat = SHOP_CATEGORIES.find(c => c.id === 'rings');
  if (!cat) return replies.err(msg, 'The ring shop is unavailable right now.');
  const page = Math.max(1, parseInt(args[0], 10) || 1);
  return msg.reply(shopCategoryPayload(cat, page, msg.author.id, msg.client));
};

// Component handlers (wired in index.js InteractionCreate).
// Each player's shop is private to them: clicking another player's buttons or
// dropdown gives an ephemeral hint to open their own `.shop`.
async function handleShopSelect(interaction) {
  const cid = String(interaction.customId || '');
  if (!cid.startsWith(SHOP_SELECT_PREFIX)) return false;
  const ownerId = shopOwnerOf(cid, SHOP_SELECT_PREFIX);
  if (!(await shopOwnerGuard(interaction, ownerId))) return true;
  const catId = (interaction.values && interaction.values[0]) || '';
  const cat = SHOP_CATEGORIES.find(c => c.id === catId);
  if (!cat) {
    await interaction.reply({ content: 'Unknown category — type `.shop` again.', ephemeral: true }).catch(() => {});
    return true;
  }
  // Defer first so rendering the ring shop card can never hit Discord's
  // 3-second interaction timeout on the small Wispbyte server.
  await interaction.deferUpdate();
  await interaction.editReply(shopCategoryPayload(cat, 1, ownerId, interaction.client));
  return true;
}
async function handleShopButton(interaction) {
  const cid = String(interaction.customId || '');
  if (cid === 'shop_back' || cid.startsWith('shop_back:')) {
    const ownerId = cid === 'shop_back' ? null : cid.slice('shop_back:'.length);
    if (!(await shopOwnerGuard(interaction, ownerId))) return true;
    await interaction.deferUpdate();
    await interaction.editReply(shopCategoriesPayload(ownerId));
    return true;
  }
  if (cid.startsWith('shop_page:')) {
    // `shop_page:<ownerId>:<catId>:<page>` (legacy `shop_page:<catId>:<page>` has no owner -> guarded)
    const parts = cid.split(':');
    const hasOwner = parts.length >= 4;
    const ownerId = hasOwner ? parts[1] : null;
    if (!(await shopOwnerGuard(interaction, ownerId))) return true;
    const catId = hasOwner ? parts[2] : parts[1];
    const pageRaw = hasOwner ? parts[3] : parts[2];
    const cat = SHOP_CATEGORIES.find(c => c.id === catId);
    if (!cat) return true;
    await interaction.deferUpdate();
    await interaction.editReply(shopCategoryPayload(cat, parseInt(pageRaw, 10) || 1, ownerId, interaction.client));
    return true;
  }
  if (cid.startsWith(SHOP_SELECT_PREFIX)) return true; // select handled separately
  return false;
}

function findShopItem(raw) {
  const items = db.getShop();
  const q = raw.join(' ').trim();
  if (/^\d+$/.test(q)) return items[parseInt(q, 10) - 1] || null;
  const name = q.toLowerCase();
  if (!name) return null;
  return items.find(i => i.name.toLowerCase() === name)
    || items.find(i => i.name.toLowerCase().startsWith(name))
    || (name.length >= 3 ? items.find(i => i.name.toLowerCase().includes(name)) : null);
}

// Human-friendly duration for protection timers, e.g. "6 days" or "12 hours".
function fmtProtectTime(ms) {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins >= 1440) {
    const d = mins / 1440;
    const label = Number.isInteger(d) ? String(d) : d.toFixed(1);
    return `${label} day${d === 1 ? '' : 's'}`;
  }
  if (mins >= 60) {
    const h = mins / 60;
    const label = Number.isInteger(h) ? String(h) : h.toFixed(1);
    return `${label} hour${h === 1 ? '' : 's'}`;
  }
  return `${Math.max(1, mins)} minute${mins === 1 ? '' : 's'}`;
}

function purchaseItem(msg, item) {
  if (eco.get(msg.author.id).cash < item.price) return replies.err(msg, `Need ${money(item.price)}.`);
  if (item.type === 'property' && income.propertiesOf(eco.get(msg.author.id)).length >= income.MAX_PROPERTIES) {
    return replies.err(msg, `You can own at most ${income.MAX_PROPERTIES} properties. Sell one with \`.sellproperty\` first.`);
  }
  eco.takeCash(msg.author.id, item.price, 'shop', item.name);
  const u = eco.get(msg.author.id);
  const d = item.data || {};
  let autoEquipped = '';
  let extra = '';
  const addGear = (kind, gearItem) => {
    u.inventory[kind + 's'].push(gearItem);
    const current = u.inventory[kind + 's'].find(x => x.id === u.gear[kind]);
    if (!current) {
      u.gear[kind] = gearItem.id;
      autoEquipped = ` Auto-equipped your ${kind}.`;
    }
  };
  if (item.type === 'lootbox') u.inventory.items.push('lootbox');
  if (item.type === 'key') u.inventory.items.push('key');
  if (item.type === 'axe_rent') addGear('axe', gear.newAxe(d.tier, true));
  if (item.type === 'axe_buy') addGear('axe', gear.newAxe(d.tier, false));
  if (item.type === 'rod_buy') addGear('rod', gear.newRod(d.tier));
  if (item.type === 'book') u.inventory.books.push(gear.newBook(d.type));
  if (item.type === 'insurance') u.insuranceUntil = Date.now() + 60 * 60 * 1000;
  if (item.type === 'bankprotect') {
    // Buying Bank Protection while one is already active STACKS the duration:
    // 3 days left + buying 3 more days = 6 days left. Buying after it expired
    // starts fresh from now.
    const now = Date.now();
    u.cooldowns = u.cooldowns || {};
    const base = Math.max(now, Number(u.cooldowns.bankProtectUntil) || 0);
    u.cooldowns.bankProtectUntil = base + config.bankProtectMs;
    extra += ` 🛡️ Bank Protection is now active for **${fmtProtectTime(u.cooldowns.bankProtectUntil - now)}** (until <t:${Math.floor(u.cooldowns.bankProtectUntil / 1000)}:R>).`;
  }
  if (item.type === 'bail') u.jailUntil = 0;
  if (item.type === 'ring') u.inventory.items.push({
    type: 'ring', tier: d.tier, ringId: d.ringId, name: item.name, value: d.value,
    iconType: d.iconType || 'emoji', icon: d.icon || '', color: d.color || '#f0b232'
  });
  if (income.SLOT_KEYS.includes(item.type)) u[item.type] = income.newOwned(item);
  if (item.type === 'property') income.addProperty(u, item);
  eco.save(u);
  if (income.SLOT_KEYS.includes(item.type) || item.type === 'property') {
    extra += ` It pays **${money(income.normalize(u[item.type] || income.propertiesOf(u)[income.propertiesOf(u).length - 1]).rate)}/hour** with \`.collect\`.`;
  }
  replies.ok(msg, `🛒 You bought **${item.name}** for **${money(item.price)}**!${extra}${autoEquipped}`);
}

commands.buy = async (msg, args) => {
  const item = findShopItem(args);
  if (!item) return replies.err(msg, 'Item not found. Use `.shop`.');
  return purchaseItem(msg, item);
};

commands.buyproperty = async (msg, args) => {
  const props = db.getShop().filter(i => i.type === 'property');
  if (!args.length) {
    const list = props.map((p, n) => `**${n + 1}.** ${p.name.replace(/^Property:\s*/, '')} — ${money(p.price)} (${money((p.data || {}).rate || 0)}/h)`).join('\n');
    return replies.embed(msg, baseEmbed('🏠 Property Market', list + `\n\nBuy with \`.buyproperty name|#\`. You can own up to ${income.MAX_PROPERTIES} properties.`, 0x5865f2));
  }
  const raw = args.join(' ').trim();
  let item;
  if (/^\d+$/.test(raw)) item = props[parseInt(raw, 10) - 1];
  else {
    const q = raw.toLowerCase();
    item = props.find(p => p.name.toLowerCase() === q || p.name.replace(/^Property:\s*/, '').toLowerCase() === q)
      || props.find(p => p.name.toLowerCase().includes(q) || p.name.replace(/^Property:\s*/, '').toLowerCase().startsWith(q));
  }
  if (!item) return replies.err(msg, 'Property not found. Use `.buyproperty` to see the market.');
  return purchaseItem(msg, item);
};
commands.buyprop = commands.buyproperty;

commands.properties = async (msg) => {
  const u = eco.get(msg.author.id);
  const ov = income.overview(u);
  let card = null;
  try {
    card = cardRender.renderPropertiesCard(u);
  } catch (e) {
    console.error('properties card render failed:', e.message);
  }
  if (card) {
    const embed = new EmbedBuilder()
      .setTitle('🏠 Your Properties & Assets')
      .setColor(0x5865f2)
      .setImage('attachment://properties-card.png')
      .setFooter({ text: `Hourly: ${money(ov.hourly)} · Ready to collect: ${money(ov.ready)} · upgrade/sell costs in .income` })
      .setTimestamp();
    return msg.reply({ embeds: [embed], files: [new AttachmentBuilder(card, { name: 'properties-card.png' })] });
  }
  // Text fallback if rendering ever fails.
  const list = ov.items.filter(i => i.key === 'property');
  if (!list.length) {
    return replies.embed(msg, baseEmbed('🏠 Your Properties',
      `You don't own any properties yet.\nUse \`.buyproperty\` to see the market or \`.shop\` to browse. You can own up to ${income.MAX_PROPERTIES}.`,
      0x5865f2));
  }
  const lines = list.map((p, n) =>
    `**${n + 1}.** ${p.name.replace(/^Property:\s*/, '')} — **Lv ${p.level}** · ${money(p.rate)}/h` +
    `${p.hoursReady > 0 ? ` · ready ${money(p.ready)} (${p.hoursReady}h)` : ''}` +
    `${p.upgradeCost !== null ? ` · upgrade ${money(p.upgradeCost)}` : ' · MAX'}` +
    ` · sell ${money(p.refund)}`
  ).join('\n');
  replies.embed(msg, baseEmbed('🏠 Your Properties',
    `${lines}\n\n**Total:** ${money(ov.hourly)}/h · **Ready to collect:** ${money(ov.ready)}\n` +
    `\`.collect\` to collect · \`.upgrade property name|#\` · \`.sellproperty name|#\``,
    0x5865f2));
};
commands.prop = commands.properties;

commands.sellproperty = async (msg, args) => {
  const query = args.join(' ').trim();
  if (!query) return replies.err(msg, 'Usage: `.sellproperty name|#` (see `.properties`)');
  const u = eco.get(msg.author.id);
  const res = income.sellProperty(u, query);
  if (res.error) return replies.err(msg, res.error);
  eco.save(u);
  const paid = eco.mint(msg.author.id, res.refund, 'sellproperty', res.name);
  replies.ok(msg, `🏠 Sold **${res.name.replace(/^Property:\s*/, '')}** for **${money(paid.paid)}** (55% of what you invested).`);
};

commands.income = async (msg) => {
  const u = eco.get(msg.author.id);
  const ov = income.overview(u);
  if (!ov.items.length) {
    return replies.embed(msg, baseEmbed('💼 Passive Income',
      `You have no passive income sources yet.\nBuy a business, pet, house, farm or property from \`.shop\` (or \`.buyproperty\`).`,
      0x5865f2));
  }
  const lines = ov.items.map(i =>
    `• ${PASSIVE_ICONS[i.key] || '💰'} ${i.name} — **Lv ${i.level}** · ${money(i.rate)}/h` +
    `${i.hoursReady > 0 ? ` · ready **${money(i.ready)}** (${i.hoursReady}h)` : ` · next in ${nextInLabel(i.nextInMs)}`}` +
    `${i.upgradeCost !== null ? ` · upgrade ${money(i.upgradeCost)}` : ' · MAX'}`
  ).join('\n');
  replies.embed(msg, baseEmbed('💼 Passive Income',
    `${lines}\n\n**Hourly total:** ${money(ov.hourly)}\n**Ready now:** ${money(ov.ready)}\n` +
    `\`.collect\` to collect · \`.upgrade business|pet|house|farm\` · \`.upgrade property name|#\` · \`.sellpassive all\``,
    0x5865f2));
};

commands.sell = async (msg, args) => {
  const mat = (args[0] || '').toLowerCase();
  if (mat === 'all') {
    const u = eco.get(msg.author.id);
    const total = gear.sellValue(u);
    if (!total) return replies.err(msg, 'Nothing to sell.');
    gear.sellAll(u);
    eco.save(u);
    const res = eco.mint(msg.author.id, total, 'sell', 'all materials');
    return replies.ok(msg, `💰 Sold all materials for **${money(res.paid)}**!`);
  }
  const amt = parseInt(args[1]) || 1;
  const u = eco.get(msg.author.id);
  const value = gear.materialPrice(mat);
  if (!value) return replies.err(msg, 'Unknown material. Use `.inventory`.');
  if ((u.inventory.materials[mat] || 0) < amt) {
    return replies.err(msg, `You only have **${u.inventory.materials[mat] || 0} ${mat}** (asked for ${amt}). Use \`.sellall\` or \`.inventory\`.`);
  }
  const total = value * amt;
  u.inventory.materials[mat] -= amt;
  eco.save(u);
  const res = eco.mint(msg.author.id, total, 'sell', `${amt} ${mat}`);
  replies.ok(msg, `💰 Sold ${amt} ${mat} for **${money(res.paid)}**.`);
};

commands.sellall = async (msg) => {
  const u = eco.get(msg.author.id);
  const total = gear.sellValue(u);
  if (!total) return replies.err(msg, 'Nothing to sell.');
  gear.sellAll(u);
  eco.save(u);
  const res = eco.mint(msg.author.id, total, 'sell', 'all materials');
  replies.ok(msg, `💰 Sold all materials for **${money(res.paid)}**!`);
};

commands.sellpassive = async (msg, args = []) => {
  const u = eco.get(msg.author.id);
  const kind = (args[0] || '').toLowerCase();
  if (!kind) {
    return replies.err(msg, 'Usage: `.sellpassive all` — or `.sellpassive business|pet|house|farm`. Sells for **55%** of what you invested, same as properties.');
  }
  if (kind !== 'all' && !income.SLOT_KEYS.includes(kind)) {
    return replies.err(msg, 'Usage: `.sellpassive all` — or `.sellpassive business|pet|house|farm`.');
  }
  const res = income.sellPassive(u, kind);
  if (res.error) return replies.err(msg, res.error);
  eco.save(u);
  const paid = eco.mint(msg.author.id, res.total, 'sellpassive', 'passive item');
  const lines = res.sold.map(s => `• ${PASSIVE_ICONS[s.key] || '💰'} ${s.name} — ${money(s.refund)}`).join('\n');
  replies.embed(msg, baseEmbed('🏪 Passive Item Sold',
    `${lines}\n\n**Refund:** ${money(paid.paid)} (55% of invested)\n` +
    `Buy again any time from \`.shop\` · see \`.income\` for what is left.`,
    0x23a55a));
};

// ---------- native Discord inventory (embed + buttons + select menu) ----------
// No canvas, no PNG, no attachments, no files: the whole inventory is an embed
// built from custom application emojis (<:coal:ID> etc.), so hovering any icon
// shows its name natively and a button click can never leave a broken image.
const INV_SELECT_PREFIX = 'invc_item:';
const INV_TOGGLE_PREFIX = 'invc_toggle:';
const INV_COLOR = 0x5865f2;

const INV_BOOK_ICON = { luck: 'book-luck', durability: 'book-durability', power: 'book-power', critical: 'book-critical' };
const INV_BOOK_NAME = { luck: 'Luck', durability: 'Durability', power: 'Power', critical: 'Critical' };

// Short flavour text shown in the ephemeral inspect embed.
const INV_MAT_DESC = {
  stone: 'The most common ore. Always in demand for basic tools.',
  dirt: 'Soft earth dug up while mining. Sells for almost nothing, but it adds up.',
  sand: 'Fine grains gathered from the mine floor.',
  gravel: 'Loose crushed rock. Cheap, plentiful and useful for filling gaps.',
  coal: 'A dark fuel ore. A steady low-tier earner.',
  copper: 'A soft reddish metal, the first real step up from stone.',
  iron: 'Strong, reliable metal used in tools and rods.',
  silver: 'A bright precious metal that sells well.',
  gold: 'A soft but valuable metal that shines in the vault.',
  diamond: 'A brilliant gemstone. Craft a Diamond Axe with 40 of these.',
  netherite: 'The rarest ore in the mine. Craft a Netherite Axe with 80 of these.',
  special: 'A glowing event ore that only appears during special drops.',
  fish: 'An ordinary catch from the fishing rod.',
  salmon: 'A lively pink fish worth a bit more than the common catch.',
  tuna: 'A big, heavy fish that pays a solid price.',
  pufferfish: 'A spiky catch that is worth handling carefully.',
  rarefish: 'A rare, shimmering fish that fetches a high price.',
  shark: 'A fierce deep-water catch. One of the best fishing hauls.',
  goldenfish: 'A legendary golden catch. The most valuable fish in the sea.'
};

function invCutColumn(lines, budget = 980) {
  const out = [];
  let used = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = String(lines[i]);
    if (used + line.length + 1 > budget - 26) {
      out.push(`-# …and ${lines.length - i} more`);
      break;
    }
    out.push(line);
    used += line.length + 1;
  }
  return out.length ? out.join('\n') : '\u200b';
}

// Splits items into two inline embed fields so each section reads as a clean
// two-column block (a non-inline header before each section starts a new row).
function invSectionFields(header, lines) {
  const list = lines.filter(Boolean).map(String);
  const cols = 2;
  const per = Math.ceil(list.length / cols);
  const fields = [{ name: header, value: '\u200b', inline: false }];
  for (let c = 0; c < cols; c++) {
    const slice = list.slice(c * per, (c + 1) * per);
    fields.push({ name: '\u200b', value: slice.length ? invCutColumn(slice) : '\u200b', inline: true });
  }
  return fields;
}

function invMaterialLines(model, showAll) {
  const owned = model.materials.filter(m => m.count > 0);
  const hidden = model.materials.filter(m => m.count <= 0);
  const lines = [];
  if (showAll) {
    for (const m of model.materials) lines.push(`${itemEmojis.itemEmoji(m.icon)} **${m.name}** \`x${m.count}\``);
    return lines;
  }
  if (owned.length) {
    for (const m of owned) lines.push(`${itemEmojis.itemEmoji(m.icon)} **${m.name}** \`x${m.count}\``);
    lines.push(`-# ${hidden.length} empty material${hidden.length === 1 ? '' : 's'} hidden — press **Show All** to view.`);
  } else {
    lines.push('-# No materials yet — mine with `.mine` or fish with `.fish`.');
    lines.push(`-# ${hidden.length} empty materials hidden — press **Show All** to view.`);
  }
  return lines;
}

function invGearLines(model, kind) {
  const list = kind === 'axe' ? model.axes : model.rods;
  if (!list.length) {
    return [kind === 'axe'
      ? '-# No axes yet — craft one with `.craft diamond` / `.craft netherite` or buy from `.shop`.'
      : '-# No rods yet — buy one from `.shop`.'];
  }
  const lines = [];
  const MAX = 14;
  for (const g of list.slice(0, MAX)) {
    lines.push(`${itemEmojis.itemEmoji(g.icon)} **${g.title}**`);
    if (g.rented) lines.push(`-# ${g.sub}`);
    else {
      const pills = (g.pills || []).join(' · ');
      lines.push(`-# ${g.sub}${pills ? ' · ' + pills : ''}`);
    }
  }
  if (list.length > MAX) lines.push(`-# …and ${list.length - MAX} more`);
  return lines;
}

function invBookLines(model) {
  if (!model.books.length) return ['-# No enchanted books yet — open a loot box with `.open` or buy one from `.shop`.'];
  const MAX = 30;
  const lines = model.books.slice(0, MAX).map(b =>
    `${itemEmojis.itemEmoji(INV_BOOK_ICON[b.type] || 'book-luck')} **${INV_BOOK_NAME[b.type] || 'Luck'} Book +${b.level}**`);
  if (model.books.length > MAX) lines.push(`-# …and ${model.books.length - MAX} more`);
  return lines;
}

function invPerkLines(model) {
  return model.perks.map(p => {
    const icon = itemEmojis.itemEmoji(p.icon);
    if (p.count != null) return `${icon} **${p.label}** \`x${p.count}\``;
    const status = p.status || (p.active ? 'Active' : 'Inactive');
    return `${icon} **${p.label}**\n-# ${status}`;
  });
}

function invEquippedLine(label, card) {
  if (!card) return `**Equipped ${label}:** *none*`;
  const icon = itemEmojis.itemEmoji(card.icon);
  if (card.rented) return `**Equipped ${label}:** ${icon} **${card.short}** \`${card.sub}\``;
  const pills = (card.pills || []).join(' · ');
  return `**Equipped ${label}:** ${icon} **${card.short}** \`${card.sub}\`${pills ? ' · ' + pills : ''}`;
}

// Builds the whole inventory as ONE native Discord embed:
//   title  🎒 {username}'s Inventory
//   top    Equipped Axe + Equipped Rod summary line(s)
//   fields MATERIALS, AXES & RODS, ENCHANTED BOOKS, ITEMS & PERKS
// Every item is prefixed with its custom application emoji (<:name:id>) so the
// icon renders crisply and hovering it shows the item name natively.
function inventoryEmbed(user, showAll, username) {
  const model = cardRender.buildInventoryModel(user);
  const name = String(username || 'Player').replace(/[*_`~|\\]/g, '').slice(0, 60) || 'Player';
  const summary = [
    invEquippedLine('Axe', model.equipped.axe),
    invEquippedLine('Rod', model.equipped.rod)
  ].join('\n');
  const fields = [
    ...invSectionFields('⛏️ MATERIALS', invMaterialLines(model, showAll)),
    ...invSectionFields('⚔️ AXES & RODS', [...invGearLines(model, 'axe'), ...invGearLines(model, 'rod')]),
    ...invSectionFields('📚 ENCHANTED BOOKS', invBookLines(model)),
    ...invSectionFields('🎁 ITEMS & PERKS', invPerkLines(model))
  ];
  return new EmbedBuilder()
    .setColor(INV_COLOR)
    .setTitle(`🎒 ${name}'s Inventory`)
    .setDescription(summary)
    .addFields(fields)
    .setFooter({ text: 'Sell with .sell <material> <amount> or .sellall · pick a material below to inspect it' })
    .setTimestamp();
}

// Builds the Show All / Hide Empty toggle + the owned-items inspect dropdown.
function buildInventoryComponents(user, showAll, ownerId) {
  const owned = cardRender.ownedMaterials(user);
  const rows = [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${INV_TOGGLE_PREFIX}${ownerId}:${showAll ? 0 : 1}`)
        .setLabel(showAll ? 'Hide Empty' : 'Show All')
        .setEmoji(showAll ? '🙈' : '👁️')
        .setStyle(showAll ? ButtonStyle.Secondary : ButtonStyle.Primary)
    )
  ];
  if (owned.length) {
    rows.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`${INV_SELECT_PREFIX}${ownerId}`)
        .setPlaceholder('🔍 Inspect an owned item…')
        .addOptions(owned.slice(0, 25).map(it => ({
          label: `${it.name} · x${it.count}`.slice(0, 100),
          value: it.key,
          emoji: itemEmojis.itemEmojiOption(it.icon),
          description: `${it.rarity} · sells for ${money(it.price)} each`.slice(0, 100)
        })))
    ));
  }
  return rows;
}

// Returns the embed + components for the inventory message. No content line,
// no files, no attachments — the title lives inside the embed so edits can
// never duplicate a header.
function inventoryPayload(user, showAll, ownerId, username) {
  return {
    embeds: [inventoryEmbed(user, showAll, username)],
    components: buildInventoryComponents(user, showAll, ownerId)
  };
}

async function handleInvcOwner(interaction, ownerId) {
  const uid = interaction.user && interaction.user.id;
  if (ownerId && uid === ownerId) return true;
  await interaction.reply({
    content: '🎒 This inventory belongs to someone else — type `.inventory` to open your own.',
    ephemeral: true
  }).catch(() => {});
  return false;
}

// Show All / Hide Empty: ONE in-place component update on the same message.
// Only the embed + components are replaced (no files, no attachments to swap),
// so nothing can stack, duplicate or fail to load.
async function handleInventoryButton(interaction) {
  const cid = String(interaction.customId || '');
  if (!cid.startsWith(INV_TOGGLE_PREFIX)) return false;
  const parts = cid.split(':');
  const ownerId = parts[1];
  if (!(await handleInvcOwner(interaction, ownerId))) return true;
  const showAll = parts[2] === '1';
  const u = eco.get(ownerId);
  const username = (interaction.user && (interaction.user.username || interaction.user.displayName)) || 'Player';
  let payload;
  try {
    payload = inventoryPayload(u, showAll, ownerId, username);
  } catch (err) {
    console.error('inventory toggle failed:', err.message);
    await interaction.reply({
      content: '🎒 Could not refresh your inventory — type `.inventory` to try again.',
      ephemeral: true
    }).catch(() => {});
    return true;
  }
  await interaction.update({
    embeds: payload.embeds,
    components: payload.components,
    attachments: []
  });
  return true;
}

// Ephemeral item breakdown from the `Inspect an owned item…` dropdown.
// Uses the custom emoji as the thumbnail URL (no attachment) and never
// touches the inventory message itself.
async function handleInventorySelect(interaction) {
  const cid = String(interaction.customId || '');
  if (!cid.startsWith(INV_SELECT_PREFIX)) return false;
  const ownerId = cid.slice(INV_SELECT_PREFIX.length);
  if (!(await handleInvcOwner(interaction, ownerId))) return true;
  const key = (interaction.values && interaction.values[0]) || '';
  const info = cardRender.materialInfo(key);
  const u = eco.get(ownerId);
  const qty = Math.max(0, Math.floor(Number(u.inventory.materials[key]) || 0));
  if (!info || qty <= 0) {
    await interaction.reply({
      content: '📦 You no longer own that item — open `.inventory` again for a fresh list.',
      ephemeral: true
    }).catch(() => {});
    return true;
  }
  const total = info.price * qty;
  const embed = new EmbedBuilder()
    .setColor(info.rarityColor)
    .setTitle(`${itemEmojis.itemEmoji(info.icon)} ${info.name}`)
    .setDescription(
      `*${INV_MAT_DESC[key] || 'A material from your inventory.'}*\n\n` +
      `**Quantity:** x${qty}\n` +
      `**Rarity:** ${info.rarity}\n` +
      `**Sell value:** ${money(info.price)} each · ${money(total)} for all ${qty}\n\n` +
      `Sell with \`.sell ${key} <amount>\` — e.g. \`.sell ${key} ${qty}\``
    )
    .setFooter({ text: 'Item inspected from your inventory' })
    .setTimestamp();
  const thumb = itemEmojis.itemEmojiUrl(info.icon);
  if (thumb) embed.setThumbnail(thumb);
  await interaction.reply({ embeds: [embed], ephemeral: true });
  return true;
}

commands.inventory = async (msg) => {
  const ownerId = msg.author.id;
  const u = eco.get(ownerId);
  const username = (msg.author && (msg.author.username || msg.author.displayName)) || 'Player';
  return msg.reply(inventoryPayload(u, false, ownerId, username));
};
commands.inv = commands.inventory;

commands.buyrole = async (msg, args) => {
  const role = msg.mentions.roles.first();
  const price = roleShop.getPrice();
  if (!role) {
    const allowed = roleShop.getAllowedIds()
      .map(id => { const r = msg.guild && msg.guild.roles && msg.guild.roles.cache.get(id); return r ? `<@&${id}>` : null; })
      .filter(Boolean);
    const offers = wealthRoles.getOffers(msg.author.id);
    const offerText = offers.length
      ? `\n\n**💎 Limited wealth offers:**\n` + offers.map(o =>
        `<@&${o.role_id}> — **${money(o.price)}** · expires <t:${Math.floor(o.expires_at / 1000)}:R>`).join('\n')
      : '';
    return replies.embed(msg, baseEmbed('🎭 Role Shop',
      `Usage: \`.buyrole @role\` (${money(price)})\n` +
      (allowed.length ? `**Available roles:** ${allowed.join(', ')}` : 'No regular roles are currently for sale — ask the owner to add roles in the admin panel.') +
      offerText,
      0x5865f2));
  }
  // Timed wealth-milestone offers are buyable even if not in the static allowlist.
  const offers = wealthRoles.getOffers(msg.author.id);
  const offer = offers.find(o => o.role_id === role.id);
  if (offer) {
    const bought = await wealthRoles.purchaseOffer(msg.author.id, role.id, msg.client, msg.member);
    if (!bought.ok) return replies.err(msg, bought.error);
    return replies.ok(msg, `💎 You bought **${role.name}** for **${money(offer.price)}**! Offer claimed.`);
  }
  // Default deny: only owner-approved roles can be bought.
  if (!roleShop.getAllowedIds().includes(role.id)) {
    return replies.err(msg, 'That role is not available to buy. Type `.buyrole` to see available roles.');
  }
  // Extra guard: staff/admin/moderation roles can never be bought, even if added by mistake.
  if (!roleShop.isSafeRole(role)) {
    return replies.err(msg, 'That role has moderation/admin permissions (or is bot-managed) and cannot be bought.');
  }
  if (msg.member && msg.member.roles && msg.member.roles.cache && msg.member.roles.cache.has(role.id)) {
    return replies.err(msg, 'You already have that role.');
  }
  if (msg.guild && msg.guild.members && msg.guild.members.me && role.position >= msg.guild.members.me.roles.highest.position) {
    return replies.err(msg, 'I cannot give that role. Make sure my role is above it.');
  }
  if (!eco.takeCash(msg.author.id, price, 'buyrole', role.name)) return replies.err(msg, `Need **${money(price)}**.`);
  try {
    await msg.member.roles.add(role);
    replies.ok(msg, `🎭 You bought **${role.name}** for **${money(price)}**!`);
  } catch {
    eco.mint(msg.author.id, price, 'refund', 'role purchase failed');
    replies.err(msg, 'I cannot give that role. Make sure my role is above it.');
  }
};

commands.open = async (msg) => {
  const u = eco.get(msg.author.id);
  const idx = u.inventory.items.indexOf('lootbox');
  if (idx < 0) return replies.err(msg, 'You have no loot boxes. Buy one from `.shop`.');
  u.inventory.items.splice(idx, 1);
  const rewards = gear.lootBoxReward(u);
  eco.save(u);
  replies.ok(msg, `📦 Loot box opened! You got: **${rewards.join(', ')}**`);
};

commands.craft = async (msg, args) => {
  const tier = (args[0] || '').toLowerCase();
  if (!['diamond', 'netherite'].includes(tier)) {
    return replies.err(msg, 'Usage: `.craft diamond` (40 diamond) or `.craft netherite` (80 netherite)');
  }
  const cost = config.craftCost[tier];
  const u = eco.get(msg.author.id);
  const have = u.inventory.materials[tier] || 0;
  if (have < cost) return replies.err(msg, `You need ${cost} ${tier} to craft that axe. You have ${have}.`);
  u.inventory.materials[tier] -= cost;
  const axe = gear.newAxe(tier, false);
  u.inventory.axes.push(axe);
  if (!u.inventory.axes.find(a => a.id === u.gear.axe)) u.gear.axe = axe.id;
  eco.save(u);
  replies.ok(msg, `🔨 You crafted a **${tier} axe** using ${cost} ${tier}!`);
};

commands.equip = async (msg, args) => {
  const kind = (args[0] || '').toLowerCase();
  if (!['axe', 'rod'].includes(kind)) return replies.err(msg, 'Usage: `.equip axe|rod name|index`');
  const u = eco.get(msg.author.id);
  const list = u.inventory[kind + 's'];
  const idx = findItemIndex(list, args.slice(1).join(' ').trim());
  const item = list[idx];
  if (!item) return replies.err(msg, 'Item not found. Check `.inventory`.');
  u.gear[kind] = item.id;
  eco.save(u);
  replies.ok(msg, `✅ Equipped **${item.name || item.tier + ' ' + kind}**.`);
};

commands.repair = async (msg, args) => {
  const u = eco.get(msg.author.id);
  const query = args.join(' ').trim();
  let kind = null, idx = -1;
  if (findItemIndex(u.inventory.axes, query) >= 0) { kind = 'axe'; idx = findItemIndex(u.inventory.axes, query); }
  else if (findItemIndex(u.inventory.rods, query) >= 0) { kind = 'rod'; idx = findItemIndex(u.inventory.rods, query); }
  if (idx < 0) return replies.err(msg, `Axe or rod not found. Use \`.repair iron\` or \`.repair 0\`.`);
  const tier = u.inventory[kind + 's'][idx].tier;
  const res = gear.repairAxe(u, idx, kind);
  if (res.error) return replies.err(msg, res.error);
  eco.save(u);
  replies.ok(msg, `🔧 Repaired your ${tier} ${kind} with ${res.cost} ${res.mat}!`);
};

commands.durability = async (msg, args) => {
  const kind = (args[0] || '').toLowerCase();
  if (!['axe', 'rod'].includes(kind)) return replies.err(msg, 'Usage: `.durability axe|rod name|index`');
  const u = eco.get(msg.author.id);
  const list = u.inventory[kind + 's'];
  const idx = findItemIndex(list, args.slice(1).join(' ').trim());
  const item = list[idx];
  if (!item || typeof item.maxDurability !== 'number') return replies.err(msg, 'Item not found. Check `.inventory`.');
  const cost = config.durabilityBoostCost[item.tier || 'iron'];
  if (!cost) return replies.err(msg, 'No durability upgrade for this tier.');
  if (u.cash < cost) return replies.err(msg, `Need ${money(cost)}.`);
  eco.takeCash(msg.author.id, cost, 'durability', 'durability boost');
  const fresh = eco.get(msg.author.id);
  const target = fresh.inventory[kind + 's'][idx];
  target.maxDurability += config.durabilityBoostAmount;
  target.durability = target.maxDurability;
  eco.save(fresh);
  replies.ok(msg, `🔋 ${item.tier} ${kind} max durability is now **${target.maxDurability}** (full) for **${money(cost)}**!`);
};

commands.combine = async (msg, args) => {
  const i = parseInt(args[0]), j = parseInt(args[1]);
  const u = eco.get(msg.author.id);
  const res = gear.combineAxes(u, i, j);
  if (res.error) return replies.err(msg, res.error);
  eco.save(u);
  replies.ok(msg, `🔧 Combined two axes into a full-durability **${res.axe.tier} axe +${res.axe.power}**!`);
};

commands.upgrade = async (msg, args) => {
  const kind = (args[0] || '').toLowerCase();
  if (income.SLOT_KEYS.includes(kind) || ['property', 'properties', 'prop'].includes(kind)) {
    const u = eco.get(msg.author.id);
    const query = args.slice(1).join(' ').trim();
    const res = income.upgrade(u, kind, query, {
      pay: cost => {
        if (u.cash < cost) return false;
        u.cash -= cost;
        u.stats.spent += cost;
        // Upgrade money leaves the player's wallet and goes to the casino
        // treasury (not burned), so upgrades stay economically honest.
        db.addToTreasury(cost, `upgrade:${kind}`);
        db.addTransaction(msg.author.id, 'upgrade', -cost, `${kind} upgrade`);
        return true;
      }
    });
    if (res.error) {
      if (res.cost) return replies.err(msg, `Need **${money(res.cost)}** to upgrade — you have **${money(u.cash)}**.`);
      return replies.err(msg, res.error);
    }
    eco.save(u);
    return replies.ok(msg, `⬆️ Upgraded **${res.name}** to **Lv ${res.level}** for **${money(res.cost)}** — now earning **${money(res.rate)}/h**!`);
  }
  if (!['axe', 'rod'].includes(kind)) {
    return replies.err(msg, 'Usage: `.upgrade axe|rod name|#` or `.upgrade business|pet|house|farm` or `.upgrade property name|#`');
  }
  const u = eco.get(msg.author.id);
  const idx = findItemIndex(u.inventory[kind + 's'], args.slice(1).join(' ').trim());
  if (idx < 0) return replies.err(msg, 'Item not found. Check `.inventory`.');
  const res = gear.upgradePower(u, kind, idx);
  if (res.error) return replies.err(msg, res.error);
  eco.save(u);
  replies.ok(msg, `⬆️ Upgraded to **+${res.power} power** for **${money(res.cost)}**!`);
};

commands.enchant = async (msg, args) => {
  const kind = (args[0] || '').toLowerCase();
  const bookHelp = 'Usage: `.enchant axe|rod [item] <luck|durability|power|critical|book#>` — e.g. `.enchant axe netherite power book`, `.enchant axe power`, `.enchant rod 0 2`';
  if (!['axe', 'rod'].includes(kind)) return replies.err(msg, bookHelp);
  const u = eco.get(msg.author.id);
  const list = u.inventory[kind + 's'];
  const books = u.inventory.books;
  const BOOK_TYPES = ['luck', 'durability', 'power', 'critical'];
  const filler = new Set(['book', 'books', 'enchant', 'enchanted', 'enchantment', 'of', 'the']);
  // Tokens after `axe|rod`. Accept natural phrasing like
  // `.enchant axe netherite power book` or `.enchant axe power` (equipped item).
  const tokens = args.slice(1).map(t => String(t).toLowerCase().replace(/^[^a-z0-9+]+|[^a-z0-9+]+$/g, '')).filter(Boolean);
  let bookType = null;
  let bookNum = null;
  const rest = [];
  let numericTokens = [];
  for (const t of tokens) {
    if (BOOK_TYPES.includes(t)) { if (!bookType) bookType = t; continue; }
    if (/^\d+$/.test(t)) { numericTokens.push(t); continue; }
    if (filler.has(t) || /^\+\d+$/.test(t)) continue;
    rest.push(t);
  }
  let itemRaw = rest.join(' ').trim();
  let itemIdx;
  if (bookType) {
    // Remaining tokens are the item query (empty -> equipped item).
    itemRaw = rest.join(' ').trim();
    itemIdx = itemRaw ? findItemIndex(list, itemRaw) : list.findIndex(x => x.id === u.gear[kind]);
  } else {
    // No book type word: allow `.enchant axe netherite 1` (item + book #),
    // `.enchant axe 0 1` (item # + book #), or `.enchant axe 1` (equipped + book #).
    if (numericTokens.length >= 1 && (rest.length >= 1 || numericTokens.length >= 2)) {
      bookNum = parseInt(numericTokens[numericTokens.length - 1], 10);
      const numsBefore = numericTokens.slice(0, -1);
      itemRaw = [...rest, ...numsBefore].join(' ').trim();
      itemIdx = findItemIndex(list, itemRaw);
    } else if (numericTokens.length === 1 && rest.length === 0) {
      bookNum = parseInt(numericTokens[0], 10);
      itemIdx = list.findIndex(x => x.id === u.gear[kind]);
    } else {
      itemRaw = tokens.join(' ').trim();
      itemIdx = itemRaw ? findItemIndex(list, itemRaw) : list.findIndex(x => x.id === u.gear[kind]);
    }
  }
  if (itemIdx < 0) return replies.err(msg, `Item not found. Check \`.inventory\` or equip one first.\n${bookHelp}`);
  let bookIdx = -1;
  if (bookType) bookIdx = books.findIndex(b => b.type === bookType);
  else if (bookNum !== null && Number.isFinite(bookNum)) bookIdx = bookNum;
  if (bookIdx < 0 || !books[bookIdx]) {
    const have = books.length
      ? [...new Set(books.map(b => `${b.type} book`))].join(', ')
      : 'none';
    return replies.err(msg, `Book not found${bookType ? ` — you have no **${bookType} book**` : ''}. Your books: ${have}.\n${bookHelp}`);
  }
  const res = gear.enchantItem(u, kind, itemIdx, bookIdx);
  if (res.error) return replies.err(msg, res.error);
  eco.save(u);
  if (res.restored) return replies.ok(msg, `🔧 Durability restored to **${res.restored}**!`);
  replies.ok(msg, `✨ Enchanted with **${res.type} +${res.level}**${res.level >= 16 ? ' **(MAX)**' : ''}!`);
};

commands.voice = async (msg) => {
  const u = eco.get(msg.author.id);
  replies.ok(msg, `🔊 Voice time: **${Math.floor((u.voice.seconds || 0) / 60)} min**. Stay 30 min for **$300**, 1 hour for another **$1,000**!`);
};

commands.collect = async (msg) => {
  const u = eco.get(msg.author.id);
  const res = income.collectAll(u);
  if (!res.total) {
    const ov = income.overview(u);
    if (!ov.items.length) {
      return replies.err(msg, 'No passive income yet. Buy a business, pet, house, farm or property from `.shop` first.');
    }
    const soon = ov.items.slice().sort((a, b) => (a.nextInMs || 0) - (b.nextInMs || 0)).slice(0, 6);
    const lines = soon.map(i =>
      `• ${PASSIVE_ICONS[i.key] || '💰'} ${i.name} — ${money(i.rate)}/h · next in **${nextInLabel(i.nextInMs)}**`
    ).join('\n');
    return replies.embed(msg, baseEmbed('⏳ Passive Income — not ready yet',
      `Payouts land on the hour.\n${lines}\n\n**Hourly total:** ${money(ov.hourly)}\nUse \`.income\` for the full list.`,
      0x5865f2));
  }
  eco.save(u);
  eco.mint(msg.author.id, res.total, 'collect', res.eventMult > 1 ? `passive income (event ×${res.eventMult})` : 'passive income');
  const lines = res.items.slice(0, 15).map(i =>
    `• ${PASSIVE_ICONS[i.key] || '💰'} ${i.label.replace(/^Property:\s*/, '')} — ${money(i.rate)}/h × ${i.hours}h = **${money(i.amount)}**`
  ).join('\n');
  const more = res.items.length > 15 ? `\n…and ${res.items.length - 15} more` : '';
  const eventNote = res.eventMult > 1 ? `\n🎉 **Passive income event ×${res.eventMult}** applied!` : '';
  replies.embed(msg, baseEmbed('💰 Passive Income Collected',
    `${lines}${more}\n\n**Collected: ${money(res.total)}**${eventNote}`, 0x23a55a));
};

commands.rank = async (msg, args) => {
  const u = eco.get(msg.author.id);
  const net = eco.netWorth(u);
  const rank = getWealthRank(net);
  const nextRank = config.wealthRanks.find(r => r.min > net);
  const progress = nextRank ? Math.min(100, Math.floor((net - rank.min) / (nextRank.min - rank.min) * 100)) : 100;
  const bonusPct = config.rankBonusPercent * rank.level;
  const embed = new EmbedBuilder()
    .setTitle(`💎 Your Wealth Rank`)
    .setColor(parseInt(rank.color.replace('#', ''), 16) || 0xf0b232)
    .addFields(
      { name: '🏆 Rank', value: `${rank.emoji} **${rank.name}**`, inline: true },
      { name: '📊 Net Worth', value: `${money(net)}`, inline: true },
      { name: '🎁 Bonus', value: `+${bonusPct}% daily/work`, inline: true },
      { name: '📈 Progress to Next', value: `${progress}%`, inline: true }
    )
    .setDescription(nextRank
      ? `You need **${money(nextRank.min - net)}** more to reach **${nextRank.name}** rank.`
      : 'You have reached the highest rank!')
    .setFooter({ text: 'Rank is based on net worth (cash + bank + property + passive resale value)' });
  return replies.embed(msg, embed);
};

commands.ranks = async (msg) => {
  const lines = config.wealthRanks.map((r, i) => {
    const bonus = config.rankBonusPercent * (i + 1);
    return `**${i + 1}.** ${RANK_EMOJIS[r.name] || '🏅'} **${r.name}** — ${money(r.min)} net worth · +${bonus}% daily/work`;
  }).join('\n');
  return replies.embed(msg, baseEmbed('🏆 Wealth Ranks',
    lines + '\n\nRanks are based on your net worth.\nUse `.rank` to see your current rank.',
    0xf0b232));
};

commands.growsell = async (msg, args) => {
  const S = require('./grow-store');
  const G = require('./grow-game');

  const row = S.db.prepare('SELECT profile_id FROM grow_players WHERE user_id = ?').get(msg.author.id);
  if (!row) return replies.err(msg, 'You have no Grow House profile. Use `.hood` to start one.');
  const p = S.getProfile(row.profile_id);
  if (!p) return replies.err(msg, 'Grow profile not found.');

  const stock = S.getStock(p.id);
  const entries = Object.entries(stock).filter(([, q]) => q > 0);
  if (!entries.length) return replies.err(msg, 'No grow stock to sell. Harvest with `.hood` first.');

  const targetId = String(args[0] || '').toLowerCase();

  // If no product specified, sell everything.
  if (!targetId || targetId === 'all') {
    let totalCoins = 0;
    const soldLines = [];
    for (const [pid, qty] of entries) {
      const pr = G.productById(pid);
      if (!pr) continue;
      if (!S.takeStock(p.id, pid, qty)) continue;
      const value = Math.floor(pr.price * qty * config.growSellMultiplier);
      totalCoins += value;
      soldLines.push(`${pr.emoji} ${pr.name} ×${qty} → ${money(value)}`);
    }
    if (totalCoins <= 0) return replies.err(msg, 'Nothing sellable in stock.');
    eco.mint(msg.author.id, totalCoins, 'growsell', 'sold all grow stock');
    return replies.ok(msg, `💰 Sold all grow stock for **${money(totalCoins)}**!\n${soldLines.join('\n')}`);
  }

  // Sell a specific product.
  const pr = G.productById(targetId);
  if (!pr) return replies.err(msg, 'Unknown grow product. Use `.growshop` to see what you can sell.');
  const qty = Math.max(1, parseInt(args[1]) || 1);
  const have = stock[targetId] || 0;
  if (have < qty) return replies.err(msg, `You only have ${have} ${pr.name}.`);
  if (!S.takeStock(p.id, targetId, qty)) return replies.err(msg, 'Could not sell that stock. Try again.');

  const value = Math.floor(pr.price * qty * config.growSellMultiplier);
  eco.mint(msg.author.id, value, 'growsell', `sold ${qty} ${pr.name}`);
  return replies.ok(msg, `💰 Sold ${qty} ${pr.emoji} ${pr.name} for **${money(value)}**!`);
};

commands.growshop = async (msg) => {
  const C = require('./grow-content');
  const lines = C.PRODUCTS.map(p =>
    `**${p.tier}.** ${p.emoji} **${p.label}** — Seed: ${money(p.cost)} · Sell: ${money(p.price)} · Grow: ${p.growMin}m · Yield: ${p.yieldMin}-${p.yieldMax}`
  ).join('\n');
  return replies.embed(msg, baseEmbed('🌿 Grow House Products',
    lines + '\n\nSell your harvest with `.growsell all` or `.growsell <product> <amount>`.\nBuy seeds with `.hood` → Plant.',
    0x2ecc71));
};

commands.title = async (msg, args) => {
  const text = args.join(' ').slice(0, 32);
  if (!text) return replies.err(msg, 'Usage: `.title text` ($1,000)');
  if (!eco.takeCash(msg.author.id, 1000, 'title', text)) return replies.err(msg, 'Need $1,000.');
  const u = eco.get(msg.author.id); u.title = text; eco.save(u);
  replies.ok(msg, `🎭 Your title is now **${text}**!`);
};

commands.nickname = async (msg, args) => {
  const text = args.join(' ').slice(0, 30);
  if (!text) return replies.err(msg, 'Usage: `.nickname text` ($1,500)');
  if (!eco.takeCash(msg.author.id, 1500, 'nickname', text)) return replies.err(msg, 'Need $1,500.');
  try { await msg.member.setNickname(text); replies.ok(msg, `✅ Nickname changed to **${text}**.`); }
  catch { eco.mint(msg.author.id, 1500, 'refund', 'nickname failed'); replies.err(msg, 'I cannot change your nickname.'); }
};

commands.gift = async (msg, args) => {
  const id = mentionedId(args[0] || ''), amt = parseInt(args[1]);
  if (!id || !amt || amt <= 0) return replies.err(msg, 'Usage: `.gift @user amount`');
  if (!eco.transfer(msg.author.id, id, amt)) return replies.err(msg, 'Not enough cash.');
  replies.embed(msg, baseEmbed('🎁 Gift!', `<@${msg.author.id}> gifted **${money(amt)}** to <@${id}>!`, 0x23a55a));
};

commands.give = async (msg, args) => {
  const id = mentionedId(args[0] || '');
  const amount = parseInt(args[args.length - 1]);
  const name = args.slice(1, -1).join(' ').trim().toLowerCase();
  if (!id || !name || !amount || amount <= 0) {
    return replies.err(msg, 'Usage: `.give @user money|material|item amount`');
  }
  if (id === msg.author.id) return replies.err(msg, 'You cannot give to yourself.');

  if (['money', 'cash', '$'].includes(name)) {
    if (!eco.transfer(msg.author.id, id, amount)) return replies.err(msg, 'Not enough cash.');
    return replies.ok(msg, `💸 You gave **${money(amount)}** to <@${id}>!`);
  }

  const giver = eco.get(msg.author.id);
  const target = eco.get(id);

  if (config.materialValue[name]) {
    if ((giver.inventory.materials[name] || 0) < amount) return replies.err(msg, `You do not have ${amount} ${name}.`);
    giver.inventory.materials[name] -= amount;
    target.inventory.materials[name] = (target.inventory.materials[name] || 0) + amount;
    eco.save(giver); eco.save(target);
    return replies.ok(msg, `📦 You gave ${amount} ${name} to <@${id}>!`);
  }

  const simple = { lootbox: 'lootbox', 'loot box': 'lootbox', key: 'key', 'loot box key': 'key' };
  if (simple[name]) {
    const item = simple[name];
    if (giver.inventory.items.filter(x => x === item).length < amount) {
      return replies.err(msg, `You do not have ${amount} ${name}.`);
    }
    for (let i = 0; i < amount; i++) {
      giver.inventory.items.splice(giver.inventory.items.indexOf(item), 1);
      target.inventory.items.push(item);
    }
    eco.save(giver); eco.save(target);
    return replies.ok(msg, `📦 You gave ${amount} ${name} to <@${id}>!`);
  }

  const tier = ['copper', 'iron', 'diamond', 'netherite', 'wood'].find(t => name.includes(t));
  const moveGear = (kind, predicate) => {
    const key = kind + 's';
    const list = giver.inventory[key];
    const matches = list.filter(predicate);
    if (matches.length < amount) return false;
    const given = matches.slice(0, amount);
    const ids = new Set(given.map(x => x.id));
    giver.inventory[key] = list.filter(x => !ids.has(x.id));
    if (ids.has(giver.gear[kind])) giver.gear[kind] = null;
    target.inventory[key].push(...given);
    return true;
  };

  let moved = false;
  if (name.includes('axe') && tier) moved = moveGear('axe', x => x.tier === tier);
  else if (name.includes('rod') && tier) moved = moveGear('rod', x => x.tier === tier);
  else if (name.includes('book')) {
    const bookType = ['luck', 'durability', 'power', 'critical'].find(t => name.includes(t));
    if (bookType) moved = moveGear('book', x => x.type === bookType);
  }
  if (!moved) return replies.err(msg, 'Unknown item. Use money, a material, or a shop item name.');
  eco.save(giver); eco.save(target);
  return replies.ok(msg, `📦 You gave ${amount} ${name} to <@${id}>!`);
};

commands.stats = async (msg) => {
  const u = eco.get(msg.author.id);
  replies.embed(msg, baseEmbed('📊 Your Stats',
    `**Earned:** ${money(u.stats.earned)}\n**Spent:** ${money(u.stats.spent)}\n` +
    `**Won:** ${money(u.stats.won)}\n**Drops claimed:** ${u.stats.dropsClaimed}\n` +
    `**Rob wins:** ${u.stats.robWins}\n` +
    `**Flag streak:** ${u.stats.flagStreak || 0}\n**Box streak:** ${u.stats.boxStreak || 0}`,
    0x5865f2));
};

commands.history = async (msg) => {
  const rows = db.getTransactions(msg.author.id, 10);
  const text = rows.map(r => `${new Date(r.time).toLocaleString()} — ${r.type}: ${r.amount > 0 ? '+' : ''}${money(r.amount)} (${r.note})`).join('\n') || 'No transactions yet.';
  replies.embed(msg, baseEmbed('📜 Transaction History', text, 0x5865f2));
};

commands.wallet = async (msg) => {
  const u = eco.get(msg.author.id);
  replies.embed(msg, baseEmbed('👛 Wallet',
    `**${msg.author.username}**${u.title ? ` — *${u.title}*` : ''}\n\n` +
    `Cash: **${money(u.cash)}**\nBank: **${money(u.bank)}**\nNet worth: **${money(eco.netWorth(u))}**`,
    0xf0b232));
};

commands.notify = async (msg) => {
  const u = eco.get(msg.author.id);
  u.notify = u.notify ? 0 : 1;
  eco.save(u);
  replies.ok(msg, `🔔 Drop notifications ${u.notify ? 'enabled' : 'disabled'}. You will be DMed when a drop appears.`);
};

commands.ask = async (msg, args) => {
  if (!config.openaiKey) return replies.err(msg, 'ChatGPT is not configured (no OPENAI_API_KEY).');
  const question = args.join(' ');
  if (!question) return replies.err(msg, 'Usage: `.ask question`');
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${config.openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: question }] })
    });
    const data = await res.json();
    const answer = data.choices?.[0]?.message?.content || 'No answer.';
    replies.ok(msg, `🤖 ${answer.slice(0, 1900)}`);
  } catch (e) { replies.err(msg, 'ChatGPT request failed: ' + e.message); }
};

module.exports = {
  commands, replies, SHOP_CATEGORIES, handleShopSelect, handleShopButton,
  handleInventoryButton, handleInventorySelect, buildInventoryComponents, inventoryPayload, inventoryEmbed
};
