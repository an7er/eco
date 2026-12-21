const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');

const WIDTH = 14;
const SWEET_START = 5;
const SWEET_END = 8;
// One bar cell per STEP_MS. The position is derived from the clock (not from
// how fast Discord answers edits), so the bar never drifts or stalls when an
// edit takes long. STEP_MS also stays under Discord's message-edit rate limit
// (~2 edits/sec), which is what used to cause 1-2s freezes mid-animation.
const STEP_MS = 450;
const DURATION_MS = 6000;
const POLL_MS = 50;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const combos = new Map();

// Position on the bouncing bar for a given elapsed time since start.
function positionAt(elapsed) {
  const steps = Math.floor(Math.max(0, elapsed) / STEP_MS);
  const span = WIDTH - 1;
  const period = span * 2;
  const phase = steps % period;
  return phase <= span ? phase : period - phase;
}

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

  // Clock-driven animation: at most one edit in flight, frames skipped (never
  // queued) if Discord is slow, and the next frame renders the current clock
  // position. No await-chained sleeps, so no stop/resume hiccups.
  let lastSentPos = pos;
  let inFlight = null;
  let editFailed = false;
  const ticker = (async () => {
    while (!stopped) {
      const now = Date.now();
      const elapsed = now - started;
      if (elapsed >= DURATION_MS) break;
      const targetPos = positionAt(elapsed);
      if (!inFlight && !editFailed && targetPos !== lastSentPos) {
        lastSentPos = targetPos;
        const remainingSec = Math.max(0, (DURATION_MS - elapsed) / 1000);
        inFlight = reply.edit({
          embeds: [gameEmbed(title, description, color, targetPos, remainingSec, combo, null)]
        }).catch(() => { editFailed = true; }).finally(() => { inFlight = null; });
      }
      await sleep(POLL_MS);
    }
    if (inFlight) await inFlight.catch(() => {});
  })();

  let perfect = false;
  let result = null;
  try {
    const collected = await reply.awaitMessageComponent({
      filter: i => i.customId === customId && i.user.id === userId,
      time: DURATION_MS
    });
    const clickedAt = Date.now();
    stopped = true;
    await ticker.catch(() => {});
    await collected.deferUpdate().catch(() => {});
    pos = positionAt(clickedAt - started);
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
    pos = positionAt(DURATION_MS);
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

module.exports = { runTiming, positionAt, STEP_MS, DURATION_MS, WIDTH, SWEET_START, SWEET_END };
