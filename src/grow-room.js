'use strict';
/**
 * src/grow-room.js — interactive isometric 8-plot grow-room mini-game.
 *
 * Design: hand-inked dark comic / isometric room on a pitch-black background.
 * Requires discord.js v14 and either `@napi-rs/canvas` or `canvas`:
 *     npm i @napi-rs/canvas
 *
 * Assets (extracted/tinted from the hand-inked sheet by tools/build-grow-room-assets.py):
 *     assets/basement_empty.png                        (800x500 empty isometric room, #000 background)
 *     assets/plants/<strain_id>/stage_1.png ... stage_4.png
 *         (transparent potted-plant sprites, pot base centred on the bottom edge)
 *
 * Wire-up in src/index.js (outside the existing shop/hood branches):
 *     const growRoom = require('./grow-room');
 *     // in message command dispatch:
 *     if (name === 'room' || name === 'growroom') return growRoom.commands.room(message);
 *     // at the top of Events.InteractionCreate:
 *     if (String(interaction.customId || '').startsWith('growroom:'))
 *       return growRoom.handleGrowRoomInteraction(interaction).catch(err => console.error(err));
 */

const fs = require('node:fs');
const path = require('node:path');
const {
  AttachmentBuilder, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, StringSelectMenuBuilder
} = require('discord.js');

// ---------- Canvas backend (prefer @napi-rs/canvas, fall back to canvas) ----------
let loadImage = null;
let createCanvas = null;
let canvasBackend = null;
try {
  ({ loadImage, createCanvas } = require('@napi-rs/canvas'));
  canvasBackend = '@napi-rs/canvas';
} catch (_) {
  try {
    ({ loadImage, createCanvas } = require('canvas'));
    canvasBackend = 'canvas';
  } catch (_) {
    // Defer the error until renderGrowRoom() is called so `require` never crashes the bot.
  }
}

// ---------- Tunable configuration ----------
const ROOM_WIDTH = 800;
const ROOM_HEIGHT = 500;
const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const BASE_IMAGE = path.join(ASSETS_DIR, 'basement_empty.png');
const STATE_FILE = path.join(__dirname, '..', 'data', 'grow-room-state.json');
const IMAGE_NAME = 'grow-room.png';
const PLOT_COUNT = 8;
const BOOST_COOLDOWN_MS = 30 * 1000;   // Water / Boost cooldown per room
const BOOST_FRACTION = 0.25;           // Boost shaves 25% of the full grow timer

/**
 * ===========================================================================
 *  ADJUST THE 8 ISOMETRIC PLOT (x, y) ANCHORS HERE
 * ===========================================================================
 * Coordinates are in pixels of the 800x500 `basement_empty.png`. Each anchor is
 * the BOTTOM-CENTRE of a pot/floor tile: each potted-plant sprite is drawn with
 * its bottom edge resting on (x, y) so the terracotta pot sits on the tile.
 *
 * Two isometric rows of 4 tiles on the slate floor of the hand-inked basement
 * (tile lattice measured from the art: row step (+54, +27), diagonal step
 * (-54, +27)). These 8 tile centres sit in the free floor space left/centre of
 * the furnace and crates, avoiding the floor drain.
 *
 * ORDER MATTERS: the array is sorted back-to-front by ascending `y` (painter's
 * algorithm) so front pots/leaves naturally overlap the plants behind them.
 * If you replace basement_empty.png with new art, edit these 8 coordinates to
 * match the new floor tiles and keep them sorted by ascending `y`.
 */
const PLOT_ANCHORS = Object.freeze([
  { x: 292, y: 309 }, // slot 1 — back row, col 1
  { x: 238, y: 336 }, // slot 2 — front row, col 1
  { x: 346, y: 336 }, // slot 3 — back row, col 2
  { x: 291, y: 362 }, // slot 4 — front row, col 2
  { x: 399, y: 362 }, // slot 5 — back row, col 3
  { x: 345, y: 389 }, // slot 6 — front row, col 3
  { x: 453, y: 389 }, // slot 7 — back row, col 4
  { x: 398, y: 415 }  // slot 8 — front row, col 4
]);

// ---------- Strain & growth-stage config ----------
// Each strain has its own economy values and four PNG sprites:
//   ./assets/plants/<strain_id>/stage_1.png ... stage_4.png
// Stage 4 is the harvest-ready stage (reached when elapsed >= growTimeMs).
const STRAINS = Object.freeze({
  green_leaf: {
    id: 'green_leaf', name: 'Green Leaf', emoji: '🌿',
    seedCost: 10, growTimeMs: 2 * 60 * 1000, sellPrice: 24,
    spriteDir: path.join(ASSETS_DIR, 'plants', 'green_leaf')
  },
  emerald_bud: {
    id: 'emerald_bud', name: 'Emerald Bud', emoji: '🍃',
    seedCost: 45, growTimeMs: 4 * 60 * 1000, sellPrice: 110,
    spriteDir: path.join(ASSETS_DIR, 'plants', 'emerald_bud')
  },
  crimson_root: {
    id: 'crimson_root', name: 'Crimson Root', emoji: '🌺',
    seedCost: 160, growTimeMs: 8 * 60 * 1000, sellPrice: 390,
    spriteDir: path.join(ASSETS_DIR, 'plants', 'crimson_root')
  },
  golden_blossom: {
    id: 'golden_blossom', name: 'Golden Blossom', emoji: '🌻',
    seedCost: 600, growTimeMs: 15 * 60 * 1000, sellPrice: 1500,
    spriteDir: path.join(ASSETS_DIR, 'plants', 'golden_blossom')
  }
});

// ---------- Wallet integration (economy bot: mint rewards, burn costs) ----------
const eco = require('./economy');
let wallet = {
  charge: (userId, amount) => !!eco.takeCash(userId, amount, 'spend', 'grow-room seed'),
  award: (userId, amount) => eco.mint(userId, amount, 'earn', 'grow-room harvest')
};
/** Inject a custom wallet adapter for tests or a different economy module. */
function setWalletAdapter(custom) {
  if (!custom || typeof custom.charge !== 'function' || typeof custom.award !== 'function') {
    throw new Error('wallet adapter needs charge(userId, amount) and award(userId, amount)');
  }
  wallet = custom;
}

// ---------- Small helpers ----------
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const money = n => `${Math.floor(Number(n) || 0)}$`;
function fmtDuration(ms) {
  const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${sec}s`;
  return `${sec}s`;
}

/** Fraction (0..1) of the strain's grow timer that has elapsed. */
function plotProgress(plot, now = Date.now()) {
  if (!plot || !plot.strainId) return 0;
  const strain = STRAINS[plot.strainId];
  if (!strain) return 0;
  return clamp((now - Number(plot.plantedAt || now)) / strain.growTimeMs, 0, 1);
}

/**
 * Current growth stage (1..4), derived from (Date.now() - plantedAt) / growTimeMs.
 *   0 <= progress < 1/3 -> 1,  1/3..2/3 -> 2,  2/3..1 -> 3,  progress >= 1 -> 4
 * Stage 4 is only reached when the plant is fully grown (harvest ready).
 * Returns 0 for an empty plot or an unknown strain.
 */
function plotStage(plot, now = Date.now()) {
  if (!plot || !plot.strainId || !STRAINS[plot.strainId]) return 0;
  const progress = plotProgress(plot, now);
  if (progress >= 1) return 4;
  return Math.min(3, Math.floor(progress * 3) + 1);
}

const isReady = (plot, now = Date.now()) => plotStage(plot, now) === 4;
const strainOf = plot => (plot && STRAINS[plot.strainId]) || null;

// ---------- Per-user room state (persisted to JSON so restarts don't lose plots) ----------
const rooms = new Map();

function loadState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    for (const [id, data] of Object.entries(parsed || {})) {
      if (!data || !Array.isArray(data.plots)) continue;
      rooms.set(String(id), {
        ownerId: String(id),
        channelId: data.channelId || '',
        messageId: data.messageId || '',
        lastBoostAt: Number(data.lastBoostAt) || 0,
        plots: Array.from({ length: PLOT_COUNT }, (_, i) => data.plots[i] || null)
      });
    }
  } catch (err) {
    console.error('[grow-room] state load failed:', err.message);
  }
}

function saveState() {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const out = {};
    for (const [id, room] of rooms) out[id] = room;
    fs.writeFileSync(STATE_FILE, JSON.stringify(out));
  } catch (err) {
    console.error('[grow-room] state save failed:', err.message);
  }
}

function roomFor(userId) {
  const key = String(userId);
  let room = rooms.get(key);
  if (!room) {
    room = { ownerId: key, channelId: '', messageId: '', lastBoostAt: 0, plots: Array(PLOT_COUNT).fill(null) };
    rooms.set(key, room);
  }
  return room;
}

// ---------- Image rendering ----------
const imageCache = new Map(); // file path -> loadImage() promise
function cachedImage(file) {
  if (!imageCache.has(file)) imageCache.set(file, loadImage(file));
  return imageCache.get(file);
}

/**
 * Render the full room: basement_empty.png + every planted strain's current
 * growth-stage sprite, drawn in back-to-front (painter's algorithm) order.
 *
 * @param {Array<Object|null>|{plots: Array}} userPlots - 8 plot slots, or falsey for empty
 * @returns {Promise<Buffer>} crisp PNG buffer
 */
async function renderGrowRoom(userPlots) {
  if (!createCanvas || !loadImage) {
    throw new Error('grow-room needs @napi-rs/canvas (or canvas): npm i @napi-rs/canvas');
  }
  if (!fs.existsSync(BASE_IMAGE)) {
    throw new Error(`Missing base image: ${BASE_IMAGE}`);
  }

  const canvas = createCanvas(ROOM_WIDTH, ROOM_HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false; // keep heavy ink outlines crisp, zero blur

  const base = await cachedImage(BASE_IMAGE);
  ctx.drawImage(base, 0, 0, ROOM_WIDTH, ROOM_HEIGHT);

  const plots = Array.isArray(userPlots)
    ? userPlots
    : (userPlots && Array.isArray(userPlots.plots) ? userPlots.plots : []);
  const now = Date.now();

  // PLOT_ANCHORS is sorted back-to-front, so drawing in slot order makes front
  // pots/leaves overlap back plants correctly.
  for (let slot = 0; slot < PLOT_ANCHORS.length; slot++) {
    const plot = plots[slot];
    const strain = strainOf(plot);
    if (!strain) continue; // skip empty slots

    const stage = plotStage(plot, now);
    const spritePath = path.join(strain.spriteDir, `stage_${stage}.png`);
    if (!fs.existsSync(spritePath)) continue; // missing sprite: leave pot empty cleanly

    const sprite = await cachedImage(spritePath);
    const anchor = PLOT_ANCHORS[slot];
    const w = sprite.width || 80;
    const h = sprite.height || 80;
    // Anchor = bottom-centre of the pot on its floor tile: draw the potted
    // sprite 1:1 (crisp ink lines) with its bottom edge resting on the anchor.
    ctx.drawImage(sprite, Math.round(anchor.x - w / 2), Math.round(anchor.y - h), w, h);
  }

  return canvas.toBuffer('image/png');
}

// ---------- Discord payloads ----------
function roomEmbed(room, now = Date.now()) {
  const e = new EmbedBuilder()
    .setTitle('🕳️ Grow Room — 8 Isometric Plots')
    .setColor(0xd98a4a)
    .setTimestamp(new Date(now))
    .setFooter({ text: 'Pick a strain below to plant in the next open slot · Water / Boost · Harvest Ready' });

  const lines = [];
  let growing = 0, ready = 0;
  for (let i = 0; i < PLOT_COUNT; i++) {
    const plot = room.plots[i];
    const strain = strainOf(plot);
    if (!strain) { lines.push(`\`${i + 1}\` ⬜ empty`); continue; }
    const stage = plotStage(plot, now);
    if (stage === 4) {
      ready++;
      lines.push(`\`${i + 1}\` ✅ **READY** · ${strain.emoji} ${strain.name} — ${money(strain.sellPrice)} · click **🌾 Harvest Ready**`);
    } else {
      growing++;
      const left = strain.growTimeMs * (1 - plotProgress(plot, now));
      lines.push(`\`${i + 1}\` ${strain.emoji} ${strain.name} · stage ${stage}/4 · ⏳ ${fmtDuration(left)} left`);
    }
  }
  const summary = [`🌱 **${growing} growing · ${ready} ready · ${PLOT_COUNT - growing - ready} empty**`, ''];
  e.setDescription(summary.concat(lines).join('\n'));
  return e;
}

function roomComponents(ownerId, room, now = Date.now()) {
  const options = Object.values(STRAINS).map(s => ({
    label: `${s.name} — ${money(s.seedCost)} seed`,
    description: `${fmtDuration(s.growTimeMs)} grow · ${money(s.sellPrice)} sell`,
    value: s.id,
    emoji: s.emoji
  }));
  const select = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`growroom:plant:${ownerId}`)
      .setPlaceholder('🌱 Pick a strain to plant in the next open slot…')
      .addOptions(options)
  );
  const anyReady = room.plots.some(p => isReady(p, now));
  const anyGrowing = room.plots.some(p => p && !isReady(p, now));
  const boostLeft = Math.max(0, BOOST_COOLDOWN_MS - (now - (room.lastBoostAt || 0)));
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`growroom:boost:${ownerId}`)
      .setLabel('💧 Water / Boost')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!anyGrowing || boostLeft > 0),
    new ButtonBuilder()
      .setCustomId(`growroom:harvest:${ownerId}`)
      .setLabel('🌾 Harvest Ready')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!anyReady),
    new ButtonBuilder()
      .setCustomId(`growroom:refresh:${ownerId}`)
      .setLabel('🔄 Refresh')
      .setStyle(ButtonStyle.Secondary)
  );
  return [select, buttons];
}

/**
 * Build the complete message payload.
 * `attachments: []` alongside the single `files` entry tells Discord to replace
 * the previous image in place in one edit — no stray duplicate/expired files.
 */
async function roomPayload(room) {
  const buf = await renderGrowRoom(room.plots);
  return {
    embeds: [roomEmbed(room)],
    components: roomComponents(room.ownerId, room),
    files: [{ attachment: new AttachmentBuilder(buf, { name: IMAGE_NAME }), name: IMAGE_NAME }],
    attachments: []
  };
}

/** Rebuild and edit the grow-room message in place (image + embed + buttons). */
async function updateRoomMessage(room, message) {
  const target = message || (room.messageId && room.channelId
    ? await clientChannelMessage(room) : null);
  if (!target) return null;
  const payload = await roomPayload(room);
  await target.edit(payload);
  return payload;
}

// Helper kept separate so updateRoomMessage can resolve the cached board message
// when called from a background timer (no interaction.message available).
let cachedClient = null;
function attachClient(client) { cachedClient = client; }
async function clientChannelMessage(room) {
  if (!cachedClient) return null;
  const channel = await cachedClient.channels.fetch(room.channelId).catch(() => null);
  if (!channel || !room.messageId) return null;
  return channel.messages.fetch(room.messageId).catch(() => null);
}

// ---------- Game actions ----------
function plantNext(room, strainId, userId, now = Date.now()) {
  const strain = STRAINS[strainId];
  if (!strain) return { error: 'Unknown strain.' };
  const slot = room.plots.findIndex(p => !p);
  if (slot < 0) return { error: 'All 8 plots are full — harvest first.' };
  if (!wallet.charge(userId, strain.seedCost)) {
    return { error: `You need ${money(strain.seedCost)} for ${strain.emoji} ${strain.name} seeds.` };
  }
  room.plots[slot] = { strainId: strain.id, plantedAt: now };
  saveState();
  return { ok: true, slot: slot + 1, strain };
}

function boostGrowing(room, now = Date.now()) {
  const left = BOOST_COOLDOWN_MS - (now - (room.lastBoostAt || 0));
  if (left > 0) return { error: `Water / Boost is recharging — ready in ${fmtDuration(left)}.` };
  let boosted = 0, readyNow = 0;
  for (const plot of room.plots) {
    const strain = strainOf(plot);
    if (!strain || isReady(plot, now)) continue;
    plot.plantedAt = Math.max(0, Number(plot.plantedAt || now) - strain.growTimeMs * BOOST_FRACTION);
    boosted++;
    if (isReady(plot, now)) readyNow++;
  }
  if (!boosted) return { error: 'Nothing is growing right now.' };
  room.lastBoostAt = now;
  saveState();
  return { ok: true, boosted, readyNow };
}

function harvestReady(room, userId, now = Date.now()) {
  const items = [];
  let payout = 0;
  for (let i = 0; i < PLOT_COUNT; i++) {
    const plot = room.plots[i];
    const strain = strainOf(plot);
    if (!strain || !isReady(plot, now)) continue;
    items.push(`${strain.emoji} ${strain.name} ×1`);
    payout += strain.sellPrice;
    room.plots[i] = null;
  }
  if (!items.length) return { error: 'Nothing is ready to harvest yet.' };
  wallet.award(userId, payout);
  saveState();
  return { ok: true, items, payout };
}

// ---------- Discord interaction & command entry points ----------
async function handleGrowRoomInteraction(interaction) {
  const cid = String(interaction.customId || '');
  const parts = cid.split(':');
  if (parts[0] !== 'growroom' || parts.length < 3) return false;
  const [, action, ownerId] = parts;
  if (String(interaction.user && interaction.user.id) !== String(ownerId)) {
    await interaction.reply({ content: 'Run `.room` to open your own grow room!', ephemeral: true }).catch(() => {});
    return true;
  }

  const room = roomFor(ownerId);
  const now = Date.now();
  let feedback = '';

  if (action === 'plant' && interaction.isStringSelectMenu()) {
    const strainId = interaction.values[0];
    const res = plantNext(room, strainId, ownerId, now);
    if (res.error) feedback = `❌ ${res.error}`;
    else feedback = `🌱 Planted **${res.strain.emoji} ${res.strain.name}** in slot **${res.slot}/8** for ${money(res.strain.seedCost)} — ready in ${fmtDuration(res.strain.growTimeMs)}.`;
  } else if (action === 'boost') {
    const res = boostGrowing(room, now);
    feedback = res.error ? `❌ ${res.error}` : `💧 Watered **${res.boosted}** plot(s) — ${Math.round(BOOST_FRACTION * 100)}% of their grow time skipped${res.readyNow ? `, **${res.readyNow}** now ready!` : '.'}`;
  } else if (action === 'harvest') {
    const res = harvestReady(room, ownerId, now);
    feedback = res.error
      ? `❌ ${res.error}`
      : `🌾 Harvested ${res.items.join(', ')} → **+${money(res.payout)}**`;
  } else if (action === 'refresh') {
    await interaction.deferUpdate().catch(() => {});
    await updateRoomMessage(room, interaction.message);
    return true;
  } else {
    return false;
  }

  // Update the room image + embed + disabled states in place, then reply privately.
  await updateRoomMessage(room, interaction.message);
  await interaction.reply({ content: feedback, ephemeral: true }).catch(() => {});
  return true;
}

/** `.room` / `.growroom` command: post a fresh interactive grow-room board. */
const commands = {
  room: async (msg) => {
    const room = roomFor(msg.author.id);
    if (msg.client) attachClient(msg.client);
    const payload = await roomPayload(room);
    const sent = await msg.reply(payload);
    room.messageId = sent && sent.id ? sent.id : '';
    room.channelId = sent && sent.channel && sent.channel.id ? sent.channel.id : (msg.channel ? msg.channel.id : '');
    saveState();
    return sent;
  }
};
commands.growroom = commands.room;

// Restore saved rooms on require.
loadState();

module.exports = {
  commands,
  handleGrowRoomInteraction,
  renderGrowRoom,
  roomPayload,
  updateRoomMessage,
  plotStage,
  plotProgress,
  isReady,
  plantNext,
  boostGrowing,
  harvestReady,
  setWalletAdapter,
  attachClient,
  STRAINS,
  PLOT_ANCHORS,
  ROOM_WIDTH,
  ROOM_HEIGHT,
  BASE_IMAGE,
  canvasBackend
};
