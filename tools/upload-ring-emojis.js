// Uploads the 24 cropped ring PNGs from assets/rings/ as custom Discord
// application emojis and writes their real IDs into src/ring-assets.js.
//
// Run: DISCORD_TOKEN=... node tools/upload-ring-emojis.js
// Requires the bot token only (no guild Manage Emojis permission needed).
'use strict';

const fs = require('fs');
const path = require('path');
const { RING_DEFS } = require('../src/ring-assets');

const TOKEN = process.env.DISCORD_TOKEN;
const API = 'https://discord.com/api/v10';
const ASSETS_DIR = path.join(__dirname, '..', 'assets', 'rings');
const RING_ASSETS_FILE = path.join(__dirname, '..', 'src', 'ring-assets.js');

async function api(method, route, body) {
  const res = await fetch(API + route, {
    method,
    headers: { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { /* keep text */ }
  if (!res.ok) {
    const err = new Error(`${method} ${route} -> ${res.status} ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

(async () => {
  if (!TOKEN) throw new Error('DISCORD_TOKEN is required');
  const app = await api('GET', '/oauth2/applications/@me');
  const appId = app && app.id;
  if (!appId) throw new Error('Could not resolve application ID');
  const listed = await api('GET', `/applications/${appId}/emojis`);
  const byName = new Map(((listed && listed.items) || []).map(e => [e.name, e]));
  console.log(`application ${appId}: ${byName.size} existing emojis`);

  const realIds = new Map();
  for (const def of RING_DEFS) {
    const name = path.basename(def.file, '.png');
    const existing = byName.get(name);
    if (existing) {
      realIds.set(name, existing.id);
      console.log(`  = :${name}:${existing.id}  (already uploaded)`);
      continue;
    }
    const file = path.join(ASSETS_DIR, name + '.png');
    if (!fs.existsSync(file)) throw new Error(`Missing cropped ring PNG: ${file}`);
    const b64 = fs.readFileSync(file).toString('base64');
    let created = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        created = await api('POST', `/applications/${appId}/emojis`, {
          name,
          image: `data:image/png;base64,${b64}`
        });
        break;
      } catch (err) {
        if (err.status === 429) {
          const m = /"retry_after":\s*([\d.]+)/.exec(err.message);
          const wait = Math.min(15000, Math.max(1000, Number(m ? m[1] : 2) * 1000));
          await new Promise(r => setTimeout(r, wait));
          continue;
        }
        throw err;
      }
    }
    if (!created || !created.id) throw new Error(`Failed to upload :${name}:`);
    realIds.set(name, created.id);
    console.log(`  + :${name}:${created.id}  (${name}.png)`);
    await new Promise(r => setTimeout(r, 300));
  }

  // Patch the EMOJI_ID_HERE placeholders in src/ring-assets.js with real IDs.
  let src = fs.readFileSync(RING_ASSETS_FILE, 'utf8');
  for (const def of RING_DEFS) {
    const name = path.basename(def.file, '.png');
    const placeholder = `<:${name}:EMOJI_ID_HERE>`;
    const real = `<:${name}:${realIds.get(name)}>`;
    src = src.split(placeholder).join(real);
  }
  fs.writeFileSync(RING_ASSETS_FILE, src);
  console.log(`patched ${realIds.size} ring emoji IDs into ${RING_ASSETS_FILE}`);
})().catch(err => { console.error('FAILED:', err.message); process.exit(1); });
