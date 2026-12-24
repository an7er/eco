// Regression tests for the image card renderer (src/card-render.js).
// Run: node tools/test-card-render.js
'use strict';

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const cards = require('../src/card-render');
const { decodePNG } = require('../src/profile-card');
const gear = require('../src/gear');

let pass = 0;
function ok(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n       ' + (e && e.message)); process.exitCode = 1; }
}

const NOW = new Date(2026, 11, 24, 20, 30).getTime();
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const baseInv = (materials = {}, extra = {}) => ({
  materials: {
    stone: 0, dirt: 0, sand: 0, gravel: 0, coal: 0, copper: 0, iron: 0, silver: 0, gold: 0, diamond: 0, netherite: 0, special: 0,
    fish: 0, salmon: 0, tuna: 0, pufferfish: 0, rarefish: 0, shark: 0, goldenfish: 0, ...materials
  },
  axes: [], rods: [], books: [], items: [], ...extra
});

const axeDiamond = { id: 'd1', kind: 'axe', tier: 'diamond', rented: false, durability: 140, maxDurability: 140, power: 0, enchants: {} };
const axeNetherite = { id: 'n1', kind: 'axe', tier: 'netherite', rented: false, durability: 128, maxDurability: 380, power: 2, enchants: { luck: 16, power: 16, critical: 16 } };
const rodIron = { id: 'r1', kind: 'rod', tier: 'iron', durability: 79, maxDurability: 80, power: 0, enchants: {} };

const fullUser = {
  id: 'u1', cash: 500000, bank: 1000000,
  insuranceUntil: NOW + 47 * 60000,
  cooldowns: { bankProtectUntil: NOW + 2 * 86400000 },
  inventory: baseInv({ stone: 9, copper: 12, silver: 3, diamond: 4, netherite: 6, special: 1, fish: 5, goldenfish: 2 }, {
    axes: [axeDiamond, axeNetherite], rods: [rodIron],
    books: [
      { id: 'b1', kind: 'book', type: 'luck', level: 2 },
      { id: 'b2', kind: 'book', type: 'power', level: 4 },
      { id: 'b3', kind: 'book', type: 'critical', level: 5 }
    ],
    items: ['lootbox', 'key']
  }),
  gear: { axe: 'd1', rod: 'r1' },
  business: { name: 'Business: Lemon Stand', baseRate: 1650, rate: 1650, level: 1, basePrice: 50000, invested: 50000, last: NOW, rateV: 2 },
  pet: { name: 'Pet: Wolf', baseRate: 450, rate: 450, level: 1, basePrice: 35000, invested: 35000, last: NOW, rateV: 2 },
  house: { name: 'House: Cottage', baseRate: 1200, rate: 1200, level: 1, basePrice: 80000, invested: 80000, last: NOW, rateV: 2 },
  farm: { name: 'Farm: Orchard', baseRate: 3500, rate: 4900, level: 2, basePrice: 400000, invested: 640000, last: NOW, rateV: 2 },
  properties: [
    { name: 'Property: Studio Apartment', baseRate: 650, rate: 1170, level: 3, basePrice: 200000, invested: 560000, last: NOW, rateV: 2 },
    { name: 'Property: Corner Cafe', baseRate: 2000, rate: 2800, level: 2, basePrice: 500000, invested: 800000, last: NOW, rateV: 2 }
  ]
};

console.log('card renderer');

ok('exports renderInventoryCard / renderPropertiesCard / renderCardsSideBySide', () => {
  assert.strictEqual(typeof cards.renderInventoryCard, 'function');
  assert.strictEqual(typeof cards.renderPropertiesCard, 'function');
  assert.strictEqual(typeof cards.renderCardsSideBySide, 'function');
});

ok('all 70 icon PNGs are installed and decode (49 sheet + 4 farm + 2 headers + 15 materials)', () => {
  const files = fs.readdirSync(cards.ICONS_DIR).filter(f => f.endsWith('.png'));
  assert.strictEqual(files.length, 70, 'expected 70 icons, got ' + files.length);
  const needed = ['stone', 'dirt', 'sand', 'gravel', 'coal', 'iron', 'gold', 'special', 'fish', 'salmon', 'tuna', 'pufferfish', 'rarefish', 'shark', 'goldenfish',
    'copper', 'silver', 'diamond', 'netherite', 'axe-copper', 'axe-iron', 'axe-gold', 'axe-diamond', 'axe-netherite',
    'rod-wood', 'rod-iron', 'rod-diamond', 'rod-netherite', 'book-luck', 'book-durability', 'book-power', 'book-critical',
    'lootbox', 'key', 'insurance', 'bailcard', 'bankprotection',
    'biz-lemon', 'biz-coffee', 'biz-diner', 'biz-restaurant', 'biz-hotel', 'biz-megamall',
    'pet-wolf', 'pet-cat', 'pet-fox', 'pet-turtle', 'pet-hawk', 'pet-dragon', 'pet-phoenix', 'pet-griffin',
    'house-cottage', 'house-townhouse', 'house-villa', 'house-mansion', 'house-estate',
    'prop-studio', 'prop-cornercafe', 'prop-artisanbakery', 'prop-warehouse', 'prop-grandhotel', 'prop-shoppingmall', 'prop-luxuryvilla', 'prop-privateisland',
    'farm-farmplot', 'farm-hydroponic', 'farm-orchard', 'farm-ranch', 'ui-inventory', 'ui-properties'];
  for (const n of needed) assert.ok(files.includes(n + '.png'), 'missing icon ' + n);
  for (const f of files) {
    const img = decodePNG(fs.readFileSync(path.join(cards.ICONS_DIR, f)));
    assert.ok(img && img.width === 128 && img.height === 128, f + ' did not decode to 128x128');
  }
});

ok('inventory model reads live values', () => {
  const m = cards.buildInventoryModel(fullUser, NOW);
  assert.strictEqual(m.materials.length, 19, 'all 19 bot materials must be listed');
  assert.deepStrictEqual(m.materials.slice(0, 4).map(x => x.key), ['stone', 'dirt', 'sand', 'gravel']);
  assert.deepStrictEqual(m.materials.slice(12).map(x => x.key), ['fish', 'salmon', 'tuna', 'pufferfish', 'rarefish', 'shark', 'goldenfish']);
  const byKeyMat = Object.fromEntries(m.materials.map(x => [x.key, x]));
  assert.strictEqual(byKeyMat.copper.count, 12);
  assert.strictEqual(byKeyMat.goldenfish.count, 2);
  assert.strictEqual(byKeyMat.gold.count, 0);
  assert.strictEqual(byKeyMat.special.name, 'Special Ore');
  assert.strictEqual(byKeyMat.rarefish.name, 'Rare Fish');
  assert.strictEqual(byKeyMat.goldenfish.name, 'Golden Fish');
  assert.strictEqual(m.axes[0].title, '[0] Diamond Axe +0');
  assert.strictEqual(m.axes[1].title, '[1] Netherite Axe +2');
  assert.strictEqual(m.axes[1].sub, '128/380');
  assert.deepStrictEqual(m.axes[1].pills, ['Luck 16', 'Power 16 (80% ×2 Double Haul)', 'Critical 16']);
  assert.strictEqual(m.rods[0].title, '[0] Iron Rod +0');
  assert.strictEqual(m.rods[0].sub, '79/80');
  assert.deepStrictEqual(m.books.map(b => `[${b.index}] ${b.type} +${b.level}`), ['[0] luck +2', '[1] power +4', '[2] critical +5']);
  assert.strictEqual(m.perks.length, 5);
  const byKey = Object.fromEntries(m.perks.map(p => [p.key, p]));
  assert.strictEqual(byKey.lootbox.count, 1);
  assert.strictEqual(byKey.key.count, 1);
  assert.strictEqual(byKey.insurance.active, true);
  assert.strictEqual(byKey.bankprotect.active, true);
  assert.strictEqual(m.equipped.axe.icon, 'axe-diamond');
  assert.strictEqual(m.equipped.rod.short, 'Iron Rod +0');
});

ok('rented axe shows uses left, not a broken bar', () => {
  const rental = { id: 'x', kind: 'axe', tier: 'iron', rented: true, uses: 9, durability: 9, maxDurability: 40, power: 0, enchants: {} };
  const u = { inventory: baseInv({}, { axes: [rental] }), gear: { axe: 'x' } };
  const m = cards.buildInventoryModel(u, NOW);
  assert.strictEqual(m.axes[0].title, '[0] Iron Axe (Rent)');
  assert.strictEqual(m.axes[0].sub, '9 mines left');
});

ok('power Double Haul % matches gear.powerDoubleChance at every level', () => {
  for (let lv = 1; lv <= 20; lv++) {
    const item = { enchants: { power: lv } };
    const u = { inventory: baseInv({}, { axes: [{ ...axeDiamond, enchants: { power: lv } }] }) };
    const pill = cards.buildInventoryModel(u, NOW).axes[0].pills[0] || '';
    assert.ok(pill.includes(`(${gear.powerDoubleChance(item)}% ×2 Double Haul)`), `level ${lv}: ${pill}`);
  }
});

ok('properties model reads live values and strips shop prefixes', () => {
  const m = cards.buildPropertiesModel(fullUser);
  assert.deepStrictEqual(m.groups.business.map(e => [e.name, e.rate, e.icon]), [['Lemon Stand', 1650, 'biz-lemon']]);
  assert.deepStrictEqual(m.groups.pet.map(e => [e.name, e.icon]), [['Wolf', 'pet-wolf']]);
  assert.deepStrictEqual(m.groups.house.map(e => [e.name, e.icon]), [['Cottage', 'house-cottage']]);
  assert.deepStrictEqual(m.groups.farm.map(e => [e.name, e.rate, e.level, e.icon]), [['Orchard', 4900, 2, 'farm-orchard']]);
  assert.deepStrictEqual(m.groups.property.map(e => [e.name, e.level, e.icon]), [['Studio Apartment', 3, 'prop-studio'], ['Corner Cafe', 2, 'prop-cornercafe']]);
  assert.strictEqual(m.hourly, 1650 + 450 + 1200 + 4900 + 1170 + 2800);
});

ok('every farm name maps to its hand-drawn icon', () => {
  for (const [raw, name, icon] of [
    ['Farm: Farm Plot', 'Farm Plot', 'farm-farmplot'],
    ['Farm: Hydroponic', 'Hydroponic Garden', 'farm-hydroponic'],
    ['Farm: Orchard', 'Orchard', 'farm-orchard'],
    ['Farm: Ranch', 'Ranch', 'farm-ranch']
  ]) {
    const m = cards.buildPropertiesModel({ farm: { name: raw, baseRate: 100, rate: 100, level: 1 } });
    assert.strictEqual(m.groups.farm[0].name, name);
    assert.strictEqual(m.groups.farm[0].icon, icon);
  }
});

ok('renders valid PNGs for a full account', () => {
  for (const [label, fn, width] of [['inventory', cards.renderInventoryCard, 736], ['properties', cards.renderPropertiesCard, 964]]) {
    const buf = fn(fullUser, { now: NOW });
    assert.ok(Buffer.isBuffer(buf) && buf.length > 20000, label + ' too small');
    assert.ok(buf.subarray(0, 8).equals(PNG_SIG), label + ' bad PNG signature');
    const img = decodePNG(buf);
    assert.strictEqual(img.width, width, label + ' width');
    // Inventory is authored near Discord's ~550px chat preview width so the
    // text stays readable without opening the image.
    if (label === 'inventory') assert.ok(img.width >= 700 && img.width <= 800, 'inventory card stays in the readable 700-800px range');
    assert.ok(img.height > 500 && img.height < 2400, label + ' height ' + img.height);
  }
});

ok('renders side-by-side PNG wider than one card', () => {
  const buf = cards.renderCardsSideBySide(fullUser, { now: NOW });
  assert.ok(buf.subarray(0, 8).equals(PNG_SIG));
  const img = decodePNG(buf);
  assert.strictEqual(img.width, 736 + 964);
  assert.ok(img.height > 500);
});

ok('materials hide x0 by default and Show All brings them back', () => {
  const u = { inventory: baseInv({ stone: 4, copper: 2, goldenfish: 1 }, { axes: [axeDiamond] }), gear: { axe: 'd1' } };
  const hidden = decodePNG(cards.renderInventoryCard(u, { now: NOW }));
  const shown = decodePNG(cards.renderInventoryCard(u, { now: NOW, showAll: true }));
  assert.ok(shown.height > hidden.height, `showAll should add empty rows (${shown.height} vs ${hidden.height})`);
  assert.strictEqual(shown.width, 736);
  const none = decodePNG(cards.renderInventoryCard({ inventory: baseInv() }, { now: NOW }));
  assert.ok(none.height < hidden.height, 'zero-material inventory should be short');
});

ok('dropdown metadata: only owned materials, with rarity + live sell price', () => {
  const owned = cards.ownedMaterials(fullUser);
  assert.deepStrictEqual(owned.map(x => x.key), ['stone', 'copper', 'silver', 'diamond', 'netherite', 'special', 'fish', 'goldenfish']);
  assert.strictEqual(owned.every(x => x.count > 0 && x.price > 0 && x.rarity && x.emoji), true);
  assert.strictEqual(cards.materialInfo('netherite').rarity, 'Legendary');
  assert.strictEqual(cards.materialInfo('diamond').rarity, 'Epic');
  assert.strictEqual(cards.materialInfo('gold').rarity, 'Rare');
  assert.strictEqual(cards.materialInfo('stone').rarity, 'Common');
  assert.strictEqual(cards.materialInfo('stone').name, 'Stone');
  assert.strictEqual(cards.materialInfo('special').name, 'Special Ore');
  assert.strictEqual(cards.materialInfo('does-not-exist'), null);
});

ok('empty / partial accounts render without throwing and grow with content', () => {
  for (const u of [null, undefined, {}, { inventory: null }, { inventory: {}, properties: null }]) {
    const a = cards.renderInventoryCard(u, { now: NOW });
    const b = cards.renderPropertiesCard(u, { now: NOW });
    assert.ok(a.subarray(0, 8).equals(PNG_SIG) && b.subarray(0, 8).equals(PNG_SIG));
  }
  const emptyH = decodePNG(cards.renderInventoryCard({}, { now: NOW })).height;
  const fullH = decodePNG(cards.renderInventoryCard(fullUser, { now: NOW })).height;
  assert.ok(fullH > emptyH, 'inventory card should grow with owned gear/books');
  const emptyP = decodePNG(cards.renderPropertiesCard({}, { now: NOW })).height;
  const fullP = decodePNG(cards.renderPropertiesCard(fullUser, { now: NOW })).height;
  assert.ok(fullP > emptyP, 'properties card should grow with owned assets');
});

ok('large inventories are capped and render in bounded time', () => {
  const many = [];
  for (let i = 0; i < 40; i++) many.push({ id: 'a' + i, kind: 'axe', tier: 'gold', durability: 40, maxDurability: 40, power: 3, enchants: { luck: 2, power: 4, critical: 1 } });
  const books = [];
  for (let i = 0; i < 90; i++) books.push({ id: 'b' + i, kind: 'book', type: 'power', level: 5 });
  const u = { inventory: baseInv({ diamond: 999, copper: 5 }, { axes: many, books }), gear: {} };
  const t = Date.now();
  const img = decodePNG(cards.renderInventoryCard(u, { now: NOW }));
  const ms = Date.now() - t;
  assert.ok(img.height < 5200, 'height bounded: ' + img.height);
  assert.ok(ms < 5000, 'render took ' + ms + 'ms');
});

console.log(`\n${pass} checks passed${process.exitCode ? ' (with failures)' : ''}`);
