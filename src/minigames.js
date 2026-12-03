const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder
} = require('discord.js');

const WIDTH = 12;
const SWEET_START = 4;
const SWEET_END = 6;
const STEP_MS = 250;
const DURATION_MS = 6000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function renderBar(pos) {
  let out = '';
  for (let i = 0; i < WIDTH; i++) {
    if (i === pos) out += '🔴';
    else if (i >= SWEET_START && i <= SWEET_END) out += '🟩';
    else out += '⬛';
  }
  return out;
}

async function runTiming(interaction, { title, description, color = 0xf0b232, onResult }) {
  let pos = 0;
  let dir = 1;
  let stopped = false;
  const userId = interaction.user.id;
  const gameId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const customId = `timing_${gameId}_${userId}`;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(customId)
      .setLabel('⏹ HIT!')
      .setStyle(ButtonStyle.Success)
  );

  const prompt = marker =>
    `${description}\n\n` +
    `🎯 **Sweet spot:** ${'🟩'.repeat(SWEET_END - SWEET_START + 1)}\n` +
    `${renderBar(marker)}\n\n` +
    `Press **⏹ HIT!** when 🔴 is on 🟩 — perfect gives double rewards.\n` +
    `🆓 Free to play: no money is spent, a miss only gives a smaller reward.`;

  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(prompt(pos))
    .setColor(color)
    .setFooter({ text: 'No entry fee • No money lost on a miss' });

  const reply = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });

  const ticker = (async () => {
    while (!stopped) {
      await sleep(STEP_MS);
      if (stopped) break;
      pos += dir;
      if (pos >= WIDTH - 1) dir = -1;
      if (pos <= 0) dir = 1;
      try {
        await reply.edit({ embeds: [EmbedBuilder.from(embed).setDescription(prompt(pos))] });
      } catch {
        break;
      }
    }
  })();

  let perfect = false;
  let resultText = 'You did not press in time.';
  try {
    const collected = await reply.awaitMessageComponent({
      filter: i => i.customId === customId && i.user.id === userId,
      time: DURATION_MS
    });
    await collected.deferUpdate().catch(() => {});
    stopped = true;
    await ticker.catch(() => {});
    perfect = pos >= SWEET_START && pos <= SWEET_END;
    resultText = perfect
      ? '🎯 **PERFECT HIT!** Maximum reward!'
      : 'Close — you get a smaller reward.';
    await reply.edit({ embeds: [
      EmbedBuilder.from(embed).setDescription(`${description}\n\n${renderBar(pos)}\n\n${resultText}`)
    ], components: [] }).catch(() => {});
  } catch {
    stopped = true;
    await ticker.catch(() => {});
    await reply.edit({ embeds: [
      EmbedBuilder.from(embed).setDescription(`${description}\n\n${renderBar(pos)}\n\n⌛ ${resultText}`)
    ], components: [] }).catch(() => {});
  }

  if (onResult) await onResult(perfect);
}

module.exports = { runTiming };
