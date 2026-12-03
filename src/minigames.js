const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');

const WIDTH = 14;
const SWEET_START = 5;
const SWEET_END = 8;
const STEP_MS = 220;
const DURATION_MS = 6000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const combos = new Map();

const flavors = [
  'Nice timing!',
  'The sweet spot loves you!',
  'Clean hit — no money lost!',
  'Right on target!',
  'That was smooth!'
];

function renderBar(pos, hit = false) {
  let out = '';
  for (let i = 0; i < WIDTH; i++) {
    if (i === pos) out += hit ? '💥' : '🔴';
    else if (i >= SWEET_START && i <= SWEET_END) out += '🟩';
    else out += '⬛';
  }
  return out;
}

function gameEmbed(title, description, color, pos, seconds, combo, result) {
  const embed = new EmbedBuilder()
    .setTitle(result ? result.title : title)
    .setColor(result ? result.color : color);
  if (result) {
    embed.setDescription(
      `${description}\n\n` +
      `🎯 ${renderBar(pos, true)}\n\n` +
      `${result.text}\n` +
      `🔥 Streak: **${result.combo}**`
    );
  } else {
    embed.setDescription(
      `${description}\n\n` +
      `🎯 Sweet spot: ${'🟩'.repeat(SWEET_END - SWEET_START + 1)}\n` +
      `${renderBar(pos)}\n\n` +
      `⏱️ **${seconds.toFixed(1)}s** left • press when 🔴 is on 🟩\n` +
      `${combo ? `🔥 Combo **x${combo}** — keep it going!` : '✨ Perfect hits build a combo!'}`
    );
  }
  embed.setFooter({ text: 'Free to play • no money lost on a miss' });
  return embed;
}

async function runTiming(interaction, { title, description, color = 0xf0b232, onResult }) {
  let pos = 0;
  let dir = 1;
  let stopped = false;
  const userId = interaction.user.id;
  const key = `${userId}:${title}`;
  const gameId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const customId = `timing_${gameId}_${userId}`;
  const started = Date.now();
  const combo = combos.get(key) || 0;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(customId).setLabel('⏹ HIT!').setStyle(ButtonStyle.Success)
  );

  const reply = await interaction.reply({
    embeds: [gameEmbed(title, description, color, pos, DURATION_MS / 1000, combo, null)],
    components: [row],
    fetchReply: true
  });

  const ticker = (async () => {
    while (!stopped) {
      await sleep(STEP_MS);
      if (stopped) break;
      pos += dir;
      if (pos >= WIDTH - 1) dir = -1;
      if (pos <= 0) dir = 1;
      try {
        await reply.edit({
          embeds: [gameEmbed(
            title, description, color, pos,
            Math.max(0, (DURATION_MS - (Date.now() - started)) / 1000), combo, null
          )]
        });
      } catch {
        break;
      }
    }
  })();

  let perfect = false;
  let result = null;
  try {
    const collected = await reply.awaitMessageComponent({
      filter: i => i.customId === customId && i.user.id === userId,
      time: DURATION_MS
    });
    await collected.deferUpdate().catch(() => {});
    stopped = true;
    await ticker.catch(() => {});
    perfect = pos >= SWEET_START && pos <= SWEET_END;
    const nextCombo = perfect ? combo + 1 : 0;
    combos.set(key, nextCombo);
    result = perfect
      ? {
          title: nextCombo >= 3 ? `🔥 COMBO x${nextCombo}!` : '🎉 PERFECT HIT!',
          text: `💎 Maximum reward! ${flavors[Math.floor(Math.random() * flavors.length)]}`,
          color: 0xf0b232,
          combo: nextCombo
        }
      : {
          title: '😅 MISS!',
          text: '🪙 Smaller reward — no money lost. Try again!',
          color: 0x747f8d,
          combo: 0
        };
    await reply.edit({
      embeds: [gameEmbed(title, description, color, pos, 0, nextCombo, result)],
      components: []
    }).catch(() => {});
  } catch {
    stopped = true;
    await ticker.catch(() => {});
    combos.set(key, 0);
    result = {
      title: '⌛ TOO SLOW!',
      text: '🪙 Smaller reward — no money lost. Try again!',
      color: 0x747f8d,
      combo: 0
    };
    await reply.edit({
      embeds: [gameEmbed(title, description, color, pos, 0, 0, result)],
      components: []
    }).catch(() => {});
  }

  if (onResult) await onResult(perfect);
}

module.exports = { runTiming };
