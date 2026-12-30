// Clan crest/logo storage & rendering helpers.
// Owner can upload a PNG (Discord attachment or image URL) or design a preset
// from one of the 24 cropped ring PNGs + initials + accent colour. Everything
// is normalised into assets/clan-logos/<clanId>.png (256x256) for fast banner
// rendering with no extra runtime dependencies.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const { CardCanvas, encodePNG, decodePNG } = require('./profile-card');
const { drawFittedImage } = require('./marriage-card');
const { ringAsset, ringImagePath } = require('./ring-assets');

const LOGO_DIR = path.join(__dirname, '..', 'assets', 'clan-logos');
const LOGO_SIZE = 256;
const MAX_BYTES = 512 * 1024;
const LOGO_CHANGE_COST = 25000;
const imgCache = new Map(); // key -> { mtimeMs, img }

function ensureDir() {
  fs.mkdirSync(LOGO_DIR, { recursive: true });
}
function logoFile(clanId) {
  return path.join(LOGO_DIR, `${Number(clanId)}.png`);
}
function publicLogoUrl(clanId) {
  return `/assets/clan-logos/${Number(clanId)}.png`;
}
function parseLogo(clanOrJson) {
  const raw = typeof clanOrJson === 'string' ? clanOrJson : (clanOrJson && clanOrJson.logo) || '';
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : null;
  } catch (_) { return null; }
}

function saveNormalisedPng(clanId, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8 || buf.length > MAX_BYTES) {
    throw new Error('Logo must be a PNG under 512 KB.');
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) throw new Error('Logo must be a PNG image.');
  const src = decodePNG(buf);
  if (!src) throw new Error('Could not read that PNG (use an 8-bit PNG).');
  const cv = new CardCanvas(LOGO_SIZE, LOGO_SIZE, [10, 9, 16]);
  drawFittedImage(cv, src, 0, 0, LOGO_SIZE, LOGO_SIZE);
  ensureDir();
  fs.writeFileSync(logoFile(clanId), encodePNG(cv));
  imgCache.delete(String(clanId));
  return { kind: 'upload', file: `${Number(clanId)}.png` };
}

async function bufferFromSource(source) {
  const s = String(source || '').trim();
  if (/^data:image\/png;base64,/i.test(s)) {
    return Buffer.from(s.replace(/^data:image\/png;base64,/i, ''), 'base64');
  }
  if (!/^https?:\/\/[^\s]+$/i.test(s)) throw new Error('Provide a PNG attachment or an http(s) PNG URL.');
  const res = await fetch(s, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res || !res.ok) throw new Error('Could not download that image.');
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('Logo must be under 512 KB.');
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

async function setLogoFromImage(clanId, source) {
  const buf = await bufferFromSource(source);
  return saveNormalisedPng(clanId, buf);
}

function setLogoPreset(clanId, p = {}) {
  const tier = String(p.tier || '').trim().toLowerCase();
  const letters = String(p.letters || '').trim().slice(0, 4);
  const color = /^#?([0-9a-f]{6})$/i.exec(String(p.color || '#e8bf6a').trim());
  if (tier && !ringAsset(tier)) throw new Error('Unknown ring design for preset.');
  if (!tier && !letters) throw new Error('Pick a ring design or enter 1–4 letters.');
  clearLogoFile(clanId);
  return {
    kind: 'preset',
    tier: tier || '',
    letters: letters.toUpperCase(),
    color: color ? '#' + color[1].toLowerCase() : '#e8bf6a'
  };
}

function clearLogoFile(clanId) {
  try { fs.unlinkSync(logoFile(clanId)); } catch (_) { /* ignore */ }
  imgCache.delete(String(clanId));
}

function clearLogo(clanId) {
  clearLogoFile(clanId);
  db.db.prepare('UPDATE clans SET logo = ? WHERE id = ?').run('', clanId);
}

// Returns a decoded 256x256 RGBA image for upload logos (cached on file mtime).
function loadUploadImage(clanId) {
  const file = logoFile(clanId);
  try {
    if (!fs.existsSync(file)) return null;
    const st = fs.statSync(file);
    const key = String(clanId);
    const hit = imgCache.get(key);
    if (hit && hit.mtimeMs === st.mtimeMs) return hit.img;
    const img = decodePNG(fs.readFileSync(file));
    imgCache.set(key, { mtimeMs: st.mtimeMs, img });
    return img;
  } catch (_) { return null; }
}

function describeLogo(logo) {
  if (!logo) return 'Level ring (default)';
  if (logo.kind === 'upload') return 'Custom uploaded PNG';
  if (logo.kind === 'preset') {
    const ring = logo.tier && ringAsset(logo.tier);
    return `Preset: ${ring ? ring.name : 'no ring'}${logo.letters ? ` + [${logo.letters}]` : ''} (${logo.color})`;
  }
  return 'Custom logo';
}

module.exports = {
  LOGO_DIR, LOGO_SIZE, MAX_BYTES, LOGO_CHANGE_COST,
  logoFile, publicLogoUrl, parseLogo, setLogoFromImage,
  setLogoPreset, clearLogo, clearLogoFile, loadUploadImage, describeLogo,
  ringImagePath
};
