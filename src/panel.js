const express = require('express');
const path = require('path');
const { EmbedBuilder } = require('discord.js');
const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const events = require('./events');
const runtime = require('./runtime');
const gear = require('./gear');
const income = require('./income');
const adminOps = require('./admin-ops');
const cardStore = require('./card-store');

// Announcement pings are chunked: Discord caps message content at 2000 chars
// (~85 mentions) and allowed_mentions.users at 100 entries, so large groups
// are split across a few messages instead of failing.
const MENTIONS_PER_MESSAGE = 60;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function requireAuth(req, res, next) {
  if (!config.panelPassword) return res.status(500).json({ error: 'PANEL_PASSWORD is not set' });
  if (req.get('x-panel-password') !== config.panelPassword) {
    return res.status(401).json({ error: 'Wrong password' });
  }
  const owner = String(req.get('x-owner-id') || '').trim();
  if (!owner || !config.ownerIds.includes(owner)) {
    return res.status(403).json({ error: 'Owner only: enter the owner Discord ID.' });
  }
  req.panelOwner = owner;
  next();
}

// Simple in-memory rate limit for admin endpoints.
const rateBuckets = new Map();
function adminRateLimit(req, res, next) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  let b = rateBuckets.get(ip);
  if (!b || now - b.start > 60000) { b = { start: now, count: 0 }; rateBuckets.set(ip, b); }
  b.count++;
  if (b.count > 240) return res.status(429).json({ error: 'Too many requests, slow down.' });
  next();
}

function startPanel(client) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('admin.html')) {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
      }
    }
  }));
  // Public, unguessable card images referenced by Discord messages. Tokens are
  // 96-bit random values; no listing endpoint exists.
  app.get('/cards/:file', (req, res) => {
    const m = /^([a-f0-9]{24})\.png$/.exec(String(req.params.file || ''));
    if (!m) return res.status(404).type('text/plain').send('Not found');
    const buf = cardStore.getCard(m[1]);
    if (!buf) return res.status(404).type('text/plain').send('Card image expired');
    res.set('Content-Type', 'image/png');
    res.set('Content-Length', String(buf.length));
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.status(200).end(buf);
  });

  app.get('/admin', (req, res) => {
    // Never let a browser or proxy keep an old admin UI after a deploy.
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
  });

  app.get('/api/channels', requireAuth, async (req, res) => {
    const out = [];
    // Read channels fresh from Discord each time so newly created channels show up
    // without waiting for a cache update or redeploy.
    let guilds = client.guilds.cache;
    if (!guilds || !guilds.size) guilds = await client.guilds.fetch().catch(() => guilds);
    for (const guild of guilds.values()) {
      let channels = guild.channels?.cache;
      if (typeof guild.channels?.fetch === 'function') {
        const fetched = await guild.channels.fetch().catch(() => null);
        if (fetched) channels = fetched;
      }
      if (!channels) continue;
      const me = guild.members?.me || (client.user && guild.members?.cache?.get(client.user.id));
      for (const ch of channels.values()) {
        if (!ch) continue;
        // GuildText (0) and GuildAnnouncement (5) are both valid announcement targets.
        if (ch.type !== 0 && ch.type !== 5) continue;
        if (me && typeof ch.permissionsFor === 'function' && !ch.permissionsFor(me).has('SendMessages')) continue;
        out.push({ id: ch.id, name: ch.name, guild: guild.name, type: ch.type });
      }
    }
    res.json(out);
  });

  app.get('/api/messages', requireAuth, async (req, res) => {
    const ch = await client.channels.fetch(req.query.channelId).catch(() => null);
    if (!ch || !ch.isTextBased()) return res.status(400).json({ error: 'Bad channel' });
    const msgs = await ch.messages.fetch({ limit: 30 }).catch(() => null);
    if (!msgs) return res.status(403).json({ error: 'Cannot read history' });
    res.json([...msgs.values()].reverse().map(m => ({
      id: m.id,
      author: m.author.username,
      authorId: m.author.id,
      bot: m.author.bot,
      content: m.content,
      image: m.embeds.find(e => e.image)?.image?.url || m.attachments.first()?.url || null,
      time: m.createdAt.toISOString()
    })));
  });

  app.get('/api/users', requireAuth, async (req, res) => {
    const ch = await client.channels.fetch(req.query.channelId).catch(() => null);
    if (!ch || !ch.guild) return res.json([]);
    const found = new Map();
    try {
      const guild = await client.guilds.fetch(ch.guild.id);
      let after = null;
      for (let page = 0; page < 20; page++) {
        const options = { limit: 1000 };
        if (after) options.after = after;
        const members = await guild.members.fetch(options).catch(() => null);
        if (!members || !members.size) break;
        for (const m of members.values()) {
          found.set(m.id, { id: m.id, name: m.user.username, display: m.displayName || m.nickname || m.user.username });
        }
        if (members.size < 1000) break;
        after = members.last().id;
      }
    } catch (_) { /* fall back to recent authors */ }
    if (!found.size) {
      const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
      if (msgs) {
        for (const m of msgs.values()) found.set(m.author.id, { id: m.author.id, name: m.author.username, display: m.author.username });
      }
    }
    res.json([...found.values()]);
  });

  app.post('/api/send', requireAuth, async (req, res) => {
    const { channelId, content, gifUrl, replyTo } = req.body || {};
    if (!channelId || (!content && !gifUrl)) return res.status(400).json({ error: 'Missing channel or message' });
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (!ch || typeof ch.send !== 'function') return res.status(400).json({ error: 'Bad channel' });
    const embeds = gifUrl ? [new EmbedBuilder().setImage(gifUrl).setColor(0x5865f2)] : [];
    const payload = {
      content: (content || '').slice(0, 2000) || null,
      embeds,
      allowedMentions: { parse: ['users', 'roles', 'everyone'] }
    };
    if (replyTo) payload.reply = { messageReference: replyTo, failIfNotExists: false };
    const sent = await ch.send(payload).catch(() => null);
    if (!sent) return res.status(500).json({ error: 'Send failed' });
    res.json({ ok: true, id: sent.id });
  });

  // ---------- Admin API ----------
  const admin = express.Router();
  // Live data only — browsers must never reuse an old /api/admin response.
  admin.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  admin.use(requireAuth);
  admin.use(adminRateLimit);

  const nameCache = new Map();
  // Every non-bot Discord member (id -> display name), including members who
  // have never used the bot yet. The admin Players tab includes them so the
  // panel never looks like it is "missing" a server member who has no account.
  const guildMembers = new Map();
  let membersLoadedAt = 0;
  let membersLoading = null;
  const MEMBERS_TTL = 5 * 60 * 1000;
  // Bulk-load every guild member (cached for a few minutes) so we don't hit
  // the per-user endpoint hundreds of times (which is heavily rate limited).
  function loadGuildNames() {
    if (membersLoadedAt && Date.now() - membersLoadedAt < MEMBERS_TTL) return Promise.resolve();
    if (membersLoading) return membersLoading;
    membersLoading = (async () => {
      let complete = true;
      for (const guild of client.guilds.cache.values()) {
        try {
          let after = null;
          for (let page = 0; page < 50; page++) {
            const options = { limit: 1000 };
            if (after) options.after = after;
            // `list` uses the REST member-list endpoint (reliable pagination
            // for very large guilds). `fetch` uses the gateway and can time out
            // or stop early, which would silently hide members.
            let members = null;
            if (typeof guild.members?.list === 'function') {
              members = await guild.members.list(options).catch(() => null);
            }
            if ((!members || !members.size) && typeof guild.members?.fetch === 'function') {
              members = await guild.members.fetch(options).catch(() => null);
            }
            if (!members || !members.size) { complete = false; break; }
            let maxId = after;
            for (const m of members.values()) {
              // Server display name first: that is what `.lb` mentions show.
              const n = m.displayName || m.nickname || m.user?.globalName || m.user?.username;
              if (n) nameCache.set(m.id, n);
              if (!m.user?.bot) guildMembers.set(m.id, n || m.user?.username || m.id);
              if (!maxId || BigInt(m.id) > BigInt(maxId)) maxId = m.id;
            }
            if (members.size < 1000 || !maxId || maxId === after) break;
            after = maxId;
          }
        } catch (_) { /* ignore guild errors */ }
      }
      // If fetching failed completely, keep whatever discord.js has cached.
      if (!guildMembers.size) {
        for (const guild of client.guilds.cache.values()) {
          const cached = guild.members?.cache;
          if (!cached) continue;
          for (const m of cached.values()) {
            const n = m.displayName || m.nickname || m.user?.globalName || m.user?.username;
            if (n) nameCache.set(m.id, n);
            if (!m.user?.bot) guildMembers.set(m.id, n || m.user?.username || m.id);
          }
        }
      }
      membersLoadedAt = complete ? Date.now() : 0;
    })().finally(() => { membersLoading = null; });
    return membersLoading;
  }
  async function resolveNames(ids) {
    const out = new Map();
    // Load the guild member list first so names match what Discord shows in
    // `.lb` mentions (server nickname / display name), not just the global
    // username.
    await loadGuildNames();
    const queue = [];
    for (const id of ids) {
      if (nameCache.has(id)) { out.set(id, nameCache.get(id)); continue; }
      const cached = client.users.cache.get(id);
      if (cached) {
        const n = cached.globalName || cached.username;
        if (n) { nameCache.set(id, n); out.set(id, n); continue; }
      }
      queue.push(id);
    }
    const still = [];
    for (const id of queue) {
      if (out.has(id)) continue;
      if (nameCache.has(id)) { out.set(id, nameCache.get(id)); continue; }
      for (const guild of client.guilds.cache.values()) {
        const m = guild.members?.cache?.get(id);
        const n = m && (m.displayName || m.nickname || m.user?.globalName || m.user?.username);
        if (n) { nameCache.set(id, n); out.set(id, n); break; }
      }
      if (!out.has(id)) still.push(id);
    }
    // Users not in any guild: resolve slowly in the background so API
    // requests never wait on Discord's (heavily rate-limited) user endpoint.
    for (const id of still) queueNameFetch(id);
    return out;
  }

  const pendingNameQueue = [];
  const queuedNames = new Set();
  let drainingNames = false;
  function queueNameFetch(id) {
    if (typeof client.users?.fetch !== 'function') return;
    if (nameCache.has(id) || queuedNames.has(id)) return;
    queuedNames.add(id);
    pendingNameQueue.push(id);
    if (!drainingNames) drainNameQueue();
  }
  async function drainNameQueue() {
    drainingNames = true;
    try {
      while (pendingNameQueue.length) {
        const batch = pendingNameQueue.splice(0, 5);
        await Promise.all(batch.map(async id => {
          if (nameCache.has(id)) return;
          const u = await client.users.fetch(id).catch(() => null);
          if (u) {
            const n = u.globalName || u.username;
            if (n) nameCache.set(id, n);
          }
        }));
        await new Promise(r => setTimeout(r, 500));
      }
    } finally {
      drainingNames = false;
    }
  }

  admin.get('/overview', async (req, res) => {
    const ms = eco.moneySupply();
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const flows = db.db.prepare(
      "SELECT type, SUM(amount) AS total, COUNT(*) AS count FROM transactions WHERE time >= ? AND user != 'treasury' GROUP BY type ORDER BY ABS(total) DESC LIMIT 25"
    ).all(since);
    const treasuryFlow = db.db.prepare(
      "SELECT COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END),0) AS inflow, COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END),0) AS outflow FROM transactions WHERE user = 'treasury' AND time >= ?"
    ).get(since);
    // Net worth must match `.lb`: cash + bank + 55% resale value of owned
    // properties / passives (eco.netWorth). Otherwise players who keep their
    // wealth in businesses or properties show up as 0$ and fall out of the list.
    const topRaw = db.allUsers().map(id => {
      const u = eco.get(id);
      const worth = eco.netWorth(u);
      return { id, cash: u.cash, bank: u.bank, assets: worth - u.cash - u.bank, worth };
    }).sort((a, b) => b.worth - a.worth).slice(0, 10);
    const names = await resolveNames(topRaw.map(p => p.id));
    const top = topRaw.map(p => ({ ...p, name: names.get(p.id) || null }));
    res.json({
      ...ms,
      mode: eco.getBankMode(),
      overdraftLimit: eco.getOverdraftLimit(),
      targetReserve: eco.getTargetReserve(),
      sellMultiplier: eco.sellMultiplier(),
      events: events.state(),
      eventKinds: events.KINDS,
      flows,
      treasuryFlow,
      top
    });
  });

  admin.get('/events', (req, res) => res.json(events.state()));

  admin.post('/events', (req, res) => {
    const { kind = 'all', mode, minutes = 0, multiplier = null } = req.body || {};
    const mult = multiplier === '' || multiplier === null || multiplier === undefined ? null : Number(multiplier);
    const result = events.set(kind, mode, minutes, mult);
    if (!result.ok) return res.status(400).json({ error: result.error });
    db.logAdmin('panel', 'event', `${kind} ${mode} minutes=${minutes} mult=${mult ?? ''}`);
    res.json(result.state);
  });

  admin.get('/treasury', (req, res) => {
    const ledger = db.db.prepare("SELECT * FROM transactions WHERE user = 'treasury' ORDER BY id DESC LIMIT 80").all();
    res.json({
      treasury: eco.getTreasury(),
      mode: eco.getBankMode(),
      overdraftLimit: eco.getOverdraftLimit(),
      targetReserve: eco.getTargetReserve(),
      riskPercent: eco.getBankrollRiskPct(),
      sellMultiplier: eco.sellMultiplier(),
      supply: eco.moneySupply(),
      ledger
    });
  });

  admin.post('/treasury', (req, res) => {
    const body = req.body || {};
    const action = body.action;
    const amount = Math.floor(Number(body.amount) || 0);
    if (action === 'add' || action === 'remove') {
      if (amount <= 0) return res.status(400).json({ error: 'Amount must be positive.' });
      if (action === 'add') db.addToTreasury(amount, 'panel bank add');
      else if (!db.takeFromTreasury(amount, 'panel bank remove')) return res.status(400).json({ error: 'Treasury does not have that much.' });
      db.logAdmin('panel', 'treasury_' + action, `amount=${amount}`);
      return res.json({ ok: true, treasury: eco.getTreasury() });
    }
    if (action === 'pay') {
      const userId = String(body.userId || '').trim();
      if (!userId || amount <= 0) return res.status(400).json({ error: 'Missing user or amount.' });
      if (!/^\d{5,25}$/.test(userId)) return res.status(400).json({ error: 'Invalid user ID.' });
      const result = eco.pay(userId, amount, 'treasury', 'panel payout');
      if (!result.ok) return res.status(400).json({ error: 'Treasury does not have enough reserve.' });
      db.logAdmin('panel', 'treasury_pay', `user=${userId} amount=${amount}`);
      return res.json({ ok: true, treasury: eco.getTreasury() });
    }
    if (action === 'mode') {
      if (!eco.setBankMode(body.mode)) return res.status(400).json({ error: 'Mode must be hybrid, strict or overdraft.' });
      db.logAdmin('panel', 'bank_mode', body.mode);
      return res.json({ ok: true, mode: eco.getBankMode() });
    }
    if (action === 'limit' || action === 'target') {
      const key = action === 'limit' ? 'bankOverdraftLimit' : 'bankTargetReserve';
      const result = runtime.set(key, amount);
      if (!result.ok) return res.status(400).json({ error: result.error });
      db.logAdmin('panel', 'bank_' + action, String(amount));
      return res.json({ ok: true, value: result.value });
    }
    if (action === 'risk') {
      const pct = Math.round(Number(body.percent));
      const result = runtime.set('bankrollRiskPercent', pct);
      if (!result.ok) return res.status(400).json({ error: 'Risk percent must be 1–50.' });
      db.logAdmin('panel', 'bank_risk', String(result.value));
      return res.json({ ok: true, value: result.value });
    }
    if (action === 'tax') {
      const pct = Math.floor(Number(body.percent) || 0);
      if (pct <= 0 || pct > 50) return res.status(400).json({ error: 'Tax percent must be 1–50.' });
      const collected = eco.taxAll(pct);
      db.logAdmin('panel', 'tax', `${pct}% collected=${collected}`);
      return res.json({ ok: true, collected, treasury: eco.getTreasury() });
    }
    if (action === 'drawlottery') {
      const row = db.db.prepare('SELECT * FROM lottery WHERE id=1').get() || { pool: 0, entries: '[]' };
      let entries;
      try { entries = JSON.parse(row.entries); } catch { entries = []; }
      if (!entries.length || row.pool <= 0) return res.status(400).json({ error: 'No lottery tickets yet.' });
      const winner = entries[Math.floor(Math.random() * entries.length)];
      const result = eco.payEssential(winner, row.pool, 'lottery', 'jackpot');
      if (!result.ok) return res.status(400).json({ error: 'Treasury cannot cover the jackpot.' });
      db.db.prepare('UPDATE lottery SET pool=0, entries=? WHERE id=1').run('[]');
      db.logAdmin('panel', 'lottery_draw', `winner=${winner} amount=${row.pool}`);
      return res.json({ ok: true, winner, amount: row.pool });
    }
    res.status(400).json({ error: 'Unknown treasury action.' });
  });

  admin.get('/economy', (req, res) => {
    res.json({
      settings: runtime.describe(),
      shop: db.getShop(),
      materialValue: config.materialValue,
      prices: Object.fromEntries(Object.keys(config.materialValue).map(k => [k, {
        base: config.materialValue[k],
        now: gear.materialPrice(k)
      }])),
      sellMultiplier: eco.sellMultiplier(),
      eventMultiplier: config.eventMultiplier,
      events: events.state()
    });
  });

  // ---------- Rob Settings and Log ----------
  // The panel talks in human units (minutes, days, 0–1 chance, percents);
  // config/runtime store milliseconds and 0–1 fractions. Every setting is
  // validated and persisted through runtime.set() so it survives restarts.
  const ROB_FIELDS = {
    robCooldown: { type: 'minutes', min: 1, max: 10080 },
    bankRobCooldown: { type: 'minutes', min: 1, max: 10080 },
    robFailChance: { type: 'float', min: 0, max: 1 },
    robMinPct: { type: 'int', min: 1, max: 99 },
    robMaxPct: { type: 'int', min: 1, max: 99 },
    bankRobMinPct: { type: 'int', min: 1, max: 99 },
    bankRobMaxPct: { type: 'int', min: 1, max: 99 },
    bankRobChanceMin: { type: 'int', min: 0, max: 100 },
    bankRobChanceMax: { type: 'int', min: 0, max: 100 },
    bankProtectMs: { type: 'days', min: 0, max: 365 },
    jailMs: { type: 'minutes', min: 0, max: 10080 },
    safeFloorPct: { type: 'int', min: 0, max: 50 },
    crewRobCooldown: { type: 'minutes', min: 0, max: 10080 },
    crewRobMultiplier: { type: 'float', min: 0.1, max: 5 },
    crewRobOnlineReq: { type: 'int', min: 1, max: 10 },
    robPINCooldown: { type: 'minutes', min: 0, max: 1440 },
    robPINMaxAttempts: { type: 'int', min: 1, max: 10 },
    protectionEffectivePct: { type: 'int', min: 0, max: 100 },
    cashProtectionItems: { type: 'list' }
  };
  const ROB_UNITS = { minutes: 60 * 1000, days: 24 * 60 * 60 * 1000 };
  // Pairs that must stay ordered (min <= max).
  const ROB_PAIRS = [
    ['robMinPct', 'robMaxPct', 'Rob min % cannot be greater than Rob max %.'],
    ['bankRobMinPct', 'bankRobMaxPct', 'Bank rob min % cannot be greater than Bank rob max %.'],
    ['bankRobChanceMin', 'bankRobChanceMax', 'Bank rob chance min % cannot be greater than max %.']
  ];
  // Sensible defaults in human units if a config value is missing/NaN.
  const robGetNumber = (v, def) => (Number.isFinite(Number(v)) ? Number(v) : def);

  admin.get('/rob-settings', (req, res) => {
    const toMinutes = ms => Math.round(robGetNumber(ms, 0) / 60000);
    const toDays = ms => Math.round((robGetNumber(ms, 0) / 86400000) * 100) / 100;
    res.json({
      robCooldown: toMinutes(config.robCooldown),
      bankRobCooldown: toMinutes(config.bankRobCooldown),
      robFailChance: robGetNumber(config.robFailChance, 0.45),
      robMinPct: robGetNumber(config.robMinPct, 20),
      robMaxPct: robGetNumber(config.robMaxPct, 77),
      bankRobMinPct: robGetNumber(config.bankRobMinPct, 10),
      bankRobMaxPct: robGetNumber(config.bankRobMaxPct, 50),
      bankRobChanceMin: robGetNumber(config.bankRobChanceMin, 50),
      bankRobChanceMax: robGetNumber(config.bankRobChanceMax, 50),
      bankProtectMs: toDays(config.bankProtectMs),
      jailMs: toMinutes(config.jailMs),
      safeFloorPct: robGetNumber(config.safeFloorPct, 5),
      crewRobCooldown: toMinutes(config.crewRobCooldown),
      crewRobMultiplier: robGetNumber(config.crewRobMultiplier, 1.3),
      crewRobOnlineReq: robGetNumber(config.crewRobOnlineReq, 3),
      robPINCooldown: toMinutes(config.robPINCooldown),
      robPINMaxAttempts: robGetNumber(config.robPINMaxAttempts, 3),
      cashProtectionItems: Array.isArray(config.cashProtectionItems) ? config.cashProtectionItems : [],
      protectionEffectivePct: robGetNumber(config.protectionEffectivePct, 20),
      criminalLevelPenalties: config.criminalLevelPenalties
    });
  });

  admin.post('/rob-settings', (req, res) => {
    const body = req.body || {};
    const key = String(body.key || '');
    const field = ROB_FIELDS[key];
    if (!field) return res.status(400).json({ ok: false, error: `Unknown rob setting: ${key}` });

    let internal;
    let shown;
    if (field.type === 'list') {
      const raw = body.value;
      const arr = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
      internal = arr.map(s => String(s).trim().toLowerCase()).filter(Boolean);
      shown = internal.join(', ');
    } else {
      const n = Number(body.value);
      if (body.value === '' || body.value === null || body.value === undefined || !Number.isFinite(n)) {
        return res.status(400).json({ ok: false, error: `${key} must be a number.` });
      }
      if (field.type === 'int' && !Number.isInteger(n)) {
        return res.status(400).json({ ok: false, error: `${key} must be a whole number.` });
      }
      if (n < field.min || n > field.max) {
        return res.status(400).json({ ok: false, error: `${key} must be between ${field.min} and ${field.max}.` });
      }
      const mult = ROB_UNITS[field.type] || 1;
      // Only unit conversions are rounded; float settings keep their decimals.
      internal = mult === 1 ? n : Math.round(n * mult);
      shown = n;
    }

    // Cross-field checks (min must not exceed max).
    for (const [minKey, maxKey, msg] of ROB_PAIRS) {
      if (key !== minKey && key !== maxKey) continue;
      const minVal = key === minKey ? Number(internal) : Number(config[minKey]);
      const maxVal = key === maxKey ? Number(internal) : Number(config[maxKey]);
      if (Number.isFinite(minVal) && Number.isFinite(maxVal) && minVal > maxVal) {
        return res.status(400).json({ ok: false, error: msg });
      }
    }

    const result = runtime.set(key, internal);
    if (!result.ok) return res.status(400).json({ ok: false, error: result.error });
    db.logAdmin('panel', 'rob_settings_set', `${key}=${shown}`);
    return res.json({ ok: true, key, value: shown });
  });

  // Robbery log: robberies, failed attempts and clan/crew robberies by default.
  const ROB_LOG_ACTIONS = ['rob', 'rob_fail', 'bankrob', 'bankrob_fail', 'crew_robbery_opportunity', 'clan_rob'];
  admin.get('/rob-log', async (req, res) => {
    try {
      const limit = Math.max(1, Math.min(500, Math.floor(Number(req.query.limit) || 50)));
      const action = String(req.query.action || '').trim().toLowerCase();
      let rows;
      if (action) {
        rows = db.db.prepare('SELECT * FROM admin_log WHERE lower(action) LIKE ? ORDER BY id DESC LIMIT ?')
          .all(`%${action}%`, limit);
      } else {
        const marks = ROB_LOG_ACTIONS.map(() => '?').join(',');
        rows = db.db.prepare(`SELECT * FROM admin_log WHERE action IN (${marks}) ORDER BY id DESC LIMIT ?`)
          .all(...ROB_LOG_ACTIONS, limit);
      }
      const names = await resolveNames([...new Set(rows.map(r => r.admin))]);
      const robLog = rows.map(r => ({ ...r, adminName: names.get(r.admin) || null }));
      res.json({
        robLog,
        total: robLog.length,
        actionFilter: action || 'none'
      });
    } catch (err) {
      console.error('[panel] rob-log failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not load the robbery log.' });
    }
  });

  admin.post('/economy', (req, res) => {
    const body = req.body || {};
    if (body.action === 'shop') {
      const name = String(body.name || '');
      const price = Math.floor(Number(body.price) || 0);
      if (!name || price <= 0) return res.status(400).json({ error: 'Missing item or invalid price.' });
      const item = db.getShop().find(i => i.name === name);
      if (!item) return res.status(404).json({ error: 'Shop item not found.' });
      db.setShopItem(item.name, price, item.type, item.data);
      db.logAdmin('panel', 'shop_price', `${name}=${price}`);
      return res.json({ ok: true });
    }
    if (body.action === 'setting') {
      const result = runtime.set(String(body.key || ''), body.value);
      if (!result.ok) return res.status(400).json({ error: result.error });
      db.logAdmin('panel', 'econ_set', `${body.key}=${result.value}`);
      return res.json({ ok: true, value: result.value });
    }
    res.status(400).json({ error: 'Unknown economy action.' });
  });

  admin.get('/catalog', (req, res) => res.json(adminOps.catalog()));

  // All players with wallet + passive summary. Supports ?q= ?sort= ?limit= ?members=0|1
  // By default this also lists Discord members who have no economy account yet
  // (hasAccount:false) so every server member shows up in the panel.
  admin.get('/players', async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const sort = String(req.query.sort || 'worth').toLowerCase();
    const limit = Math.max(1, Math.min(10000, Math.floor(Number(req.query.limit) || 1000)));
    const includeMembers = String(req.query.members ?? '1') !== '0';
    const ids = db.allUsers();
    const names = await resolveNames(ids);
    const rows = ids.map(id => {
      const u = eco.get(id);
      let hourly = 0;
      try { hourly = income.overview(u).hourly; } catch (_) { /* ignore */ }
      const slotName = k => (u[k] && u[k].name ? String(u[k].name).replace(/^[A-Za-z]+:\s*/, '') : null);
      // Same definition as `.lb` / eco.netWorth: wallet + 55% resale value of
      // owned properties and passives. `assets` is that resale part alone.
      const worth = eco.netWorth(u);
      return {
        id, name: names.get(id) || null, hasAccount: true,
        cash: u.cash, bank: u.bank, assets: worth - u.cash - u.bank, worth,
        hourly,
        business: slotName('business'), pet: slotName('pet'), house: slotName('house'), farm: slotName('farm'),
        properties: Array.isArray(u.properties) ? u.properties.length : 0,
        title: u.title || '',
        mines: (u.stats && u.stats.weekMines) || 0, fish: (u.stats && u.stats.weekFish) || 0,
        jailUntil: u.jailUntil || 0,
        insuranceUntil: u.insuranceUntil || 0,
        cooldownKeys: Object.keys(u.cooldowns || {}).length
      };
    });
    if (includeMembers) {
      const known = new Set(ids);
      for (const [id, name] of guildMembers) {
        if (known.has(id)) continue;
        rows.push({
          id, name, hasAccount: false,
          cash: 0, bank: 0, assets: 0, worth: 0, hourly: 0,
          business: null, pet: null, house: null, farm: null,
          properties: 0, title: '', mines: 0, fish: 0,
          jailUntil: 0, insuranceUntil: 0, cooldownKeys: 0
        });
      }
    }
    const filtered = q
      ? rows.filter(r => r.id.includes(q) || (r.name || '').toLowerCase().includes(q))
      : rows;
    const byName = (a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), undefined, { sensitivity: 'base' });
    // Accounts sort before members who have never used the bot yet.
    const tie = (a, b) => (Number(b.hasAccount) - Number(a.hasAccount)) || byName(a, b);
    const sorters = {
      worth: (a, b) => b.worth - a.worth || b.cash - a.cash || tie(a, b),
      assets: (a, b) => b.assets - a.assets || tie(a, b),
      cash: (a, b) => b.cash - a.cash || tie(a, b),
      bank: (a, b) => b.bank - a.bank || tie(a, b),
      hourly: (a, b) => b.hourly - a.hourly || tie(a, b),
      name: (a, b) => byName(a, b) || (Number(b.hasAccount) - Number(a.hasAccount))
    };
    filtered.sort(sorters[sort] || sorters.worth);
    res.json(filtered.slice(0, limit));
  });

  // Every account's wallet + assets (Treasury tab → player banks). Lists ALL
  // users (not only those with bank > 0) sorted by net worth so this table
  // matches `.lb`; players whose wealth is in properties/passives are included.
  admin.get('/banks', async (req, res) => {
    const ids = db.allUsers();
    const names = await resolveNames(ids);
    const all = ids.map(id => {
      const u = eco.get(id);
      const worth = eco.netWorth(u);
      return { id, name: names.get(id) || null, cash: u.cash, bank: u.bank, assets: worth - u.cash - u.bank, worth };
    }).sort((a, b) => b.worth - a.worth || b.bank - a.bank);
    res.json({
      total: all.reduce((s, r) => s + r.bank, 0),
      cashTotal: all.reduce((s, r) => s + r.cash, 0),
      players: all.filter(r => r.bank > 0).length,
      accounts: all.length,
      rows: all
    });
  });

  admin.get('/player/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d{5,25}$/.test(id)) return res.status(400).json({ error: 'Invalid user ID.' });
    const detail = adminOps.playerDetail(id);
    const names = await resolveNames([id]);
    res.json({ ...detail, name: names.get(id) || null });
  });

  admin.post('/player', (req, res) => {
    const body = req.body || {};
    const userId = String(body.userId || '').trim();
    if (!/^\d{5,25}$/.test(userId)) return res.status(400).json({ error: 'Invalid user ID.' });
    let action = String(body.action || '');
    // Backwards-compatible aliases from the old panel.
    if (action === 'give') action = 'givecash';
    if (action === 'take') action = 'takecash';
    if (action === 'resetcooldown') action = 'resetcooldowns';
    // Tolerate "cashgive" / "banktake" style names (part-first ordering).
    const moneyAlias = /^(cash|bank|worth)(give|take|set)$/.exec(action);
    if (moneyAlias) action = moneyAlias[2] + moneyAlias[1];
    const result = adminOps.applyPlayerAction(userId, action, { ...body, amount: body.amount ?? body.value }, 'panel');
    if (!result.ok) return res.status(400).json({ error: result.error || 'Action failed.' });
    res.json(result);
  });

  // Preview how many players an announcement would ping.
  admin.get('/announce-targets', (req, res) => {
    const metric = adminOps.MENTION_METRICS[String(req.query.metric || 'bank')] ? String(req.query.metric || 'bank') : 'bank';
    const min = Math.floor(Number(req.query.min) || 0);
    const rows = adminOps.announceTargets(metric, min);
    const chunks = adminOps.chunkList(rows.map(r => r.id), MENTIONS_PER_MESSAGE);
    res.json({ metric, min, count: rows.length, messages: chunks.length, perMessage: MENTIONS_PER_MESSAGE });
  });

  admin.post('/announce', async (req, res) => {
    const { channelId, title, message, color, mentionBankOver, mentionMetric } = req.body || {};
    if (!channelId || !message) return res.status(400).json({ error: 'Missing channel or message.' });
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (!ch || typeof ch.send !== 'function') return res.status(400).json({ error: 'Bad channel.' });
    const col = Number.isFinite(Number(color)) ? Number(color) : 0xf0b232;
    const embed = new EmbedBuilder()
      .setTitle((title || '📣 Announcement').slice(0, 256))
      .setDescription(String(message).slice(0, 4000))
      .setColor(col)
      .setTimestamp();
    // Optional: ping every player above the threshold. The list can be far
    // larger than one Discord message allows, so mentions are split into
    // chunks (60 per message, well under the 2000-char / 100-mention limits)
    // and sent as follow-up messages after the announcement itself.
    const metric = adminOps.MENTION_METRICS[String(mentionMetric || 'bank')] ? String(mentionMetric || 'bank') : 'bank';
    const threshold = Math.floor(Number(mentionBankOver) || 0);
    const mentionIds = threshold > 0 ? adminOps.announceTargets(metric, threshold).map(r => r.id) : [];
    const chunks = adminOps.chunkList(mentionIds, MENTIONS_PER_MESSAGE);

    let firstSent = null;
    let delivered = 0;
    if (!chunks.length) {
      firstSent = await ch.send({ embeds: [embed] }).catch(() => null);
      if (!firstSent) return res.status(500).json({ error: 'Send failed.' });
    } else {
      for (let i = 0; i < chunks.length; i++) {
        const ids = chunks[i];
        const payload = {
          content: ids.map(id => `<@${id}>`).join(' '),
          allowedMentions: { parse: [], users: ids }
        };
        if (i === 0) payload.embeds = [embed];
        const sent = await ch.send(payload).catch(() => null);
        if (!sent) {
          if (i === 0) return res.status(500).json({ error: 'Send failed — check the bot can send messages in that channel.' });
          break;
        }
        if (i === 0) firstSent = sent;
        delivered += ids.length;
        if (i < chunks.length - 1) await sleep(300);
      }
    }
    db.logAdmin('panel', 'announce', `channel=${channelId} title=${title || ''} mentioned=${delivered}/${mentionIds.length}${threshold > 0 ? ` ${metric}>${threshold}` : ''} messages=${chunks.length}`);
    res.json({ ok: true, id: firstSent.id, mentioned: delivered, total: mentionIds.length, messages: chunks.length });
  });

  // Logs with optional filters: ?user= &action= &type= &limit=
  admin.get('/logs', async (req, res) => {
    const user = String(req.query.user || '').trim();
    const action = String(req.query.action || '').trim();
    const type = String(req.query.type || '').trim();
    const limit = Math.max(1, Math.min(500, Math.floor(Number(req.query.limit) || 150)));

    let activity;
    const aWhere = [];
    const aParams = [];
    if (user) { aWhere.push('user LIKE ?'); aParams.push(`%${user}%`); }
    if (action) { aWhere.push('action = ?'); aParams.push(action); }
    activity = db.db.prepare(`SELECT * FROM activity ${aWhere.length ? 'WHERE ' + aWhere.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...aParams, limit);

    let transactions;
    const tWhere = [];
    const tParams = [];
    if (user) { tWhere.push('user LIKE ?'); tParams.push(`%${user}%`); }
    if (type) { tWhere.push('type = ?'); tParams.push(type); }
    transactions = db.db.prepare(`SELECT * FROM transactions ${tWhere.length ? 'WHERE ' + tWhere.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...tParams, limit);

    const actions = db.db.prepare('SELECT action, COUNT(*) AS count FROM activity GROUP BY action ORDER BY count DESC').all();
    const types = db.db.prepare('SELECT type, COUNT(*) AS count FROM transactions GROUP BY type ORDER BY count DESC').all();
    const names = await resolveNames([...new Set([
      ...activity.map(r => r.user), ...transactions.map(r => r.user)
    ])].filter(id => id && id !== 'treasury'));
    const withName = rows => rows.map(r => ({ ...r, name: names.get(r.user) || null }));

    res.json({
      admin: db.getAdminLog(150),
      transactions: withName(transactions),
      activity: withName(activity),
      actions,
      types
    });
  });

  admin.get('/backup', (req, res) => {
    const users = db.allUsers().map(id => eco.get(id));
    const settings = {};
    for (const row of db.db.prepare('SELECT key, value FROM settings').all()) settings[row.key] = row.value;
    db.logAdmin('panel', 'backup_export', `users=${users.length}`);
    res.setHeader('Content-Disposition', `attachment; filename="economy-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({
      generatedAt: new Date().toISOString(),
      treasury: eco.getTreasury(),
      users,
      shop: db.getShop(),
      settings
    });
  });

  app.use('/api/admin', admin);

  // Pre-warm the player-name cache in the background.
  loadGuildNames().catch(() => {});
  cardStore.startCardMaintenance();

  const port = process.env.PORT || 3000;
  const server = app.listen(port, () => console.log(`[panel] chat control open on port ${port}`));
  return server;
}

module.exports = { startPanel };
