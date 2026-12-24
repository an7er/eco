// Hosted card images.
//
// Inventory toggles used to edit the message with a freshly uploaded PNG file,
// which made Discord clients keep old/broken image boxes around. Instead every
// render is stored under a random token and the message embeds
// `<public-url>/cards/<token>.png`. A toggle only swaps the embed image URL, so
// there are no attachments to replace, cache-busting is automatic (new token)
// and the message is edited in place cleanly.
//
// Files live next to the SQLite DB (persistent volume on Railway) so cards in
// older messages survive restarts/deploys until the retention window passes.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const TOKEN_RE = /^[a-f0-9]{24}$/;
const MAX_MEMORY = 80;              // recently served buffers kept in RAM
const MAX_AGE_MS = 14 * 24 * 3600 * 1000;
const PRUNE_EVERY = 100;

function cardsDir() {
  if (process.env.CARD_DIR) return path.resolve(process.env.CARD_DIR);
  const dbFile = path.resolve(process.env.DB_FILE || config.dbFile || './data/economy.db');
  return path.join(path.dirname(dbFile), 'cards');
}

const mem = new Map(); // token -> Buffer (insertion-ordered, oldest first)
let writesSincePrune = 0;

function remember(token, buf) {
  mem.set(token, buf);
  while (mem.size > MAX_MEMORY) mem.delete(mem.keys().next().value);
}

// Publicly reachable base URL for card images. On Railway the service's public
// domain is injected automatically; CARD_PUBLIC_URL overrides it for local dev
// or custom domains. Returns '' when no public URL is known.
function publicBaseUrl() {
  const raw = process.env.CARD_PUBLIC_URL || process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RAILWAY_SERVICE_ECO_URL || '';
  const host = String(raw).trim().replace(/\/+$/, '');
  if (!host) return '';
  return /^https?:\/\//i.test(host) ? host : `https://${host}`;
}

function cardUrl(token) {
  const base = publicBaseUrl();
  return base ? `${base}/cards/${token}.png` : '';
}

function prune() {
  writesSincePrune = 0;
  const dir = cardsDir();
  let names;
  try { names = fs.readdirSync(dir); } catch (_) { return; }
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const name of names) {
    if (!/^[a-f0-9]{24}\.png$/.test(name)) continue;
    const file = path.join(dir, name);
    try {
      if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
    } catch (_) { /* best effort */ }
  }
}

// Store a rendered PNG and return its random token (or null if it could not be
// persisted — callers then fall back to uploading the file as an attachment).
function putCard(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) return null;
  const token = crypto.randomBytes(12).toString('hex');
  const dir = cardsDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, token + '.png'), buf);
  } catch (err) {
    console.error('[cards] could not store card image:', err.message);
    return null;
  }
  remember(token, buf);
  if (++writesSincePrune >= PRUNE_EVERY) {
    try { prune(); } catch (_) { /* best effort */ }
  }
  return token;
}

// Returns the PNG buffer for a token, from RAM or disk, or null if unknown.
function getCard(token) {
  if (!TOKEN_RE.test(String(token || ''))) return null;
  const hit = mem.get(token);
  if (hit) return hit;
  try {
    const buf = fs.readFileSync(path.join(cardsDir(), token + '.png'));
    if (buf.length) { remember(token, buf); return buf; }
  } catch (_) { /* not found */ }
  return null;
}

// Clear stale files shortly after startup (never blocks boot).
function startCardMaintenance() {
  const t = setTimeout(() => { try { prune(); } catch (_) {} }, 30 * 1000);
  if (t.unref) t.unref();
}

module.exports = { putCard, getCard, cardUrl, publicBaseUrl, cardsDir, prune, startCardMaintenance, TOKEN_RE };
