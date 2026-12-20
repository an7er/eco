// Grow House — HazeHouse tycoon commands integrated into the economy bot.
// Coins are the player's economy wallet (`.balance`); all names/values are
// fictional and everything is abstract game math (timers, coins, XP, DB rows).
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
    `**Wallet (coins):** ${money(p.coins)} · **Stock value:** ${money(G.stockValue(p.id))}`,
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
    '**Basement (live, updates every second):** `.hood` `.hood stop` · **Hideout card:** `.hideout` · **Hideout:** `.design` `.cosmetics` `.buycosmetic <id|#>` `.equipcos <id|#>`',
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
  const e = baseEmbed('🏠 Grow House — Hideout', `**${name}** · Level ${p.level} · Wallet ${money(p.coins)} · Heat ${Math.round(p.heat)}/100\n` + plotTimerLines(p, Date.now()).join('\n') + '\n\nEquip cosmetics with `.cosmetics` / `.buycosmetic <id|#>` · `.design` for bonuses · `.hood` for the live basement.', 0x2ecc71);
  e.setImage('attachment://grow-house.png');
  return msg.reply({ embeds: [e], files: [renderCardFile(p, name)] });
};
commands.card = commands.hideout;

// ---------- Live basement view (`.hood`) ----------
// Posts the basement card + a dashboard, then edits the same message every
// second: plant timers tick down, heat decays, fronts/routes/orders count down
// and the basement picture is re-rendered. Auto-stops after N minutes (default
// 5, max 15) or with `.hood stop`.
const hoodViews = new Map(); // `${channelId}:${userId}` -> { stop(finalize) }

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
  G.syncHeat(p); // display-only decay; next real command saves it
  return p;
}

function hoodPayload(p, name, now, opts = {}) {
  const ended = !!opts.ended;
  const remainingMs = opts.remainingMs || 0;
  const ticks = plotTicks(p, now);
  const counts = { growing: 0, ready: 0, empty: 0 };
  for (const s of ticks.plotStates) counts[s] = (counts[s] || 0) + 1;
  const stock = S.getStock(p.id);
  const stockEntries = Object.entries(stock).filter(([, q]) => q > 0);
  const stockQty = stockEntries.reduce((a, [, q]) => a + q, 0);
  const stockValue = G.stockValue(p.id);
  const stockLine = stockEntries.length
    ? stockEntries.slice(0, 6).map(([pid, q]) => { const pr = G.productById(pid); return `${pr ? pr.emoji + ' ' + pr.name : pid} ×${q}`; }).join(' · ') + (stockEntries.length > 6 ? ` · +${stockEntries.length - 6} more` : '')
    : 'empty — `.harvest` ready plants, then `.sellstock`';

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
    const label = r ? r.name : d.routeId;
    const pay = r ? `${money(r.coins)} + ${r.xp} XP` : '';
    return left <= 0
      ? `✅ **${label}** — READY · ${pay} · \`.deliveries\``
      : `⏳ **${label}** — **${fmtTick(left)}** left · ${pay}`;
  }) : ['none running — `.dispatch riverside` (free, 10m, 350$ + 40 XP)'];

  let orderRows = [];
  try { orderRows = S.db.prepare('SELECT * FROM grow_orders WHERE profile_id = ? ORDER BY id').all(p.id); } catch (e) { orderRows = []; }
  const orderLines = orderRows.slice(0, 3).map((o, i) => {
    const pr = G.productById(o.product_id);
    const have = stock[o.product_id] || 0;
    return `**${i + 1}.** ${o.customer} wants ${pr ? pr.emoji + ' ' + pr.name : o.product_id} ×${o.qty} at **×${o.mult}** — **${fmtTick(o.expires_at - now)}** left · you have ${have}${have >= o.qty ? ` · \`.serve ${i + 1}\`` : ''}`;
  });
  if (!orderLines.length) orderLines.push('no buyers yet — `.orders`');

  const crewLine = (p.crew || []).length
    ? (p.crew || []).slice(0, 6).map(c => {
      const r = C.CREW_RARITIES[c.rarity] || { emoji: '⚪' };
      const ab = C.CREW_ABILITIES[c.ability] || { emoji: '✨' };
      return `${r.emoji} ${c.name} Lv${c.level} ${ab.emoji}`;
    }).join(' · ') + ((p.crew || []).length > 6 ? ` · +${p.crew.length - 6} more` : '')
    : 'none — `.recruit`';

  const heat = p.heat;
  const raid = G.raidChance(p);
  const desc = [
    `**${name}** · Level ${p.level} (${p.xp}/${G.xpForLevel(p.level)} XP) · Wallet **${money(p.coins)}** · ${p.coop ? '🤝 CO-OP' : 'SOLO'}`,
    `🔥 Heat **${heat.toFixed(1)}/100** · raid chance ${raid > 0 ? pct(raid) : '0% (safe under 55)'} · decays 0.65/min · Net worth ${money(G.netWorth(p))}`,
    '',
    `🪴 **PLANTS** — ${counts.growing} growing · ${counts.ready} ready · ${counts.empty} empty (${G.getPlots(p.id).length}/${G.maxPlots(p)} plots)`,
    ...plotTimerLines(p, now),
    '',
    `📦 **STOCK** — ${stockQty} items · value ${money(stockValue)}`,
    stockLine,
    '',
    `🏪 **FRONTS** — ${ownedFronts.length}/${C.FRONTS.length} owned · income ${money(frontIncome)}/h`,
    ...(frontLines.length ? frontLines : ['none yet — `.fronts` (Laundromat unlocks at Lv 5)']),
    '',
    `🚚 **COURIERS** — ${routes.length}/${G.maxDeliveries(p)} busy`,
    ...routeLines,
    '',
    '🧾 **ORDERS**',
    ...orderLines,
    '',
    `👥 **CREW** — ${(p.crew || []).length}/${C.MAX_CREW}`,
    crewLine,
    '',
    ended
      ? '⚫ **Live view ended** — type `.hood` to reopen the basement.'
      : `🔴 **LIVE** — refreshes every second · auto-stops in **${fmtTick(remainingMs)}** · \`.hood stop\` closes it now`
  ].join('\n');

  const vm = cardView(p, name, ended ? 'VIEW ENDED - .HOOD TO REOPEN' : `LIVE - EVERY SEC - ${fmtTick(remainingMs).toUpperCase()} LEFT`);
  vm.live = !ended;
  const e = baseEmbed('🕳️ The Basement — Live', desc, 0xd98a4a);
  e.setImage('attachment://basement.png');
  return { embeds: [e], files: [{ attachment: card.renderBasement(vm), name: 'basement.png' }] };
}

function startHoodLoop(key, message, userId, name, durationMs) {
  let stopped = false;
  let timer = null;
  const deadline = Date.now() + durationMs;
  const view = {
    stop(finalize = false) {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      if (hoodViews.get(key) === view) hoodViews.delete(key);
      if (finalize) {
        const p = liveProfile(userId);
        if (p) message.edit(hoodPayload(p, name, Date.now(), { ended: true })).catch(() => {});
      }
    }
  };
  hoodViews.set(key, view);
  let errors = 0;
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(tick, 1000);
    if (timer.unref) timer.unref();
  };
  const finish = async () => {
    view.stop(false);
    const p = liveProfile(userId);
    if (!p) return;
    await message.edit(hoodPayload(p, name, Date.now(), { ended: true })).catch(() => {});
  };
  const tick = async () => {
    if (stopped) return;
    const now = Date.now();
    if (now >= deadline) { await finish(); return; }
    const p = liveProfile(userId);
    if (!p) { view.stop(false); return; }
    try {
      try { G.ensureOrders(p, now); } catch (e) { /* orders are refreshed by the next .orders */ }
      await message.edit(hoodPayload(p, name, now, { remainingMs: deadline - now, ended: false }));
      errors = 0;
    } catch (err) {
      const gone = err && (err.code === 10008 || err.status === 404);
      if (gone) { view.stop(false); return; }
      errors++;
      if (errors === 1) console.error('[hood] live edit failed:', err && err.message ? err.message : err);
    }
    if (stopped) return;
    if (Date.now() >= deadline) { await finish(); return; }
    schedule();
  };
  schedule();
  return view;
}

commands.hood = async (msg, args) => {
  const { p, name } = resolveProfile(msg);
  const channelId = msg.channel ? msg.channel.id : '';
  const key = `${channelId}:${msg.author.id}`;
  const sub = String(args[0] || '').toLowerCase();
  if (sub === 'stop' || sub === 'close' || sub === 'off' || sub === 'end') {
    const active = hoodViews.get(key);
    if (!active) return replies.ok(msg, 'No live basement view is running here.');
    active.stop(true);
    return replies.ok(msg, '🛑 Live basement view closed.');
  }
  const prev = hoodViews.get(key);
  if (prev) prev.stop(true);
  G.syncHeat(p);
  G.ensureOrders(p);
  S.saveProfile(p);
  const mins = clamp(parseInt(args[0], 10) || 5, 1, 15);
  const sent = await msg.reply(hoodPayload(p, name, Date.now(), { remainingMs: mins * 60000 }));
  if (sent && typeof sent.edit === 'function') startHoodLoop(key, sent, msg.author.id, name, mins * 60000);
  return sent;
};
commands.basement = commands.hood;

// ---------- 1. Grow & sell ----------
commands.products = async (msg, args) => {
  const { p } = resolveProfile(msg);
  const lines = C.PRODUCTS.map(pr => {
    const { level } = S.getMastery(p.id, pr.id);
    const locked = p.level < pr.unlock;
    return `${pr.emoji} **${pr.name}** ${locked ? `🔒 Lv ${pr.unlock}` : `· T${pr.tier} · ${money(pr.cost)} · ${pr.growMin}m · yield ${pr.yieldMin}-${pr.yieldMax} · ${money(pr.price)} · ${pr.xp} XP · heat ${pr.heat} · mastery ${level}/${C.MASTERY_MAX}`}`;
  });
  const pages = [lines.slice(0, 10), lines.slice(10)];
  const page = clamp(parseInt(args[0], 10) || 1, 1, 2);
  return replies.embed(msg, baseEmbed(`🌱 Products (page ${page}/2)`, pages[page - 1].join('\n') + '\n\nPlant: `.plant <name> [n]` · Mastery adds +2% yield & sell price per level.', 0x2ecc71));
};

function findProduct(q) {
  const s = String(q || '').toLowerCase().trim().replace(/\s+/g, '_');
  const raw = String(q || '').toLowerCase().trim();
  return C.PRODUCTS.find(p => p.id === s) || C.PRODUCTS.find(p => p.name.toLowerCase() === raw)
    || C.PRODUCTS.find(p => p.name.toLowerCase().startsWith(raw));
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
  return replies.ok(msg, `🌱 Planted **${res.product.emoji} ${res.product.name}** ×${res.planted.length} for **${money(res.cost)}**. Ready in **${fmtDuration(res.growMs)}** — use \`.plots\` to check and \`.harvest\` to collect.`);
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
  return replies.embed(msg, baseEmbed('🪴 Grow Plots', lines.join('\n') + `\n\nPlots: ${plots.length}/${G.maxPlots(p)} · \`.harvest\` when ready · \`.hood\` for the live basement view.`, 0x2ecc71));
};

commands.harvest = async (msg) => {
  const { p } = resolveProfile(msg);
  const res = G.harvest(p);
  if (res.error) { S.saveProfile(p); return replies.err(msg, res.error); }
  const lines = res.items.map(i => `${i.product.emoji} **${i.product.name}** ×${i.qty}${i.leveled ? ` 🎉 Mastery Lv ${i.masteryLevel}!` : ''}`);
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
    return pr ? `${pr.emoji} **${pr.name}** ×${qty} — ${money(pr.price)} base (mastery ${m.level}/${C.MASTERY_MAX})` : `${pid} ×${qty}`;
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
  const lines = res.sold.map(s => `${s.product.emoji} ${s.product.name} ×${s.qty} → **${money(s.coins)}**, +${s.xp} XP${s.leveled ? ' 🎉 Mastery up!' : ''}`);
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
    return `**${i + 1}.** ${o.customer} wants ${pr ? pr.emoji + ' ' + pr.name : o.product_id} ×${o.qty} at **×${o.mult}** price (you have ${have}) · expires in ${fmtDuration(o.expires_at - now)}`;
  });
  return replies.embed(msg, baseEmbed('🧾 Customer Orders', lines.join('\n') + '\n\nServe with `.serve <#>` — pays coins + XP and raises heat.', 0xf39c12));
};

commands.serve = async (msg, args) => {
  const { p } = resolveProfile(msg);
  const idx = args[0] && /^\d+$/.test(args[0]) ? parseInt(args[0], 10) - 1 : 0;
  const res = G.serveOrder(p, idx);
  if (res.error) return replies.err(msg, res.error);
  const text = saveWithNotices(p, `🤝 Served **${res.order.customer}**: ${res.product.emoji} ${res.product.name} ×${res.order.qty} at ×${res.order.mult}\n**+${money(res.coins)}** · +${res.xp} XP · Heat **${Math.round(p.heat)}**/100`);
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
      if (partnerCash > 0) eco.burn(msg.author.id, partnerCash, 'coop', 'merged into co-op');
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

module.exports = { commands };
