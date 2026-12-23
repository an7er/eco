# OpenCode Handoff — Economy Discord Bot

Read this file first, then `README.md` and `ECONOMY_BOT_GUIDE.md`. Continue building/testing from here.

## Current state
- A **complete JavaScript bot** has been written in this folder using **discord.js v14**, **dotenv**, and **SQLite** (`better-sqlite3` 13).
- Verified on this machine with **Node 24.19.0**: all `src/*.js` files pass `node --check`, `npm install` and `npm start` work, and temp-database smoke tests pass for daily cooldowns, admin add/remove/set, shop purchases, weekly leaderboard, notifications, and drop claiming.
- `.env` now exists with blank values — the user must fill `DISCORD_TOKEN`, `GENERAL_CHANNEL_ID`, and `ADMIN_ROLE_ID` before `npm start`.
- The user ran it on another machine successfully: it logged in as `Otherhood Economy#3190`.
- The user's local project layout puts the `.js` files at the **root**; this handoff folder uses `src\`. Both work as long as `index.js` and its `require()` paths match.
- The bot token has been exposed in screenshots multiple times. **It must be reset** before continuing.

## Admin panel A-Z control (2026-12-22)
- **Announce tagging fixed:** `POST /api/admin/announce` no longer fails with "Too many players to tag". `adminOps.announceTargets(metric, min)` selects players with `bank` / `cash` / `cash+bank` above the threshold, `adminOps.chunkList(ids, 60)` splits them into chunks of 60 (well under Discord's 2000-char content limit and 100 `allowed_mentions.users` limit), and each chunk is sent as a follow-up message after the embed. `GET /api/admin/announce-targets?metric=&min=` powers the live preview in the UI. Response: `{ ok, id, mentioned, total, messages }`.
- **New `src/admin-ops.js`:** all per-player admin operations + `catalog()` (give-item dropdown source) + `playerDetail(id)` snapshot. Every action goes through `applyPlayerAction(userId, action, body, admin)` which logs to `admin_log` and returns `{ ok, player }` (fresh snapshot) or `{ ok:false, error }`.
  - Wallet: `givecash` / `takecash` / `setcash` / `givebank` / `takebank` / `setbank` (mint/burn/difference; never touches treasury; keeps `grow_profiles.coins` mirror synced).
  - Items: `giveitem` / `takeitem` with `item` = `mat:<name>` | `item:lootbox|key` | `axe:<tier>` | `rod:<tier>` | `book:<type>` (+ `level` 1-16 for books, `qty`, optional `index` for gear/book removal). Gear max 50 per click.
  - Gear: `setenchant` (luck/power/critical 0-16; 0 clears), `equipitem`, `setdurability`.
  - Passives: `givepassive` (`kind`, `name`, `level` 1-5; property appends, others replace slot), `removepassive`, `setpassivelevel`.
  - Account: `settitle`, `jail`/`unjail`, `setinsurance` (minutes, 0 off), `setnotify`, `resetcooldowns`, `resetstats`, `reset` (`db.resetUser` wipes user + Grow House tables).
  - API: `GET /api/admin/catalog`, `GET /api/admin/players?q=&sort=worth|cash|bank|hourly|name&limit=`, `GET /api/admin/banks`, `GET /api/admin/player/:id`, `POST /api/admin/player` (legacy `give`/`take`/`resetcooldown` aliases still work). User IDs must match `/^\d{5,25}$/`.
- **Activity log:** new `activity` table (`id,user,action,detail,time`, indexes on user+time and time), pruned to 60 days at startup. `db.logActivity()` is called for every command in `src/index.js` (name + args truncated) and for drop claims in `src/drops.js`. `GET /api/admin/logs?user=&action=&type=&limit=` returns filtered `activity`, `transactions`, `admin`, plus `actions`/`types` facet counts for the dropdowns.
- **Events:** `config.js` now has `EVENT_KINDS = ['mining','fishing','income','sell']`, `runtimeEvents` for all four, generic `isEventActive(kind)`, `isScheduledDay(kind)`; `eventMultiplierFor()` maps `mine/mining`, `fish/fishing`, `income`, `sell`. `src/events.js` rewritten: `KINDS`, `SCHEDULED = ['mining','fishing']`, `META`; `state()` returns all four; `income`/`sell` are manual-only (Auto = reset to off). `income.collectAll` multiplies payouts by `config.eventMultiplierFor('income')` (returns `eventMult`; `.collect` notes the event). `gear.materialPrice` multiplies mining/fishing event × `sell` event (stacks). `.event status` lists all four kinds.
- **Admin UI (`public/admin.html`):** Events tab has On/Off/Reset rows for income and sell + All row; Treasury tab has Player banks table; Players tab has sort/search, quick actions, and the full player editor; Announce has metric select + preview; Logs tab has filters and activity/transactions/admin panels.
- **Admin UI redesign (2026-12-22):** `public/admin.html` was rebuilt as a single self-contained console (inline CSS/JS, no IDs, handlers or API shapes changed): dark navy/gold theme (Inter with system fallback), fixed left sidebar with icon nav + owner-session footer, sticky topbar with page title and live pills (treasury, supply, bank mode, events ×multiplier), card-based sections, KPI stat tiles (overview 3×2, treasury 4-up; 2-up ≤980px, 1-up ≤560px), styled tables (sticky headers, zebra hover, tabular numbers, rank medals, generated letter avatars), pill badges/tags/chips, segmented on/off/auto controls, event cards, Discord embed preview, slide-over player editor drawer with 5 tabs (Money / Items & gear / Passives / Account / History), blurred login card, toast notifications and a 980px responsive layout (icon-only scrollable nav, wrapping rows). Verified with headless Edge screenshots of every tab, the editor tabs, login and mobile widths; `test-panel-http.js` 37/37, `test-admin-ops.js` 87/87, `test-fixes.js` 93/93 and `sanity.js` pass.
- **Tests:** `test-admin-ops.js` (87 checks) and `test-panel-http.js` (37 checks, real HTTP + fake Discord client incl. 151-mention chunked announce) in `C:\Users\anous\AppData\Local\Temp\opencode\econ-test\`; all previous suites still pass.
- **Panel net worth = `.lb` (2026-12-22 fix):** production had 254 accounts, most with `cash=0, bank=0` after the economy reset; players like `idriss` (32.4M$) and `abdeljalil` (6.5M$) held all their wealth in properties/passives, so `/api/admin/players` and `/api/admin/overview` (which computed `worth = cash + bank`) showed them as 0$ at the bottom — they appeared in `.lb` but "not in the panel". Both endpoints now use `eco.netWorth(u)` (cash + bank + 55% resale of properties/passives, the exact `.lb` value), return an extra `assets` field (that resale part), and sort `worth` by it (`sort=assets` also supported). The UI adds an **Assets** column to Overview → Richest players and Players → table, renames Worth → **Net worth**, adds `Sort: Assets`, requests `limit=1000` (API cap) instead of 500, and labels the list "sorted by net worth (.lb)". Editor header already used `eco.netWorth`. Regression: `test-panel-networth.js` (13 checks). `announceTargets('worth')` stays cash+bank (labelled "Total (cash + bank)" in the UI).
- **Treasury "Player banks" table was the real miss (2026-12-22 follow-up):** `GET /api/admin/banks` used to return only accounts with `bank > 0`, sorted by bank — so `.lb` players like `idriss`/`abdeljalil` (bank 0, wealth in assets) never appeared and the order did not match `.lb`. It now returns **all** accounts with `{cash, bank, assets, worth}` sorted by `eco.netWorth` (wallet-total/cashTotal/players counts kept; `players` = accounts with bank > 0). UI card renamed **🏦 All players — wallets, banks & assets**, columns `# / Player / Bank / Cash / Assets / Net worth / Open`, new `#bankSort` select (Net worth (.lb) / Bank / Cash / Assets), medal ranks on top 3 by net worth, explanatory note. **Names:** `resolveNames` now loads guild members first and prefers the server display name (`displayName || nickname || globalName || username`) so panel names match what `.lb` mentions render as (`ROBERTO.ESC` instead of `wushng`, etc.). `test-panel-networth.js` extended to 22 checks (banks includes all accounts, sorted by worth, names use nickname).
- **Treasury drained by a whale (2026-12-23):** `.1aze` won ~1B$ on dice/gamble/coinflip (7M–70M per bet) and drove the treasury to **22$**; admin added 10,000,000,000$ from the panel at 11:03 UTC. Two causes fixed: (1) **`canCoverBet`/`maxBet` in `src/economy.js`** only required the treasury to cover the max win, so `bet = T/(mult−1)` could zero the bank in one win. New **bankroll risk cap**: one bet's worst-case payout may cost at most `config.bankrollRiskPercent` (default **10%**, runtime setting `bankrollRiskPercent` 1–50, `eco.getBankrollRiskPct()`) of the treasury — `maxBet = floor(T × risk% / (maxMult − 1))`; at 1M treasury: coinflip/dice max bet 111,111$, slots 4,166$, roulette number 2,941$, gamble 66,666$; a max win leaves ≥90% of the bank. (2) **`.pray` was +EV** (bonus raised the cap: coinflip 52+15=67% × 1.9 = 1.27× EV). `fair.winChance` now clamps to `min(maxPct, maxAllowedPct)` even with bonus — pray still lifts low/penalised rolls (+15) up to the break-even cap (coinflip 52%, dice 49%, slots 50%, gamble 55%; all EV < 1). Panel: Treasury → Bank settings has **Max payout per bet (% of treasury)** (`#bankRisk`/`#saveRisk`, `POST /api/admin/treasury {action:'risk', percent}`, `GET /api/admin/treasury.riskPercent`); Economy settings grid also lists `bankrollRiskPercent`. `betLimitMsg` now says "That bet is over the bankroll limit right now. Max bet is X." UI tag bumped to **UI r4**. Tests: new `test-casino-guard.js` 30 checks; `test-fixes.js` 94, `test-panel-http.js` 41; all suites pass.
- **Stale-UI guard (2026-12-23):** user re-sent the old "Wallet total" table screenshot after the fix deployed — live server already had the new page, so it was a cached copy. `/admin`, `/admin.html` and every `/api/admin/*` response now send `Cache-Control: no-store` (+ Pragma/Expires). Sidebar footer and login card show the UI build tag (**`UI r4`** since the bankroll-risk controls) so you can instantly confirm the fresh page is loaded (hard refresh Ctrl+F5 if it doesn't say UI r4).
- **`.mine` anti-spam (2026-12-23):** `config.mineCooldown = 5000` (ms) — `.mine` now has a **5-second per-user cooldown** (key `spam_mine`), separate from the 2s `gameSpamCooldown` used by `.fish`/game commands. In `src/commands.js`: a blocked `.mine` opens no bar and sends the cooldown reply (“`.mine` is on cooldown. Wait **Xs**.”) **at most once per cooldown window** (`mineNoticeAt` map, no chat flood); `openBars` set enforces **one open timing bar per player** for `.mine` and `.fish` (a second `.mine` while the bar is open is refused with “Finish your current ⛏️ mining bar first”), closing the multi-bar sweet-spot exploit. Regression: `test-mine-cooldown.js` (17 checks, stubbed `minigames.runTiming`) — all previous suites still pass.

## Passive income 5× buff (2026-12-22)
- All 31 passive shop items (business/pet/house/farm/property) had their base `$/h` rate multiplied by **5** in `SHOP_ITEMS` (`src/db.js`); prices and the 51-item shop are unchanged. Payback is now ~110–310h.
- `migratePassiveRates()` in `src/db.js` runs once at startup: every already-owned passive entry without `rateV: 2` gets `baseRate × 5` (and recomputed `rate`), then is tagged `rateV: 2`; `income.newOwned()` tags new purchases, so nothing is scaled twice. Verified with `test-passive-buff.js` (legacy business/pet/farm/property, idempotent on second boot).
- Level multiplier (+40%/level, max Lv 5), upgrade cost (60% × base price × L), 55% sellback, 8-property cap and the full-hour collect rule are unchanged. No formulas or commands changed — `.shop`, `.income`, `.properties`, `.collect` read the rates dynamically.

## Fixed here (2026-11-26)
- Admin add no longer credits twice; admin set cannot go negative.
- Daily / work / beg no longer erase their payout with a stale user object.
- Shop purchases no longer refund themselves through a stale user object.
- Cooldown reply typo fixed; `.leaderboard weekly` now ranks last 7 days of earnings.
- `.notify` now actually DMs users when a drop appears (bot needs DMs enabled).
- Fishing checks for an equipped rod before consuming the cooldown.

## Files
```
package.json          dependencies
.env.example          config template
README.md             setup + command list
ECONOMY_BOT_GUIDE.md  permission checklist / teaching guide
src/index.js          bot entry, command handler, voice tracking
src/config.js         all agreed values
src/db.js             SQLite schema + seeded shop
src/economy.js        cash/bank/transfer/tax/cooldowns/transactions
src/gear.js           axes, rods, durability, repair, combine, upgrades, enchants, loot boxes
src/drops.js          pirate box + flag events, .CODE and .<country> claims, debug logs
src/minigames.js      sweet-spot timing buttons for .fish/.mine
src/games.js          slots, dice, roulette, rps, flag/treasure quiz, raid, tournaments, pet battles, auctions
src/commands.js       all commands
src/utils.js          helpers
src/profile-card.js   rendered .profile card PNG + .bal banner asset loader (renderProfileBanner / renderProfileBannerPNG)
src/panel.js          Express chat panel + owner-locked /api/admin API (overview/events/treasury/economy/players/banks/player/catalog/announce/logs/backup)
src/admin-ops.js      per-player admin operations (wallet/items/gear/passives/account) + catalog + playerDetail + announce chunking
src/events.js         event overrides for mining/fishing/income/sell (on/off/auto/timer/multiplier)
src/income.js         passive income (5× rates, upgrade/sell/collect with income event multiplier)
public/admin.html     admin panel UI (Overview, Events, Treasury + Player banks, Economy, Players + full editor, Announce, Logs, Backup)
tools/make-bal-banner.js  rebuilds assets/bal-banner.gif + assets/bal-banner.png from assets/bal-banner-src.png
assets/               bal-banner-src.png (reference artwork), bal-banner.gif (animated .bal banner, 1200x420 12 frames), bal-banner.png (static frame-0 fallback)
```

## Environment variables (in `.env`)
```
DISCORD_TOKEN=         required, reset this
PREFIX=.
GENERAL_CHANNEL_ID=    required for drops
ADMIN_ROLE_ID=         required for admin commands
OPENAI_API_KEY=        optional, only for .ask
DB_FILE=./data/economy.db
```
The app must have **Message Content Intent** enabled or drop claims will not work. Bot role must be above roles it assigns.

## All decisions made by the user

### Command style
Dot prefix commands, e.g. `.daily`. Added to the user's existing bot. Database choice deferred; SQLite used as default.

### Core economy
- `.balance`, `.donate @user amount`, `.leaderboard`/`.lb`, `.lb weekly`, `.admin add|remove|set @user amount`
- New users start with **0$**; shop prices are **10x** baseline (seed upserts prices on startup).
- `.daily` — 24h cooldown, random **700–2000$**
- `.work` — 1h cooldown, random **500–1200$**

### Chat events
- One shared timer, random **1–2 minutes**, **one event at a time**, alternating.
- **Pirate box:** animated GIF (user's Pinterest GIF URL in `drops.js`), **4-char mixed-case + digit code**. Claim with **`.CODE`** or plain `CODE`. Prize random **200–900$**.
- **Both drop types on claim:** a "Claimed!" message appears for 5s, then the popup, claimer's message and drop message are deleted.
- **Flag:** real country flag image (flagcdn), **no code**. Claim by typing the country name in English **or Arabic**, with or without a dot (`france`, `.france`, `تركيا`, `.flag france`), or a meme alias from `ALIASES` (e.g. `trump`, `shawarma`, `tea`, `mbc4`, `pizza`, `sushi`). Prize random **300–1500$**.
- **60s** to claim, then the unclaimed drop message is deleted. Bot mints the money.
- **Separate flag and box streaks**: 5 consecutive wins of the same type; `.streak flag` / `.streak box` pays **1.3% of those 5 wins' total**, then resets. Winning the other type resets both; an expired drop resets all. Plain `.streak` shows both.

### Earners
- `.beg`, `.fish` — 1h cooldown. Fishing uses sweet-spot timing buttons; rods improve catches.
- `.mine` — sweet-spot timing; no fixed cooldown.
- `.crime` — risky payout, failure fine + 5 min jail.
- `.rob @user` — success roll, steals random **20%–77% of unbanked cash**; **1h cooldown per target**; failure fine + jail.
- `.bankrob @user` — 2h cooldown; **50/50 success chance**; steals **10–50% of banked money**; same failure/fine/jail rules.
- `.quest` — daily "mine 5 times" quest, reward $800.
- `.voice` — **$300 at 30 min**, **+$1,000 at 1 hour** per voice session.

### Mining
- Axe tiers: copper → iron → diamond → netherite.
- **Rented:** 10 mines then breaks, cannot be repaired.
- **Bought:** permanent, slow durability loss, power **+1 → +16**.
- Repair with **own material** (iron axe = 4 iron). Combine two same-tier axes → one full-durability axe, keep higher power.
- Materials: stone, dirt, sand, gravel, ores, special blocks; sellable via `.sell` / `.sellall`.
- Diamond (~5%) and netherite (~1.5%) are rare; power improves luck, rarity, and yield.
- Craft your own axes: `.craft diamond` (40 diamond), `.craft netherite` (80 netherite).
- Rented axes cannot be repaired/combined.

### Gambling & bank
- `.coinflip amount`, `.gamble amount|all` (100–100000$, `all` ignores the cap), `.duel @user amount` / `.duel` to accept, `.lottery buy|draw` (draw is admin).
- `.deposit amount`, `.withdraw amount`, `.tax percent` (admin only).

### Shop & spending
- `.shop`, `.buy name|number`, `.sell material amount`, `.sellall`, `.inventory`, `.buyrole @role`, `.open` (loot box). Shop numbers are shown in `.shop`; first axe/rod purchase auto-equips.
- `.give @user money|material|item amount` — anyone can trade cash, materials, shop items and gear to another member.
- Shop: **Bank Protection (3d)** for 10000$ blocks `.bankrob` on your bank for 3 days (stored in `cooldowns.bankProtectUntil`).
- Loot boxes drop axes, rods, enchant books, or cash.
- Enchant books: **Luck, Durability, Power, Critical**; random level roll; usable on axes/rods.
- `.business`, `.pet`, `.house`, `.farm`, `.title`, `.nickname`, `.insurance`, `.bail`, `.gift @user amount`, `.collect` for passive income.

### Dungeons
- Both **solo floors** and **team boss runs**. Each player controls only their own character.
- HUD: embed with HP/MP/XP bars, enemy HP, status chips, inventory, combat log, buttons Attack/Magic/Heal/Item/Flee.
- Button/timing miss = smaller reward only. **Losing the whole fight** = durability loss + entry fee.
- Rewards: money, materials, loot boxes.

### Extras
- ChatGPT `.ask` (optional key), embeds everywhere, `.stats`, `.history`, `.wallet`, `.notify`, `.help`.
- `.say`/`.send` (admin only) — posts your text as the bot in the current channel, a mentioned channel, or #chat when used in DMs; mentions and GIF attachments work.

### PARKED — do not build yet
**Phase 6: Discord Activity 2D top-down arena game.** Small 2D sprite sheets, WASD/touch controls, boss fights, role skills, needs Discord app with Activities, HTTPS hosting, Activity SDK, and an API to the economy. User will come back to this later.

## Known issues to check/fix next
1. ~~Verify syntax by running `npm install` then `npm start`.~~ Done — see Current state.
2. `drops.js` uses a Pinterest GIF URL; if it stops loading, download it locally.
3. Flag images come from `flagcdn.com` — needs internet.
4. Ensure `GENERAL_CHANNEL_ID` and `ADMIN_ROLE_ID` are set correctly; otherwise drops/admin commands silently fail.
5. The user's earlier VS Code project was edited by Copilot and used a root-level layout; reconcile paths if helping them there.
6. Balance/tune prices and sinks — many money sources exist, inflation is likely.

## How to continue with the user
Ask what they want next: fix/test a specific command, tune prices, add a missing feature, or start the parked Phase 6. Keep changes consistent with this spec.
