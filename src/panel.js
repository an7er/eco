const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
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
const ringAssets = require('./ring-assets');
const clanProgress = require('./clan-progress');
const clanLogo = require('./clan-logo');
const roleShop = require('./role-shop');
const wealthRoles = require('./wealth-roles');

// Announcement pings are chunked: Discord caps message content at 2000 chars
// (~85 mentions) and allowed_mentions.users at 100 entries, so large groups
// are split across a few messages instead of failing.
const MENTIONS_PER_MESSAGE = 60;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- Custom ring icon uploads ----------
// Uploaded ring pictures are stored as small PNGs next to the SQLite DB and
// served publicly at /ring-icons/<token>.png so Discord embeds can load them.
const RING_ICON_MAX_BYTES = 512 * 1024;
function ringIconsDir() {
  const dbFile = path.resolve(config.dbFile || process.env.DB_FILE || './data/economy.db');
  return path.join(path.dirname(dbFile), 'ring-icons');
}
function saveRingIconPng(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'Uploaded picture must be a PNG (the panel converts it automatically).' };
  let buf;
  try { buf = Buffer.from(m[1].replace(/\s+/g, ''), 'base64'); }
  catch (_) { return { error: 'Invalid image data.' }; }
  if (!buf.length) return { error: 'Empty image.' };
  if (buf.length > RING_ICON_MAX_BYTES) return { error: 'Image is too large (max 512 KB after resizing).' };
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(pngSig)) return { error: 'Uploaded file is not a valid PNG image.' };
  const token = crypto.randomBytes(12).toString('hex');
  try {
    fs.mkdirSync(ringIconsDir(), { recursive: true });
    fs.writeFileSync(path.join(ringIconsDir(), token + '.png'), buf);
  } catch (err) {
    return { error: 'Could not save the picture on the server.' };
  }
  return { token };
}
function panelBaseUrl(req) {
  const raw = process.env.RING_PUBLIC_URL || process.env.CARD_PUBLIC_URL || process.env.PANEL_PUBLIC_URL || '';
  if (raw) return String(raw).trim().replace(/\/+$/, '').replace(/^(?!https?:\/\/)/i, 'https://');
  return `${req.protocol || 'http'}://${req.get('host') || 'localhost'}`;
}
function parseRingPayload(body, existing) {
  const name = String(body.name ?? (existing ? existing.name : '')).replace(/^Wedding Ring:\s*/i, '').trim();
  if (!name) return { error: 'Ring name is required.' };
  if (name.length > 50) return { error: 'Ring name must be 50 characters or less.' };
  const price = Math.floor(Number(body.price ?? (existing ? existing.price : 0)));
  if (!Number.isFinite(price) || price < 0 || price > 1e15) return { error: 'Price must be 0 or a positive whole number.' };
  const iconType = String(body.iconType ?? (existing ? existing.icon_type : 'emoji')).toLowerCase();
  if (!['emoji', 'letter', 'image'].includes(iconType)) return { error: 'Icon type must be emoji, letter or image.' };
  let icon = String(body.icon ?? (existing ? existing.icon : '')).trim();
  if (iconType === 'emoji') {
    if (!icon) return { error: 'Enter a custom Discord emoji (e.g. <:simple_band:EMOJI_ID_HERE>) for an emoji ring.' };
    if (icon.length > 100) return { error: 'Emoji is too long.' };
  } else if (iconType === 'letter') {
    const chars = Array.from(icon);
    if (chars.length < 1 || chars.length > 4) return { error: 'Alphabet badge must be 1 to 4 characters (e.g. S, BH or ♛).' };
    if (/[\r\n\u0000-\u001f]/.test(icon)) return { error: 'Invalid characters in the badge.' };
  } else if (icon && !/^https?:\/\/[^\s]+$/i.test(icon)) {
    return { error: 'Picture must be a full http(s) image URL, or upload a PNG.' };
  }
  const cm = /^#?([0-9a-f]{6})$/i.exec(String(body.color ?? (existing ? existing.color : '#f0b232')).trim());
  const color = cm ? '#' + cm[1].toLowerCase() : '#f0b232';
  const description = String(body.description ?? (existing ? existing.description : '')).replace(/\s+/g, ' ').trim().slice(0, 120);
  const active = body.active !== undefined ? !!body.active : (existing ? !!existing.active : true);
  return { name, price, icon_type: iconType, icon, color, description, active };
}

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

  // The exact 8 cropped ring PNGs from assets/rings/ (used in the Ring Shop
  // admin table, player editor chips and the Marriage Profile Card).
  app.get('/assets/rings/:file', (req, res) => {
    const allowed = new Set(ringAssets.RING_DEFS.map(d => path.basename(d.file)));
    const name = String(req.params.file || '');
    if (!allowed.has(name)) return res.status(404).type('text/plain').send('Not found');
    const file = path.join(ringAssets.ASSETS_DIR, 'rings', name);
    if (!fs.existsSync(file)) return res.status(404).type('text/plain').send('Not found');
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(file);
  });

  // Custom clan crest PNGs (owner/admin uploads & URL/preset logos).
  app.get('/assets/clan-logos/:file', (req, res) => {
    const m = /^(\d+)\.png$/.exec(String(req.params.file || ''));
    if (!m) return res.status(404).type('text/plain').send('Not found');
    const file = path.join(clanLogo.LOGO_DIR, m[1] + '.png');
    if (!fs.existsSync(file)) return res.status(404).type('text/plain').send('Not found');
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=60');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(file);
  });

  // Public custom ring pictures (uploaded from the Ring Shop tab). Random
  // 96-bit filenames are unguessable; only valid PNG files are served.
  app.get('/ring-icons/:file', (req, res) => {
    const m = /^([a-f0-9]{24})\.png$/.exec(String(req.params.file || ''));
    if (!m) return res.status(404).type('text/plain').send('Not found');
    const file = path.join(ringIconsDir(), m[1] + '.png');
    if (!fs.existsSync(file)) return res.status(404).type('text/plain').send('Not found');
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(file);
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

  // ---------- Ring Shop ----------
  admin.get('/rings', (req, res) => {
    try {
      const counts = {};
      for (const id of db.allUsers()) {
        const u = eco.get(id);
        for (const it of ((u.inventory && u.inventory.items) || [])) {
          let tier = null;
          if (it && typeof it === 'object' && it.type === 'ring') tier = it.tier;
          else if (typeof it === 'string' && it.startsWith('ring:')) tier = it.slice(5);
          if (tier) counts[tier] = (counts[tier] || 0) + 1;
        }
      }
      const rings = db.getRings(true).map(r => ({
        ...r, owned: counts[r.tier] || 0, image_url: ringAssets.ringImageUrl(r.tier)
      }));
      res.json({ rings });
    } catch (err) {
      console.error('[panel] rings failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not load rings.' });
    }
  });

  admin.post('/rings', (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || (body.id ? 'update' : 'create'));
      if (action === 'delete') {
        const cur = db.getRingById(Number(body.id));
        if (!cur) return res.status(404).json({ error: 'Ring not found.' });
        db.deleteRing(cur.id);
        db.logAdmin('panel', 'ring_delete', `${cur.name} [${cur.tier}]`);
        return res.json({ ok: true, deleted: cur.id });
      }
      if (action === 'toggle') {
        const cur = db.getRingById(Number(body.id));
        if (!cur) return res.status(404).json({ error: 'Ring not found.' });
        const ring = db.updateRing(cur.id, { active: !cur.active });
        db.logAdmin('panel', 'ring_toggle', `${ring.name} active=${ring.active ? 1 : 0}`);
        return res.json({ ok: true, ring });
      }
      if (body.imageData && !body.iconType) body.iconType = 'image';
      const existing = body.id ? db.getRingById(Number(body.id)) : null;
      if (body.id && !existing) return res.status(404).json({ error: 'Ring not found.' });
      const parsed = parseRingPayload(body, existing);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      if (body.imageData) {
        const saved = saveRingIconPng(body.imageData);
        if (saved.error) return res.status(400).json({ error: saved.error });
        parsed.icon_type = 'image';
        parsed.icon = `${panelBaseUrl(req)}/ring-icons/${saved.token}.png`;
      }
      if (parsed.icon_type === 'image' && !parsed.icon) {
        return res.status(400).json({ error: 'Add a picture URL or upload a PNG for an image ring.' });
      }
      const ring = existing ? db.updateRing(existing.id, parsed) : db.createRing(parsed);
      db.logAdmin('panel', existing ? 'ring_update' : 'ring_create',
        `${ring.name} [${ring.tier}] price=${ring.price} icon=${ring.icon_type}:${ring.icon}`);
      return res.json({ ok: true, ring });
    } catch (err) {
      console.error('[panel] ring save failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Ring save failed.' });
    }
  });

  // ---------- Admin Clan Manager ----------
  function parseUserIds(raw) {
    const parts = Array.isArray(raw) ? raw : String(raw || '').split(/[\s,;]+/);
    return [...new Set(parts
      .map(x => String(x == null ? '' : x).replace(/^<@!?(\d+)>$/, '$1').trim())
      .filter(x => /^\d{5,25}$/.test(x)))];
  }
  async function resolveMemberConflicts(ids, targetClanId, confirmMove) {
    const conflicts = [];
    for (const id of ids) {
      const row = db.db.prepare(`SELECT cm.clan_id, cm.role, c.name, c.tag
        FROM clan_members cm JOIN clans c ON c.id = cm.clan_id WHERE cm.user_id = ?`).get(id);
      if (!row || row.clan_id === targetClanId) continue;
      if (row.role === 'owner') {
        return { error: `${id} is the owner of ${row.name} [${row.tag}]. Disband or transfer that clan first.` };
      }
      conflicts.push({ user_id: id, clan_id: row.clan_id, clan_name: row.name, clan_tag: row.tag });
    }
    if (conflicts.length && !confirmMove) {
      return { error: 'MOVE_CONFIRM', conflicts };
    }
    const del = db.db.prepare('DELETE FROM clan_members WHERE user_id = ?');
    for (const c of conflicts) {
      del.run(c.user_id);
      db.logAdmin('panel', 'clan_admin_move', `user=${c.user_id} from=${c.clan_id} to=${targetClanId || 'new'}`);
    }
    return { conflicts };
  }
  async function clansOverview() {
    const clans = db.db.prepare('SELECT * FROM clans ORDER BY name COLLATE NOCASE').all();
    const members = db.db.prepare(`SELECT cm.clan_id, cm.user_id, cm.role, cm.joined_at, cm.contributes
      FROM clan_members cm ORDER BY cm.role DESC, cm.contributes DESC, cm.joined_at ASC`).all();
    const allIds = [...new Set([...clans.map(c => String(c.owner_id)), ...members.map(m => m.user_id)])];
    const names = await resolveNames(allIds);
    const byClan = new Map();
    for (const m of members) {
      if (!byClan.has(m.clan_id)) byClan.set(m.clan_id, []);
      byClan.get(m.clan_id).push({ ...m, name: names.get(m.user_id) || null });
    }
    return clans.map(c => {
      const list = byClan.get(c.id) || [];
      const perks = clanProgress.clanPerks(c.level);
      return {
        ...c,
        owner_name: names.get(String(c.owner_id)) || null,
        member_count: list.length,
        logo: clanLogo.parseLogo(c),
        logo_preview: clanLogo.parseLogo(c) && clanLogo.parseLogo(c).kind === 'upload'
          ? `${clanLogo.publicLogoUrl(c.id)}?t=${c.logo_changes || 0}` : null,
        xp_needed: clanProgress.xpForLevel(c.level),
        perks,
        quest: clanProgress.clanQuestInfo(c.id, c.level),
        power: Math.floor(Number(c.level) * 100 + (Number(c.bank) || 0) / 10000 + list.length * 20),
        ledger: clanProgress.getClanLedger(c.id, 20),
        members: list
      };
    });
  }

  // ---------- Clan work / daily reward settings ----------
  admin.get('/clan-settings', (req, res) => {
    res.json({ rewards: clanProgress.clanRewardSettings() });
  });

  admin.post('/clan-settings', (req, res) => {
    try {
      const body = req.body || {};
      const candidate = clanProgress.clanRewardSettings();
      let changed = 0;
      for (const key of ['clanWorkMin', 'clanWorkMax', 'clanDailyMin', 'clanDailyMax', 'clanFishMin', 'clanFishMax']) {
        if (body[key] === undefined) continue;
        const n = Math.floor(Number(body[key]));
        if (!Number.isFinite(n) || n < 0 || n > 1e12) {
          return res.status(400).json({ error: `${key} must be 0 or a positive whole number.` });
        }
        candidate[key] = n;
      }
      if (candidate.clanWorkMax < candidate.clanWorkMin || candidate.clanDailyMax < candidate.clanDailyMin) {
        return res.status(400).json({ error: 'Max reward cannot be less than min reward.' });
      }
      for (const key of ['clanWorkMin', 'clanWorkMax', 'clanDailyMin', 'clanDailyMax', 'clanFishMin', 'clanFishMax']) {
        if (body[key] !== undefined) { db.setSetting('cfg_' + key, String(candidate[key])); changed++; }
      }
      if (changed) db.logAdmin('panel', 'clan_rewards_update', JSON.stringify(candidate));
      return res.json({ ok: true, rewards: candidate });
    } catch (err) {
      console.error('[panel] clan-settings failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not save clan rewards.' });
    }
  });

  admin.get('/clans', async (req, res) => {
    try { res.json({ clans: await clansOverview() }); }
    catch (err) {
      console.error('[panel] clans failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not load clans.' });
    }
  });

  admin.post('/clans', async (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || 'create');
      const getClan = id => db.db.prepare('SELECT * FROM clans WHERE id = ?').get(Number(id));

      if (action === 'create') {
        const name = String(body.name || '').trim().slice(0, 40);
        const tag = String(body.tag || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        const ownerId = String(body.ownerId || '').replace(/^<@!?(\d+)>$/, '$1').trim();
        if (name.length < 2) return res.status(400).json({ error: 'Clan name must be 2–40 characters.' });
        if (tag.length < 2) return res.status(400).json({ error: 'Clan tag must be 2–6 letters/numbers.' });
        if (!/^\d{5,25}$/.test(ownerId)) return res.status(400).json({ error: 'Enter the owner\'s Discord user ID (numbers only).' });
        if (db.db.prepare('SELECT 1 FROM clans WHERE lower(name) = lower(?)').get(name)) {
          return res.status(400).json({ error: `A clan named "${name}" already exists.` });
        }
        if (db.db.prepare('SELECT 1 FROM clans WHERE upper(tag) = ?').get(tag)) {
          return res.status(400).json({ error: `Tag [${tag}] is already taken.` });
        }
        const bank = Math.max(0, Math.floor(Number(body.bank) || 0));
        const level = Math.max(1, Math.min(100, Math.floor(Number(body.level) || 1)));
        const xp = Math.max(0, Math.floor(Number(body.xp) || 0));
        const cooldownDays = Math.max(0, Number(body.cooldownDays) || 0);
        if (cooldownDays > 3650) return res.status(400).json({ error: 'War cooldown cannot exceed 3650 days.' });
        const memberIds = parseUserIds(body.memberIds);
        const conf = await resolveMemberConflicts([ownerId, ...memberIds].filter(x => x !== ownerId), null, !!body.confirmMove);
        if (conf.error) return res.status(conf.error === 'MOVE_CONFIRM' ? 409 : 400).json(conf);
        const maxMembers = clanProgress.clanPerks(level).maxMembers;
        if (1 + memberIds.length > maxMembers) {
          return res.status(400).json({ error: `Level ${level} clan supports at most ${maxMembers} members.` });
        }
        const now = Date.now();
        const info = db.db.prepare(`INSERT INTO clans (name, tag, owner_id, bank, level, xp, war_cooldown_until, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(name, tag, ownerId, bank, level, xp, cooldownDays > 0 ? now + Math.round(cooldownDays * 86400000) : 0, now);
        const clanId = Number(info.lastInsertRowid);
        const insMember = db.db.prepare('INSERT OR REPLACE INTO clan_members (user_id, clan_id, role, joined_at, contributes) VALUES (?, ?, ?, ?, 0)');
        insMember.run(ownerId, clanId, 'owner', now);
        for (const id of memberIds) insMember.run(id, clanId, 'member', now);
        db.logAdmin('panel', 'clan_admin_create',
          `${name} [${tag}] owner=${ownerId} members=${1 + memberIds.length} bank=${bank} level=${level} xp=${xp}`);
        return res.json({ ok: true, clan: getClan(clanId), clans: await clansOverview() });
      }

      const clan = getClan(body.id);
      if (!clan) return res.status(404).json({ error: 'Clan not found.' });

      if (action === 'update') {
        const name = body.name !== undefined ? String(body.name).trim().slice(0, 40) : clan.name;
        const tag = body.tag !== undefined ? String(body.tag).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : clan.tag;
        if (name.length < 2 || tag.length < 2) return res.status(400).json({ error: 'Name and tag must be at least 2 characters.' });
        const dupName = db.db.prepare('SELECT id FROM clans WHERE lower(name) = lower(?) AND id != ?').get(name, clan.id);
        if (dupName) return res.status(400).json({ error: `A clan named "${name}" already exists.` });
        const dupTag = db.db.prepare('SELECT id FROM clans WHERE upper(tag) = ? AND id != ?').get(tag, clan.id);
        if (dupTag) return res.status(400).json({ error: `Tag [${tag}] is already taken.` });
        const bank = body.bank !== undefined ? Math.max(0, Math.floor(Number(body.bank) || 0)) : clan.bank;
        const level = body.level !== undefined ? Math.max(1, Math.min(100, Math.floor(Number(body.level) || 1))) : clan.level;
        const xp = body.xp !== undefined ? Math.max(0, Math.floor(Number(body.xp) || 0)) : clan.xp;
        let cooldownUntil = clan.war_cooldown_until;
        if (body.cooldownDays !== undefined) {
          const days = Math.max(0, Number(body.cooldownDays) || 0);
          if (days > 3650) return res.status(400).json({ error: 'War cooldown cannot exceed 3650 days.' });
          cooldownUntil = days > 0 ? Date.now() + Math.round(days * 86400000) : 0;
        }
        db.db.prepare('UPDATE clans SET name=?, tag=?, bank=?, level=?, xp=?, war_cooldown_until=? WHERE id=?')
          .run(name, tag, bank, level, xp, cooldownUntil, clan.id);
        db.logAdmin('panel', 'clan_admin_update',
          `clan=${clan.id} ${name} [${tag}] bank=${bank} level=${level} xp=${xp} cooldown=${cooldownUntil}`);
        return res.json({ ok: true, clans: await clansOverview() });
      }

      if (action === 'add_members') {
        const ids = parseUserIds(body.memberIds);
        if (!ids.length) return res.status(400).json({ error: 'Enter at least one Discord user ID.' });
        const conf = await resolveMemberConflicts(ids, clan.id, !!body.confirmMove);
        if (conf.error) return res.status(conf.error === 'MOVE_CONFIRM' ? 409 : 400).json(conf);
        const cur = db.db.prepare('SELECT COUNT(*) AS c FROM clan_members WHERE clan_id = ?').get(clan.id).c;
        const maxMembers = clanProgress.clanPerks(clan.level).maxMembers;
        const fresh = ids.filter(id => !db.db.prepare('SELECT 1 FROM clan_members WHERE user_id = ? AND clan_id = ?').get(id, clan.id));
        if (cur + fresh.length > maxMembers) {
          return res.status(400).json({ error: `Clan is full (max ${maxMembers} at level ${clan.level}).` });
        }
        const insMember = db.db.prepare('INSERT INTO clan_members (user_id, clan_id, role, joined_at, contributes) VALUES (?, ?, ?, ?, 0)');
        for (const id of fresh) insMember.run(id, clan.id, 'member', Date.now());
        db.logAdmin('panel', 'clan_admin_add_members', `clan=${clan.id} added=${fresh.join(',') || 'none'}`);
        return res.json({ ok: true, added: fresh.length, clans: await clansOverview() });
      }

      if (action === 'remove_member') {
        const id = String(body.userId || '').trim();
        const row = db.db.prepare('SELECT * FROM clan_members WHERE user_id = ? AND clan_id = ?').get(id, clan.id);
        if (!row) return res.status(404).json({ error: 'That user is not in this clan.' });
        if (row.role === 'owner' || clan.owner_id === id) {
          return res.status(400).json({ error: 'Cannot remove the clan owner. Change the owner first.' });
        }
        db.db.prepare('DELETE FROM clan_members WHERE user_id = ?').run(id);
        db.logAdmin('panel', 'clan_admin_remove_member', `clan=${clan.id} user=${id}`);
        return res.json({ ok: true, clans: await clansOverview() });
      }

      if (action === 'set_owner') {
        const id = String(body.userId || '').replace(/^<@!?(\d+)>$/, '$1').trim();
        if (!/^\d{5,25}$/.test(id)) return res.status(400).json({ error: 'Invalid Discord user ID.' });
        const row = db.db.prepare('SELECT * FROM clan_members WHERE user_id = ? AND clan_id = ?').get(id, clan.id);
        if (!row) return res.status(400).json({ error: 'That user must be a member of this clan first.' });
        const tx = db.db.transaction(() => {
          db.db.prepare("UPDATE clan_members SET role = 'member' WHERE clan_id = ? AND role = 'owner'").run(clan.id);
          db.db.prepare("UPDATE clan_members SET role = 'owner' WHERE user_id = ? AND clan_id = ?").run(id, clan.id);
          db.db.prepare('UPDATE clans SET owner_id = ? WHERE id = ?').run(id, clan.id);
        });
        tx();
        db.logAdmin('panel', 'clan_admin_set_owner', `clan=${clan.id} owner=${id}`);
        return res.json({ ok: true, clans: await clansOverview() });
      }

      if (action === 'set_logo') {
        let logo;
        try {
          if (body.imageData) logo = await clanLogo.setLogoFromImage(clan.id, body.imageData);
          else if (body.url) logo = await clanLogo.setLogoFromImage(clan.id, body.url);
          else logo = clanLogo.setLogoPreset(clan.id, body.preset || {});
        } catch (err) {
          return res.status(400).json({ error: err.message });
        }
        db.db.prepare('UPDATE clans SET logo = ? WHERE id = ?').run(JSON.stringify(logo), clan.id);
        db.logAdmin('panel', 'clan_logo_set', `clan=${clan.id} kind=${logo.kind}`);
        return res.json({ ok: true, clans: await clansOverview() });
      }

      if (action === 'clear_logo') {
        clanLogo.clearLogo(clan.id);
        db.logAdmin('panel', 'clan_logo_clear', `clan=${clan.id}`);
        return res.json({ ok: true, clans: await clansOverview() });
      }

      return res.status(400).json({ error: 'Unknown clan action.' });
    } catch (err) {
      console.error('[panel] clan manager failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Clan manager action failed.' });
    }
  });

  // ---------- Clan Wars ----------
  admin.get('/clan-wars', async (req, res) => {
    try {
      const clans = await clansOverview();
      const wars = db.db.prepare(`SELECT w.*, a.name AS a_name, a.tag AS a_tag, b.name AS b_name, b.tag AS b_tag,
          wc.name AS winner_name, wc.tag AS winner_tag
        FROM clan_wars w
        JOIN clans a ON a.id = w.clan_a_id
        JOIN clans b ON b.id = w.clan_b_id
        LEFT JOIN clans wc ON wc.id = w.winner_clan_id
        ORDER BY CASE w.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, w.id DESC`).all();
      const counts = { total: wars.length, active: 0, pending: 0, finished: 0, cancelled: 0 };
      for (const w of wars) counts[w.status] = (counts[w.status] || 0) + 1;
      res.json({ wars, clans, counts });
    } catch (err) {
      console.error('[panel] clan-wars failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not load clan wars.' });
    }
  });

  admin.post('/clan-wars', (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || '');
      const getWar = id => db.db.prepare('SELECT * FROM clan_wars WHERE id = ?').get(Number(id));
      if (action === 'declare') {
        const a = Number(body.clanAId), b = Number(body.clanBId);
        if (!a || !b || a === b) return res.status(400).json({ error: 'Pick two different clans.' });
        const ca = db.db.prepare('SELECT * FROM clans WHERE id = ?').get(a);
        const cb = db.db.prepare('SELECT * FROM clans WHERE id = ?').get(b);
        if (!ca || !cb) return res.status(404).json({ error: 'Clan not found.' });
        const existing = db.db.prepare(`SELECT * FROM clan_wars
          WHERE status IN ('pending','active') AND ((clan_a_id = ? AND clan_b_id = ?) OR (clan_a_id = ? AND clan_b_id = ?))`)
          .get(a, b, b, a);
        if (existing) return res.status(400).json({ error: `These clans already have a ${existing.status} war.` });
        const status = body.status === 'pending' ? 'pending' : 'active';
        const info = db.db.prepare(`INSERT INTO clan_wars (clan_a_id, clan_b_id, status, started_at) VALUES (?, ?, ?, ?)`)
          .run(a, b, status, Date.now());
        db.logAdmin('panel', 'clan_war_declare', `${ca.tag} vs ${cb.tag} status=${status}`);
        return res.json({ ok: true, war: getWar(info.lastInsertRowid) });
      }
      if (action === 'finish') {
        const war = getWar(body.id);
        if (!war) return res.status(404).json({ error: 'War not found.' });
        if (!['pending', 'active'].includes(war.status)) return res.status(400).json({ error: 'That war is already over.' });
        const rawWinner = body.winnerClanId;
        const winner = rawWinner === '' || rawWinner === null || rawWinner === undefined ? null : Number(rawWinner);
        if (winner !== null && winner !== war.clan_a_id && winner !== war.clan_b_id) {
          return res.status(400).json({ error: 'Winner must be one of the two clans, or leave it empty for a draw.' });
        }
        const loot = Math.max(0, Math.floor(Number(body.loot) || 0));
        db.db.prepare(`UPDATE clan_wars SET status = 'finished', ended_at = ?, winner_clan_id = ?, loot = ? WHERE id = ?`)
          .run(Date.now(), winner, loot, war.id);
        // Auto-pay loot to the winning clan bank + XP, and record in its ledger.
        if (winner && loot > 0) {
          const xp = Math.max(10, Math.floor(loot / 10000));
          clanProgress.applyXp(winner, xp, loot);
          clanProgress.logClanLedger(winner, 'panel', 'war_loot', loot, `war=${war.id}`);
        }
        db.logAdmin('panel', 'clan_war_finish', `war=${war.id} winner=${winner ?? 'draw'} loot=${loot}`);
        return res.json({ ok: true, war: getWar(war.id) });
      }
      if (action === 'cancel') {
        const war = getWar(body.id);
        if (!war) return res.status(404).json({ error: 'War not found.' });
        if (!['pending', 'active'].includes(war.status)) return res.status(400).json({ error: 'That war is already over.' });
        db.db.prepare(`UPDATE clan_wars SET status = 'cancelled', ended_at = ? WHERE id = ?`).run(Date.now(), war.id);
        db.logAdmin('panel', 'clan_war_cancel', `war=${war.id}`);
        return res.json({ ok: true });
      }
      if (action === 'delete') {
        const war = getWar(body.id);
        if (!war) return res.status(404).json({ error: 'War not found.' });
        db.db.prepare('DELETE FROM clan_wars WHERE id = ?').run(war.id);
        db.logAdmin('panel', 'clan_war_delete', `war=${war.id} ${war.clan_a_id} vs ${war.clan_b_id} status=${war.status}`);
        return res.json({ ok: true });
      }
      return res.status(400).json({ error: 'Unknown war action.' });
    } catch (err) {
      console.error('[panel] clan-wars save failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Clan war action failed.' });
    }
  });

  // ---------- Marriages ----------
  admin.get('/marriages', async (req, res) => {
    try {
      const rows = db.db.prepare('SELECT * FROM marriages ORDER BY married_at ASC').all();
      const byPair = new Map();
      for (const r of rows) {
        const pair = [String(r.user_id), String(r.spouse_id)].sort();
        const key = pair.join(':');
        const cur = byPair.get(key);
        if (!cur) byPair.set(key, { user_id: pair[0], spouse_id: pair[1], married_at: Number(r.married_at) || 0, ring_tier: r.ring_tier || '' });
        else if (!cur.ring_tier && r.ring_tier) cur.ring_tier = r.ring_tier;
      }
      const couplesRaw = [...byPair.values()];
      const ids = [...new Set(couplesRaw.flatMap(c => [c.user_id, c.spouse_id]))];
      const names = await resolveNames(ids);
      const ringMap = new Map(db.getRings(true).map(r => [r.tier, r]));
      const couples = couplesRaw.map(c => {
        const r = ringMap.get(c.ring_tier);
        return {
          ...c,
          user_name: names.get(c.user_id) || null,
          spouse_name: names.get(c.spouse_id) || null,
          ring: r ? { tier: r.tier, name: r.name, icon_type: r.icon_type, icon: r.icon, color: r.color } : null
        };
      }).sort((a, b) => b.married_at - a.married_at);
      const ringCounts = {};
      for (const c of couplesRaw) { const k = c.ring_tier || '(none)'; ringCounts[k] = (ringCounts[k] || 0) + 1; }
      const recent = db.db.prepare(`SELECT * FROM admin_log WHERE action IN ('marry','divorce','marriage_force','marriage_force_divorce','marriage_set_ring')
        ORDER BY id DESC LIMIT 50`).all();
      res.json({
        couples, rings: db.getRings(true), ringCounts, recent,
        stats: { couples: couples.length, people: ids.length, activeRings: db.getRings(false).length }
      });
    } catch (err) {
      console.error('[panel] marriages failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not load marriages.' });
    }
  });

  admin.post('/marriages', (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || '');
      const userId = String(body.userId || '').trim();
      const spouseId = String(body.spouseId || '').trim();
      if (!/^\d{5,25}$/.test(userId)) return res.status(400).json({ error: 'Invalid first Discord user ID.' });
      if (action === 'divorce') {
        let other = spouseId;
        if (!other) {
          const row = db.db.prepare('SELECT spouse_id FROM marriages WHERE user_id = ?').get(userId);
          other = row ? String(row.spouse_id) : '';
        }
        if (!other) return res.status(404).json({ error: 'That player is not married.' });
        db.db.prepare('DELETE FROM marriages WHERE (user_id = ? AND spouse_id = ?) OR (user_id = ? AND spouse_id = ?)')
          .run(userId, other, other, userId);
        db.logAdmin('panel', 'marriage_force_divorce', `${userId} + ${other}`);
        return res.json({ ok: true });
      }
      if (!/^\d{5,25}$/.test(spouseId)) return res.status(400).json({ error: 'Invalid second Discord user ID.' });
      if (userId === spouseId) return res.status(400).json({ error: 'Pick two different players.' });
      const ringTier = String(body.ringTier || '').trim().slice(0, 60);
      if (ringTier && !db.getRingByTier(ringTier)) return res.status(400).json({ error: 'Ring not found.' });
      if (action === 'marry') {
        const curA = db.db.prepare('SELECT spouse_id FROM marriages WHERE user_id = ?').get(userId);
        if (curA && String(curA.spouse_id) !== spouseId) {
          return res.status(400).json({ error: `<@${userId}> is already married to ${curA.spouse_id}. Divorce them first.` });
        }
        const curB = db.db.prepare('SELECT spouse_id FROM marriages WHERE user_id = ?').get(spouseId);
        if (curB && String(curB.spouse_id) !== userId) {
          return res.status(400).json({ error: `<@${spouseId}> is already married to ${curB.spouse_id}. Divorce them first.` });
        }
        const prev = db.db.prepare('SELECT married_at FROM marriages WHERE user_id = ? AND spouse_id = ?').get(userId, spouseId);
        const at = prev ? prev.married_at : Date.now();
        const tx = db.db.transaction(() => {
          db.db.prepare(`INSERT OR REPLACE INTO marriages (user_id, spouse_id, married_at, ring_tier) VALUES (?, ?, ?, ?)`).run(userId, spouseId, at, ringTier);
          db.db.prepare(`INSERT OR REPLACE INTO marriages (user_id, spouse_id, married_at, ring_tier) VALUES (?, ?, ?, ?)`).run(spouseId, userId, at, ringTier);
        });
        tx();
        db.logAdmin('panel', 'marriage_force', `${userId} + ${spouseId} ring=${ringTier || 'none'}`);
        return res.json({ ok: true });
      }
      if (action === 'setring') {
        const info = db.db.prepare(`UPDATE marriages SET ring_tier = ?
          WHERE (user_id = ? AND spouse_id = ?) OR (user_id = ? AND spouse_id = ?)`)
          .run(ringTier, userId, spouseId, spouseId, userId);
        if (!info.changes) return res.status(404).json({ error: 'Marriage not found.' });
        db.logAdmin('panel', 'marriage_set_ring', `${userId} + ${spouseId} ring=${ringTier || 'none'}`);
        return res.json({ ok: true });
      }
      return res.status(400).json({ error: 'Unknown marriage action.' });
    } catch (err) {
      console.error('[panel] marriages save failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Marriage action failed.' });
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
      if (item.type === 'ring') {
        // Ring prices live in the `rings` table (seedShop would overwrite shop_items).
        const ring = item.data && item.data.ringId ? db.getRingById(item.data.ringId) : (item.data && item.data.tier ? db.getRingByTier(item.data.tier) : null);
        if (!ring) return res.status(404).json({ error: 'Ring not found.' });
        db.updateRing(ring.id, { price });
        db.logAdmin('panel', 'shop_price', `${name}=${price}`);
        return res.json({ ok: true });
      }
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

  // ---------- Role Shop allowlist (default-deny, blocks staff/mod roles) ----------
  admin.get('/roles-shop', (req, res) => {
    try {
      const ids = roleShop.getAllowedIds();
      const roles = [];
      for (const guild of (client.guilds && client.guilds.cache ? client.guilds.cache.values() : [])) {
        if (!guild.roles || !guild.roles.cache) continue;
        for (const r of guild.roles.cache.values()) {
          roles.push({
            id: r.id, name: r.name,
            allowed: ids.includes(r.id),
            safe: roleShop.isSafeRole(r),
            managed: !!r.managed
          });
        }
      }
      roles.sort((a, b) => Number(b.allowed) - Number(a.allowed) || a.name.localeCompare(b.name));
      res.json({ ids, price: roleShop.getPrice(), roles });
    } catch (err) {
      console.error('[panel] roles-shop failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not load role shop.' });
    }
  });

  admin.post('/roles-shop', (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || 'add');
      let ids = roleShop.getAllowedIds();
      if (action === 'price') {
        roleShop.setPrice(body.price);
      } else if (action === 'replace') {
        ids = roleShop.setAllowedIds(body.ids || []);
      } else if (action === 'add') {
        const add = (Array.isArray(body.ids) ? body.ids : String(body.ids || '').split(/[\s,;]+/))
          .map(x => String(x || '').replace(/^<@&(\d+)>$/, '$1').trim())
          .filter(x => /^\d{5,25}$/.test(x));
        if (!add.length) return res.status(400).json({ error: 'Enter at least one Discord role ID.' });
        const role = roleShop.findRole(client, add[0]);
        if (role && !roleShop.isSafeRole(role)) {
          return res.status(400).json({ error: 'That role has moderation/admin permissions, a staff/security name, or is bot-managed and cannot be added to the shop.' });
        }
        if (role && role.guild && role.guild.members && role.guild.members.me
          && role.position >= role.guild.members.me.roles.highest.position) {
          return res.status(400).json({ error: 'That role is above my highest role, so I cannot assign it.' });
        }
        ids = roleShop.setAllowedIds([...ids, ...add]);
      } else if (action === 'remove') {
        ids = roleShop.setAllowedIds(ids.filter(id => id !== String(body.id || '')));
      } else {
        return res.status(400).json({ error: 'Unknown roles-shop action.' });
      }
      return res.json({ ok: true, ids, price: roleShop.getPrice() });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Role shop update failed.' });
    }
  });

  // ---------- Wealth Milestone Role Shop (timed buy offers) ----------
  admin.get('/wealth-roles', (req, res) => {
    try {
      const offers = db.db.prepare('SELECT * FROM wealth_role_offers ORDER BY id DESC LIMIT 60').all();
      res.json({ settings: wealthRoles.getSettings(), offers });
    } catch (err) {
      console.error('[panel] wealth-roles failed:', err && err.message ? err.message : err);
      res.status(500).json({ error: 'Could not load wealth roles.' });
    }
  });

  admin.post('/wealth-roles', async (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || 'settings');
      let settings = wealthRoles.getSettings();
      if (action === 'settings') {
        settings = wealthRoles.saveSettings({
          enabled: body.enabled !== undefined ? !!body.enabled : undefined,
          windowMs: body.windowMs !== undefined ? Number(body.windowMs) * 60000 : undefined,
          reofferMs: body.reofferMs !== undefined ? Number(body.reofferMs) * 60000 : undefined
        });
      } else if (action === 'tier') {
        settings = wealthRoles.saveSettings({ tiers: [body] });
      } else if (action === 'create_role') {
        const t = settings.tiers.find(x => x.tier === Number(body.tier));
        if (!t) return res.status(404).json({ error: 'Tier not found.' });
        const guild = client.guilds && client.guilds.cache ? client.guilds.cache.values().next().value : null;
        if (!guild || !guild.roles || !guild.roles.create) return res.status(400).json({ error: 'No guild available to create the role.' });
        const existing = t.roleId && roleShop.findRole(client, t.roleId);
        const role = existing || await guild.roles.create({
          name: t.name, color: t.color, reason: `Wealth milestone ${money(t.min)}`
        });
        settings = wealthRoles.saveSettings({ tiers: [{ tier: t.tier, roleId: role.id }] });
      } else if (action === 'sync_now') {
        await wealthRoles.tick(client);
      } else if (action === 'expire_all') {
        const info = db.db.prepare('UPDATE wealth_role_offers SET expires_at = 0 WHERE claimed = 0').run();
        db.logAdmin('panel', 'wealth_offers_expire_all', `expired=${info.changes}`);
      } else {
        return res.status(400).json({ error: 'Unknown wealth-roles action.' });
      }
      const offers = db.db.prepare('SELECT * FROM wealth_role_offers ORDER BY id DESC LIMIT 60').all();
      return res.json({ ok: true, settings, offers });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Wealth role update failed.' });
    }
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
    let result;
    try {
      result = adminOps.applyPlayerAction(userId, action, { ...body, amount: body.amount ?? body.value }, 'panel');
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Action failed.' });
    }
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
