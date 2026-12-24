// One-off / repeatable uploader: ensures every inventory icon exists as a
// custom Discord application emoji and writes assets/cards/emoji-ids.json.
// Run: DISCORD_TOKEN=... node tools/upload-item-emojis.js
// (or run `railway variables --json` and pass CLIENT_ID / token via env).
'use strict';

const fs = require('fs');
const path = require('path');
const { ITEM_EMOJIS, ICONS_DIR, IDS_FILE } = require('../src/item-emojis');

const TOKEN = process.env.DISCORD_TOKEN;
const APP_ID = process.env.CLIENT_ID || process.env.APPLICATION_ID;
const API = 'https://discord.com/api/v10';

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
  if (!APP_ID) throw new Error('CLIENT_ID is required');
  const listed = await api('GET', `/applications/${APP_ID}/emojis`);
  const existing = (listed && listed.items) || [];
  const byName = new Map(existing.map(e => [e.name, e.id]));
  console.log(`application ${APP_ID}: ${existing.length} existing emojis`);

  const out = {};
  const missing = [];
  for (const [key, def] of Object.entries(ITEM_EMOJIS)) {
    if (byName.has(def.name)) { out[key] = byName.get(def.name); continue; }
    missing.push([key, def]);
  }
  console.log(`matched ${Object.keys(out).length} existing, uploading ${missing.length} new`);

  for (const [key, def] of missing) {
    const file = path.join(ICONS_DIR, key + '.png');
    const b64 = fs.readFileSync(file).toString('base64');
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const created = await api('POST', `/applications/${APP_ID}/emojis`, {
          name: def.name,
          image: `data:image/png;base64,${b64}`
        });
        out[key] = created.id;
        console.log(`  + :${def.name}:${created.id}  (${key}.png)`);
        break;
      } catch (err) {
        if (err.status === 429) {
          let wait = 2000;
          try { wait = Math.min(15000, JSON.parse(err.message.split(' -> ')[1].split(' ')[2] || '{}').retry_after * 1000 || 2000); } catch (_) {}
          await new Promise(r => setTimeout(r, wait));
          continue;
        }
        throw err;
      }
    }
    await new Promise(r => setTimeout(r, 350));
  }

  // keep order stable and only our keys
  const ordered = {};
  for (const key of Object.keys(ITEM_EMOJIS)) if (out[key]) ordered[key] = out[key];
  fs.writeFileSync(IDS_FILE, JSON.stringify(ordered, null, 2) + '\n');
  console.log(`saved ${Object.keys(ordered).length}/${Object.keys(ITEM_EMOJIS).length} ids -> ${IDS_FILE}`);
})().catch(err => { console.error('FAILED:', err.message); process.exit(1); });
