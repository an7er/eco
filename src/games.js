const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const gear = require('./gear');
const drops = require('./drops');
const fair = require('./fair');
const gameControl = require('./game-control');
const { randInt, pick, money, mentionedId, baseEmbed, fmtDuration } = require('./utils');

const commands = {};
let quiz = null;
let quizTimer = null;
const rpsGames = new Map();
const petGames = new Map();
const raids = new Map();
const auctionTimers = new Map();

function weekKey() {
  const d = new Date();
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

function trackAction(userId, kind) {
  const u = eco.get(userId);
  if (u.stats.weekKey !== weekKey()) {
    u.stats.weekKey = weekKey();
    u.stats.weekMines = 0;
    u.stats.weekFish = 0;
    u.stats.weekValue = 0;
  }
  u.stats[kind === 'mine' ? 'weekMines' : 'weekFish'] = (u.stats[kind === 'mine' ? 'weekMines' : 'weekFish'] || 0) + 1;
  eco.save(u);
}

function betFrom(raw, id, min, max) {
  const low = (raw || '').toLowerCase();
  const amount = low === 'all' ? eco.get(id).cash : parseInt(low);
  if (!amount || amount < min || (low !== 'all' && amount > max)) return null;
  return amount;
}

function betLimitMsg(maxMult) {
  const max = eco.maxBet(maxMult);
  if (!Number.isFinite(max)) return 'The bank cannot cover that bet right now.';
  if (max < 100) return 'The bank treasury is out of funds right now. Try again later.';
  return `That bet is over the bankroll limit right now. Max bet is **${money(max)}**.`;
}

// ---------- Slots ----------
commands.slots = async (msg, args) => {
  const bet = betFrom(args[0], msg.author.id, 100, Infinity);
  if (!bet) return msg.reply({ content: 'Usage: `.slots amount|all` (min 100)' });
  if (!eco.canCoverBet(bet, 25)) return msg.reply({ content: betLimitMsg(25) });
  if (!eco.collect(msg.author.id, bet, 'slots', 'bet')) return msg.reply({ content: 'Not enough cash.' });
  // Slots: per-spin crypto-random win chance (35–50%) with streak guard. Displays
  // stay consistent with the outcome (pair/triple = win, all different = loss).
  const icons = ['🍒', '🍋', '🔔', '⭐', '💎'];
  const pray = fair.prayBoost(msg.author.id, 'slots');
  const winChance = fair.winChance(msg.author.id, 35, 50, 50, pray.bonus);
  const ctrl = gameControl.outcome(msg.author.id, 'slots', null);
  const isWin = ctrl === null ? fair.hit(winChance) : ctrl;
  fair.record(msg.author.id, isWin);
  let reels, mult = 0;
  if (isWin) {
    if (fair.rollPercent() < 3) {
      const icon = pick(icons);
      reels = [icon, icon, icon];
      mult = icon === '💎' ? 22 : 8;
    } else {
      const icon = pick(icons);
      const other = pick(icons.filter(i => i !== icon));
      const pos = randInt(0, 2);
      reels = [icon, icon, icon];
      reels[pos] = other;
      mult = 1.7;
    }
  } else {
    const shuffled = [...icons].sort(() => Math.random() - 0.5);
    reels = shuffled.slice(0, 3);
  }
  const win = Math.floor(bet * mult);
  if (win) eco.payEssential(msg.author.id, win, 'slots', 'win');
  const bless = pray.bonus ? `\n🙏 Pray boost: +${pray.bonus}% win chance — ${fmtDuration(pray.left)} left` : '';
  return msg.reply({ content: `🎰 **${reels.join(' ')}**\n${win ? `You won **${money(win)}** (×${mult})!` : `No win — ${money(bet)} went to the server treasury.`}${bless}` });
};

// ---------- Dice ----------
commands.dice = async (msg, args) => {
  const bet = betFrom(args[0], msg.author.id, 100, Infinity);
  if (!bet) return msg.reply({ content: 'Usage: `.dice amount|all` (min 100)' });
  if (!eco.canCoverBet(bet, 1.9)) return msg.reply({ content: betLimitMsg(1.9) });
  if (!eco.collect(msg.author.id, bet, 'dice', 'bet')) return msg.reply({ content: 'Not enough cash.' });
  // Per-roll crypto-random odds with streak guard: win 42–49%, tie 5%, lose the
  // rest. The shown dice always match the rolled outcome.
  const pray = fair.prayBoost(msg.author.id, 'dice');
  const winChance = fair.winChance(msg.author.id, 42, 49, 49, pray.bonus);
  const tieChance = 5;
  let you, bot, result;
  const ctrl = gameControl.outcome(msg.author.id, 'dice', null);
  const winRoll = ctrl === null ? fair.hit(winChance) : ctrl;
  if (winRoll) {
    fair.record(msg.author.id, true);
    bot = randInt(1, 5);
    you = randInt(bot + 1, 6);
    const win = Math.floor(bet * 1.9);
    eco.payEssential(msg.author.id, win, 'dice', 'win');
    result = `You win **${money(win)}**!`;
  } else if (ctrl === null && fair.rollPercent() < tieChance) {
    you = bot = randInt(1, 6);
    eco.payEssential(msg.author.id, bet, 'dice', 'push');
    result = `Tie — **${money(bet)}** returned.`;
  } else {
    if (ctrl === null) fair.record(msg.author.id, false);
    you = randInt(1, 5);
    bot = randInt(you + 1, 6);
    result = `You lose **${money(bet)}** to the server treasury.`;
  }
  const bless = pray.bonus ? `\n🙏 Pray boost: +${pray.bonus}% win chance — ${fmtDuration(pray.left)} left` : '';
  return msg.reply({ content: `🎲 You: **${you}** · Bot: **${bot}**\n${result}${bless}` });
};

// ---------- `.pray` — timed win-chance boost ----------
const PRAY_ALIASES = {
  gamble: 'gamble', g: 'gamble',
  dice: 'dice', die: 'dice', d: 'dice',
  slots: 'slots', slot: 'slots', s: 'slots',
  coinflip: 'coinflip', coin: 'coinflip', flip: 'coinflip', cf: 'coinflip'
};

commands.pray = async (msg, args) => {
  const id = msg.author.id;
  const now = Date.now();
  const active = fair.getPray(id, now);
  const games = Object.keys(fair.PRAY_GAMES);
  const activeText = Object.keys(active).length
    ? Object.entries(active).map(([g, until]) => `${fair.PRAY_GAMES[g] || g} — **${fmtDuration(until - now)}** left`).join('\n')
    : 'none active';
  const raw = (args[0] || '').toLowerCase();
  if (!raw) {
    return msg.reply({
      embeds: [baseEmbed('🙏 Pray',
        `Pray for a casino game to bless your luck: **+${fair.PRAY_BONUS_PCT}% win chance** on your roll in that game for **${fair.PRAY_DURATION_MS / 60000} minutes**, capped at the game's break-even max so the house edge always stays, then it goes back to normal.\n\n` +
        `**Usage:** \`.pray <game>\`\n**Games:** ${games.map(g => `\`.pray ${g}\``).join(' · ')}\n\n` +
        `**Active boosts:**\n${activeText}\n\nOnly one game per pray — pray for each game you want blessed.`,
        0xf5b041)]
    });
  }
  const game = PRAY_ALIASES[raw];
  if (!game) {
    return msg.reply({ content: `❌ Unknown game. Pray for one of: ${games.map(g => `\`.pray ${g}\``).join(' · ')}` });
  }
  if (active[game] && active[game] > now) {
    return msg.reply({ content: `🙏 You already prayed for **${game}** — the boost is active for **${fmtDuration(active[game] - now)}** more.` });
  }
  const until = now + fair.PRAY_DURATION_MS;
  fair.setPray(id, game, until);
  return msg.reply({
    embeds: [baseEmbed('🙏 Prayer Answered',
      `You prayed for **${fair.PRAY_GAMES[game]}**.\n**+${fair.PRAY_BONUS_PCT}% win chance** on your roll for \`.${game}\` for the next **${fair.PRAY_DURATION_MS / 60000} minutes** (capped at the game's break-even max — pray can never push the odds past the house edge).\n\nEnds <t:${Math.floor(until / 1000)}:R> — after that your odds go back to normal.`,
      0xf5b041)]
  });
};

// ---------- Roulette ----------
commands.roulette = async (msg, args) => {
  const choice = (args[0] || '').toLowerCase();
  const bet = betFrom(args[1], msg.author.id, 100, Infinity);
  const isNumber = /^\d{1,2}$/.test(choice) && Number(choice) <= 36;
  if ((!['red', 'black'].includes(choice) && !isNumber) || !bet) {
    return msg.reply({ content: 'Usage: `.roulette red|black|number amount|all`' });
  }
  if (!eco.canCoverBet(bet, isNumber ? 35 : 1.9)) return msg.reply({ content: betLimitMsg(isNumber ? 35 : 1.9) });
  if (!eco.collect(msg.author.id, bet, 'roulette', 'bet')) return msg.reply({ content: 'Not enough cash.' });
  const spin = gameControl.rouletteSpin(msg.author.id, choice, isNumber, randInt);
  const color = spin === 0 ? 'green' : (spin >= 1 && spin <= 10 || spin >= 19 && spin <= 28) ? 'red' : 'black';
  let win = 0;
  if (isNumber && Number(choice) === spin) win = Math.floor(bet * 35);
  else if (!isNumber && color === choice && spin !== 0) win = Math.floor(bet * 1.9);
  if (win) eco.payEssential(msg.author.id, win, 'roulette', 'win');
  const icon = color === 'red' ? '🔴' : color === 'black' ? '⚫' : '🟢';
  return msg.reply({ content: `🎡 ${icon} **${spin} ${color}**\n${win ? `You won **${money(win)}**!` : `No win — ${money(bet)} went to the server treasury.`}` });
};

// ---------- Rock paper scissors ----------
commands.rps = async (msg, args) => {
  const id = mentionedId(args[0] || '');
  const move = (args[1] || '').toLowerCase();
  const bet = parseInt(args[2]);
  if (!id || !['rock', 'paper', 'scissors'].includes(move) || !bet || bet < 100) {
    return msg.reply({ content: 'Usage: `.rps @user rock|paper|scissors amount`' });
  }
  if (id === msg.author.id) return msg.reply({ content: 'You cannot challenge yourself.' });
  if (!eco.collect(msg.author.id, bet, 'rps', 'bet')) return msg.reply({ content: 'Not enough cash.' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('game_rps_rock').setLabel('✊ Rock').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('game_rps_paper').setLabel('✋ Paper').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('game_rps_scissors').setLabel('✌️ Scissors').setStyle(ButtonStyle.Danger)
  );
  const reply = await msg.reply({ content: `<@${id}> — <@${msg.author.id}> challenges you to RPS for **${money(bet)}**! They picked **${move}**. Choose below.`, components: [row] });
  rpsGames.set(reply.id, { challenger: msg.author.id, target: id, bet, move });
  setTimeout(() => {
    if (!rpsGames.has(reply.id)) return;
    rpsGames.delete(reply.id);
    eco.payEssential(msg.author.id, bet, 'rps', 'refund');
    reply.edit({ content: 'RPS challenge expired — bet refunded.', components: [] }).catch(() => {});
  }, 60000).unref();
};

// ---------- Flag / treasure quiz ----------
function startQuiz(msg, kind) {
  if (quiz) return msg.reply({ content: 'A quiz is already running.' });
  if (kind === 'flag') {
    const country = pick(drops.COUNTRIES);
    quiz = {
      kind, channelId: msg.channel.id, amount: randInt(300, 1500),
      answers: [...country.names, ...(drops.ALIASES[country.code] || [])],
      text: 'First to type the country name or alias wins!',
      image: `https://flagcdn.com/w320/${country.code}.png`
    };
  } else {
    const riddles = [
      { clue: 'I have keys but no locks. What am I?', answers: ['piano', 'keyboard'] },
      { clue: 'The more you take, the more you leave behind. What am I?', answers: ['footsteps', 'steps'] },
      { clue: 'I have cities but no houses, forests but no trees. What am I?', answers: ['map', 'a map'] },
      { clue: 'What has hands but cannot clap?', answers: ['clock', 'a clock'] }
    ];
    const r = pick(riddles);
    quiz = { kind, channelId: msg.channel.id, amount: randInt(300, 1500), answers: r.answers, text: r.clue, image: null };
  }
  const embed = baseEmbed(kind === 'flag' ? '🚩 Flag Quiz' : '💎 Treasure Hunt',
    `${quiz.text}\nPrize: **${money(quiz.amount)}**! You have **60 seconds**.`, 0xf0b232);
  if (quiz.image) embed.setThumbnail(quiz.image);
  msg.reply({ embeds: [embed] }).then(sent => { quiz.messageId = sent.id; });
  quizTimer = setTimeout(() => {
    if (quiz) { quiz = null; }
  }, 60000).unref();
}

commands.flagquiz = async (msg) => startQuiz(msg, 'flag');
commands.treasure = async (msg) => startQuiz(msg, 'treasure');

async function handleMessage(message) {
  if (!quiz || quiz.claimed) return false;
  if (message.author.bot || message.channel.id !== quiz.channelId) return false;
  const typed = message.content.trim().toLowerCase().replace(/^[.!/]/, '');
  if (!quiz.answers.includes(typed)) return false;
  quiz.claimed = true;
  clearTimeout(quizTimer);
  const winner = message.author.id, amount = quiz.amount, kind = quiz.kind;
  quiz = null;
  eco.mint(winner, amount, 'quiz', `${kind} win`);
  return true;
}

// ---------- Mini boss raid ----------
commands.raid = async (msg) => {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('game_raid_atk').setLabel('⚔️ Attack').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('game_raid_heal').setLabel('💚 Heal').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('game_raid_join').setLabel('➕ Join').setStyle(ButtonStyle.Primary)
  );
  const embed = baseEmbed('👹 Mini Boss Raid', 'A boss appeared! Click **Join**, then Attack or Heal. Shared HP bar — everyone contributes!', 0xf23f43)
    .setDescription(`Boss HP: 1000/1000\nContributors: <@${msg.author.id}>`);
  const reply = await msg.reply({ embeds: [embed], components: [row] });
  raids.set(reply.id, { hp: 1000, maxHp: 1000, damage: new Map(), pool: 0, ended: false, entry: 200 });
  setTimeout(() => {
    if (!raids.has(reply.id)) return;
    raids.delete(reply.id);
    reply.edit({ components: [] }).catch(() => {});
  }, 2 * 60 * 1000).unref();
};

// ---------- Weekly tournaments ----------
commands.tournament = async (msg, args) => {
  const list = db.allUsers().map(id => {
    const u = eco.get(id);
    return { id, mines: u.stats.weekMines || 0, fish: u.stats.weekFish || 0, total: (u.stats.weekMines || 0) + (u.stats.weekFish || 0) };
  }).filter(x => x.total > 0).sort((a, b) => b.total - a.total).slice(0, 5);
  const text = list.map((p, i) => `**${i + 1}.** <@${p.id}> — ${p.total} actions (⛏️${p.mines} 🎣${p.fish})`).join('\n') || 'No activity this week yet.';
  return msg.reply({ embeds: [baseEmbed('🏆 Weekly Tournament', text, 0xf0b232)] });
};
commands.tournamentpay = async (msg) => {
  if (!msg.member?.permissions?.has('Administrator')) return msg.reply({ content: 'Admin only.' });
  return msg.reply({ content: 'Treasury payouts are only available in the admin panel: /admin → Treasury tab.' });
};

// ---------- Pet battle ----------
function petStats(u) {
  if (!u.pet) return null;
  return { name: u.pet.name, hp: 100 + (u.pet.rate || 0) * 2, atk: 10 + Math.floor((u.pet.rate || 0) / 2) };
}
commands.petbattle = async (msg, args) => {
  const id = mentionedId(args[0] || ''), bet = parseInt(args[1]);
  if (!id || !bet || bet < 100) return msg.reply({ content: 'Usage: `.petbattle @user amount`' });
  if (id === msg.author.id) return msg.reply({ content: 'Cannot battle yourself.' });
  const a = eco.get(msg.author.id), b = eco.get(id);
  if (!petStats(a) || !petStats(b)) return msg.reply({ content: 'Both players need a pet from `.shop`.' });
  if (!eco.collect(msg.author.id, bet, 'petbattle', 'bet')) return msg.reply({ content: 'Not enough cash.' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('game_pet_accept').setLabel('⚔️ Accept').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('game_pet_decline').setLabel('❌ Decline').setStyle(ButtonStyle.Secondary)
  );
  const reply = await msg.reply({ content: `<@${id}> — <@${msg.author.id}> challenges your **${petStats(b).name}** to a pet battle for **${money(bet)}**!`, components: [row] });
  petGames.set(reply.id, { challenger: msg.author.id, target: id, bet });
  setTimeout(() => {
    if (!petGames.has(reply.id)) return;
    petGames.delete(reply.id);
    eco.payEssential(msg.author.id, bet, 'petbattle', 'refund');
    reply.edit({ content: 'Pet battle expired — bet refunded.', components: [] }).catch(() => {});
  }, 60000).unref();
};

// ---------- Auction house ----------
commands.auctions = async (msg) => {
  const rows = db.db.prepare('SELECT * FROM auctions WHERE closed = 0 ORDER BY id DESC LIMIT 10').all();
  const text = rows.map(r => `#${r.id} — ${r.item} · current ${money(r.highest)} · ends ${fmtDuration(r.ends_at - Date.now())}`).join('\n') || 'No auctions running.';
  return msg.reply({ embeds: [baseEmbed('🏷️ Auction House', text, 0x5865f2)] });
};
commands.auction = async (msg, args) => {
  const kind = (args[0] || '').toLowerCase();
  const idx = parseInt(args[1]);
  const price = parseInt(args[2]);
  if (!['axe', 'rod', 'book'].includes(kind) || isNaN(idx) || !price || price < 100) {
    return msg.reply({ content: 'Usage: `.auction axe|rod|book index price`' });
  }
  const u = eco.get(msg.author.id);
  const list = u.inventory[kind + 's'];
  const item = list[idx];
  if (!item) return msg.reply({ content: 'Item not found. Check `.inventory`.' });
  list.splice(idx, 1);
  if (u.gear[kind] === item.id) u.gear[kind] = null;
  eco.save(u);
  const info = db.db.prepare('INSERT INTO auctions (seller,item,price,ends_at) VALUES (?,?,?,?)')
    .run(msg.author.id, JSON.stringify({ kind, item }), price, Date.now() + 3 * 60 * 1000);
  const id = info.lastInsertRowid;
  const timer = setTimeout(() => endAuction(id), 3 * 60 * 1000);
  auctionTimers.set(id, timer);
  return msg.reply({ content: `🏷️ Auction #${id} started for **${money(price)}** — ends in 3 minutes.` });
};
commands.bid = async (msg, args) => {
  const id = parseInt(args[0]), amount = parseInt(args[1]);
  const row = db.db.prepare('SELECT * FROM auctions WHERE id = ? AND closed = 0').get(id);
  if (!row || !amount || amount <= row.highest || amount < row.price / 2) return msg.reply({ content: 'Invalid bid.' });
  const u = eco.get(msg.author.id);
  if (u.cash < amount) return msg.reply({ content: 'Not enough cash.' });
  if (row.highest_user && row.highest_user !== msg.author.id) {
    eco.payEssential(row.highest_user, row.highest, 'auction', 'refund');
  }
  eco.collect(msg.author.id, amount, 'auction', `bid #${id}`);
  db.db.prepare('UPDATE auctions SET highest = ?, highest_user = ? WHERE id = ?').run(amount, msg.author.id, id);
  return msg.reply({ content: `💰 You lead auction #${id} with **${money(amount)}**!` });
};
async function endAuction(id) {
  const row = db.db.prepare('SELECT * FROM auctions WHERE id = ? AND closed = 0').get(id);
  if (!row) return;
  db.db.prepare('UPDATE auctions SET closed = 1 WHERE id = ?').run(id);
  const data = JSON.parse(row.item);
  if (row.highest_user) {
    const buyer = eco.get(row.highest_user);
    buyer.inventory[data.kind + 's'].push(data.item);
    eco.save(buyer);
    eco.payEssential(row.seller, row.highest, 'auction', `sale #${id}`);
  } else {
    const seller = eco.get(row.seller);
    seller.inventory[data.kind + 's'].push(data.item);
    eco.save(seller);
  }
}

// ---------- Button handling ----------
function parseMove(customId) { return customId.replace('game_rps_', ''); }

async function handleButton(interaction) {
  const id = interaction.customId;
  if (id.startsWith('game_rps_')) {
    const move = parseMove(id);
    const game = rpsGames.get(interaction.message.id);
    if (!game) return interaction.reply({ content: 'This challenge is over.', ephemeral: true });
    if (interaction.user.id !== game.target) return interaction.reply({ content: 'Not your challenge.', ephemeral: true });
    if (!eco.collect(game.target, game.bet, 'rps', 'bet')) {
      rpsGames.delete(interaction.message.id);
      eco.payEssential(game.challenger, game.bet, 'rps', 'refund');
      return interaction.reply({ content: 'You cannot afford the bet — challenger refunded.', ephemeral: true });
    }
    const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
    let winner = null;
    if (beats[game.move] === move) winner = game.challenger;
    else if (beats[move] === game.move) winner = game.target;
    if (winner) {
      eco.payEssential(winner, game.bet * 2, 'rps', 'pot');
    } else {
      eco.payEssential(game.challenger, game.bet, 'rps', 'push');
      eco.payEssential(game.target, game.bet, 'rps', 'push');
    }
    rpsGames.delete(interaction.message.id);
    const text = winner ? `<@${winner}> wins the **${money(game.bet * 2)}** pot!` : `Tie — both bets returned.`;
    return interaction.update({ content: `🎮 ${game.move} vs ${move} — ${text}`, components: [] });
  }

  if (id.startsWith('game_pet_')) {
    const action = id.replace('game_pet_', '');
    const game = petGames.get(interaction.message.id);
    if (!game) return interaction.reply({ content: 'This battle is over.', ephemeral: true });
    if (interaction.user.id !== game.target) return interaction.reply({ content: 'Not your battle.', ephemeral: true });
    petGames.delete(interaction.message.id);
    if (action === 'decline') {
      eco.payEssential(game.challenger, game.bet, 'petbattle', 'refund');
      return interaction.update({ content: 'Battle declined — bet refunded.', components: [] });
    }
    if (!eco.collect(game.target, game.bet, 'petbattle', 'bet')) {
      eco.payEssential(game.challenger, game.bet, 'petbattle', 'refund');
      return interaction.update({ content: 'Target cannot afford the bet — refunded.', components: [] });
    }
    const a = petStats(eco.get(game.challenger)), b = petStats(eco.get(game.target));
    let ahp = a.hp, bhp = b.hp, log = '';
    while (ahp > 0 && bhp > 0) {
      bhp -= a.atk + randInt(0, 6);
      log += `**${a.name}** hits **${b.name}**!\n`;
      if (bhp <= 0) break;
      ahp -= b.atk + randInt(0, 6);
      log += `**${b.name}** hits back!\n`;
    }
    const winner = bhp <= 0 ? game.challenger : game.target;
    eco.payEssential(winner, game.bet * 2, 'petbattle', 'pot');
    return interaction.update({ content: `🐾 **${winner === game.challenger ? a.name : b.name}** wins the **${money(game.bet * 2)}** pot!\n${log.slice(0, 1500)}`, components: [] });
  }

  if (id.startsWith('game_raid_')) {
    const session = raids.get(interaction.message.id);
    if (!session || session.ended) return interaction.reply({ content: 'Raid is over.', ephemeral: true });
    const userId = interaction.user.id;
    if (id === 'game_raid_join') {
      if (session.damage.has(userId)) return interaction.reply({ content: 'Already joined.', ephemeral: true });
      if (!eco.collect(userId, session.entry, 'raid', 'entry')) return interaction.reply({ content: 'Need the entry fee.', ephemeral: true });
      session.damage.set(userId, 0);
      session.pool += session.entry;
      return interaction.update({ content: `<@${userId}> joined the raid!`, components: interaction.message.components });
    }
    if (!session.damage.has(userId)) return interaction.reply({ content: 'Join first.', ephemeral: true });
    const dmg = id === 'game_raid_atk' ? randInt(25, 60) : -randInt(10, 25);
    session.hp = Math.min(session.maxHp, session.hp - dmg);
    session.damage.set(userId, (session.damage.get(userId) || 0) + Math.max(0, dmg));
    if (session.hp <= 0) {
      session.ended = true;
      raids.delete(interaction.message.id);
      const total = [...session.damage.values()].reduce((a, b) => a + b, 0) || 1;
      let payout = '';
      for (const [uid, d] of session.damage.entries()) {
        const share = Math.floor(session.pool * d / total);
        if (share > 0) { eco.payEssential(uid, share, 'raid', 'boss reward'); payout += `<@${uid}> ${money(share)}\n`; }
      }
      return interaction.update({ content: `🏆 Boss defeated!\n${payout}`, components: [] });
    }
    const embed = EmbedBuilder.from(interaction.message.embeds[0]).setDescription(
      `Boss HP: ${session.hp}/${session.maxHp}\nContributors: ${session.damage.size}`
    );
    return interaction.update({ embeds: [embed], components: interaction.message.components });
  }
}

module.exports = { commands, handleMessage, handleButton, trackAction };
