const config = require('./config');
const db = require('./db');
const eco = require('./economy');
const { randInt, pick, baseEmbed, money } = require('./utils');

// Replace this with any pirate GIF/image URL you like.
const PIRATE_GIF = 'https://i.pinimg.com/originals/88/1a/98/881a988f92d5a2d602e881f8d4f699f7.gif';

// Random countries for the flag event. Players type .<country name> in English or Arabic (or .flag <name>).
const COUNTRIES = [
  { code: 'us', flag: '🇺🇸', names: ['united states', 'united state', 'united states of america', 'usa', 'us', 'america', 'أمريكا', 'امريكا', 'الولايات المتحدة', 'الولايات المتحده'] },
  { code: 'gb', flag: '🇬🇧', names: ['united kingdom', 'uk', 'britain', 'england', 'بريطانيا', 'المملكة المتحدة', 'انجلترا', 'إنجلترا'] },
  { code: 'fr', flag: '🇫🇷', names: ['france', 'فرنسا'] },
  { code: 'de', flag: '🇩🇪', names: ['germany', 'ألمانيا', 'المانيا'] },
  { code: 'it', flag: '🇮🇹', names: ['italy', 'إيطاليا', 'ايطاليا'] },
  { code: 'es', flag: '🇪🇸', names: ['spain', 'إسبانيا', 'اسبانيا'] },
  { code: 'jp', flag: '🇯🇵', names: ['japan', 'اليابان'] },
  { code: 'kr', flag: '🇰🇷', names: ['south korea', 'korea', 'كوريا الجنوبية', 'كوريا'] },
  { code: 'cn', flag: '🇨🇳', names: ['china', 'الصين'] },
  { code: 'in', flag: '🇮🇳', names: ['india', 'الهند'] },
  { code: 'br', flag: '🇧🇷', names: ['brazil', 'البرازيل'] },
  { code: 'ca', flag: '🇨🇦', names: ['canada', 'كندا'] },
  { code: 'au', flag: '🇦🇺', names: ['australia', 'أستراليا', 'استراليا'] },
  { code: 'mx', flag: '🇲🇽', names: ['mexico', 'المكسيك'] },
  { code: 'ru', flag: '🇷🇺', names: ['russia', 'روسيا'] },
  { code: 'za', flag: '🇿🇦', names: ['south africa', 'جنوب أفريقيا', 'جنوب افريقيا'] },
  { code: 'se', flag: '🇸🇪', names: ['sweden', 'السويد'] },
  { code: 'th', flag: '🇹🇭', names: ['thailand', 'تايلاند'] },
  { code: 'tr', flag: '🇹🇷', names: ['turkey', 'تركيا'] },
  { code: 'ng', flag: '🇳🇬', names: ['nigeria', 'نيجيريا'] },
  { code: 'nl', flag: '🇳🇱', names: ['netherlands', 'holland', 'هولندا'] },
  { code: 'be', flag: '🇧🇪', names: ['belgium', 'بلجيكا'] },
  { code: 'ch', flag: '🇨🇭', names: ['switzerland', 'سويسرا'] },
  { code: 'at', flag: '🇦🇹', names: ['austria', 'النمسا'] },
  { code: 'pt', flag: '🇵🇹', names: ['portugal', 'البرتغال'] },
  { code: 'gr', flag: '🇬🇷', names: ['greece', 'اليونان'] },
  { code: 'pl', flag: '🇵🇱', names: ['poland', 'بولندا'] },
  { code: 'no', flag: '🇳🇴', names: ['norway', 'النرويج'] },
  { code: 'dk', flag: '🇩🇰', names: ['denmark', 'الدنمارك'] },
  { code: 'fi', flag: '🇫🇮', names: ['finland', 'فنلندا'] },
  { code: 'ie', flag: '🇮🇪', names: ['ireland', 'أيرلندا', 'ايرلندا'] },
  { code: 'nz', flag: '🇳🇿', names: ['new zealand', 'نيوزيلندا'] },
  { code: 'sg', flag: '🇸🇬', names: ['singapore', 'سنغافورة'] },
  { code: 'my', flag: '🇲🇾', names: ['malaysia', 'ماليزيا'] },
  { code: 'id', flag: '🇮🇩', names: ['indonesia', 'إندونيسيا', 'اندونيسيا'] },
  { code: 'ph', flag: '🇵🇭', names: ['philippines', 'الفلبين'] },
  { code: 'vn', flag: '🇻🇳', names: ['vietnam', 'فيتنام'] },
  { code: 'pk', flag: '🇵🇰', names: ['pakistan', 'باكستان'] },
  { code: 'eg', flag: '🇪🇬', names: ['egypt', 'مصر'] },
  { code: 'ma', flag: '🇲🇦', names: ['morocco', 'المغرب'] },
  { code: 'dz', flag: '🇩🇿', names: ['algeria', 'الجزائر'] },
  { code: 'tn', flag: '🇹🇳', names: ['tunisia', 'تونس'] },
  { code: 'sa', flag: '🇸🇦', names: ['saudi arabia', 'saudi', 'السعودية'] },
  { code: 'ae', flag: '🇦🇪', names: ['united arab emirates', 'uae', 'الإمارات', 'الامارات'] },
  { code: 'iq', flag: '🇮🇶', names: ['iraq', 'العراق'] },
  { code: 'jo', flag: '🇯🇴', names: ['jordan', 'الأردن'] },
  { code: 'lb', flag: '🇱🇧', names: ['lebanon', 'لبنان'] },
  { code: 'sy', flag: '🇸🇾', names: ['syria', 'سوريا'] },
  { code: 'ir', flag: '🇮🇷', names: ['iran', 'إيران', 'ايران'] },
  { code: 'ke', flag: '🇰🇪', names: ['kenya', 'كينيا'] },
  { code: 'gh', flag: '🇬🇭', names: ['ghana', 'غانا'] },
  { code: 'ar', flag: '🇦🇷', names: ['argentina', 'الأرجنتين'] },
  { code: 'cl', flag: '🇨🇱', names: ['chile', 'تشيلي'] },
  { code: 'co', flag: '🇨🇴', names: ['colombia', 'كولومبيا'] },
  { code: 'ua', flag: '🇺🇦', names: ['ukraine', 'أوكرانيا'] }
];

// Meme / nickname aliases per country code. All lowercase; typed claims are lowercased too.
const ALIASES = {
  us: ['trump', 'crips', 'blood', 'cap', 'stars and stripes', 'yankee'],
  gb: ['tea', 'queen', 'king', 'london', 'fish and chips', 'bad uk'],
  fr: ['baguette', 'croissant', 'paris', 'wine', 'napoleon'],
  de: ['beer', 'sausage', 'bratwurst', 'oktoberfest'],
  it: ['pizza', 'pasta', 'rome', 'mamma mia', 'mozzarella'],
  es: ['paella', 'flamenco', 'barcelona', 'jamon'],
  jp: ['sushi', 'anime', 'ramen', 'ninja', 'samurai'],
  kr: ['kpop', 'bts', 'kimchi', 'samsung'],
  cn: ['panda', 'dragon', 'great wall', 'made in china'],
  in: ['curry', 'bollywood', 'samosa', 'spicy'],
  br: ['football', 'soccer', 'carnival', 'neymar', 'samba'],
  ca: ['maple', 'hockey', 'poutine', 'bear'],
  au: ['kangaroo', 'boomerang', 'barbie', 'surf'],
  mx: ['tacos', 'guacamole', 'sombrero', 'tequila'],
  ru: ['vodka', 'putin', 'balalaika', 'communist'],
  za: ['safari', 'lion', 'mandela'],
  se: ['vikings', 'meatballs', 'ikea'],
  th: ['pad thai', 'muay thai', 'elephant', 'som tam'],
  tr: ['shawarma', 'tea', 'mbc4', 'kebab', 'baklava', 'istanbul', 'çay'],
  ng: ['jollof', 'suya', 'afrobeat'],
  nl: ['tulips', 'cheese', 'clogs'],
  be: ['chocolate', 'waffles', 'fries'],
  ch: ['watch', 'banks', 'ski', 'chocolate'],
  at: ['mozart', 'schnitzel', 'alps'],
  pt: ['porto', 'sardines', 'fado', 'cristiano'],
  gr: ['olympics', 'feta', 'zeus', 'moussaka'],
  pl: ['pierogi', 'chopin', 'hussar'],
  no: ['fjord', 'salmon', 'viking'],
  dk: ['lego', 'pastry', 'danish'],
  fi: ['sauna', 'santa', 'nokia', 'reindeer'],
  ie: ['guinness', 'clover', 'shamrock', 'potato'],
  nz: ['kiwi', 'hobbit', 'sheep', 'frodo'],
  sg: ['merlion', 'laksa', 'orchid'],
  my: ['satay', 'petronas', 'nasi lemak'],
  id: ['bali', 'komodo', 'nasi goreng'],
  ph: ['adobo', 'jeepney', 'mango'],
  vn: ['pho', 'banh mi', 'motorbike'],
  pk: ['cricket', 'biryani', 'lahore'],
  eg: ['pyramid', 'pharaoh', 'sphinx'],
  ma: ['tajine', 'casablanca', 'mint tea'],
  dz: ['couscous', 'desert', 'algiers'],
  tn: ['harissa', 'tunis', 'couscous'],
  sa: ['camels', 'riyadh', 'hajj', 'oil', 'mecca', 'medina', 'kabsa', 'dates', 'souq', 'mbs', 'vision 2030', 'kahwa', 'desert'],
  ae: ['dubai', 'burj khalifa', 'sheikh'],
  iq: ['baghdad', 'dates', 'sand'],
  jo: ['petra', 'aqaba', 'desert'],
  lb: ['cedar', 'hummus', 'beirut'],
  sy: ['damascus', 'falafel', 'olive'],
  ir: ['persia', 'kebab', 'tehran', 'farsi'],
  ke: ['nairobi', 'maasai', 'safari'],
  gh: ['cocoa', 'accra', 'jollof'],
  ar: ['messi', 'tango', 'asado', 'gaucho', 'dulce de leche', 'empanadas', 'malbec', 'buenos aires', 'albiceleste', 'fútbol', 'futbol'],
  cl: ['santiago', 'andes', 'empanada'],
  co: ['coffee', 'salsa', 'medellin'],
  ua: ['sunflower', 'kyiv', 'borscht']
};

const flagImage = c => `https://flagcdn.com/w320/${c.code}.png`;

function pirateCode() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const chars = [
    pick(upper.split('')), pick(lower.split('')), pick(digits.split('')),
    pick((upper + lower + digits).split(''))
  ];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

let client = null;
let activeDrop = null;
let nextTimer = null;
let expireTimer = null;
let nextType = 'pirate';
let notifier = null;

function setNotifier(fn) { notifier = fn; }

function resetAllStreaks() {
  for (const id of db.allUsers()) {
    const u = eco.get(id);
    const s = u.stats;
    if (s.streak || s.streakTotal || s.flagStreak || s.flagStreakTotal || s.boxStreak || s.boxStreakTotal) {
      s.streak = 0; s.streakTotal = 0;
      s.flagStreak = 0; s.flagStreakTotal = 0;
      s.boxStreak = 0; s.boxStreakTotal = 0;
      eco.save(u);
    }
  }
}

function scheduleNext() {
  if (nextTimer) clearTimeout(nextTimer);
  const delay = randInt(config.dropMinDelay, config.dropMaxDelay);
  console.log(`[drops] Next drop in ${Math.round(delay / 1000)}s`);
  nextTimer = setTimeout(triggerDrop, delay);
}

async function triggerDrop() {
  if (activeDrop) return scheduleNext();
  const channel = await client.channels.fetch(config.generalChannelId).catch(e => {
    console.error('[drops] Cannot fetch channel. Check GENERAL_CHANNEL_ID:', config.generalChannelId, '-', e.message);
    return null;
  });
  if (!channel || !channel.isTextBased()) {
    console.error('[drops] Channel not found or not a text channel:', config.generalChannelId);
    return scheduleNext();
  }

  const type = nextType;
  nextType = type === 'pirate' ? 'flag' : 'pirate';

  const amount = type === 'pirate'
    ? randInt(config.pirateMin, config.pirateMax)
    : randInt(config.flagMin, config.flagMax);

  let code = null;
  let country = null;
  let image;
  let title;
  let description;

  if (type === 'pirate') {
    code = pirateCode();
    image = PIRATE_GIF;
    title = '🏴‍☠️ PIRATE BOX DROP!';
    description =
      `A pirate box appeared!\n**Prize inside:** ???\n\n` +
      `**Code:** \`${code}\`\n**First to claim!**\n\n` +
      `⏱️ You have **${config.dropClaimMs / 1000} seconds**.`;
  } else {
    country = pick(COUNTRIES);
    image = flagImage(country);
    title = '🚩 FLAG DROP!';
    description =
      `${country.flag} A flag appeared!\n**Prize inside:** ???\n\n` +
      `First to type \`.<country name>\` wins the money!\n\n` +
      `⏱️ You have **${config.dropClaimMs / 1000} seconds**.`;
  }

  const embed = baseEmbed(title, description, 0xf0b232).setThumbnail(image);

  const msg = await channel.send({ embeds: [embed] }).catch(e => {
    console.error('[drops] Failed to send drop:', e.message);
    return null;
  });
  if (!msg) return scheduleNext();
  console.log(`[drops] Sent ${type} drop in ${channel.name}`);
  if (notifier) await notifier(embed, type, channel.name).catch(e =>
    console.error('[drops] Notification failed:', e.message));

  activeDrop = {
    type, code, country, amount, channelId: channel.id,
    messageId: msg.id, claimed: false, expiresAt: Date.now() + config.dropClaimMs
  };

  expireTimer = setTimeout(() => expireDrop(msg), config.dropClaimMs);
}

async function expireDrop(msg) {
  if (!activeDrop || activeDrop.claimed) return;
  activeDrop.claimed = true;
  resetAllStreaks();
  console.log(`[drops] ${activeDrop.type} drop expired unclaimed — deleting message`);
  await msg.delete().catch(e => console.error('[drops] Failed to delete expired drop:', e.message));
  activeDrop = null;
  scheduleNext();
}

async function handleMessage(message) {
  if (!activeDrop || activeDrop.claimed) return false;
  if (message.author.bot) return false;
  if (message.channel.id !== activeDrop.channelId) return false;

  const typed = message.content.trim().toLowerCase();

  if (activeDrop.type === 'flag') {
    // Claim with .<country name> or .flag <country name>.
    const flagPrefix = config.prefix + 'flag ';
    let name;
    if (typed.startsWith(flagPrefix)) name = typed.slice(flagPrefix.length).trim();
    else if (typed.startsWith(config.prefix)) name = typed.slice(config.prefix.length).trim();
    else name = typed;
    if (!activeDrop.country.names.includes(name) && !(ALIASES[activeDrop.country.code] || []).includes(name)) return false;
  } else {
    // Pirate box: accept ".CODE" or plain "CODE".
    const code = typed.startsWith(config.prefix) ? typed.slice(config.prefix.length).trim() : typed;
    if (code !== activeDrop.code.toLowerCase()) return false;
  }

  activeDrop.claimed = true;
  if (expireTimer) clearTimeout(expireTimer);

  const winner = message.author;
  const amount = activeDrop.amount;
  const type = activeDrop.type;
  const country = activeDrop.country;

  const isFlag = type === 'flag';
  const label = isFlag ? 'Flag' : 'Box';
  const streakKey = isFlag ? 'flagStreak' : 'boxStreak';
  const totalKey = isFlag ? 'flagStreakTotal' : 'boxStreakTotal';

  // Separate flag and box streaks; a win resets the other kind for everyone.
  for (const id of db.allUsers()) {
    if (id === winner.id) continue;
    const u = eco.get(id);
    const s = u.stats;
    if (s.streak || s.streakTotal || s.flagStreak || s.flagStreakTotal || s.boxStreak || s.boxStreakTotal) {
      s.streak = 0; s.streakTotal = 0;
      s.flagStreak = 0; s.flagStreakTotal = 0;
      s.boxStreak = 0; s.boxStreakTotal = 0;
      eco.save(u);
    }
  }
  const wu = eco.get(winner.id);
  wu.stats[streakKey] = (wu.stats[streakKey] || 0) + 1;
  wu.stats[totalKey] = (wu.stats[totalKey] || 0) + amount;
  wu.stats[isFlag ? 'boxStreak' : 'flagStreak'] = 0;
  wu.stats[isFlag ? 'boxStreakTotal' : 'flagStreakTotal'] = 0;
  wu.stats.dropsClaimed = (wu.stats.dropsClaimed || 0) + 1;
  eco.save(wu);
  // Drops are a normal reward: mint them instead of draining the prize pool.
  eco.mint(winner.id, amount, 'drop', `${type} drop claim`);
  db.logActivity(winner.id, 'drop', `${type} drop claim ${amount}$`);

  const channel = await client.channels.fetch(activeDrop.channelId).catch(() => null);
  const oldMsg = channel ? await channel.messages.fetch(activeDrop.messageId).catch(() => null) : null;
  const streakLine = `${label} streak: **${wu.stats[streakKey]}** in a row` +
    (wu.stats[streakKey] >= config.streakRequired ? ` — use \`.streak ${isFlag ? 'flag' : 'box'}\` to cash in!` : '');
  await message.delete().catch(() => {});
  if (oldMsg) await oldMsg.delete().catch(() => {});
  const how = isFlag
    ? `was first to type \`.${country.names[0]}\``
    : 'claimed the code';
  const embed = baseEmbed('✅ Claimed!',
    `<@${winner.id}> ${how} and won **${money(amount)}**!\n${streakLine}`,
    0x23a55a
  ).setThumbnail(isFlag ? flagImage(country) : PIRATE_GIF);
  const popup = channel ? await channel.send({ embeds: [embed] }).catch(() => null) : null;
  if (popup) setTimeout(() => popup.delete().catch(() => {}), 5000).unref();

  activeDrop = null;
  scheduleNext();
  return true;
}

async function cleanupStaleDrops() {
  if (!client || !config.generalChannelId) return;
  const channel = await client.channels.fetch(config.generalChannelId).catch(() => null);
  if (!channel || !channel.messages) return;
  const messages = await channel.messages.fetch({ limit: 25 }).catch(() => null);
  if (!messages) return;
  for (const msg of messages.values()) {
    if (msg.author.id !== client.user?.id) continue;
    const title = msg.embeds?.[0]?.title || '';
    if (title.includes('DROP!') || title === '✅ Claimed!') {
      await msg.delete().catch(() => {});
    }
  }
}

function start(clientInstance) {
  client = clientInstance;
  cleanupStaleDrops().catch(() => {});
  scheduleNext();
}

module.exports = { start, handleMessage, setNotifier, COUNTRIES, ALIASES };
