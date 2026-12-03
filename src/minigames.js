const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');

const BUTTONS = 8;
const SWEET = [3, 4];
const STEP_MS = 300;
const DURATION_MS = 6000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildRows(prefix, pos) {
  const rows = [new ActionRowBuilder(), new ActionRowBuilder()];
  for (let i = 0; i < BUTTONS; i++) {
    const isSweet = SWEET.includes(i);
    const button = new ButtonBuilder()
      .setCustomId(`${prefix}_${i}`)
      .setLabel(i === pos ? `▶ ${i + 1}` : String(i + 1))
      .setStyle(isSweet ? ButtonStyle.Success : ButtonStyle.Primary);
    rows[i < 4 ? 0 : 1].addComponents(button);
  }
  return rows;
}

function makeEmbed(title, description, color, pos, result) {
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor(color)
    .setFooter({ text: 'Free to play • no money lost on a miss' });
  if (result) {
    embed.setDescription(`${description}\n\n${result}`);
  } else {
    embed.setDescription(
      `${description}\n\n` +
      `🟩 **Sweet spot:** buttons ${SWEET.map(i => i + 1).join(' & ')}\n` +
      `Press the **green button with ▶** — that's a perfect hit (double reward).\n` +
      `Marker now: **${pos + 1}/${BUTTONS}**`
    );
  }
  return embed;
}

async function runTiming(interaction, { title, description, color = 0xf0b232, onResult }) {
  let pos = 0;
  let dir = 1;
  let stopped = false;
  const userId = interaction.user.id;
  const gameId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const prefix = `timing_${gameId}_${userId}`;

  const reply = await interaction.reply({
    embeds: [makeEmbed(title, description, color, pos, null)],
    components: buildRows(prefix, pos),
    fetchReply: true
  });

  const ticker = (async () => {
    while (!stopped) {
      await sleep(STEP_MS);
      if (stopped) break;
      pos += dir;
      if (pos >= BUTTONS - 1) dir = -1;
      if (pos <= 0) dir = 1;
      try {
        await reply.edit({
          embeds: [makeEmbed(title, description, color, pos, null)],
          components: buildRows(prefix, pos)
        });
      } catch {
        break;
      }
    }
  })();

  let perfect = false;
  let resultText = '⌛ You did not press in time — smaller reward.';
  try {
    const collected = await reply.awaitMessageComponent({
      filter: i => i.user.id === userId && i.customId.startsWith(prefix + '_'),
      time: DURATION_MS
    });
    await collected.deferUpdate().catch(() => {});
    stopped = true;
    await ticker.catch(() => {});
    const picked = parseInt(collected.customId.slice(prefix.length + 1), 10);
    perfect = picked === pos && SWEET.includes(pos);
    resultText = perfect
      ? '🎯 **PERFECT HIT!** Double reward!'
      : 'Close — smaller reward, no money lost.';
    await reply.edit({
      embeds: [makeEmbed(title, description, color, pos, resultText)],
      components: []
    }).catch(() => {});
  } catch {
    stopped = true;
    await ticker.catch(() => {});
    await reply.edit({
      embeds: [makeEmbed(title, description, color, pos, resultText)],
      components: []
    }).catch(() => {});
  }

  if (onResult) await onResult(perfect);
}

module.exports = { runTiming };
