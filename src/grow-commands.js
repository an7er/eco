// Grow House — HazeHouse tycoon commands integrated into the economy bot.
// Coins are the player's economy wallet (`.balance`); all names/values are
// fictional and everything is abstract game math (timers, coins, XP, DB rows).
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const eco = require('./economy');
const S = require('./grow-store');
const C = require('./grow-content');
const G = require('./grow-game');
const card = require('./grow-card');
const { money, fmtDuration, baseEmbed, clamp, bar } = require('./utils');
const { replies } = require('./commands');

const commands = {};

function pct(n) { return `${Math.round(n * 100)}%`; }

function resolveProfile(msg) {
  const name = msg.author.username || 'player';
  const guildId = msg.guild ? msg.guild.id : '';
  return { p: S.getPlayer(msg.author.id, name, guildId), name, guildId };
}

function teamOf(p, userId) {
  return S.db.prepare('SELECT * FROM grow_coops WHERE leader_profile = ? OR (leader_profile = ? AND ? != \'\') OR partner_user = ?').get(p.id, p.coop || '', p.coop || '', userId);
}

// If this partner was merged into the leader's profile, give them back a brand
// new solo operation (their economy wallet becomes the coins of the new profile).
function detachMergedPartner(team, partnerUserId) {
  if (String(partnerUserId) === String(team.leader_user)) return false;
  const row = S.playerOf(partnerUserId);
  if (!row || row.profile_id !== team.leader_profile) return false;
  S.setPlayerProfile(partnerUserId, partnerUserId);
  const fresh = S.getProfile(partnerUserId);
  if (fresh) { fresh.coop = ''; S.saveProfile(fresh); }
  return true;
}

// Save the grow profile (syncs coins to the economy wallet) and append pending
// raid/heat notices to the reply text.
function saveWithNotices(p, text) {
  S.saveProfile(p);
  const extra = G.pullNotices(p);
  if (extra.length) {
    S.saveProfile(p);
    if (text) text += '\n\n' + extra.join('\n');
  }
  return text;
}

// ---------- Hideout card (rendered PNG, original pixel-art design) ----------
function plotTicks(p, now) {
  const plots = G.getPlots(p.id);
  const max = G.maxPlots(p);
  const plotStates = [], plotProgress = [], plotLeft = [], plotElapsed = [], plotTotal = [];
  for (let s = 0; s < max; s++) {
    const pl = plots.find(x => x.slot === s);
    if (!pl) { plotStates.push('empty'); plotProgress.push(0); plotLeft.push(0); plotElapsed.push(0); plotTotal.push(0); continue; }
    const total = Math.max(1, pl.ready_at - pl.planted_at);
    const elapsed = Math.max(0, Math.min(total, now - pl.planted_at));
    const left = Math.max(0, pl.ready_at - now);
    plotStates.push(left <= 0 ? 'ready' : 'growing');
    plotProgress.push(elapsed / total);
    plotLeft.push(left); plotElapsed.push(elapsed); plotTotal.push(total);
  }
  return { plotStates, plotProgress, plotLeft, plotElapsed, plotTotal };
}

// Text timers for a player's plots: how long the plant has been running, the
// progress bar, and how much time is left (or READY / empty).
function plotTimerLines(p, now) {
  const plots = G.getPlots(p.id);
  const max = G.maxPlots(p);
  const lines = [];
  for (let s = 0; s < max; s++) {
    const pl = plots.find(x => x.slot === s);
    if (!pl) { lines.push(`\`${s + 1}\` ⬜ empty`); continue; }
    const prod = G.productById(pl.product_id);
    const emoji = prod ? prod.emoji : '🌱';
    const pname = prod ? prod.name : pl.product_id;
    const total = Math.max(1, pl.ready_at - pl.planted_at);
    const elapsed = Math.max(0, Math.min(total, now - pl.planted_at));
    const left = Math.max(0, pl.ready_at - now);
    if (left <= 0) lines.push(`\`${s + 1}\` ✅ **READY** — ${emoji} ${pname} · ran ${fmtTick(total)} · \`.harvest\``);
    else {
      const frac = elapsed / total;
      lines.push(`\`${s + 1}\` ${emoji} ${pname} · ran **${fmtTick(elapsed)}** / ${fmtTick(total)} · \`${bar(frac, 1, 10)}\` ${Math.floor(frac * 100)}% · **${fmtTick(left)}** left`);
    }
  }
  return lines;
}

function cardView(p, name, viewHint) {
  const now = Date.now();
  const plots = G.getPlots(p.id);
  const max = G.maxPlots(p);
  const ticks = plotTicks(p, now);
  const stock = S.getStock(p.id);
  return {
    name,
    level: p.level, xp: p.xp, xpNeed: G.xpForLevel(p.level), coins: p.coins,
    stockQty: Object.values(stock).reduce((a, b) => a + b, 0),
    stockValue: G.stockValue(p.id),
    heat: p.heat, crew: (p.crew || []).map(m => m.rarity), crewMax: C.MAX_CREW,
    plots: max, ...ticks,
    equipped: (p.hideout && p.hideout.equipped) || {},
    coop: !!p.coop,
    fronts: Object.keys(p.fronts || {}).length,
    activeRoutes: G.activeDeliveries(p).length,
    raids: p.raidCount || 0,
    title: p.title || '',
    viewHint
  };
}

function renderCardFile(p, name, viewHint) {
  return { attachment: card.renderHideout(cardView(p, name, viewHint)), name: 'grow-house.png' };
}

// ---------- Hub / operation ----------
commands.grow = async (msg) => {
  const { p } = resolveProfile(msg);
  G.syncHeat(p);
  S.saveProfile(p);
  const team = p.coop ? teamOf(p, msg.author.id) : null;
  const e = baseEmbed('🏠 Grow House — Operation', [
    `**Wallet (cash + bank):** ${money(p.coins)} · **Stock value:** ${money(G.stockValue(p.id))}`,
    `**Level:** ${p.level} (${p.xp}/${G.xpForLevel(p.level)} XP) · **Heat:** ${Math.round(p.heat)}/100`,
    `**Plots:** ${G.getPlots(p.id).length}/${G.maxPlots(p)} · **Crew:** ${(p.crew || []).length}/${C.MAX_CREW} · **Fronts:** ${Object.keys(p.fronts || {}).length}/${C.FRONTS.length}`,
    `**Total sold:** ${p.totalSold} · **Total earned:** ${money(p.totalEarned)} · **Raids survived:** ${p.raidCount || 0}`,
    team ? `**Co-op:** partnered with <@${String(team.partner_user) === String(msg.author.id) ? team.leader_user : team.partner_user}>` : '**Co-op:** solo (`.coop`)',
    p.title ? `**Title:** ${p.title}` : '',
    '',
    '**🪴 Plots — running time / time left:**',
    ...plotTimerLines(p, Date.now()),
    '',
    '**Grow & sell:** `.products` `.plant <product> [n]` `.plots` `.harvest` `.stock` `.sellstock <product|all> [qty]`',
    '**Basement (🔄 Refresh button):** `.hood` · **Hideout card:** `.hideout` · **Hideout:** `.design` `.cosmetics` `.buycosmetic <id|#>` `.equipcos <id|#>`',
    '**Routes:** `.routes` `.dispatch <route|#>` `.deliveries`',
    '**Crew:** `.crew` `.recruit` `.train <#>`',
    '**Fronts:** `.fronts` `.buyfront <name|#>` `.upgradefront <name|#>` `.collectfronts`',
    '**Heat:** `.heat` `.notices` · **Co-op:** `.coop`',
    '**Boards:** `.glb` `.slb` `.soldlb` `.levellb` · **Pass:** `.pass` · **Full guide:** `.guide [1-8]`',
    'All fictional & abstract — no real-world anything.'
  ].filter(s => s !== undefined && s !== null && s !== false).join('\n'), 0x2ecc71);
  e.setImage('attachment://grow-house.png');
  return msg.reply({ embeds: [e], files: [renderCardFile(p, msg.author.username || 'player')] });
};
commands.operation = commands.grow;
commands.op = commands.grow;

commands.hideout = async (msg) => {
  const { p, name } = resolveProfile(msg);
  G.syncHeat(p);
  S.saveProfile(p);
  const e = baseEmbed('🏠 Grow House — Hideout', `**${name}** · Level ${p.level} · Wallet ${money(p.coins)} · Heat ${Math.round(p.heat)}/100\n` + plotTimerLines(p, Date.now()).join('\n') + '\n\nEquip cosmetics with `.cosmetics` / `.buycosmetic <id|#>` · `.design` for bonuses · `.hood` for the basement view.', 0x2ecc71);
  e.setImage('attachment://grow-house.png');
  return msg.reply({ embeds: [e], files: [renderCardFile(p, name)] });
};
commands.card = commands.hideout;

// ---------- Basement live dashboard (`.hood`) ----------
// The basement message auto-refreshes every few seconds so progress bars and
// countdowns visibly move on their own. Buttons/selects still work as before.
const HOOD_TICK_MS = 5000;
const HOOD_TICK_TTL_MS = 30 * 60 * 1000;
const hoodTickers = new Map();

function fmtTick(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}h ${m}m ${sec}s`;
  if (m) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function liveProfile(userId) {
  const row = S.playerOf(userId);
  if (!row) return null;
  const p = S.getProfile(row.profile_id);
  if (!p) return null;
  G.syncHeat(p);
  return p;
}

// Filled cells grow with elapsed time; a clock-driven runner marker shifts on
// every tick so the bar visibly moves even while the percentage ticks slowly.
function liveBar(frac, now, width = 12) {
  const w = clamp(Math.round(width), 6, 20);
  const f = clamp(Number(frac) || 0, 0, 1);
  if (f >= 1) return '▰'.repeat(w);
  const filled = Math.round(f * w);
  const runner = Math.floor(((now / 850) % 1) * w);
  let out = '';
  for (let i = 0; i < w; i++) out += i === runner ? '◆' : (i < filled ? '▰' : '░');
  return out;
}

function hoodCounts(p, now) {
  const states = plotTicks(p, now).plotStates;
  const counts = { growing: 0, ready: 0, empty: 0 };
  for (const s of states) counts[s] = (counts[s] || 0) + 1;
  return counts;
}

function hoodComponents(ownerId, counts) {
  const hb = (id, label, emoji, style, disabled) => new ButtonBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setEmoji(emoji)
    .setStyle(style || ButtonStyle.Secondary)
    .setDisabled(!!disabled);
  const row = new ActionRowBuilder().addComponents([
    hb(`hood_refresh:${ownerId}`, 'Refresh', '🔄', ButtonStyle.Secondary),
    hb(`hood_btn:${ownerId}:plant`, 'Plant', '🌱', ButtonStyle.Primary, counts.empty === 0),
    hb(`hood_btn:${ownerId}:harvest`, 'Harvest', '🌾', ButtonStyle.Primary, counts.ready === 0),
    hb(`hood_btn:${ownerId}:serveorders`, 'Serve Orders', '🧾'),
    hb(`hood_btn:${ownerId}:quicksell`, 'Quick Sell', '💰')
  ]);
  const row2 = new ActionRowBuilder().addComponents([
    hb(`hood_btn:${ownerId}:couriers`, 'Couriers', '🚚'),
    hb(`hood_btn:${ownerId}:fronts`, 'Fronts', '🏪'),
    hb(`hood_btn:${ownerId}:crew`, 'Crew', '👥'),
    hb(`hood_btn:${ownerId}:cosmetics`, 'Cosmetics & Pass', '✨'),
    hb(`hood_btn:${ownerId}:guide`, 'Guide', '📖')
  ]);
  return [row, row2];
}

function hoodEmbed(p, name, ownerId, now) {
  const counts = hoodCounts(p, now);
  const plots = G.getPlots(p.id);
  const maxPlots = G.maxPlots(p);
  const stock = S.getStock(p.id);
  const stockEntries = Object.entries(stock).filter(([, q]) => q > 0);
  const stockQty = stockEntries.reduce((a, [, q]) => a + q, 0);
  const stockValue = G.stockValue(p.id);
  const stockLine = stockEntries.length
    ? stockEntries.slice(0, 6).map(([pid, q]) => { const pr = G.productById(pid); return `${pr ? pr.emoji + ' ' + pr.name + ' ' + money(pr.price) : pid} ×${q}`; }).join(' · ') + (stockEntries.length > 6 ? ` · +${stockEntries.length - 6} more` : '')
    : 'empty — click **🌱 Plant**, then harvest & sell';

  const ownedFronts = C.FRONTS.map(f => ({ f, entry: G.frontEntry(p, f) })).filter(x => x.entry);
  let frontIncome = 0;
  const frontLines = ownedFronts.map(({ f, entry }) => {
    const info = G.frontPending(entry, f, now);
    frontIncome += info.rate;
    const capMs = info.capHours * 3600000;
    const capLeft = Math.max(0, capMs - info.hours * 3600000);
    return `${f.emoji} **${f.name}** Lv ${info.level} — ready **${money(info.ready)}** / ${money(Math.floor(info.rate * info.capHours))} cap · ${money(info.rate)}/h · ${capLeft > 0 ? 'caps in ' + fmtTick(capLeft) : 'FULL — collect!'}`;
  });

  const routes = G.activeDeliveries(p).slice().sort((a, b) => a.endsAt - b.endsAt);
  const routeLines = routes.length ? routes.map(d => {
    const r = G.routeById(d.routeId);
    const left = d.endsAt - now;
    const total = Math.max(1, d.endsAt - (d.startedAt || (d.endsAt - (r ? r.minutes * 60000 : 600000))));
    const frac = clamp((total - Math.max(0, left)) / total, 0, 1);
    const label = r ? r.name : d.routeId;
    const pay = r ? `${money(r.coins)} + ${r.xp} XP` : '';
    return left <= 0
      ? `✅ **${label}** — \`${'▰'.repeat(12)}\` **ARRIVED** · ${pay} · claim below`
      : `🚚 **${label}** · \`${liveBar(frac, now)}\` **${Math.floor(frac * 100)}%** · ⏳ **${fmtTick(left)}** · ${pay}`;
  }) : ['⬜ No couriers on the road — click **🚚 Couriers** to dispatch'];

  let orderRows = [];
  try { orderRows = S.db.prepare('SELECT * FROM grow_orders WHERE profile_id = ? ORDER BY id').all(p.id); } catch (e) { orderRows = []; }
  const orderLines = orderRows.slice(0, 3).map((o, i) => {
    const pr = G.productById(o.product_id);
    const have = stock[o.product_id] || 0;
    const left = o.expires_at - now;
    return `**${i + 1}.** ${o.customer} wants ${pr ? pr.emoji + ' ' + pr.name + ' ' + money(pr.price) : o.product_id} ×${o.qty} at **×${o.mult}** — **${left > 0 ? fmtTick(left) + ' left' : 'expired'}** · have ${have}${have >= o.qty && left > 0 ? ` · \`.serve ${i + 1}\`` : ''}`;
  });
  if (!orderLines.length) orderLines.push('no buyers yet — `.orders`');

  const crewLine = (p.crew || []).length
    ? (p.crew || []).slice(0, 6).map(c => {
      const r = C.CREW_RARITIES[c.rarity] || { emoji: '⚪' };
      const ab = C.CREW_ABILITIES[c.ability] || { emoji: '✨' };
      return `${r.emoji} ${c.name} Lv${c.level} ${ab.emoji}`;
    }).join(' · ') + ((p.crew || []).length > 6 ? ` · +${p.crew.length - 6} more` : '')
    : 'none yet — click **👥 Crew** to recruit';

  const heat = p.heat;
  const raid = G.raidChance(p);
  const status = heat >= 55
    ? { color: 0xe74c3c, badge: '🔴 RAID RISK', hint: 'cool down before selling/serving!' }
    : heat >= 35
      ? { color: 0xf39c12, badge: '🟡 WARM', hint: 'watch the heat' }
      : { color: 0x2ecc71, badge: '🟢 SAFE', hint: 'raid immunity' };
  const sec = Math.floor(now / 1000);

  const plantLines = [];
  for (let s = 0; s < maxPlots; s++) {
    const pl = plots.find(x => x.slot === s);
    if (!pl) { plantLines.push(`\`${s + 1}\` ⬜ empty`); continue; }
    const prod = G.productById(pl.product_id);
    const emoji = prod ? prod.emoji : '🌱';
    const pname = prod ? prod.name : pl.product_id;
    const total = Math.max(1, pl.ready_at - pl.planted_at);
    const elapsed = Math.max(0, Math.min(total, now - pl.planted_at));
    const left = Math.max(0, pl.ready_at - now);
    if (left <= 0) plantLines.push(`\`${s + 1}\` ✅ **READY** · ${emoji} ${pname} · ran ${fmtTick(total)} — click **🌾 Harvest**`);
    else {
      const frac = clamp(elapsed / total, 0, 1);
      plantLines.push(`\`${s + 1}\` ${emoji} **${pname}** · \`${liveBar(frac, now)}\` **${Math.floor(frac * 100)}%** · ⏳ **${fmtTick(left)}** left`);
    }
  }

  const e = baseEmbed('🕳️ THE BASEMENT · LIVE', 'Live dashboard', status.color);
  e.setTimestamp(new Date(now));
  e.setAuthor({ name: `${name} · Lv ${p.level} (${p.xp}/${G.xpForLevel(p.level)} XP) · ${p.coop ? '🤝 CO-OP' : 'SOLO'}` });
  e.setDescription([
    `💳 **Wallet** ${money(p.coins)} (cash + bank) · 💎 **Net worth** ${money(G.netWorth(p))}`,
    `🔥 **Heat** ${heat.toFixed(1)}/100 \`${liveBar(heat / 100, now, 10)}\` ${status.badge} · raid ${raid > 0 ? pct(raid) : '0%'} · -0.65/min · ${status.hint}`,
    `⚡ Auto-updates every 5s · <t:${sec}:t> (<t:${sec}:R>) · \`.hood stop\` to pause`
  ].join('\n'));
  e.addFields(
    { name: `🪴 PLANTS  ·  ${counts.growing} growing · ${counts.ready} ready · ${counts.empty}/${maxPlots} empty`, value: plantLines.join('\n'), inline: false },
    { name: `🚚 COURIERS  ·  ${routes.length}/${G.maxDeliveries(p)} busy`, value: routeLines.join('\n'), inline: false },
    { name: `📦 STOCK  ·  ${stockQty} items · ${money(stockValue)}`, value: stockLine, inline: false },
    { name: `🏪 FRONTS  ·  ${ownedFronts.length}/${C.FRONTS.length} owned · ${money(frontIncome)}/h`, value: frontLines.length ? frontLines.join('\n') : 'none yet — `.fronts` (Laundromat unlocks at Lv 5)', inline: false },
    { name: '🧾 ORDERS', value: orderLines.join('\n'), inline: true },
    { name: `👥 CREW  ·  ${(p.crew || []).length}/${C.MAX_CREW}`, value: crewLine, inline: true }
  );
  e.setImage('attachment://basement.png');
  e.setFooter({ text: '🔄 Live monitor · use the buttons below to play · .hood opens a fresh view' });
  return e;
}

function hoodPayload(p, name, ownerId, now) {
  const e = hoodEmbed(p, name, ownerId, now);
  const vm = cardView(p, name, 'LIVE BASEMENT - AUTO UPDATING');
  return { embeds: [e], files: [{ attachment: card.renderBasement(vm), name: 'basement.png' }], components: hoodComponents(ownerId, hoodCounts(p, now)) };
}

// Live edits must NEVER re-upload or drop files: replacing an attachment gives
// it a new CDN URL, and Discord shows "Image failed to load" on cached clients.
// Keeping the existing attachment ids leaves the original basement.png intact.
function hoodLivePayload(p, name, ownerId, now, message) {
  const keep = message && message.attachments ? [...message.attachments.values()].map(a => ({ id: a.id })) : [];
  const payload = {
    embeds: [hoodEmbed(p, name, ownerId, now)],
    components: hoodComponents(ownerId, hoodCounts(p, now))
  };
  if (keep.length) payload.attachments = keep;
  return payload;
}

// ---------- Live auto-refresh ticker for the basement message ----------
function stopHoodTicker(ownerId) {
  const t = hoodTickers.get(ownerId);
  if (!t) return;
  clearInterval(t.timer);
  hoodTickers.delete(ownerId);
}

function startHoodTicker(ownerId, channel, message) {
  if (!channel || !message || !message.id) return;
  stopHoodTicker(ownerId);
  const started = Date.now();
  const timer = setInterval(async () => {
    const cur = hoodTickers.get(ownerId);
    if (!cur || cur.message.id !== message.id || Date.now() - started > HOOD_TICK_TTL_MS) { stopHoodTicker(ownerId); return; }
    if (cur.busy) return;
    cur.busy = true;
    try {
      const p = hoodProfile(ownerId);
      if (!p) { stopHoodTicker(ownerId); return; }
      G.syncHeat(p);
      try { G.ensureOrders(p); } catch (e) { /* refreshed by .orders */ }
      S.saveProfile(p);
      const row = S.playerOf(ownerId);
      const name = (row && row.name) || (message.author && message.author.username) || 'player';
      const now = Date.now();
      await message.edit(hoodLivePayload(p, name, ownerId, now, message));
      cur.fails = 0;
    } catch (err) {
      const code = err && (err.code || (err.rawError && err.rawError.code));
      if (code === 10008 || code === 50013 || code === 40005 || code === 50035) { stopHoodTicker(ownerId); return; }
      cur.fails = (cur.fails || 0) + 1;
      if (cur.fails >= 3) { stopHoodTicker(ownerId); return; }
      console.error('[hood tick]', err && err.message ? err.message : err);
    } finally {
      cur.busy = false;
    }
  }, HOOD_TICK_MS);
  timer.unref();
  hoodTickers.set(ownerId, { timer, message, channel, started, busy: false, fails: 0 });
}

commands.hood = async (msg, args) => {
  const { p, name } = resolveProfile(msg);
  const sub = String((args && args[0]) || '').toLowerCase();
  if (sub === 'stop' || sub === 'close' || sub === 'off' || sub === 'end') {
    stopHoodTicker(msg.author.id);
    mainMsgIds.delete(msg.author.id);
    return replies.ok(msg, 'Live updates paused — the basement no longer moves on its own. Press **🔄 Refresh** to update manually, or type `.hood` to restart the live monitor.');
  }
  G.syncHeat(p);
  try { G.ensureOrders(p); } catch (e) { /* refreshed by .orders */ }
  S.saveProfile(p);
  const sent = await msg.reply(hoodPayload(p, name, msg.author.id, Date.now()));
  if (sent && sent.id) mainMsgIds.set(msg.author.id, sent.id);
  startHoodTicker(msg.author.id, msg.channel, sent);
  return sent;
};
commands.basement = commands.hood;

// 🔄 Refresh button handler (wired in index.js InteractionCreate).
async function handleHoodButton(interaction) {
  const cid = String(interaction.customId || '');
  if (cid.startsWith('hood_btn:')) return handleHoodViewButton(interaction);
  if (!cid.startsWith('hood_refresh:')) return false;
  const ownerId = cid.slice('hood_refresh:'.length);
  if (interaction.message && interaction.message.id) mainMsgIds.set(ownerId, interaction.message.id);
  if (String(interaction.user && interaction.user.id) !== String(ownerId)) {
    await interaction.reply({ content: 'This basement belongs to someone else — type `.hood` to open your own.', ephemeral: true }).catch(() => {});
    return true;
  }
  const row = S.playerOf(ownerId);
  const p = row ? S.getProfile(row.profile_id) : null;
  if (!p) {
    await interaction.reply({ content: 'No operation found — type `.hood` to open your basement.', ephemeral: true }).catch(() => {});
    return true;
  }
  G.syncHeat(p);
  try { G.ensureOrders(p); } catch (e) { /* refreshed by .orders */ }
  S.saveProfile(p);
  const name = (interaction.user && interaction.user.username) || 'player';
  const hasImage = interaction.message && interaction.message.attachments && interaction.message.attachments.size > 0;
  const payload = hasImage
    ? hoodLivePayload(p, name, ownerId, Date.now(), interaction.message)
    : hoodPayload(p, name, ownerId, Date.now());
  try {
    await interaction.update(payload);
    startHoodTicker(ownerId, interaction.channel, interaction.message);
  } catch (err) {
    try { await interaction.editReply(payload); } catch (e2) { console.error('[hood] refresh failed:', err && err.message ? err.message : err); }
  }
  return true;
}


// ---------- 1. Grow & sell ----------
commands.products = async (msg, args) => {
  const { p } = resolveProfile(msg);
  const lines = C.PRODUCTS.map(pr => {
    const { level } = S.getMastery(p.id, pr.id);
    const locked = p.level < pr.unlock;
    return `${pr.emoji} \`${pr.name}\` **${money(pr.price)}** — **${pr.label}** ${locked ? `🔒 Lv ${pr.unlock}` : `· T${pr.tier} · ${money(pr.cost)} → ${money(pr.price)} · ${pr.growMin}m · yield ${pr.yieldMin}-${pr.yieldMax} · ${pr.xp} XP/unit · heat ${pr.heat} · mastery ${level}/${C.MASTERY_MAX}`}`;
  });
  const pages = [lines.slice(0, 6), lines.slice(6)];
  const page = clamp(parseInt(args[0], 10) || 1, 1, 2);
  return replies.embed(msg, baseEmbed(`🌱 Strains & Products (page ${page}/2)`, pages[page - 1].join('\n') + '\n\nPlant: `.plant <tag> [n]` · each harvest yields 1-3 units (+ level & mastery bonus) · selling awards XP proportional to sell price.', 0x2ecc71));
};

function findProduct(q) {
  const raw = String(q || '').toLowerCase().trim();
  const s = raw.replace(/\s+/g, '_');
  return C.PRODUCTS.find(p => p.id === s)
    || C.PRODUCTS.find(p => p.name.toLowerCase() === raw)
    || C.PRODUCTS.find(p => p.name.toLowerCase().startsWith(raw))
    || C.PRODUCTS.find(p => p.label.toLowerCase() === raw)
    || C.PRODUCTS.find(p => p.label.toLowerCase().startsWith(raw))
    || C.PRODUCTS.find(p => p.label.toLowerCase().includes(raw));
}

function productTag(pr) {
  return pr ? `${pr.emoji} ${pr.name} \`${money(pr.cost)} → ${money(pr.price)}\`` : 'unknown';
}

commands.plant = async (msg, args) => {
  if (!args.length) {
    const { p } = resolveProfile(msg);
    const list = G.unlockedProducts(p).map(pr => `${pr.emoji} ${pr.name}`).join(' · ');
    return replies.embed(msg, baseEmbed('🌱 Plant', `Usage: \`.plant <product> [how many]\`\nUnlocked: ${list}`, 0x2ecc71));
  }
  let howMany = null;
  let nameArgs = args;
  if (args.length > 1 && /^\d+$/.test(args[args.length - 1])) {
    howMany = parseInt(args[args.length - 1], 10);
    nameArgs = args.slice(0, -1);
  }
  const prod = findProduct(nameArgs.join(' '));
  if (!prod) return replies.err(msg, 'Unknown product. Use `.products`.');
  const { p } = resolveProfile(msg);
  const res = G.plant(p, prod.id, howMany);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  return replies.ok(msg, `🌱 Planted **${res.product.emoji} ${res.product.name}** (${money(res.product.price)}) ×${res.planted.length} for **${money(res.cost)}**. Ready in **${fmtDuration(res.growMs)}** — use \`.plots\` to check and \`.harvest\` to collect.`);
};

commands.plots = async (msg) => {
  const { p } = resolveProfile(msg);
  const plots = G.getPlots(p.id);
  const now = Date.now();
  if (!plots.length) {
    const nextLvl = C.PLOT_UNLOCK_LEVELS[G.maxPlots(p)];
    return replies.embed(msg, baseEmbed('🪴 Grow Plots', `No plants growing. You have **${G.maxPlots(p)}** plot(s) unlocked${nextLvl ? ` (next at Lv ${nextLvl})` : ''}.\nUse \`.plant <product>\` to start.`, 0x2ecc71));
  }
  const lines = plots.map(pl => {
    const prod = G.productById(pl.product_id);
    const total = Math.max(1, pl.ready_at - pl.planted_at);
    const elapsed = Math.max(0, Math.min(total, now - pl.planted_at));
    const left = Math.max(0, pl.ready_at - now);
    const ready = left <= 0;
    const pname = prod ? prod.emoji + ' ' + prod.name : pl.product_id;
    if (ready) return `**Slot ${pl.slot + 1}:** ${pname} — ✅ **READY** · ran ${fmtTick(total)} · \`.harvest\``;
    return `**Slot ${pl.slot + 1}:** ${pname} — ⏳ ran ${fmtTick(elapsed)} / ${fmtTick(total)} · \`${bar(elapsed / total, 1, 10)}\` ${Math.floor((elapsed / total) * 100)}% · **${fmtTick(left)}** left`;
  });
  return replies.embed(msg, baseEmbed('🪴 Grow Plots', lines.join('\n') + `\n\nPlots: ${plots.length}/${G.maxPlots(p)} · \`.harvest\` when ready · \`.hood\` for the basement view.`, 0x2ecc71));
};

commands.harvest = async (msg) => {
  const { p } = resolveProfile(msg);
  const res = G.harvest(p);
  if (res.error) { S.saveProfile(p); return replies.err(msg, res.error); }
  const lines = res.items.map(i => `${i.product.emoji} **${i.product.name}** ${money(i.product.price)} ×${i.qty}${i.leveled ? ` 🎉 Mastery Lv ${i.masteryLevel}!` : ''}`);
  const text = saveWithNotices(p, `📦 Harvested:\n${lines.join('\n')}\n\nHeat is now **${Math.round(p.heat)}**/100. Use \`.sellstock <product|all>\` to move stock.`);
  return replies.embed(msg, baseEmbed('📦 Harvest', text, 0x2ecc71));
};

commands.stock = async (msg) => {
  const { p } = resolveProfile(msg);
  const stock = S.getStock(p.id);
  const entries = Object.entries(stock);
  if (!entries.length) return replies.embed(msg, baseEmbed('📦 Stock', 'You have no stock. Harvest some plants first (`.harvest`).', 0x95a5a6));
  const lines = entries.map(([pid, qty]) => {
    const pr = G.productById(pid);
    const m = S.getMastery(p.id, pid);
    return pr ? `${pr.emoji} **${pr.name}** ${money(pr.price)} ×${qty} (mastery ${m.level}/${C.MASTERY_MAX})` : `${pid} ×${qty}`;
  });
  return replies.embed(msg, baseEmbed('📦 Stock', lines.join('\n') + `\n\nStock value: **${money(G.stockValue(p.id))}** · \`.sellstock all\` to sell everything.`, 0x3498db));
};

commands.sellstock = async (msg, args) => {
  if (!args.length) return replies.err(msg, 'Usage: `.sellstock <product|all> [qty]`');
  const { p } = resolveProfile(msg);
  let qty = null;
  let nameArgs = args;
  if (args.length > 1 && /^\d+$/.test(args[args.length - 1])) {
    qty = parseInt(args[args.length - 1], 10);
    nameArgs = args.slice(0, -1);
  }
  const q = nameArgs.join(' ').trim().toLowerCase();
  let pid = q;
  if (q === 'all' || q === 'everything') pid = 'all';
  else {
    const pr = findProduct(q);
    if (!pr) return replies.err(msg, 'Unknown product. Check `.stock` or use `.sellstock all`.');
    pid = pr.id;
  }
  const res = G.sell(p, pid, qty);
  if (res.error) return replies.err(msg, res.error);
  const lines = res.sold.map(s => `${s.product.emoji} ${s.product.name} ${money(s.product.price)} ×${s.qty} → **${money(s.coins)}**, +${s.xp} XP${s.leveled ? ' 🎉 Mastery up!' : ''}`);
  const text = saveWithNotices(p, `💰 Sold:\n${lines.join('\n')}\n\n**+${money(res.coins)}** · +${res.xp} XP · Heat **${Math.round(p.heat)}**/100`);
  return replies.embed(msg, baseEmbed('💰 Sale', text, 0x2ecc71));
};
commands.sellprod = commands.sellstock;
commands.ssell = commands.sellstock;

// ---------- 2. Customer orders ----------
commands.orders = async (msg) => {
  const { p } = resolveProfile(msg);
  const rows = G.ensureOrders(p);
  S.saveProfile(p);
  const now = Date.now();
  if (!rows.length) return replies.embed(msg, baseEmbed('🧾 Customer Orders', 'No customers yet — unlock products first.', 0xf39c12));
  const stock = S.getStock(p.id);
  const lines = rows.map((o, i) => {
    const pr = G.productById(o.product_id);
    const have = stock[o.product_id] || 0;
    return `**${i + 1}.** ${o.customer} wants ${pr ? pr.emoji + ' ' + pr.name + ' ' + money(pr.price) : o.product_id} ×${o.qty} at **×${o.mult}** price (you have ${have}) · expires in ${fmtDuration(o.expires_at - now)}`;
  });
  return replies.embed(msg, baseEmbed('🧾 Customer Orders', lines.join('\n') + '\n\nServe with `.serve <#>` — pays coins + XP and raises heat.', 0xf39c12));
};

commands.serve = async (msg, args) => {
  const { p } = resolveProfile(msg);
  const idx = args[0] && /^\d+$/.test(args[0]) ? parseInt(args[0], 10) - 1 : 0;
  const res = G.serveOrder(p, idx);
  if (res.error) return replies.err(msg, res.error);
  const text = saveWithNotices(p, `🤝 Served **${res.order.customer}**: ${res.product.emoji} ${res.product.name} ${money(res.product.price)} ×${res.order.qty} at ×${res.order.mult}\n**+${money(res.coins)}** · +${res.xp} XP · Heat **${Math.round(p.heat)}**/100`);
  return replies.embed(msg, baseEmbed('🤝 Order Served', text, 0xf39c12));
};

// ---------- 3. Hideout customization ----------
commands.design = async (msg) => {
  const { p, name } = resolveProfile(msg);
  const equipped = (p.hideout && p.hideout.equipped) || {};
  const owned = (p.hideout && p.hideout.owned) || [];
  const b = G.bonuses(p);
  const slots = ['walls', 'floors', 'furniture', 'lighting', 'theme'];
  const lines = slots.map(s => {
    const it = equipped[s] ? G.cosmeticById(equipped[s]) : null;
    return `**${s}:** ${it ? it.emoji + ' ' + it.name : '— empty —'}`;
  });
  const bonusLine = Object.entries(b).filter(([, v]) => v > 0).map(([k, v]) => `${k} +${pct(v)}`).join(' · ') || 'none';
  const e = baseEmbed('🏠 Hideout Design', lines.join('\n') + `\n\n**Owned cosmetics:** ${owned.length}/${C.COSMETICS.length}\n**Active bonuses:** ${bonusLine}\nBrowse: \`.cosmetics\` · Buy: \`.buycosmetic <id|#>\` · Equip: \`.equipcos <id|#>\``, 0x9b59b6);
  e.setImage('attachment://grow-house.png');
  return msg.reply({ embeds: [e], files: [renderCardFile(p, name, 'USE .COSMETICS .BUYCOSMETIC .EQUIPCOS')] });
};

commands.cosmetics = async (msg) => {
  const { p } = resolveProfile(msg);
  const owned = new Set((p.hideout && p.hideout.owned) || []);
  const equipped = (p.hideout && p.hideout.equipped) || {};
  const lines = C.COSMETICS.map((it, i) => `${i + 1}. ${it.emoji} **${it.name}** [${it.slot}] — ${money(it.price)}${it.bonus ? ` · ${it.bonus.type} +${pct(it.bonus.value)}` : ''}${owned.has(it.id) ? (equipped[it.slot] === it.id ? ' ⭐ equipped' : ' ✅ owned') : ''}`);
  return replies.embed(msg, baseEmbed('🛋️ Hideout Cosmetics', lines.join('\n') + '\n\nBuy: `.buycosmetic <id|#>` · Equip: `.equipcos <id|#>`', 0x9b59b6));
};

function findCosmetic(args) {
  if (/^\d+$/.test(args[0])) return C.COSMETICS[parseInt(args[0], 10) - 1];
  const q = args.join(' ').trim().toLowerCase();
  return C.COSMETICS.find(c => c.id === q) || C.COSMETICS.find(c => c.name.toLowerCase().includes(q));
}

commands.buycosmetic = async (msg, args) => {
  if (!args.length) return replies.err(msg, 'Usage: `.buycosmetic <id|#>` (see `.cosmetics`)');
  const item = findCosmetic(args);
  if (!item) return replies.err(msg, 'Cosmetic not found. Use `.cosmetics`.');
  const { p } = resolveProfile(msg);
  const res = G.buyCosmetic(p, item.id);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  return replies.ok(msg, `🛋️ Bought **${item.emoji} ${item.name}** for ${money(item.price)} and equipped it on ${item.slot}.${item.bonus ? ` Bonus: ${item.bonus.type} +${pct(item.bonus.value)}.` : ''}`);
};

commands.equipcos = async (msg, args) => {
  if (!args.length) return replies.err(msg, 'Usage: `.equipcos <id|#>`');
  const item = findCosmetic(args);
  if (!item) return replies.err(msg, 'Cosmetic not found. Use `.cosmetics`.');
  const { p } = resolveProfile(msg);
  const res = G.equipCosmetic(p, item.id);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  return replies.ok(msg, `✅ Equipped **${item.emoji} ${item.name}** (${item.slot}).`);
};

// ---------- 4. Delivery routes ----------
commands.routes = async (msg) => {
  const { p } = resolveProfile(msg);
  const lines = C.ROUTES.map((r, i) => `${i + 1}. **${r.name}** ${p.level < r.unlock ? `🔒 Lv ${r.unlock}` : ''} — ${fmtDuration(r.minutes * 60 * 1000)} · ${money(r.coins)} · ${r.xp} XP`);
  return replies.embed(msg, baseEmbed('🚚 Delivery Routes', lines.join('\n') + `\n\nCourier slots: ${G.maxDeliveries(p)} · Send: \`.dispatch <name|#>\` · Claim: \`.deliveries\``, 0x1abc9c));
};

commands.dispatch = async (msg, args) => {
  if (!args.length) return replies.err(msg, 'Usage: `.dispatch <route name|#>` (see `.routes`)');
  const { p } = resolveProfile(msg);
  let r;
  if (/^\d+$/.test(args[0])) r = C.ROUTES[parseInt(args[0], 10) - 1];
  else {
    const q = args.join(' ').trim().toLowerCase();
    r = C.ROUTES.find(x => x.id === q || x.name.toLowerCase() === q) || C.ROUTES.find(x => x.name.toLowerCase().startsWith(q) || x.id.startsWith(q));
  }
  if (!r) return replies.err(msg, 'Unknown route. Use `.routes`.');
  const res = G.dispatchRoute(p, r);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  return replies.ok(msg, `🚚 Courier dispatched to **${r.name}** — back in **${fmtDuration(r.minutes * 60 * 1000)}** with ${money(r.coins)} + ${r.xp} XP. Claim with \`.deliveries\`.`);
};

commands.deliveries = async (msg) => {
  const { p } = resolveProfile(msg);
  G.activeDeliveries(p);
  const claimed = G.claimDeliveries(p);
  S.saveProfile(p);
  const lines = claimed.map(c => `✅ **${c.route.name}** → ${money(c.coins)} + ${c.xp} XP`);
  const remaining = G.activeDeliveries(p);
  const now = Date.now();
  const active = remaining.map(d => { const r = G.routeById(d.routeId); return `⏳ ${r ? r.name : d.routeId} — ${fmtDuration(d.endsAt - now)} left`; });
  const body = [...lines, ...active].join('\n') || 'No deliveries running. Use `.dispatch <route>`.';
  return replies.embed(msg, baseEmbed('🚚 Deliveries', body + (claimed.length ? `\n\n**Claimed: ${money(claimed.reduce((s, c) => s + c.coins, 0))}**` : ''), 0x1abc9c));
};

// ---------- 5. Crew ----------
commands.crew = async (msg) => {
  const { p } = resolveProfile(msg);
  const crew = p.crew || [];
  if (!crew.length) return replies.embed(msg, baseEmbed('👥 Crew', `No crew yet. Recruit costs **${money(G.recruitCost(p))}** — use \`.recruit\`.\nMax crew: ${C.MAX_CREW}.`, 0x34495e));
  const lines = crew.map((m, i) => {
    const r = C.CREW_RARITIES[m.rarity] || C.CREW_RARITIES.common;
    const ab = C.CREW_ABILITIES[m.ability] || { label: m.ability, emoji: '✨' };
    return `**${i + 1}.** ${r.emoji} ${m.name} — ${r.name} · Lv ${m.level}/${C.CREW_LEVEL_CAP} · ${ab.emoji} ${ab.label} +${pct(G.crewBonusValue(m))}${m.level < C.CREW_LEVEL_CAP ? ` · train ${money(G.crewLevelCost(m))}` : ' · MAX'}`;
  });
  return replies.embed(msg, baseEmbed(`👥 Crew (${crew.length}/${C.MAX_CREW})`, lines.join('\n') + `\n\nRecruit next: ${money(G.recruitCost(p))} · \`.train <#>\``, 0x34495e));
};
commands.crewlist = commands.crew;

commands.recruit = async (msg) => {
  const { p } = resolveProfile(msg);
  const res = G.recruit(p);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  const m = res.member;
  const r = C.CREW_RARITIES[m.rarity];
  const ab = C.CREW_ABILITIES[m.ability];
  return replies.ok(msg, `🎉 Recruited ${r.emoji} **${m.name}** (${r.name}) for ${money(res.cost)}!\nAbility: ${ab.emoji} ${ab.label}. Check \`.crew\`.`);
};

commands.train = async (msg, args) => {
  const idx = args[0] && /^\d+$/.test(args[0]) ? parseInt(args[0], 10) - 1 : -1;
  if (idx < 0) return replies.err(msg, 'Usage: `.train <crew #>` (see `.crew`)');
  const { p } = resolveProfile(msg);
  const res = G.levelCrew(p, idx);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  const r = C.CREW_RARITIES[res.member.rarity];
  return replies.ok(msg, `📈 Trained **${res.member.name}** to Lv ${res.member.level} for ${money(res.cost)} — ${r.emoji} ${r.name} ability now +${pct(G.crewBonusValue(res.member))}.`);
};

// ---------- 6. Front businesses ----------
commands.fronts = async (msg) => {
  const { p } = resolveProfile(msg);
  const now = Date.now();
  const lines = C.FRONTS.map((f, i) => {
    const entry = G.frontEntry(p, f);
    if (!entry) return `${i + 1}. ${f.emoji} **${f.name}** — ${money(f.cost)} · ${money(f.rate)}/h · ${p.level < f.unlock ? `🔒 Lv ${f.unlock}` : 'buy with `.buyfront ' + f.id + '`'}`;
    const info = G.frontPending(entry, f, now);
    const up = G.frontUpgradeCost(entry, f);
    return `${i + 1}. ${f.emoji} **${f.name}** — Lv ${info.level} · ${money(info.rate)}/h · cap ${info.capHours}h · ready **${money(info.ready)}** · ${up === null ? 'MAX' : `upgrade ${money(up)}`}`;
  });
  const income = C.FRONTS.reduce((s, f) => { const e = G.frontEntry(p, f); return e ? s + G.frontStats(e, f).rate : s; }, 0);
  return replies.embed(msg, baseEmbed('🏪 Front Businesses', lines.join('\n') + `\n\nFront income: **${money(income)}/h** · \`.collectfronts\` to collect · \`.buyfront <name|#>\` · \`.upgradefront <name|#>\``, 0x2c3e50));
};

function findFront(q) {
  const raw = String(q || '').trim();
  if (/^\d+$/.test(raw)) return C.FRONTS[parseInt(raw, 10) - 1];
  const s = raw.toLowerCase().replace(/\s+/g, '_');
  return C.FRONTS.find(f => f.id === s || f.name.toLowerCase() === raw.toLowerCase()) || C.FRONTS.find(f => f.name.toLowerCase().startsWith(raw.toLowerCase()) || f.id.startsWith(s));
}

commands.buyfront = async (msg, args) => {
  if (!args.length) return replies.err(msg, 'Usage: `.buyfront <name|#>` (see `.fronts`)');
  const def = findFront(args.join(' '));
  if (!def) return replies.err(msg, 'Unknown front business. Use `.fronts`.');
  const { p } = resolveProfile(msg);
  const res = G.buyFront(p, def.id);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  return replies.ok(msg, `🏪 Bought **${def.emoji} ${def.name}** for ${money(def.cost)} — earning **${money(def.rate)}/h** offline (cap ${def.capHours}h). Collect with \`.collectfronts\`.`);
};

commands.upgradefront = async (msg, args) => {
  if (!args.length) return replies.err(msg, 'Usage: `.upgradefront <name|#>`');
  const def = findFront(args.join(' '));
  if (!def) return replies.err(msg, 'Unknown front business. Use `.fronts`.');
  const { p } = resolveProfile(msg);
  const res = G.upgradeFront(p, def.id);
  if (res.error) return replies.err(msg, res.error);
  S.saveProfile(p);
  const info = G.frontStats(G.frontEntry(p, def), def);
  return replies.ok(msg, `⬆️ Upgraded **${def.emoji} ${def.name}** to Lv ${info.level} for ${money(res.cost)} — now **${money(info.rate)}/h**, cap ${info.capHours}h.`);
};

commands.collectfronts = async (msg) => {
  const { p } = resolveProfile(msg);
  const res = G.collectFronts(p);
  if (!res.total) return replies.err(msg, 'Nothing to collect yet — fronts need time to earn. Check `.fronts`.');
  S.saveProfile(p);
  const lines = res.items.map(i => `${i.def.emoji} ${i.def.name}: ${money(i.amount)} (${i.hours.toFixed(1)}h)`);
  return replies.embed(msg, baseEmbed('🏪 Front Income Collected', lines.join('\n') + `\n\n**Collected: ${money(res.total)}**`, 0x2c3e50));
};

// ---------- 7. Heat ----------
commands.heat = async (msg) => {
  const { p } = resolveProfile(msg);
  G.syncHeat(p);
  S.saveProfile(p);
  const chance = G.raidChance(p);
  const m = G.multipliers(p);
  return replies.embed(msg, baseEmbed('🔥 Heat', [
    `**Heat:** ${p.heat.toFixed(1)}/100`,
    `**Raid chance per sale/harvest:** ${chance > 0 ? pct(chance) : '0% (below 55 heat)'}`,
    `**Decay:** 0.65/min`,
    `**Crew/hideout heat reduction:** ${pct(m.raw.heat)} · **Raid reduction:** ${pct(m.raw.raid)}`,
    'Selling and harvesting raise heat. A raid confiscates 30% of stock and fines 8% of coins (+100 per level), then cools heat to 20.'
  ].join('\n'), 0xe74c3c));
};

commands.notices = async (msg) => {
  const { p } = resolveProfile(msg);
  const list = G.pullNotices(p);
  S.saveProfile(p);
  if (!list.length) return replies.ok(msg, '📓 No new notices.');
  return replies.embed(msg, baseEmbed('📓 Notices', list.join('\n'), 0xe67e22));
};

// ---------- 8. Co-op ----------
commands.coop = async (msg, args) => {
  const { p } = resolveProfile(msg);
  const sub = (args[0] || '').toLowerCase();
  const target = msg.mentions && msg.mentions.users ? msg.mentions.users.first() : null;
  if (sub === 'invite' || sub === 'add') {
    if (!target) return replies.err(msg, 'Usage: `.coop invite @user`');
    if (target.id === msg.author.id) return replies.err(msg, 'You cannot co-op with yourself.');
    if (p.coop) return replies.err(msg, 'You are already in a co-op. Leave first with `.coop leave`.');
    const row = S.playerOf(target.id);
    if (!row) return replies.err(msg, 'That player has no operation yet.');
    const leader = S.getProfile(row.profile_id);
    if (!leader || leader.coop) return replies.err(msg, 'That player is already in a co-op.');
    S.db.prepare('INSERT OR REPLACE INTO grow_coop_invites (leader_user, target_user, created_at) VALUES (?,?,?)').run(msg.author.id, target.id, Date.now());
    return replies.ok(msg, `🤝 Invited <@${target.id}> to share your operation. They can accept with \`.coop accept\`.`);
  }
  if (sub === 'accept') {
    if (p.coop) return replies.err(msg, 'You are already in a co-op.');
    const inv = S.db.prepare('SELECT * FROM grow_coop_invites WHERE target_user = ? ORDER BY id DESC LIMIT 1').get(msg.author.id);
    if (!inv) return replies.err(msg, 'No pending co-op invite. Ask a partner to send `.coop invite @you`.');
    const leaderRow = S.playerOf(inv.leader_user);
    if (!leaderRow) return replies.err(msg, 'The inviting player no longer exists.');
    const leader = S.getProfile(leaderRow.profile_id);
    if (!leader || leader.coop) return replies.err(msg, 'That co-op is no longer available.');
    const fresh = p.totalSold === 0 && p.totalEarned === 0 && !Object.keys(p.fronts || {}).length && !(p.crew || []).length && !Object.keys(S.getStock(p.id)).length;
    let note = '';
    if (fresh) {
      // Move the new partner's wallet into the leader's wallet (neutral transfer),
      // then merge their empty operation into the leader's profile.
      const partnerCash = p.coins;
      if (partnerCash > 0) S.spendWallet(msg.author.id, partnerCash, 'coop', 'merged into co-op');
      G.mergeIntoLeader(leader, p);
      S.db.prepare('DELETE FROM grow_plots WHERE profile_id = ?').run(p.id);
      S.db.prepare('DELETE FROM grow_profiles WHERE id = ?').run(p.id);
      leader.coop = msg.author.id;
      S.saveProfile(leader); // mints partnerCash + any change into the leader's wallet
      S.setPlayerProfile(msg.author.id, leader.id);
      note = ' Your new operation was merged into the shared profile.';
    } else {
      p.coop = leader.id;
      S.saveProfile(p);
      leader.coop = p.id;
      S.saveProfile(leader);
      note = ' Your progress stays on your own profile; you are now partners.';
    }
    S.db.prepare('INSERT OR REPLACE INTO grow_coops (leader_profile, leader_user, partner_user, created_at) VALUES (?,?,?,?)').run(leader.id, inv.leader_user, msg.author.id, Date.now());
    S.db.prepare('DELETE FROM grow_coop_invites WHERE leader_user = ? AND target_user = ?').run(inv.leader_user, msg.author.id);
    return replies.ok(msg, `🤝 Co-op formed with <@${inv.leader_user}>!${note}`);
  }
  if (sub === 'leave' || sub === 'kick') {
    if (!p.coop) return replies.err(msg, 'You are not in a co-op.');
    if (sub === 'kick') {
      if (!target) return replies.err(msg, 'Usage: `.coop kick @user` (leader only)');
      const row = S.playerOf(target.id);
      const partner = row ? S.getProfile(row.profile_id) : null;
      const team = S.db.prepare('SELECT * FROM grow_coops WHERE leader_profile = ?').get(p.id);
      if (!team || team.partner_user !== target.id || !partner) return replies.err(msg, 'That player is not your co-op partner.');
      if (row.profile_id === p.id) {
        detachMergedPartner(team, target.id);
      } else if (partner.id !== p.id) {
        partner.coop = ''; S.saveProfile(partner);
      }
      p.coop = '';
      S.saveProfile(p);
      S.db.prepare('DELETE FROM grow_coops WHERE leader_profile = ?').run(p.id);
      return replies.ok(msg, `👋 Removed <@${target.id}> from the co-op. They now have a fresh solo operation.`);
    }
    const team = S.db.prepare('SELECT * FROM grow_coops WHERE leader_profile = ? OR partner_user = ?').get(p.id, msg.author.id);
    if (team) {
      const isPartner = String(team.partner_user) === String(msg.author.id);
      const otherUser = isPartner ? team.leader_user : team.partner_user;
      let detached = false;
      if (isPartner) {
        // Partner leaving: if merged, they get a fresh own profile; leader keeps the operation.
        detached = detachMergedPartner(team, msg.author.id);
      } else {
        // Leader leaving: a merged partner gets a fresh own profile; leader keeps the operation.
        detached = detachMergedPartner(team, otherUser);
        const otherRow = S.playerOf(otherUser);
        const other = otherRow ? S.getProfile(otherRow.profile_id) : null;
        if (other && other.id !== p.id) { other.coop = ''; S.saveProfile(other); }
      }
      S.db.prepare('DELETE FROM grow_coops WHERE leader_profile = ?').run(team.leader_profile);
      p.coop = '';
      S.saveProfile(p);
      return replies.ok(msg, '👋 You left the co-op.' + (detached ? ' You now have a fresh solo operation (your own wallet is your coins).' : ''));
    }
    p.coop = '';
    S.saveProfile(p);
    return replies.ok(msg, '👋 You left the co-op.');
  }
  const team = teamOf(p, msg.author.id);
  if (!team) {
    const pending = S.db.prepare('SELECT * FROM grow_coop_invites WHERE target_user = ? ORDER BY id DESC LIMIT 1').get(msg.author.id);
    return replies.embed(msg, baseEmbed('🤝 Co-op', 'You are solo.\n`.coop invite @user` to invite a partner' + (pending ? ` · you have a pending invite from <@${pending.leader_user}> — \`.coop accept\`` : '') + '.', 0x16a085));
  }
  const leaderRow = S.playerOf(team.leader_user);
  const leader = leaderRow ? S.getProfile(leaderRow.profile_id) : null;
  return replies.embed(msg, baseEmbed('🤝 Co-op', [
    `**Leader:** <@${team.leader_user}>`,
    `**Partner:** <@${team.partner_user}>`,
    leader ? `**Shared operation:** ${money(G.netWorth(leader))} net worth · Level ${leader.level} · Crew ${(leader.crew || []).length}` : '',
    '`.coop leave` to end the partnership.'
  ].filter(Boolean).join('\n'), 0x16a085));
};
commands.team = commands.coop;

// ---------- 9. Leaderboards ----------
function boardEmbed(title, rows, color) {
  if (!rows.length) return baseEmbed(title, 'Nobody on the board yet.', color);
  const lines = rows.map((r, i) => `**${i + 1}.** <@${r.id}> — ${money(r.worth)}${r.level ? ` · Lv ${r.level}` : ''}${r.sold !== undefined ? ` · sold ${r.sold}` : ''}`);
  return baseEmbed(title, lines.join('\n'), color);
}

function computeBoard(kind, guildId = null) {
  let rows = S.db.prepare('SELECT user_id, profile_id, guild_id FROM grow_players').all();
  if (guildId) rows = rows.filter(r => r.guild_id === guildId);
  const seen = new Map();
  for (const row of rows) {
    const p = S.getProfile(row.profile_id);
    if (!p) continue;
    const key = p.coop && kind !== 'sold' && kind !== 'level' ? p.coop : p.id;
    const worth = G.netWorth(p);
    const cur = seen.get(key);
    const entry = kind === 'sold'
      ? { id: p.coop || p.id, worth: p.totalSold, sold: undefined, level: 0, profile: p }
      : kind === 'level'
        ? { id: p.coop || p.id, worth: p.xp + p.level * 100000, sold: undefined, level: p.level, profile: p }
        : { id: p.coop || p.id, worth, sold: undefined, level: p.level, profile: p };
    if (!cur || entry.worth > cur.worth) seen.set(key, entry);
  }
  const list = [...seen.values()];
  if (kind === 'sold') list.sort((a, b) => b.worth - a.worth);
  else if (kind === 'level') list.sort((a, b) => b.profile.level - a.profile.level || b.worth - a.worth);
  else list.sort((a, b) => b.worth - a.worth);
  return list.slice(0, 10);
}

commands.glb = async (msg) => replies.embed(msg, boardEmbed('🏆 Grow House — Global Net Worth', computeBoard('worth'), 0xf1c40f));
commands.slb = async (msg) => {
  const { p } = resolveProfile(msg); S.saveProfile(p);
  return replies.embed(msg, boardEmbed('🏆 Grow House — Server Net Worth', computeBoard('worth', msg.guild ? msg.guild.id : null), 0xf1c40f));
};
commands.soldlb = async (msg) => replies.embed(msg, boardEmbed('🏆 Grow House — Total Sold', computeBoard('sold'), 0xe67e22));
commands.levellb = async (msg) => replies.embed(msg, boardEmbed('🏆 Grow House — Level', computeBoard('level'), 0x3498db));

// ---------- 10. Seasonal pass (cosmetic & coin rewards only) ----------
function tag(t) { return `T${t}`; }

commands.pass = async (msg, args) => {
  const { p } = resolveProfile(msg);
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'premium') {
    const res = G.buyPremiumPass(p);
    if (res.error) return replies.err(msg, res.error);
    S.saveProfile(p);
    return replies.ok(msg, `⭐ Premium pass unlocked for ${money(C.PASS_PREMIUM_COST)}! Claim rewards with \`.pass claim\`.`);
  }
  if (sub === 'claim') {
    const res = G.claimPass(p);
    S.saveProfile(p);
    const bits = [];
    if (res.freeCount) bits.push(`${res.freeCount} free tier(s)`);
    if (res.premiumCount) bits.push(`${res.premiumCount} premium tier(s)`);
    if (res.titles.length) bits.push(`titles: ${res.titles.join(', ')}`);
    if (!res.coins) return replies.ok(msg, `Nothing to claim yet — reach the next pass tier with \`.pass\` (tier ${res.tier}/${C.PASS_TIERS}).`);
    return replies.ok(msg, `🎟️ Claimed ${bits.join(' + ')} from the season pass: **${money(res.coins)}**!`);
  }
  G.ensureSeason(p);
  S.saveProfile(p);
  const tier = G.passTier(p);
  const nextAt = (tier + 1) * C.PASS_XP_PER_TIER;
  const line = t => `${t <= tier ? '✅' : '⬜'} ${tag(t)}: free ${money(C.PASS_FREE_COINS(t))}${p.passPremium ? ` · premium ${money(C.PASS_PREMIUM_COINS(t))}${C.PASS_PREMIUM_TITLES[t] ? ' + title ' + C.PASS_PREMIUM_TITLES[t] : ''}` : ''}`;
  const shown = [];
  for (let t = Math.max(1, tier - 2); t <= Math.min(C.PASS_TIERS, tier + 4); t++) shown.push(line(t));
  return replies.embed(msg, baseEmbed(`🎟️ Season Pass — ${p.season}`, [
    `**Tier:** ${tier}/${C.PASS_TIERS} · **Pass XP:** ${p.passXp}${tier < C.PASS_TIERS ? ` (next at ${nextAt})` : ' (MAX)'}`,
    `**Premium:** ${p.passPremium ? '⭐ active' : `locked — ${money(C.PASS_PREMIUM_COST)} with \`.pass premium\``}`,
    shown.join('\n'),
    'Cosmetic & coin rewards only — never power. Earn pass XP by harvesting, selling, serving orders, deliveries and collecting fronts. `.pass claim` to collect.'
  ].join('\n'), 0x8e44ad));
};

// ---------- Guide (`.guide [1-8]`) ----------
const { pages: GUIDE_PAGES } = require('./grow-guide');
commands.guide = async (msg, args) => {
  const raw = parseInt(args[0], 10);
  const page = clamp(Number.isFinite(raw) ? raw : 1, 1, GUIDE_PAGES.length);
  const pg = GUIDE_PAGES[page - 1];
  const e = baseEmbed(pg.title, pg.body, pg.color);
  e.setFooter({ text: `Page ${page}/${GUIDE_PAGES.length} · .guide <1-${GUIDE_PAGES.length}>` });
  return replies.embed(msg, e);
};
commands.tutorial = commands.guide;
commands.howto = commands.guide;

// ---------- Interactive .hood sub-menus: helpers + plant / serve orders / quick sell / couriers ----------

const plantPick = new Map();
const guidePage = new Map();
const mainMsgIds = new Map();
const HOOD_MAIN_RESTS = new Set(['plant', 'harvest', 'serveorders', 'quicksell', 'couriers', 'fronts', 'crew', 'cosmetics', 'guide']);

function parseHoodCid(cid) {
  const m = /^hood_btn:([^:]+):(.*)$/.exec(String(cid || ''));
  return m ? { ownerId: m[1], rest: m[2] } : null;
}

function hoodProfile(ownerId) {
  const row = S.playerOf(ownerId);
  if (!row) return null;
  return S.getProfile(row.profile_id);
}

async function refreshHoodMain(interaction, ownerId) {
  const p = hoodProfile(ownerId);
  if (!p) return;
  G.syncHeat(p);
  try { G.ensureOrders(p); } catch (e) { /* refreshed by .orders */ }
  S.saveProfile(p);
  const row = S.playerOf(ownerId);
  const name = (row && row.name) || (interaction && interaction.user && interaction.user.username) || 'player';
  const mid = mainMsgIds.get(ownerId);
  if (!mid) return;
  try {
    const channel = interaction && interaction.channel;
    if (!channel) return;
    const msg = await channel.messages.fetch(mid).catch(() => null);
    if (!msg) return;
    await msg.edit(hoodLivePayload(p, name, ownerId, Date.now(), msg));
    startHoodTicker(ownerId, channel, msg);
  } catch (e) {
    console.error('[hood] refresh failed:', e && e.message);
  }
}

async function updateEphemeral(interaction, embed, components) {
  const payload = { embeds: [embed] };
  if (components && components.length) payload.components = components;
  try { await interaction.update(payload); } catch (e) {
    try { await interaction.reply(payload); } catch (_) {}
  }
}

function hoodSelectRow(ownerId, rest, placeholder, options) {
  if (!options || !options.length) return null;
  return new ActionRowBuilder().addComponents([
    new StringSelectMenuBuilder().setCustomId(`hood_btn:${ownerId}:${rest}`).setPlaceholder(placeholder).addOptions(options)
  ]);
}

async function ensureHoodOwner(interaction) {
  const parsed = parseHoodCid(String(interaction.customId || ''));
  if (!parsed) return null;
  if (String((interaction.user && interaction.user.id) || '') !== String(parsed.ownerId)) {
    await interaction.reply({ content: 'Run .hood to open your own basement!', ephemeral: true }).catch(() => {});
    return null;
  }
  if (interaction.isButton() && HOOD_MAIN_RESTS.has(parsed.rest) && interaction.message && interaction.message.id) {
    mainMsgIds.set(parsed.ownerId, interaction.message.id);
  }
  return { ownerId: parsed.ownerId, rest: parsed.rest };
}

// ---------- Plant menu ----------
function plantMenuPayload(ownerId, p, note) {
  const max = G.maxPlots(p);
  const empty = G.freeSlots(p).length;
  const unlocked = G.unlockedProducts(p);
  const lines = [
    `🪴 **Plots:** ${empty} empty / ${max} total`,
    `💰 **Cash:** ${money(p.coins)}`,
    `🌱 **Unlocked products:** ${unlocked.length}`
  ];
  for (const pr of unlocked) {
    const m = S.getMastery(p.id, pr.id);
    lines.push(`${pr.emoji} **${pr.name}** ${money(pr.price)} · seed ${money(pr.cost)}$ · grow ${fmtDuration(pr.growMin * 60000)} · yield ${pr.yieldMin}-${pr.yieldMax} · mastery ${m.level}/${C.MASTERY_MAX}`);
  }
  if (!unlocked.length) lines.push('No unlocked products yet.');
  const e = baseEmbed('🌱 Plant', lines.join('\n') + '\n\n' + (note || 'Select a product, then use **Fill All Empty Plots** or **Plant 1 Plot**.'), 0x2ecc71);
  const options = unlocked.map(pr => ({ label: `${pr.emoji} ${pr.name} — ${money(pr.price)}`, value: pr.id }));
  const select = hoodSelectRow(ownerId, 'plant', 'Pick a product…', options);
  const buttons = new ActionRowBuilder().addComponents([
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:plant_fill`).setLabel('Fill All Empty Plots').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:plant_one`).setLabel('Plant 1 Plot').setStyle(ButtonStyle.Secondary)
  ]);
  return { embed: e, components: [select, buttons].filter(Boolean) };
}

async function openPlantMenu(interaction, ownerId, p) {
  const payload = plantMenuPayload(ownerId, p);
  await interaction.reply({ embeds: [payload.embed], components: payload.components, ephemeral: true });
}

async function doPlant(interaction, ownerId, p, howMany) {
  const prodId = plantPick.get(ownerId);
  if (!prodId) {
    await interaction.reply({ content: 'Please select a product first.', ephemeral: true }).catch(() => {});
    return;
  }
  const prod = G.productById(prodId);
  if (!prod) { await interaction.reply({ content: 'Unknown product.', ephemeral: true }); return; }
  const res = G.plant(p, prod.id, howMany);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ content: `🌱 Planted **${res.product.emoji} ${res.product.name}** ×${res.planted.length} for **${money(res.cost)}** — ready in **${fmtDuration(res.growMs)}**.`, ephemeral: true });
}

// ---------- Serve Orders menu ----------
async function openServeMenu(interaction, ownerId, p) {
  let rows = [];
  try { rows = G.ensureOrders(p); } catch (e) { rows = []; }
  const stock = S.getStock(p.id);
  const lines = [];
  if (!rows.length) lines.push('No active orders.');
  rows.forEach((o, i) => {
    const pr = G.productById(o.product_id);
    const have = stock[o.product_id] || 0;
    const left = o.expires_at - Date.now();
    lines.push(`**${i + 1}.** ${o.customer} wants ${pr ? pr.emoji + ' ' + pr.name + ' ' + money(pr.price) : o.product_id} ×${o.qty} at **×${o.mult}** — ${left > 0 ? fmtDuration(left) + ' left' : 'expired'} · have ${have}/${o.qty}`);
  });
  const e = baseEmbed('🧾 Serve Orders', lines.join('\n') || 'No orders.', 0xf39c12);
  const options = rows.map((o, i) => {
    const pr = G.productById(o.product_id);
    const have = stock[o.product_id] || 0;
    const ok = have >= o.qty;
    return { label: `${ok ? '✅' : '❌'} ${o.customer} wants ${o.qty} ${pr ? pr.name + ' ' + money(pr.price) : o.product_id} at ×${o.mult}`, value: String(i), emoji: ok ? '✅' : '❌', description: `${have}/${o.qty} in stock` };
  });
  const select = hoodSelectRow(ownerId, 'serve', 'Pick an order…', options);
  await interaction.reply({ embeds: [e], components: [select].filter(Boolean), ephemeral: true });
}

async function handleServeSelect(interaction, ownerId, p) {
  const idx = parseInt(interaction.values[0]);
  if (!Number.isFinite(idx)) { await updateEphemeral(interaction, baseEmbed('🧾 Orders', 'Invalid order.')); return; }
  let orders = [];
  try { orders = G.ensureOrders(p); } catch (e) { orders = []; }
  const order = orders[idx];
  if (!order) { await updateEphemeral(interaction, baseEmbed('🧾 Orders', 'No such order.')); return; }
  const pr = G.productById(order.product_id);
  const have = (S.getStock(p.id)[order.product_id] || 0);
  if (have < order.qty) {
    await updateEphemeral(interaction, baseEmbed('🧾 Orders', `❌ Not enough stock — customer wants ${order.qty} ${pr ? pr.name : ''}, you have ${have}.`));
    return;
  }
  const res = G.serveOrder(p, idx);
  if (res.error) { await updateEphemeral(interaction, baseEmbed('🧾 Order', res.error)); return; }
  const text = `🤝 Served **${res.order.customer}**: ${res.product.emoji} ${res.product.name} ${money(res.product.price)} ×${res.order.qty} at ×${res.order.mult}\n**+${money(res.coins)}** · +${res.xp} XP · Heat **${Math.round(p.heat)}**/100`;
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await updateEphemeral(interaction, baseEmbed('🤝 Order Served', text, 0xf39c12));
}

// ---------- Quick Sell menu ----------
async function openQuickSellMenu(interaction, ownerId, p) {
  const stock = S.getStock(p.id);
  const entries = Object.entries(stock).filter(([, q]) => q > 0);
  const total = G.stockValue(p.id);
  const lines = entries.map(([pid, q]) => {
    const pr = G.productById(pid);
    return `${pr ? pr.emoji + ' ' + pr.name + ' ' + money(pr.price) : pid} ×${q} — ${money(pr ? pr.price : 0)} base · total ${money((pr ? pr.price : 0) * q)}`;
  });
  if (!lines.length) lines.push('No stock.');
  lines.push('', `📦 **Total value:** ${money(total)}`);
  lines.push(`🔥 **Heat:** ${p.heat.toFixed(1)}/100 — ${p.heat < 55 ? 'safe under 55' : 'raid risk above 55!'}`);
  const e = baseEmbed('💰 Quick Sell', lines.join('\n'), 0x2ecc71);
  const options = entries.map(([pid]) => ({ label: (G.productById(pid) || { name: pid }).name, value: pid }));
  const select = hoodSelectRow(ownerId, 'quicksell', 'Pick a stack…', options);
  const buttons = new ActionRowBuilder().addComponents([
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:sell_all`).setLabel('Sell All Stock').setStyle(ButtonStyle.Primary)
  ]);
  await interaction.reply({ embeds: [e], components: [select, buttons].filter(Boolean), ephemeral: true });
}

async function handleQuickSellSelect(interaction, ownerId, p) {
  const pid = interaction.values[0];
  const res = G.sell(p, pid, null);
  if (res.error) { await updateEphemeral(interaction, baseEmbed('💰 Sale', res.error, 0x2ecc71)); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  const lines = res.sold.map(s => `${s.product.emoji} ${s.product.name} ${money(s.product.price)} ×${s.qty} → **${money(s.coins)}**`);
  const text = `💰 Sold:\n${lines.join('\n')}\n\n**+${money(res.coins)}**`;
  await updateEphemeral(interaction, baseEmbed('💰 Sale', text, 0x2ecc71));
}

async function doSellAll(interaction, ownerId, p) {
  const res = G.sell(p, 'all', null);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  const lines = res.sold.map(s => `${s.product.emoji} ${s.product.name} ${money(s.product.price)} ×${s.qty} → **${money(s.coins)}**`);
  const text = `💰 Sold:\n${lines.join('\n')}\n\n**+${money(res.coins)}**`;
  await interaction.reply({ embeds: [baseEmbed('💰 Sale', text, 0x2ecc71)], ephemeral: true });
}

// ---------- Couriers menu ----------
async function openCouriersMenu(interaction, ownerId, p) {
  const runs = G.activeDeliveries(p);
  const now = Date.now();
  const lines = [];
  lines.push(`🚚 **Courier slots:** ${G.maxDeliveries(p)} (busy ${runs.length})`);
  for (const d of runs) {
    const r = G.routeById(d.routeId);
    if (!r) continue;
    const left = d.endsAt - now;
    lines.push(left <= 0 ? `✅ **${r.name}** — READY · ${money(r.coins)} + ${r.xp} XP` : `⏳ **${r.name}** — ${fmtDuration(left)} left · ${money(r.coins)} + ${r.xp} XP`);
  }
  if (!runs.length) lines.push('No couriers running.');
  const e = baseEmbed('🚚 Couriers', lines.join('\n'), 0x1abc9c);
  const options = C.ROUTES.filter(r => p.level >= r.unlock).map(r => ({ label: `${r.name} — ${fmtDuration(r.minutes * 60000)} · ${money(r.coins)} + ${r.xp} XP`, value: r.id }));
  const buttons = new ActionRowBuilder().addComponents([
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:claim_deliveries`).setLabel('🎁 Claim Deliveries').setStyle(ButtonStyle.Primary).setDisabled(!runs.some(d => d.endsAt <= now))
  ]);
  const select = hoodSelectRow(ownerId, 'couriers', 'Pick a route…', options);
  await interaction.reply({ embeds: [e], components: [buttons, select].filter(Boolean), ephemeral: true });
}

async function handleCouriersSelect(interaction, ownerId, p) {
  const routeId = interaction.values[0];
  const route = G.routeById(routeId);
  if (!route) { await updateEphemeral(interaction, baseEmbed('🚚 Couriers', 'Unknown route.')); return; }
  const res = G.dispatchRoute(p, route.id);
  if (res.error) { await updateEphemeral(interaction, baseEmbed('🚚 Couriers', res.error)); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await updateEphemeral(interaction, baseEmbed('🚚 Courier', `🚚 Courier dispatched to **${res.route.name}** — back in **${fmtDuration(res.route.minutes * 60000)}** with ${money(res.route.coins)} + ${res.route.xp} XP.`, 0x1abc9c));
}

async function doClaimDeliveries(interaction, ownerId, p) {
  const claimed = G.claimDeliveries(p);
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  const lines = claimed.map(c => `✅ **${c.route.name}** → ${money(c.coins)} + ${c.xp} XP`);
  const e = baseEmbed('🚚 Deliveries', lines.join('\n') || 'No finished deliveries.', 0x1abc9c);
  await interaction.reply({ embeds: [e], ephemeral: true });
}

// ---------- Fronts menu ----------
async function openFrontsMenu(interaction, ownerId, p) {
  const now = Date.now();
  const lines = [];
  let income = 0;
  for (const f of C.FRONTS) {
    const entry = G.frontEntry(p, f);
    if (!entry) { lines.push(`${f.emoji} **${f.name}** — locked (Lv ${f.unlock})`); continue; }
    const info = G.frontStats(entry, f);
    income += info.rate;
    const up = G.frontUpgradeCost(entry, f);
    const pend = G.frontPending(entry, f, now);
    lines.push(`${f.emoji} **${f.name}** — Lv ${info.level} · ${money(info.rate)}/h · cap ${info.capHours}h · ready ${money(pend.ready)} · ${up === null ? 'MAX' : `upgrade ${money(up)}`}`);
  }
  lines.push('', `🏪 **Front income:** ${money(income)}/h · collect with the button below.`);
  const e = baseEmbed('🏪 Fronts', lines.join('\n'), 0x2c3e50);
  const options = C.FRONTS.map(f => ({ label: `${f.emoji} ${f.name}`, value: f.id }));
  const buttons = new ActionRowBuilder().addComponents([
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:collect_fronts_all`).setLabel('💵 Collect All Fronts').setStyle(ButtonStyle.Primary)
  ]);
  const select = hoodSelectRow(ownerId, 'fronts', 'Pick a front…', options);
  await interaction.reply({ embeds: [e], components: [buttons, select].filter(Boolean), ephemeral: true });
}

async function handleFrontsSelect(interaction, ownerId, p) {
  const fid = interaction.values[0];
  const def = findFront(fid);
  if (!def) { await updateEphemeral(interaction, baseEmbed('🏪 Fronts', 'Unknown front.')); return; }
  const entry = G.frontEntry(p, def);
  const lines = [];
  if (!entry) {
    lines.push(`${def.emoji} **${def.name}** — locked (Lv ${def.unlock})`);
  } else {
    const info = G.frontStats(entry, def);
    const pend = G.frontPending(entry, def, Date.now());
    lines.push(`${def.emoji} **${def.name}** — owned · Lv ${info.level} · ${money(info.rate)}/h · cap ${info.capHours}h · ready ${money(pend.ready)}`);
    const up = G.frontUpgradeCost(entry, def);
    if (up === null) lines.push('MAX level.');
    else lines.push(`Upgrade cost: ${money(up)}`);
  }
  const comps = [];
  if (!entry) {
    lines.push(`Buy cost: ${money(def.cost)} · unlocks at Lv ${def.unlock}`);
    comps.push(new ActionRowBuilder().addComponents([
      new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:buy_front:${def.id}`).setLabel(`🛍️ Buy ${def.name}`).setStyle(ButtonStyle.Primary)
    ]));
  } else if (G.frontUpgradeCost(entry, def) !== null) {
    comps.push(new ActionRowBuilder().addComponents([
      new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:upgradefront:${def.id}`).setLabel('⬆️ Upgrade Front').setStyle(ButtonStyle.Primary)
    ]));
  }
  await updateEphemeral(interaction, baseEmbed(`${def.emoji} ${def.name}`, lines.join('\n'), 0x2c3e50), comps);
}

async function doBuyFront(interaction, ownerId, p, fid) {
  const def = findFront(fid);
  if (!def) { await interaction.reply({ content: 'Unknown front.', ephemeral: true }); return; }
  const res = G.buyFront(p, def.id);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ content: `🏪 Bought **${def.emoji} ${def.name}** for ${money(def.cost)}.`, ephemeral: true });
}

async function doUpgradeFront(interaction, ownerId, p, fid) {
  const def = findFront(fid);
  if (!def) { await interaction.reply({ content: 'Unknown front.', ephemeral: true }); return; }
  const res = G.upgradeFront(p, def.id);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ content: `⬆️ Upgraded **${def.emoji} ${def.name}** to Lv ${res.level} for ${money(res.cost)}.`, ephemeral: true });
}

async function doCollectFronts(interaction, ownerId, p) {
  const res = G.collectFronts(p);
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  const lines = res.items.map(i => `${i.def.emoji} ${i.def.name}: ${money(i.amount)} (${i.hours.toFixed(1)}h)`);
  if (lines.length) lines.push('');
  lines.push(`**Collected: ${money(res.total)}**`);
  const e = baseEmbed('🏪 Front Income Collected', lines.join('\n'), 0x2c3e50);
  await interaction.reply({ embeds: [e], ephemeral: true });
}

// ---------- Crew menu ----------
async function openCrewMenu(interaction, ownerId, p) {
  const crew = p.crew || [];
  const lines = [`👥 **Crew:** ${crew.length}/${C.MAX_CREW}`];
  crew.forEach((m, i) => {
    const r = C.CREW_RARITIES[m.rarity] || C.CREW_RARITIES.common;
    const ab = C.CREW_ABILITIES[m.ability] || { label: m.ability, emoji: '✨' };
    lines.push(`**${i + 1}.** ${r.emoji} ${m.name} — ${r.name} · Lv ${m.level}/${C.CREW_LEVEL_CAP} · ${ab.emoji} ${ab.label} +${pct(G.crewBonusValue(m))}`);
  });
  if (!crew.length) lines.push('No crew yet.');
  const e = baseEmbed('👥 Crew', lines.join('\n'), 0x34495e);
  const options = crew.map(m => ({ label: `${m.name} — Lv${m.level}`, value: m.id }));
  const buttons = new ActionRowBuilder().addComponents([
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:recruit`).setLabel('➕ Recruit New Member').setStyle(ButtonStyle.Primary)
  ]);
  const select = hoodSelectRow(ownerId, 'crew', 'Pick a member…', options);
  await interaction.reply({ embeds: [e], components: [buttons, select].filter(Boolean), ephemeral: true });
}

async function handleCrewSelect(interaction, ownerId, p) {
  const mid = interaction.values[0];
  const member = (p.crew || []).find(m => m.id === mid);
  if (!member) { await updateEphemeral(interaction, baseEmbed('👥 Crew', 'Unknown member.')); return; }
  const r = C.CREW_RARITIES[member.rarity] || C.CREW_RARITIES.common;
  const ab = C.CREW_ABILITIES[member.ability] || { label: member.ability, emoji: '✨' };
  const lines = [`${r.emoji} **${member.name}** — ${r.name} · Lv ${member.level}/${C.CREW_LEVEL_CAP} · ${ab.emoji} ${ab.label} +${pct(G.crewBonusValue(member))}`];
  const comps = [];
  if (member.level < C.CREW_LEVEL_CAP) {
    comps.push(new ActionRowBuilder().addComponents([
      new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:train:${member.id}`).setLabel(`⬆️ Train ${member.name} (${money(G.crewLevelCost(member))})`).setStyle(ButtonStyle.Primary)
    ]));
  }
  await updateEphemeral(interaction, baseEmbed(`👥 ${member.name}`, lines.join('\n'), 0x34495e), comps);
}

async function doTrain(interaction, ownerId, p, mid) {
  const idx = (p.crew || []).findIndex(m => m.id === mid);
  if (idx < 0) { await interaction.reply({ content: 'Unknown crew member.', ephemeral: true }); return; }
  const res = G.levelCrew(p, idx);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ content: `📈 Trained **${res.member.name}** to Lv ${res.member.level} for ${money(res.cost)}.`, ephemeral: true });
}

async function doRecruit(interaction, ownerId, p) {
  const res = G.recruit(p);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ content: `🎉 Recruited **${res.member.name}** for ${money(res.cost)}.`, ephemeral: true });
}

// ---------- Cosmetics & Season Pass menu ----------
async function openCosmeticsMenu(interaction, ownerId, p) {
  const owned = new Set((p.hideout && p.hideout.owned) || []);
  const equipped = (p.hideout && p.hideout.equipped) || {};
  const tier = G.passTier(p);
  const lines = [
    `🎟️ **Season Pass:** tier ${tier}/${C.PASS_TIERS} · pass XP ${p.passXp}`,
    p.passPremium ? '⭐ **Premium:** active' : `⭐ **Premium:** locked — ${money(C.PASS_PREMIUM_COST)} with \`.pass premium\``,
    `🛋️ **Owned cosmetics:** ${owned.size}/${C.COSMETICS.length}`
  ];
  for (const cid of owned) {
    const c = C.COSMETICS.find(x => x.id === cid);
    if (c) lines.push(`${c.emoji} ${c.name} — ${equipped[c.slot] === cid ? '⭐ equipped' : '✅ owned'}`);
  }
  if (!owned.size) lines.push('None owned.');
  const b = G.bonuses(p);
  const bonusParts = Object.entries(b).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${pct(v)}`);
  lines.push('', 'Passive bonuses:', bonusParts.join(' · ') || 'none');
  const e = baseEmbed('🛋️ Cosmetics & Pass', lines.join('\n'), 0x9b59b6);
  const options = C.COSMETICS.map(c => ({ label: `${c.emoji} ${c.name}`, value: c.id }));
  const buttons = new ActionRowBuilder().addComponents([
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:claim_pass`).setLabel('🏆 Claim Season Pass').setStyle(ButtonStyle.Primary)
  ]);
  const select = hoodSelectRow(ownerId, 'cosmetics', 'Pick a cosmetic…', options);
  await interaction.reply({ embeds: [e], components: [buttons, select].filter(Boolean), ephemeral: true });
}

async function handleCosmeticsSelect(interaction, ownerId, p) {
  const cid = interaction.values[0];
  const item = C.COSMETICS.find(c => c.id === cid);
  if (!item) { await updateEphemeral(interaction, baseEmbed('🛋️ Cosmetics', 'Unknown cosmetic.')); return; }
  const owned = (p.hideout && p.hideout.owned) || [];
  const equipped = (p.hideout && p.hideout.equipped) || {};
  const isOwned = owned.includes(cid);
  const isEquipped = equipped[item.slot] === cid;
  const lines = [`${item.emoji} **${item.name}** — ${item.slot}`, `Price: ${money(item.price)}`];
  if (item.bonus) lines.push(`Bonus: ${item.bonus.type} +${pct(item.bonus.value)}`);
  lines.push(isOwned ? (isEquipped ? '⭐ Equipped' : '✅ Owned') : 'Not owned.');
  const comps = [];
  if (!isOwned) {
    comps.push(new ActionRowBuilder().addComponents([
      new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:buy_cosmetic:${cid}`).setLabel(`🛍️ Buy ${item.name}`).setStyle(ButtonStyle.Primary)
    ]));
  } else if (!isEquipped) {
    comps.push(new ActionRowBuilder().addComponents([
      new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:equip_cosmetic:${cid}`).setLabel(`⚙️ Equip ${item.name}`).setStyle(ButtonStyle.Primary)
    ]));
  }
  await updateEphemeral(interaction, baseEmbed(`${item.emoji} ${item.name}`, lines.join('\n'), 0x9b59b6), comps);
}

async function doBuyCosmetic(interaction, ownerId, p, cid) {
  const item = C.COSMETICS.find(c => c.id === cid);
  if (!item) { await interaction.reply({ content: 'Unknown cosmetic.', ephemeral: true }); return; }
  const res = G.buyCosmetic(p, item.id);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ content: `🛋️ Bought **${item.emoji} ${item.name}** for ${money(item.price)}.`, ephemeral: true });
}

async function doEquipCosmetic(interaction, ownerId, p, cid) {
  const item = C.COSMETICS.find(c => c.id === cid);
  if (!item) { await interaction.reply({ content: 'Unknown cosmetic.', ephemeral: true }); return; }
  const res = G.equipCosmetic(p, item.id);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ content: `✅ Equipped **${item.emoji} ${item.name}** (${item.slot}).`, ephemeral: true });
}

async function doClaimPass(interaction, ownerId, p) {
  const res = G.claimPass(p);
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  const bits = [];
  if (res.freeCount) bits.push(`${res.freeCount} free tier(s)`);
  if (res.premiumCount) bits.push(`${res.premiumCount} premium tier(s)`);
  if (res.titles.length) bits.push(`titles: ${res.titles.join(', ')}`);
  const text = res.coins ? `🎟️ Claimed ${bits.join(' + ')}: **${money(res.coins)}**` : 'Nothing to claim yet — reach the next pass tier.';
  await interaction.reply({ content: text, ephemeral: true });
}

// ---------- Guide menu ----------
function guideEmbed(page) {
  const pg = GUIDE_PAGES[page - 1];
  const e = baseEmbed(pg.title, pg.body, pg.color);
  e.setFooter({ text: `Page ${page}/${GUIDE_PAGES.length} · .guide <n> also works` });
  return e;
}

function guidePayload(ownerId, page) {
  const row = new ActionRowBuilder().addComponents([
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:guide_prev`).setLabel('⬅️ Previous').setStyle(ButtonStyle.Secondary).setDisabled(page <= 1),
    new ButtonBuilder().setCustomId(`hood_btn:${ownerId}:guide_next`).setLabel('➡️ Next').setStyle(ButtonStyle.Secondary).setDisabled(page >= GUIDE_PAGES.length)
  ]);
  const opts = GUIDE_PAGES.map((_, i) => ({ label: `Page ${i + 1}`, value: String(i + 1) }));
  const row2 = hoodSelectRow(ownerId, 'guide_jump', 'Jump to page…', opts);
  return { embed: guideEmbed(page), components: [row, row2].filter(Boolean) };
}

async function openGuideMenu(interaction, ownerId, p) {
  let page = guidePage.get(ownerId) || 1;
  const payload = guidePayload(ownerId, page);
  await interaction.reply({ embeds: [payload.embed], components: payload.components, ephemeral: true });
}

async function doGuidePage(interaction, ownerId, delta) {
  let page = (guidePage.get(ownerId) || 1) + delta;
  page = Math.max(1, Math.min(GUIDE_PAGES.length, page));
  guidePage.set(ownerId, page);
  const payload = guidePayload(ownerId, page);
  await updateEphemeral(interaction, payload.embed, payload.components);
}

async function handleGuideJumpSelect(interaction, ownerId, page) {
  const p = parseInt(page);
  if (!Number.isFinite(p) || p < 1 || p > GUIDE_PAGES.length) { await updateEphemeral(interaction, baseEmbed('📖 Guide', 'Invalid page.')); return; }
  guidePage.set(ownerId, p);
  const payload = guidePayload(ownerId, p);
  await updateEphemeral(interaction, payload.embed, payload.components);
}

// ---------- Harvest button action ----------
async function doHarvest(interaction, ownerId, p) {
  const res = G.harvest(p);
  if (res.error) { await interaction.reply({ content: res.error, ephemeral: true }); return; }
  const lines = res.items.map(i => `${i.product.emoji} **${i.product.name}** ${money(i.product.price)} ×${i.qty}${i.leveled ? ' 🎉 Mastery Lv ' + i.masteryLevel : ''}`);
  const text = `📦 Harvested:\n${lines.join('\n')}\n\nHeat is now **${Math.round(p.heat)}**/100.`;
  S.saveProfile(p);
  await refreshHoodMain(interaction, ownerId);
  await interaction.reply({ embeds: [baseEmbed('📦 Harvest', text, 0x2ecc71)], ephemeral: true });
}

// ---------- Dispatcher for the interactive .hood sub-menus ----------
async function handleHoodViewButton(interaction) {
  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return false;
  const ctx = await ensureHoodOwner(interaction);
  if (!ctx) return true;
  const { ownerId, rest } = ctx;
  const p = hoodProfile(ownerId);
  if (!p) {
    await interaction.reply({ content: 'No operation found — type `.hood` to open your basement.', ephemeral: true }).catch(() => {});
    return true;
  }
  if (interaction.isStringSelectMenu()) {
    switch (rest) {
      case 'plant': {
        const prodId = interaction.values[0];
        plantPick.set(ownerId, prodId);
        const pr = G.productById(prodId);
        const payload = plantMenuPayload(ownerId, p, `Product selected: **${pr ? pr.name + ' ' + money(pr.price) : prodId}** — now click **Fill All Empty Plots** or **Plant 1 Plot**.`);
        await updateEphemeral(interaction, payload.embed, payload.components);
        return true;
      }
      case 'serve': return handleServeSelect(interaction, ownerId, p);
      case 'quicksell': return handleQuickSellSelect(interaction, ownerId, p);
      case 'couriers': return handleCouriersSelect(interaction, ownerId, p);
      case 'fronts': return handleFrontsSelect(interaction, ownerId, p);
      case 'crew': return handleCrewSelect(interaction, ownerId, p);
      case 'cosmetics': return handleCosmeticsSelect(interaction, ownerId, p);
      case 'guide_jump': return handleGuideJumpSelect(interaction, ownerId, interaction.values[0]);
      default: return true;
    }
  }
  const [action, arg] = rest.split(':');
  switch (action) {
    case 'plant': return openPlantMenu(interaction, ownerId, p);
    case 'harvest': return doHarvest(interaction, ownerId, p);
    case 'serveorders': return openServeMenu(interaction, ownerId, p);
    case 'quicksell': return openQuickSellMenu(interaction, ownerId, p);
    case 'couriers': return openCouriersMenu(interaction, ownerId, p);
    case 'fronts': return openFrontsMenu(interaction, ownerId, p);
    case 'crew': return openCrewMenu(interaction, ownerId, p);
    case 'cosmetics': return openCosmeticsMenu(interaction, ownerId, p);
    case 'guide': return openGuideMenu(interaction, ownerId, p);
    case 'plant_fill': return doPlant(interaction, ownerId, p, null);
    case 'plant_one': return doPlant(interaction, ownerId, p, 1);
    case 'sell_all': return doSellAll(interaction, ownerId, p);
    case 'claim_deliveries': return doClaimDeliveries(interaction, ownerId, p);
    case 'collect_fronts_all': return doCollectFronts(interaction, ownerId, p);
    case 'buy_front': return doBuyFront(interaction, ownerId, p, arg);
    case 'upgradefront': return doUpgradeFront(interaction, ownerId, p, arg);
    case 'recruit': return doRecruit(interaction, ownerId, p);
    case 'train': return doTrain(interaction, ownerId, p, arg);
    case 'buy_cosmetic': return doBuyCosmetic(interaction, ownerId, p, arg);
    case 'equip_cosmetic': return doEquipCosmetic(interaction, ownerId, p, arg);
    case 'guide_prev': return doGuidePage(interaction, ownerId, -1);
    case 'guide_next': return doGuidePage(interaction, ownerId, 1);
    default: return false;
  }
}

module.exports = { commands, handleHoodButton, handleHoodViewButton,
  S, G, C, baseEmbed, money, fmtDuration, fmtTick, pct, findProduct, findFront, clamp, replies };
