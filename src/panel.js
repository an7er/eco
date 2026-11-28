const express = require('express');
const path = require('path');
const { EmbedBuilder } = require('discord.js');
const config = require('./config');

function requireAuth(req, res, next) {
  if (!config.panelPassword) return res.status(500).json({ error: 'PANEL_PASSWORD is not set' });
  if (req.get('x-panel-password') !== config.panelPassword) {
    return res.status(401).json({ error: 'Wrong password' });
  }
  next();
}

function startPanel(client) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/channels', requireAuth, (req, res) => {
    const out = [];
    for (const guild of client.guilds.cache.values()) {
      for (const ch of guild.channels.cache.values()) {
        if (ch.type !== 0) continue;
        const me = guild.members.me || (client.user && guild.members.cache.get(client.user.id));
        if (me && typeof ch.permissionsFor === 'function' && !ch.permissionsFor(me).has('SendMessages')) continue;
        out.push({ id: ch.id, name: ch.name, guild: guild.name });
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
    let users = [];
    try {
      const guild = await client.guilds.fetch(ch.guild.id);
      const members = await guild.members.fetch({ limit: 1000 }).catch(() => null);
      if (members) {
        users = [...members.values()].map(m => ({
          id: m.id, name: m.user.username, display: m.displayName || m.nickname || m.user.username
        }));
      }
    } catch (_) { /* fall back to recent authors */ }
    if (!users.length) {
      const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
      if (msgs) {
        const map = new Map();
        for (const m of msgs.values()) map.set(m.author.id, { id: m.author.id, name: m.author.username, display: m.author.username });
        users = [...map.values()];
      }
    }
    res.json(users.slice(0, 500));
  });

  app.post('/api/send', requireAuth, async (req, res) => {
    const { channelId, content, gifUrl } = req.body || {};
    if (!channelId || (!content && !gifUrl)) return res.status(400).json({ error: 'Missing channel or message' });
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (!ch || typeof ch.send !== 'function') return res.status(400).json({ error: 'Bad channel' });
    const embeds = gifUrl ? [new EmbedBuilder().setImage(gifUrl).setColor(0x5865f2)] : [];
    const sent = await ch.send({
      content: (content || '').slice(0, 2000) || null,
      embeds,
      allowedMentions: { parse: ['users', 'roles', 'everyone'] }
    }).catch(() => null);
    if (!sent) return res.status(500).json({ error: 'Send failed' });
    res.json({ ok: true, id: sent.id });
  });

  const port = process.env.PORT || 3000;
  const server = app.listen(port, () => console.log(`[panel] chat control open on port ${port}`));
  return server;
}

module.exports = { startPanel };
