// Interactive `.clan` hub: big dark-fantasy clan banner + owner-locked button
// menu so every `.clan` action is clickable (modals for amounts, dropdowns for
// clans/members, quick tier select for ambush). Existing text commands remain.
const crypto = require('crypto');
const db = require('./db');
const eco = require('./economy');
const clanProgress = require('./clan-progress');
const clanCard = require('./clan-card');
const clanLogo = require('./clan-logo');
const cardStore = require('./card-store');

// Hosted banner URL so refreshing edits only an embed image URL, never a file
// attachment (editing attachments causes Discord's broken/duplicate image box).
function hostedCardUrl(png) {
  const token = cardStore.putCard(png);
  if (!token) return null;
  return cardStore.cardUrl(token) || `http://78.154.103.58:9329/cards/${token}.png`;
}
const { money, bar } = require('./utils');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  EmbedBuilder, AttachmentBuilder, ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');

const HUB_TTL_MS = 10 * 60 * 1000;
const PREFIX = 'clanhub:';
const MODAL_PREFIX = 'clanhubmodal:';
const hubs = new Map(); // nonce -> { ownerId, message, endsAt, closed }

function cid(nonce, ownerId, action) { return `${PREFIX}${nonce}:${ownerId}:${action}`; }
function mid(nonce, ownerId, action) { return `${MODAL_PREFIX}${nonce}:${ownerId}:${action}`; }
function parseId(customId, prefix) {
  const s = String(customId || '');
  if (!s.startsWith(prefix)) return null;
  const [p, nonce, ownerId, action] = s.split(':');
  return p === prefix.slice(0, -1) && nonce && ownerId && action ? { nonce, ownerId, action } : null;
}
function getClan(userId) {
  return db.db.prepare(`SELECT c.*, cm.role FROM clans c JOIN clan_members cm ON cm.clan_id = c.id
    WHERE cm.user_id = ?`).get(String(userId)) || null;
}
function clanMembers(clanId) {
  return db.db.prepare('SELECT user_id, role, contributes FROM clan_members WHERE clan_id = ? ORDER BY role DESC, contributes DESC').all(clanId);
}
function btn(nonce, ownerId, action, label, style = ButtonStyle.Secondary, disabled = false) {
  return new ButtonBuilder().setCustomId(cid(nonce, ownerId, action)).setLabel(label).setStyle(style).setDisabled(disabled);
}
function row(...buttons) { return new ActionRowBuilder().addComponents(...buttons); }

function mainComponents(nonce, ownerId, clan) {
  if (!clan) {
    return [
      row(
        btn(nonce, ownerId, 'create', 'Create Clan', ButtonStyle.Success),
        btn(nonce, ownerId, 'join', 'Join Clan', ButtonStyle.Primary),
        btn(nonce, ownerId, 'help', 'Clan Commands', ButtonStyle.Secondary),
        btn(nonce, ownerId, 'refresh', '↻ Refresh', ButtonStyle.Secondary)
      )
    ];
  }
  return [
    row(
      btn(nonce, ownerId, 'refresh', '🛡️ Banner', ButtonStyle.Primary),
      btn(nonce, ownerId, 'bank', '🏦 Bank', ButtonStyle.Secondary),
      btn(nonce, ownerId, 'quest', '📋 Quest', ButtonStyle.Secondary),
      btn(nonce, ownerId, 'ambush', '🏴‍☠️ Ambush', ButtonStyle.Success),
      btn(nonce, ownerId, 'wars', '⚔️ Wars', ButtonStyle.Danger)
    ),
    row(
      btn(nonce, ownerId, 'rob', '🥷 Clan Rob', ButtonStyle.Secondary),
      btn(nonce, ownerId, 'officer', '👮 Officer', ButtonStyle.Secondary),
      btn(nonce, ownerId, 'kick', '👢 Kick', ButtonStyle.Secondary),
      btn(nonce, ownerId, 'transfer', '👑 Transfer', ButtonStyle.Secondary),
      btn(nonce, ownerId, 'leave', '🚪 Leave', ButtonStyle.Danger)
    ),
    row(
      btn(nonce, ownerId, 'clanwork', '💼 Clan Work', ButtonStyle.Success),
      btn(nonce, ownerId, 'clandaily', '☀️ Clan Daily', ButtonStyle.Primary),
      btn(nonce, ownerId, 'clanfish', '🎣 Clan Fish', ButtonStyle.Primary),
      btn(nonce, ownerId, 'ledger', '📜 Ledger', ButtonStyle.Secondary)
    ),
    row(
      btn(nonce, ownerId, 'crest', '🖼️ Clan Crest', ButtonStyle.Secondary),
      ...(clan.owner_id === ownerId ? [btn(nonce, ownerId, 'edit', '✏️ Edit Clan', ButtonStyle.Secondary)] : []),
      btn(nonce, ownerId, 'help', '📖 All Commands', ButtonStyle.Secondary)
    )
  ];
}

async function buildHubPayload(ownerId, nonce, client = null) {
  const clan = getClan(ownerId);
  if (!clan) {
    const e = new EmbedBuilder()
      .setTitle('🏛️ You are not in a clan yet')
      .setColor(0xF5A623)
      .setDescription(
        'Create your own team or join an existing clan using the buttons below — no commands to type!\n\n' +
        '**Creating** costs 50,000$. **Joining** is free if the clan has room.\n' +
        'Clans earn XP from `.work`, `.quest` and `.daily`, unlock bonuses, and raid Royal Caravans together.'
      )
      .setFooter({ text: 'Type .clan anytime to reopen this menu' });
    return { embeds: [e], components: mainComponents(nonce, ownerId, null) };
  }

  const members = clanMembers(clan.id);
  const perks = clanProgress.clanPerks(clan.level);
  const quest = clanProgress.clanQuestInfo(clan.id, clan.level);
  let ownerName = `USER ${String(clan.owner_id).slice(-4)}`;
  if (client && client.users && client.users.fetch) {
    try {
      const ou = await client.users.fetch(clan.owner_id);
      if (ou) ownerName = ou.displayName || ou.username || ownerName;
    } catch (_) { /* fallback */ }
  }
  const now = Date.now();
  const png = clanCard.renderClanCard({
    name: clan.name, tag: clan.tag, ownerName,
    level: clan.level, xp: clan.xp, xpNeeded: clanProgress.xpForLevel(clan.level),
    bank: clan.bank, memberCount: members.length,
    power: Math.floor(Number(clan.level) * 100 + (Number(clan.bank) || 0) / 10000 + members.length * 20),
    warCooldownUntil: clan.war_cooldown_until, warReady: !(Number(clan.war_cooldown_until) > now),
    ambushCooldownUntil: clan.ambush_cooldown_until, ambushReady: !(Number(clan.ambush_cooldown_until) > now),
    perks, quest,
    logo: clanLogo.parseLogo(clan),
    logoImage: clanLogo.loadUploadImage(clan.id),
    members: members.map(m => {
      const u = client && client.users && client.users.cache && client.users.cache.get(m.user_id);
      return { user_id: m.user_id, role: m.role, contributes: m.contributes, name: u && u.username };
    })
  });
  const mentions = members.slice(0, 10).map(m => `<@${m.user_id}>`).join(', ');
  const url = hostedCardUrl(png);
  const e = new EmbedBuilder()
    .setTitle(`🏛️ ${clan.name} [${clan.tag}] — Clan Banner`)
    .setColor(0xF5A623)
    .setDescription(mentions ? `**Active raiders:** ${mentions}` : '');
  if (url) {
    // Editing an image URL (not an attachment) keeps exactly one clean banner.
    e.setImage(url);
    return { embeds: [e], components: mainComponents(nonce, ownerId, clan) };
  }
  return {
    content: `**${clan.name} [${clan.tag}]**${mentions ? ` · ${mentions}` : ''}`,
    files: [new AttachmentBuilder(png, { name: 'clan-banner.png' })],
    components: mainComponents(nonce, ownerId, clan)
  };
}

function backRow(nonce, ownerId) { return row(btn(nonce, ownerId, 'back', '◀ Back', ButtonStyle.Secondary)); }

function selectRow(nonce, ownerId, action, placeholder, options) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(cid(nonce, ownerId, action))
      .setPlaceholder(placeholder)
      .addOptions(options.slice(0, 25))
  );
}

async function subMenuPayload(ownerId, nonce, action, client) {
  const clan = getClan(ownerId);
  const embed = (title, desc) => new EmbedBuilder().setTitle(title).setColor(0xF5A623).setDescription(desc);
  if (action === 'bank') {
    return {
      embeds: [embed('🏦 Clan Bank', clan
        ? `**Balance:** ${money(clan.bank)}\nDeposit or withdraw with a pop-up form — no typing needed.`
        : 'Join or create a clan first.')],
      components: clan ? [
        row(
          btn(nonce, ownerId, 'bank_status', '📊 Status', ButtonStyle.Secondary),
          btn(nonce, ownerId, 'bank_deposit', '＋ Deposit', ButtonStyle.Success),
          btn(nonce, ownerId, 'bank_dep_all', '＋ Deposit All', ButtonStyle.Success),
          btn(nonce, ownerId, 'back', '◀ Back', ButtonStyle.Secondary)
        ),
        row(
          btn(nonce, ownerId, 'bank_withdraw', '－ Withdraw', ButtonStyle.Primary),
          ...(clan.owner_id === ownerId ? [btn(nonce, ownerId, 'bank_wit_all', '－ Withdraw All', ButtonStyle.Danger)] : [])
        )
      ] : [backRow(nonce, ownerId)]
    };
  }
  if (action === 'bank_status') {
    const e = embed('🏦 Clan Bank', `**Balance:** ${money(clan.bank)}\nOwner: <@${clan.owner_id}>`);
    return { embeds: [e], components: [backRow(nonce, ownerId)] };
  }
  if (action === 'quest') {
    if (!clan) return { embeds: [embed('📋 Weekly Quest', 'You are not in a clan.')], components: [backRow(nonce, ownerId)] };
    const q = clanProgress.clanQuestInfo(clan.id, clan.level);
    return {
      embeds: [embed(`📋 Weekly Clan Quest — ${clan.name}`,
        `**Objective:** ${q.kind.toUpperCase()} ${q.progress}/${q.target}\n${bar(q.progress, q.target, 20)}\n` +
        `**Reward:** +${q.reward_xp} Clan XP · ${money(q.reward_bank)} to clan bank\n` +
        `**Status:** ${q.claimed ? `✅ Completed · Next quest in **${Math.ceil(q.next_in_ms / 3600000)}h ${Math.floor((q.next_in_ms % 3600000) / 60000)}m**` : 'Active — new quest 24h after completion'}\n` +
        'Every member adds progress with `.clan work`, `.clan daily`, `.clan fish`, `.work`, `.quest`, `.daily`, `.mine`, `.fish`, `.crime`!')],
      components: [backRow(nonce, ownerId)]
    };
  }
  if (action === 'ambush') {
    if (!clan) return { embeds: [embed('🏴‍☠️ Ambush', 'You are not in a clan.')], components: [backRow(nonce, ownerId)] };
    const T = require('./clan-ambush').TIERS;
    return {
      embeds: [embed('🏴‍☠️ Royal Caravan Ambush',
        'Pick a caravan tier to open the 3-minute raiding lobby. Minimum 2 raiders, maximum 5.\n' +
        Object.values(T).map(t => `**Tier ${t.tier} — ${t.name}** (Clan Lv ${t.reqLevel}+) · ${t.baseChance}% base · ${money(t.minReward)}–${money(t.maxReward)} + ${t.xp} XP`).join('\n'))],
      components: [
        selectRow(nonce, ownerId, 'ambush_tier', 'Choose a caravan tier…', Object.values(T).map(t => ({
          label: `Tier ${t.tier}: ${t.name}`, value: String(t.tier),
          description: `Lv ${t.reqLevel}+ · ${t.baseChance}% base · ${money(t.minReward)}–${money(t.maxReward)}`
        }))),
        backRow(nonce, ownerId)
      ]
    };
  }
  if (action === 'wars') {
    if (!clan) return { embeds: [embed('⚔️ Clan Wars', 'You are not in a clan.')], components: [backRow(nonce, ownerId)] };
    return {
      embeds: [embed('⚔️ Clan Wars', 'Declare a war, view active wars, or raid another clan bank.')],
      components: [row(
        btn(nonce, ownerId, 'wars_list', '📜 List Wars', ButtonStyle.Secondary),
        btn(nonce, ownerId, 'wars_declare', '⚔️ Declare War', ButtonStyle.Danger),
        btn(nonce, ownerId, 'back', '◀ Back', ButtonStyle.Secondary)
      )]
    };
  }
  if (action === 'wars_declare' || action === 'rob') {
    const others = db.db.prepare('SELECT id, name, tag, level, bank FROM clans WHERE id != ? ORDER BY name').all(clan.id);
    if (!others.length) return { embeds: [embed('⚔️ No other clans', 'Create or wait for another clan first.')], components: [backRow(nonce, ownerId)] };
    const label = action === 'rob' ? 'Pick a clan to rob…' : 'Pick a clan to declare war on…';
    return {
      embeds: [embed(action === 'rob' ? '🥷 Clan Rob' : '⚔️ Declare War',
        action === 'rob'
          ? 'Owner/officer only. Steals from the target clan bank (subject to your level-scaled rob bonus).'
          : 'Owner/officer only. Declares an active war visible in `.clan wars list`.')],
      components: [selectRow(nonce, ownerId, action === 'rob' ? 'rob_target' : 'war_target', label,
        others.map(c => ({ label: `${c.name} [${c.tag}]`, value: c.tag, description: `Lv ${c.level} · Bank ${money(c.bank)}` }))), backRow(nonce, ownerId)]
    };
  }
  if (action === 'officer' || action === 'kick' || action === 'transfer') {
    const list = clanMembers(clan.id).filter(m => m.user_id !== (action === 'transfer' ? clan.owner_id : ownerId));
    if (!list.length) return { embeds: [embed('👥 No members', 'There are no other members to choose.')], components: [backRow(nonce, ownerId)] };
    const title = { officer: '👮 Promote / Demote Officer', kick: '👢 Kick Member', transfer: '👑 Transfer Ownership' }[action];
    let nameOf = m => `USER ${m.user_id.slice(-4)}`;
    if (client && client.users && client.users.cache) {
      const orig = nameOf;
      nameOf = m => (client.users.cache.get(m.user_id) && client.users.cache.get(m.user_id).username) || orig(m);
    }
    return {
      embeds: [embed(title, 'Choose a clan member from the dropdown.')],
      components: [selectRow(nonce, ownerId, `${action}_target`, 'Choose a member…',
        list.map(m => ({ label: nameOf(m).slice(0, 40), value: m.user_id, description: `${m.role} · contributes ${m.contributes}` }))),
      backRow(nonce, ownerId)]
    };
  }
  if (action === 'leave') {
    return {
      embeds: [embed('🚪 Leave Clan', 'Are you sure you want to leave **' + clan.name + '**? If you are the only member, the clan will be disbanded.')],
      components: [row(
        btn(nonce, ownerId, 'leave_confirm', 'Confirm Leave', ButtonStyle.Danger),
        btn(nonce, ownerId, 'back', 'Cancel', ButtonStyle.Secondary)
      )]
    };
  }
  if (action === 'join') {
    const all = db.db.prepare('SELECT * FROM clans ORDER BY level DESC, name COLLATE NOCASE').all();
    const options = all.filter(c => clanMembers(c.id).length < clanProgress.clanPerks(c.level).maxMembers)
      .map(c => ({ label: `${c.name} [${c.tag}]`, value: c.tag, description: `Lv ${c.level} · ${clanMembers(c.id).length} members` }));
    if (!options.length) return { embeds: [embed('🏛️ No open clans', 'No clans have room right now — create your own!')], components: [backRow(nonce, ownerId)] };
    return {
      embeds: [embed('🏛️ Join a Clan', 'Pick a clan from the dropdown to join instantly (free).')],
      components: [selectRow(nonce, ownerId, 'join_target', 'Choose a clan to join…', options), backRow(nonce, ownerId)]
    };
  }
  if (action === 'crest') {
    if (!clan) return { embeds: [embed('🖼️ Clan Crest', 'You are not in a clan.')], components: [backRow(nonce, ownerId)] };
    const cur = clanLogo.parseLogo(clan);
    const cost = Number(clan.logo_changes) === 0 ? 0 : clanLogo.LOGO_CHANGE_COST;
    const isOwner = clan.owner_id === ownerId;
    return {
      embeds: [embed('🖼️ Clan Crest Designer',
        `**Current:** ${clanLogo.describeLogo(cur)}\n` +
        `**Next change:** ${cost ? money(cost) : 'FREE (first logo)'}\n` +
        (isOwner
          ? 'Choose **Image URL** (PNG link) or **Preset Designer** (ring + letters + colour). To attach a PNG file directly, use `.clan logo` with the image attached.'
          : 'Only the clan owner can change the crest.'))],
      components: isOwner ? [row(
        btn(nonce, ownerId, 'crest_url', '🔗 Image URL', ButtonStyle.Primary),
        btn(nonce, ownerId, 'crest_preset', '🎨 Preset Designer', ButtonStyle.Success),
        btn(nonce, ownerId, 'crest_clear', '↩ Default', ButtonStyle.Danger)
      ), backRow(nonce, ownerId)] : [backRow(nonce, ownerId)]
    };
  }
  if (action === 'help') {
    return {
      embeds: [embed('📖 Clan Commands',
        'Use the buttons on your clan banner, or type any of these:\n' +
        '`.clan` — big banner + button menu\n' +
        '`.clan create <name> [tag]` · `.clan join <tag>` · `.clan leave`\n' +
        '`.clan info` · `.clan bank deposit|withdraw <amt>` · `.clan transfer @user`\n' +
        '`.clan kick @user` · `.clan officer @user` · `.clan quest`\n' +
        '`.clan ambush [1|2|3]` · `.clan wars [tag|list]` · `.clan rob <tag>`')],
      components: [backRow(nonce, ownerId)]
    };
  }
  return buildHubPayload(ownerId, nonce, client);
}

function proxyMsg(inter, ownerId) {
  return {
    author: { id: ownerId, username: inter.user && inter.user.username },
    client: inter.client,
    reply: async payload => inter.followUp({ ...payload, ephemeral: false })
  };
}

async function startClanHub(msg) {
  const nonce = crypto.randomBytes(5).toString('hex');
  const ownerId = msg.author.id;
  const payload = await buildHubPayload(ownerId, nonce, msg.client);
  const sent = await msg.reply(payload);
  hubs.set(nonce, { ownerId, message: sent, endsAt: Date.now() + HUB_TTL_MS, closed: false });

  const filter = inter => String(inter.customId || '').startsWith(PREFIX) && inter.customId.split(':')[1] === nonce;
  const collector = sent.createMessageComponentCollector({ filter, time: HUB_TTL_MS });
  const refresh = async (inter, subAction) => {
    const next = subAction
      ? await subMenuPayload(ownerId, nonce, subAction, inter.client)
      : await buildHubPayload(ownerId, nonce, inter.client);
    return (hubs.get(nonce) ? hubs.get(nonce).message : sent).edit(next).catch(() => {});
  };
  const runCmd = async (inter, args) => {
    try {
      const clanCommands = require('./clan-commands');
      await clanCommands.clan(proxyMsg(inter, ownerId), args);
      await refresh(inter);
    } catch (err) {
      console.error('[clanhub] action failed:', err.message);
      await inter.followUp({ content: `❌ ${err.message}`, ephemeral: true }).catch(() => {});
    }
  };
  const openModal = (inter, action, fields) => {
    const modal = new ModalBuilder().setCustomId(mid(nonce, ownerId, action)).setTitle('Clan Action');
    for (const f of fields) {
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(f.id).setLabel(f.label).setStyle(TextInputStyle.Short)
          .setPlaceholder(f.placeholder || '').setRequired(f.required !== false)
      ));
    }
    return inter.showModal(modal);
  };

  collector.on('collect', async inter => {
    const parsed = parseId(inter.customId, PREFIX);
    if (!parsed || parsed.nonce !== nonce) return;
    if (inter.user && inter.user.id !== ownerId) {
      return inter.reply({ content: 'This clan menu belongs to someone else — type `.clan` to open your own.', ephemeral: true }).catch(() => {});
    }
    const action = parsed.action;
    // Modals must be shown as the first response (no deferUpdate).
    if (action === 'bank_deposit' || action === 'bank_withdraw') {
      const c = getClan(ownerId);
      if (!c) return inter.reply({ content: 'You are not in a clan.', ephemeral: true }).catch(() => {});
      return openModal(inter, action, [{ id: 'amount', label: 'Amount ($)', placeholder: 'e.g. 10000' }]);
    }
    if (action === 'create') {
      if (getClan(ownerId)) return refresh(inter);
      return openModal(inter, 'create', [
        { id: 'name', label: 'Clan name', placeholder: 'e.g. Moonlight Elite' },
        { id: 'tag', label: 'Clan tag (2-6 letters/numbers)', placeholder: 'e.g. MLE', required: false }
      ]);
    }
    if (action === 'edit') {
      const c = getClan(ownerId);
      if (!c || c.owner_id !== ownerId) {
        return inter.reply({ content: 'Only the clan owner can edit the clan.', ephemeral: true }).catch(() => {});
      }
      return openModal(inter, 'edit', [
        { id: 'name', label: 'Clan name', placeholder: c.name },
        { id: 'tag', label: 'Clan tag (2-6 letters/numbers)', placeholder: c.tag, required: false }
      ]);
    }
    if (action === 'crest_url' || action === 'crest_preset') {
      const c = getClan(ownerId);
      if (!c || c.owner_id !== ownerId) {
        return inter.reply({ content: 'Only the clan owner can change the crest.', ephemeral: true }).catch(() => {});
      }
      if (action === 'crest_url') {
        return openModal(inter, action, [{ id: 'url', label: 'PNG image URL', placeholder: 'https://…/logo.png' }]);
      }
      return openModal(inter, action, [
        { id: 'tier', label: 'Ring design tier (optional)', placeholder: 'diamond', required: false },
        { id: 'letters', label: 'Initials 1-4 chars (optional)', placeholder: 'BH', required: false },
        { id: 'color', label: 'Accent colour (#RRGGBB)', placeholder: '#e8bf6a', required: false }
      ]);
    }

    await inter.deferUpdate().catch(() => {});
    if (action === 'refresh') return refresh(inter);
    if (action === 'back') return refresh(inter);
    if (['bank', 'quest', 'ambush', 'wars', 'wars_declare', 'rob', 'officer', 'kick', 'transfer', 'leave', 'join', 'help', 'crest'].includes(action)) {
      return refresh(inter, action);
    }
    if (action === 'bank_status') return refresh(inter, 'bank_status');
    if (action === 'clanwork') return runCmd(inter, ['work']);
    if (action === 'clandaily') return runCmd(inter, ['daily']);
    if (action === 'clanfish') return runCmd(inter, ['fish']);
    if (action === 'ledger') return runCmd(inter, ['ledger']);
    if (action === 'bank_dep_all') return runCmd(inter, ['bank', 'dep', 'all']);
    if (action === 'bank_wit_all') return runCmd(inter, ['bank', 'wit', 'all']);
    if (action === 'wars_list') return runCmd(inter, ['wars', 'list']);
    if (action === 'leave_confirm') return runCmd(inter, ['leave']);
    if (action === 'crest_clear') return runCmd(inter, ['logo', 'clear']);
    if (action === 'ambush_tier' && inter.values && inter.values[0]) {
      try {
        const ambush = require('./clan-ambush');
        await ambush.startAmbush(proxyMsg(inter, ownerId), inter.values[0]);
      } catch (err) {
        console.error('[clanhub] ambush failed:', err.message);
        await inter.followUp({ content: `❌ ${err.message}`, ephemeral: true }).catch(() => {});
      }
      return;
    }
    if (action === 'war_target' && inter.values && inter.values[0]) return runCmd(inter, ['wars', inter.values[0]]);
    if (action === 'rob_target' && inter.values && inter.values[0]) return runCmd(inter, ['rob', inter.values[0]]);
    if (action === 'officer_target' && inter.values && inter.values[0]) return runCmd(inter, ['officer', `<@${inter.values[0]}>`]);
    if (action === 'kick_target' && inter.values && inter.values[0]) return runCmd(inter, ['kick', `<@${inter.values[0]}>`]);
    if (action === 'transfer_target' && inter.values && inter.values[0]) return runCmd(inter, ['transfer', `<@${inter.values[0]}>`]);
    if (action === 'join_target' && inter.values && inter.values[0]) return runCmd(inter, ['join', inter.values[0]]);
  });

  collector.on('end', () => {
    const h = hubs.get(nonce);
    if (!h) return;
    h.closed = true;
    hubs.delete(nonce);
    h.message.edit({ components: [] }).catch(() => {});
  });
  return sent;
}

async function handleClanHubModal(inter) {
  const parsed = parseId(inter.customId, MODAL_PREFIX);
  if (!parsed) return false;
  const { nonce, ownerId, action } = parsed;
  const h = hubs.get(nonce);
  if (!h || inter.user.id !== ownerId) {
    await inter.reply({ content: 'This clan menu expired — type `.clan` again.', ephemeral: true }).catch(() => {});
    return true;
  }
  await inter.deferUpdate().catch(() => {});
  let args;
  let bannerAfter = true;
  if (action === 'create') {
    const name = String(inter.fields.getTextInputValue('name') || '').trim();
    const tag = String(inter.fields.getTextInputValue('tag') || '').trim();
    args = tag ? ['create', name, tag] : ['create', name];
  } else if (action === 'bank_deposit' || action === 'bank_withdraw') {
    const amount = String(inter.fields.getTextInputValue('amount') || '').trim();
    args = ['bank', action === 'bank_deposit' ? 'deposit' : 'withdraw', amount];
  } else if (action === 'edit') {
    const name = String(inter.fields.getTextInputValue('name') || '').trim();
    const tag = String(inter.fields.getTextInputValue('tag') || '').trim();
    args = tag ? ['edit', name, tag] : ['edit', name];
    bannerAfter = true;
  } else if (action === 'crest_url') {
    args = ['logo', String(inter.fields.getTextInputValue('url') || '').trim()];
    bannerAfter = true;
  } else if (action === 'crest_preset') {
    const tier = String(inter.fields.getTextInputValue('tier') || '').trim();
    const letters = String(inter.fields.getTextInputValue('letters') || '').trim();
    const color = String(inter.fields.getTextInputValue('color') || '').trim() || '#e8bf6a';
    args = ['logo', 'preset', tier, letters, color];
    bannerAfter = true;
  } else {
    args = [];
    bannerAfter = false;
  }
  if (args.length) {
    try {
      const clanCommands = require('./clan-commands');
      await clanCommands.clan(proxyMsg(inter, ownerId), args);
    } catch (err) {
      await inter.followUp({ content: `❌ ${err.message}`, ephemeral: true }).catch(() => {});
    }
  }
  if (bannerAfter) {
    const next = await buildHubPayload(ownerId, nonce, inter.client);
    await h.message.edit(next).catch(() => {});
  }
  return true;
}

module.exports = { startClanHub, handleClanHubModal, buildHubPayload, subMenuPayload, hubs, PREFIX, MODAL_PREFIX };
