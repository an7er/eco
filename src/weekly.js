const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const { money, baseEmbed } = require('./utils');

const commands = {};

function sundayKey(date = new Date()) {
  const diff = date.getUTCDay();
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - diff));
  return start.toISOString().slice(0, 10);
}

function score(u) {
  return (u.stats.weekMines || 0) * 100 + (u.stats.weekValue || 0);
}

function board(limit = 5) {
  return db.allUsers().map(id => {
    const u = eco.get(id);
    return { id, mines: u.stats.weekMines || 0, value: u.stats.weekValue || 0, score: score(u) };
  }).filter(p => p.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

commands.minelb = async (msg) => {
  const list = board(10);
  const text = list.map((p, i) =>
    `**${i + 1}.** <@${p.id}> — ${p.score} pts (⛏️${p.mines} · ${money(p.value)} mined)`
  ).join('\n') || 'No mining activity this week yet.';
  return msg.reply({ embeds: [baseEmbed('🏆 Weekly Mining Leaderboard', text, 0xf0b232)] });
};

async function tick(client) {
  const now = new Date();
  if (now.getUTCDay() !== 0) return;
  const currentKey = sundayKey(now);
  const previousKey = sundayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const flag = `weekly_done_${previousKey}`;
  if (db.getSetting(flag)) return;
  db.setSetting(flag, '1');

  // Weekend bank tax: either a % of every bank above the minimum, or an exact
  // fixed amount (clamped so it never takes more than the bank balance).
  const taxMode = config.weekendTaxMode === 'fixed' ? 'fixed' : 'percent';
  const pct = Math.max(1, Math.min(50, Number(config.weekendTaxPercent) || 5));
  const fixed = Math.max(1, Number(config.weekendTaxFixed) || 1);
  let taxed = 0, taxedUsers = 0;
  for (const id of db.allUsers()) {
    const u = eco.get(id);
    if (u.bank <= config.weekendTaxMinBank) continue;
    let amount = taxMode === 'fixed' ? fixed : Math.floor(u.bank * pct / 100);
    amount = Math.min(amount, u.bank);
    if (amount <= 0) continue;
    u.bank -= amount;
    eco.save(u);
    taxed += amount;
    taxedUsers++;
  }

  // Pay the single #1 for the finished week from the treasury / prize pool
  // (funded by losing bets/gambles; capped if the pool is low).
  const top = board(1)[0];
  let prizePaid = 0;
  if (top) {
    const res = eco.payCapped(top.id, config.weeklyPrize, 'weekly', 'mining leaderboard');
    prizePaid = res.ok ? res.paid : 0;
  }

  // Reset weekly stats for the new week.
  for (const id of db.allUsers()) {
    const u = eco.get(id);
    u.stats.weekKey = currentKey;
    u.stats.weekMines = 0;
    u.stats.weekFish = 0;
    u.stats.weekValue = 0;
    eco.save(u);
  }

  if (!client || !config.generalChannelId) return;
  const channel = await client.channels.fetch(config.generalChannelId).catch(() => null);
  if (!channel) return;
  const lines = [
    `🏆 **Weekly mining winner:** ${top ? `<@${top.id}> — ${money(prizePaid)}${prizePaid < config.weeklyPrize ? ' (bank reserve was low)' : ''}` : 'no one'}`,
    `💼 Weekend bank tax (${taxMode === 'fixed' ? `${money(fixed)} each` : `${pct}%`}): from ${taxedUsers} players — **${money(taxed)}** removed from circulation.`,
    `📊 New week started — use \`.minelb\` to follow the race.`
  ];
  await channel.send({ embeds: [baseEmbed('📅 New Week', lines.join('\n'), 0xf0b232)] }).catch(() => {});
}

module.exports = { commands, tick, board, sundayKey };
