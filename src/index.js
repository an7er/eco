const {
  Client, GatewayIntentBits, Partials, Events
} = require('discord.js');
const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const drops = require('./drops');
const {
  commands, replies, handleShopSelect, handleShopButton,
  handleInventoryButton, handleInventorySelect
} = require('./commands');
const games = require('./games');
const weekly = require('./weekly');
const events = require('./events');
const runtime = require('./runtime');
const grow = require('./grow-commands');
const growRoom = require('./grow-room');
const wealthRoles = require('./wealth-roles');
const { money } = require('./utils');
const clanCommands = require('./clan-commands');
const marriageCommands = require('./marriage-commands');
const { startPanel } = require('./panel');
const itemEmojis = require('./item-emojis');
const { trackReplies, rememberShopMessage, clearShopMessages } = require('./cleanup');

Object.assign(commands, games.commands, weekly.commands, grow.commands, growRoom.commands, clanCommands, marriageCommands);

const GAME_COMMANDS = new Set([
  'slots', 'dice', 'roulette', 'coinflip', 'gamble', 'duel', 'lottery',
  'rps', 'flagquiz', 'treasure', 'raid', 'petbattle',
  'auction', 'auctions', 'bid', 'tournament'
]);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers
  ],
  partials: [Partials.Channel]
});

// ---------- Voice tracking ----------
const voiceSessions = new Map(); // userId -> { start, claimed30, claimed60 }

function voiceKey(u) {
  const key = new Date().toDateString();
  if (u.voice.day !== key) {
    u.voice.day = key;
    u.voice.claimed30 = false;
    u.voice.claimed60 = false;
    u.voice.seconds = 0;
  }
  return u;
}

client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  const member = newState.member || oldState.member;
  if (!member || member.user.bot) return;
  const id = member.id;

  if (!oldState.channelId && newState.channelId) {
    voiceSessions.set(id, { start: Date.now(), claimed30: false, claimed60: false });
  } else if (oldState.channelId && !newState.channelId) {
    const s = voiceSessions.get(id);
    if (s) {
      const u = voiceKey(eco.get(id));
      u.voice.seconds += Math.floor((Date.now() - s.start) / 1000);
      eco.save(u);
      voiceSessions.delete(id);
    }
  } else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
    const s = voiceSessions.get(id);
    if (s) {
      const u = voiceKey(eco.get(id));
      u.voice.seconds += Math.floor((Date.now() - s.start) / 1000);
      eco.save(u);
    }
    voiceSessions.set(id, { start: Date.now(), claimed30: false, claimed60: false });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of voiceSessions.entries()) {
    const mins = (now - s.start) / 60000;
    if (mins >= 30 && !s.claimed30) {
      s.claimed30 = true;
      eco.mint(id, config.voice30, 'voice', '30 min in voice');
    }
    if (mins >= 60 && !s.claimed60) {
      s.claimed60 = true;
      eco.mint(id, config.voice60, 'voice', '60 min in voice');
    }
  }
}, 30000).unref();

// ---------- Commands & drop codes ----------
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;

  // Chat cleanup deletes command messages. Discord rejects replies that reference
  // a deleted message, so send replies to the channel without a message reference.
  message.reply = async options =>
    message.channel.send(typeof options === 'string' ? { content: options } : options);

  // Drop code claims happen first so a code is never treated as a command.
  const claimed = await drops.handleMessage(message);
  if (claimed) return;
  if (await games.handleMessage(message)) return;

  const content = message.content.trim();
  if (!content.startsWith(config.prefix)) return;

  const body = content.slice(config.prefix.length).trim();
  if (!body) return;
  const parts = body.split(/\s+/);
  const name = parts.shift().toLowerCase();
  const args = parts;

  const cmd = commands[name];
  if (!cmd) return;

  // Full player activity log (viewable in the admin panel → Logs).
  db.logActivity(message.author.id, name, args.join(' ').slice(0, 200));

  if (GAME_COMMANDS.has(name)) {
    const gu = eco.get(message.author.id);
    const spamKey = 'spam_' + name;
    if (eco.onCooldown(gu, spamKey, config.gameSpamCooldown)) return;
    eco.setCooldown(gu, spamKey);
    eco.save(gu);
  }

  const tracker = message.channel.id === config.chatCleanupChannelId ? trackReplies(message) : null;
  try {
    await cmd(message, args);
  } catch (err) {
    console.error(`Command ${name} failed:`, err);
    replies.err(message, 'Something went wrong running that command.');
  } finally {
    if (tracker) {
      if (name === 'shop') {
        rememberShopMessage(message.channel.id, message, tracker.replies, message.author.id);
      } else {
        setTimeout(async () => {
          if (name === 'hood' || name === 'basement' || name === 'room' || name === 'growroom') {
            // Live boards keep editing their own message — only clean the command.
            await message.delete().catch(() => {});
          } else {
            if (name === 'buy') await clearShopMessages(message.channel.id, message.author.id);
            await tracker.cleanup().catch(() => {});
          }
        }, 5000).unref();
      }
    }
  }
});

// ---------- Game buttons & shop components ----------
client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isModalSubmit() && String(interaction.customId || '').startsWith('clanhubmodal:')) {
    try { await require('./clan-hub').handleClanHubModal(interaction); }
    catch (err) {
      console.error('Clan hub modal failed:', err && err.message ? err.message : err);
      await interaction.reply({ content: 'Clan action failed — type `.clan` again.', ephemeral: true }).catch(() => {});
    }
    return;
  }
  if (interaction.isStringSelectMenu()) {
    if (String(interaction.customId || '').startsWith('shop_')) {
      try { await handleShopSelect(interaction); }
      catch (err) {
        console.error('Shop select failed:', err);
        await interaction.reply({ content: 'Shop menu failed — type `.shop` again.', ephemeral: true }).catch(() => {});
      }
    } else if (String(interaction.customId || '').startsWith('invc_item:')) {
      try { await handleInventorySelect(interaction); }
      catch (err) {
        console.error('Inventory select failed:', err);
        await interaction.reply({ content: 'Item lookup failed — type `.inventory` again.', ephemeral: true }).catch(() => {});
      }
    } else if (String(interaction.customId || '').startsWith('hood_btn:')) {
      // Interactive .hood sub-menu (select menus for plant/orders/stock/couriers/fronts/crew/cosmetics/guide).
      try { await grow.handleHoodButton(interaction); }
      catch (err) {
        console.error('Hood select failed:', err);
        await interaction.reply({ content: 'Hood menu failed — type `.hood` for a new basement view.', ephemeral: true }).catch(() => {});
      }
    } else if (String(interaction.customId || '').startsWith('growroom:')) {
      // Interactive .room grow-room mini-game (strain select; buttons handled below).
      try { await growRoom.handleGrowRoomInteraction(interaction); }
      catch (err) {
        console.error('Grow room select failed:', err);
        await interaction.reply({ content: 'Grow room update failed — press 🔄 Refresh or type `.room` again.', ephemeral: true }).catch(() => {});
      }
    }
    return;
  }
  if (!interaction.isButton()) return;
  if (String(interaction.customId || '').startsWith('wealthbuy:')) {
    const [, userId, offerId] = String(interaction.customId).split(':');
    if (interaction.user.id !== userId) {
      return interaction.reply({ content: 'This milestone offer belongs to someone else.', ephemeral: true }).catch(() => {});
    }
    try {
      const offer = wealthRoles.getOffers(userId).find(o => String(o.id) === String(offerId));
      if (!offer) return interaction.reply({ content: 'That offer has expired.', ephemeral: true }).catch(() => {});
      const bought = await wealthRoles.purchaseOffer(userId, offer.role_id, client, interaction.member);
      if (!bought.ok) return interaction.reply({ content: `❌ ${bought.error}`, ephemeral: true }).catch(() => {});
      await interaction.reply({ content: `💎 You bought **<@&${offer.role_id}>** for **${money(offer.price)}**!`, ephemeral: true }).catch(() => {});
      await interaction.message.edit({ components: [] }).catch(() => {});
    } catch (err) {
      console.error('Wealth role button failed:', err.message);
      await interaction.reply({ content: 'Could not buy that role.', ephemeral: true }).catch(() => {});
    }
    return;
  }
  if (interaction.customId.startsWith('shop_')) {
    try { await handleShopButton(interaction); }
    catch (err) {
      console.error('Shop button failed:', err);
      await interaction.reply({ content: 'Shop page failed — type `.shop` again.', ephemeral: true }).catch(() => {});
    }
  } else if (interaction.customId.startsWith('invc_toggle:')) {
    try { await handleInventoryButton(interaction); }
    catch (err) {
      console.error('Inventory toggle failed:', err);
      await interaction.reply({ content: 'Inventory toggle failed — type `.inventory` again.', ephemeral: true }).catch(() => {});
    }
  } else if (interaction.customId.startsWith('game_')) {
    try { await games.handleButton(interaction); }
    catch (err) {
      console.error('Game button failed:', err);
      await interaction.reply({ content: 'Game action failed.', ephemeral: true }).catch(() => {});
    }
  } else if (interaction.customId.startsWith('hood_refresh:') || interaction.customId.startsWith('hood_btn:')) {
    // 🔄 Refresh button / interactive .hood sub-menu buttons under the basement.
    try {
      await grow.handleHoodButton(interaction);
    } catch (err) {
      console.error('Hood button failed:', err && err.message ? err.message : err);
      await interaction.reply({ content: 'Hood action failed — type `.hood` for a new basement view.', ephemeral: true }).catch(() => {});
    }
  } else if (interaction.customId.startsWith('growroom:')) {
    // Grow-room mini-game buttons: Water/Boost, Harvest Ready, Refresh.
    try {
      await growRoom.handleGrowRoomInteraction(interaction);
    } catch (err) {
      console.error('Grow room button failed:', err && err.message ? err.message : err);
      await interaction.reply({ content: 'Grow room update failed — press 🔄 Refresh or type `.room` again.', ephemeral: true }).catch(() => {});
    }
  } else if (interaction.customId.startsWith('timing_')) {
    // Stale/old minigame buttons (or another player's click): acknowledge silently
    // and remove the button so it can't be clicked again.
    await interaction.deferUpdate().catch(() => {});
    await interaction.message.edit({ components: [] }).catch(() => {});
  }
});

client.once(Events.ClientReady, (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  // Make sure every inventory icon exists as a custom application emoji and
  // refresh the cached ids in assets/cards/emoji-ids.json (used by <:name:id>).
  itemEmojis.syncItemEmojis(c).catch(err => console.error('[emojis] sync error:', err.message));
  // The bot uses dot-prefix commands only — clear any leftover slash commands
  // registered on the Discord application (global and per-guild).
  (async () => {
    try {
      await c.application.commands.set([]);
      for (const guild of c.guilds.cache.values()) {
        await guild.commands.set([]).catch(() => {});
      }
      console.log('[slash] Cleared leftover slash commands (global + guilds).');
    } catch (err) {
      console.error('[slash] Failed to clear slash commands:', err.message);
    }
  })();
  runtime.load();
  events.load();
  growRoom.attachClient(c); // resume grow-room auto-refresh timers after a restart
  growRoom.renderGrowRoom([])
    .then(buf => console.log('[grow-room] renderer ready:', buf.length, 'bytes'))
    .catch(err => console.error('[grow-room] renderer failed:', err && err.message ? err.message : err));
  setInterval(() => events.tick(), 60 * 1000).unref();
  setInterval(() => wealthRoles.tick(client), 60 * 1000).unref();
  drops.setNotifier(async (embed, type, channelName) => {
    for (const id of db.allUsers()) {
      if (!eco.get(id).notify) continue;
      const user = await client.users.fetch(id).catch(() => null);
      if (!user) continue;
      await user.send({
        content: `⚡ A ${type} drop just appeared in **#${channelName}** — go claim it!`,
        embeds: [embed]
      }).catch(() => {});
    }
  });
  drops.start(client);
  startPanel(client);
  weekly.tick(client).catch(err => console.error('Weekly job failed:', err));
  setInterval(() => weekly.tick(client).catch(err => console.error('Weekly job failed:', err)), 10 * 60 * 1000).unref();
});

if (!config.token) {
  console.error('DISCORD_TOKEN is missing. Copy .env.example to .env and set it.');
  process.exit(1);
}
client.login(config.token);
