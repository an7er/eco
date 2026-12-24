# Economy Discord Bot (JavaScript)

Full economy bot built from the planned spec. Uses **discord.js v14**, **dotenv**, and **SQLite** (`better-sqlite3`).

> Nothing is running yet. You must install Node.js and fill in `.env` before starting.

---

## 1. Install Node.js
Install **Node.js 20 LTS or newer** from <https://nodejs.org> (Node 24 works with the bundled better-sqlite3 13 binaries). Verify:

```bash
node -v
npm -v
```

## 2. Install dependencies

```bash
npm install
```

## 3. Configure

Copy `.env.example` to `.env` and fill in:

```
DISCORD_TOKEN=your_bot_token
PREFIX=.
GENERAL_CHANNEL_ID=channel_where_drops_appear
OWNER_IDS=1210232918841102337   # only these Discord user IDs can use admin actions / panels
OPENAI_API_KEY=            # optional, for .ask
PANEL_PASSWORD=            # password for the owner-only browser panels (chat + /admin)
DB_FILE=./data/economy.db
```

**Admin security:** all admin actions are **panel-only** (`/admin`). Discord admin commands (`.say`, `.admin`, `.tax`, `.event on/off`, `.bank add/remove/mode/limit/target`, `.econ set`, `.lottery draw`) are disabled and only reply with a panel pointer. The panel itself requires `PANEL_PASSWORD` **and** a Discord user ID listed in `OWNER_IDS`; server Administrator permission and `ADMIN_ROLE_ID` never grant admin access.

In the Discord Developer Portal:
- Enable **Message Content Intent** (required for drop codes).
- Invite the bot with: Send Messages, Embed Links, Read Message History,
  Add Reactions, Manage Roles, Manage Nicknames.
- Put the bot's role **above** any role it gives out.

## 4. Run

```bash
npm start
```

SQLite database is created automatically at `./data/economy.db`.

---

## Command list

**Core:** `.help` `.balance`/`.bal` [@user] (text breakdown + banner) `.profile` [@user] (rendered profile card) `.daily` `.work` `.donate @user amt` `.leaderboard`/`.lb` `.lb weekly` `.stats` `.history` `.wallet`

**Earn:** `.beg` `.fish` `.mine` `.crime` `.rob @user` `.bankrob @user` `.quest` `.streak flag|box` `.voice`

**Gamble:** `.coinflip amt` `.gamble amt|all` (100–100000$) `.dice amt` `.slots amt` `.roulette red|black|num amt` `.pray gamble|dice|slots|coinflip` `.duel @user amt` / `.duel` (accept) `.lottery buy` (draw is panel-only)

**Bank:** `.deposit`/`.dep` `amt|all`, `.withdraw`/`.wit` `amt|all`, `.treasury` (view casino bankroll only)

**Info / Admin:** `.event` / `.event status` (view all 4 event kinds), `.bank` (view), `.econ` (view), `.econ prices` (sell prices). **Every admin action is panel-only in `/admin`** (owner Discord ID + password required): Events (mining, fishing, passive income, sell prices — on/off/timer/multiplier), Treasury (add/remove/pay, tax all, lottery draw, mode/limits, every player's bank), Economy settings, Players (full per-user editor — see below), Announce (with bank/cash/total threshold tagging), Logs (full player activity + transactions + admin audit), Backup.

**Shop:** `.shop [category|#]` (category pages: 🎁 Loot & Keys · ⛏️ Axes · 🎣 Fishing Rods · 📚 Enchant Books · 🛡️ Protection & Perks · 🏪 Businesses · 🐾 Pets · 🏠 Houses · 🌾 Farms · 🏢 Properties, each as its own embed with numbered items, prices, a category dropdown and ◀ Previous / Next ▶ page buttons) `.buy name|number` `.craft diamond|netherite` `.sell material amt` `.sellall` `.inventory` (rendered Inventory card PNG) `.buyrole @role` `.open`

**Gear:** `.equip axe|rod name|#` `.repair name|#` `.combine # #` `.upgrade axe|rod name|#` `.enchant axe|rod [item] luck|durability|power|critical` (also accepts phrasing like `.enchant axe netherite power book`, `.enchant axe power` for the equipped item, or book indices `.enchant axe 0 2`) `.inventory`/`.inv`

**Grow House:** `.grow` `.hood` `.hideout` `.products` `.plant name [n]` `.plots` `.harvest` `.stock` `.sellstock name|all [qty]` `.orders` `.serve #` `.cosmetics` `.buycosmetic id|#` `.equipcos id|#` `.design` `.routes` `.dispatch name|#` `.deliveries` `.crew` `.recruit` `.train #` `.fronts` `.buyfront name|#` `.upgradefront name|#` `.collectfronts` `.heat` `.notices` `.coop` `.glb` `.slb` `.soldlb` `.levellb` `.pass`
**Passive:** `.income` `.collect` `.properties` (rendered Properties & Assets card PNG) `.buyproperty name|#` `.sellproperty name|#` `.sellpassive all` `.upgrade business|pet|house|farm` `.upgrade property name|#` `.title text` `.nickname text` `.gift @user amt` `.give @user money|material|item amt`


**Games:** `.slots amt|all` `.dice amt` `.roulette red|black|number amt` `.rps @user rock|paper|scissors amt` `.flagquiz` `.treasure` `.raid` `.tournament` `.petbattle @user amt` `.auction axe|rod|book # price` `.auctions` `.bid # amount`

**Other:** `.ask question`, `.notify`

---

## Notes

- Drops run automatically every **1–2 minutes** in `GENERAL_CHANNEL_ID`, alternating pirate box / flag.
- Only one drop is live at a time; each lasts **60s**. Unclaimed drop messages are deleted.
- Pirate codes are **4 characters** (uppercase, lowercase, digits). First to type the code wins.
- Flag names work in **English or Arabic**, with or without a dot (e.g. `france`, `.france`, `تركيا`). Meme aliases work too: `.trump` (USA), `.crips` (USA), `.shawarma`/`.tea`/`.mbc4` (Turkey), `.pizza` (Italy), `.sushi` (Japan), etc.
- Flag and box streaks are separate; `.streak flag` / `.streak box` pays **1.3% of those 5 wins' total** at 5.
- Everyone starts with **0$** — money must be earned. Shop prices are **10x** the old values.
- **Shop category pages:** `.shop` opens the Categories page (dropdown of 10 categories). Choose one or type `.shop <category|#>`, e.g. `.shop books`, `.shop 10` → that category's own embed: numbered items with prices and `$/h` where relevant, `Page X/N` footer, ◀ Previous / Next ▶ buttons (6 per page) and 🗂️ Categories to go back. Numbers are the global shop index, so `.buy <#>` and `.buy <name>` still work; all 51 items and prices are unchanged. **Each player gets their own shop:** the dropdown and buttons are bound to whoever ran `.shop`, so other members cannot flip your pages or change your category — they get a private hint to type `.shop` themselves.
- **Grow wallet = cash + bank:** Grow House counts your whole economy wallet (cash plus banked money). Grow rewards are minted to cash; grow costs are paid from cash first, then bank. So `.deposit all` never makes your Grow House money show 0$ or blocks planting — the `.grow` hub, `.hideout` and `.hood` show `Wallet (cash + bank)`.
- In `#chat` (1476370453722300609), **every command and bot reply** self-deletes after 5s — except `.shop`, whose category pages stay until `.buy <number>` is used (then all remembered `.shop` pages + `.buy` are deleted). Category/Prev/Next buttons and the category dropdown edit the same message in place and only work for the player who opened that `.shop`; `.buy` only clears that player's own shop pages (other members' shops stay). In `#commands` (1476395143417434254), messages stay normal.
- `.daily` pays **700–2000$** (24h), `.work` pays **500–1200$** (1h).
- Craft axes with `.craft diamond` (40 diamond) or `.craft netherite` (80 netherite); diamond/netherite mining is now rarer.
- `Luck` books boost ore rarity/rare-fish chance and guarantee at least one 2+ diamond/netherite hit every 10 mines. `Power` books use **Double Haul**: +5% chance per Power point to double the whole mine result or fishing catch (so Power +5 = 25%, up to 80% at +16), on top of the Power rarity bonus (the rarity bonus raises both diamond and netherite, with diamond always the more common rare ore and netherite the rarer one: e.g. Netherite Axe shows Diamond 6.9% / Netherite 2.6% with no enchant, and Diamond 12.5% / Netherite 5.0% with Power +16; rod +0.6% goldenfish per point). A doubled mine doubles every ore in that haul and a doubled catch doubles the fish count of the same species; results show `✨ DOUBLE HAUL ×2!`. `Durability` books restore an axe or rod to full via `.enchant axe itemIndex bookIndex` and add +20 max durability. `.inventory` shows Power enchant and its Double Haul chance. Enchant levels cap at **+16**: once a stat reaches +16, applying another book of that type is refused with a max-level message and the book is **not consumed** (you can still enchant other stats on that item).
- Fish species and prices: fish 35$, salmon 60$, tuna 120$, pufferfish 250$, rarefish 400$, shark 900$, goldenfish 3000$. `.fish` has **no cooldown**. Rods have durability like axes: a miss wears 3 durability, PERFECT wears 2; when durability hits 0 the rod breaks and is removed (no catch that time).
- `.mine`/`.fish` use a fun bar UI with a live countdown, sweet-spot zone, combo streak, and flavor text on perfect hits. Free to play, no money spent, miss = smaller reward only. **`.mine` has a 5-second per-user cooldown (`config.mineCooldown`)**: spamming it during the cooldown opens no bar, and the bot replies “`.mine` is on cooldown. Wait **Xs**.” at most once per cooldown window (so it doesn't flood chat). You can also only have **one open mining bar at a time** — a second `.mine` while your bar is still showing gets “Finish your current ⛏️ mining bar first”. `.fish` and every other game command keep the 2-second spam cooldown, and `.fish` also allows only one open fishing bar per player.
- Material sell prices: dirt 20$, stone 50$, sand 30$, copper 70$, iron 200$, **gold 1200$**, diamond 6000$, netherite 11000$ each.
- **Every Thursday and Saturday (24h)**: double everything mined/fished and double sell prices. During a **mining event** the ⭐ `special` ore is unlocked and rare ore odds are boosted (base per roll: 💎 diamond ~10%, 🟣 netherite ~4%, ⭐ special ~15% vs normal 2%, 0.5%, 0% — higher with axe tier, power and Luck), and a special ore is **guaranteed at least every 4 event mines**. `.mine` shows your live rare-ore percentages per roll plus how many mines until the guaranteed special, and flags rare finds / SPECIAL ORE in the result. Admins can override it at any time in the admin panel Events tab (Discord `.event` is view-only). Besides mining and fishing, the panel can start two manual-only events: **🏪 Passive income event** (every `.collect` payout ×the event multiplier) and **💱 Sell price event** (every material and fish sell price ×the event multiplier; stacks with the mining/fishing event multipliers). All events share the panel multiplier and optional auto-end timer; `Auto` resets an event to its schedule (mining/fishing: Thu & Sat; income/sell: off).
- Higher axe tiers are stronger and drop more **per mine**: iron 2–3, gold 3–5, diamond 5–8, netherite 8–10 total materials. Diamond and netherite stay the rarest ores. Blocks (stone/dirt/sand/gravel), coal, copper, silver and gold are back in the loot table. Doubling only runs Thursday/Saturday.
- `.durability axe|rod name|#` adds +20 max durability and fills it: iron/gold 3500$, diamond 25000$, netherite 40000$. Netherite Axe now costs 200000$, Netherite Rod 180000$.
- `.minelb` shows the weekly mining leaderboard (score = mines × 100 + mined value). Every Sunday 00:00 UTC the #1 gets 95000$ (paid from the casino-bankroll treasury) and all banks over the configured minimum pay the weekend bank tax (removed from circulation). The tax is set in `/admin` → Economy: **Percent** mode takes a chosen % (1–50) of every qualifying bank, **Exact amount** mode takes a fixed $ amount from every qualifying bank (never more than the balance).
- **Passive income (minted, never touches the casino treasury):** *5× income buff (rateV 2)* — every base rate below is 5× the original value, so payback is ~110–310h instead of ~550–1,540h. Active players' existing businesses/pets/houses/farms/properties are scaled once at startup by `migratePassiveRates()` in `src/db.js` (entries carry `rateV: 2` so it never scales twice).
  - **One slot each** for `business`, `pet`, `house`, `farm`. Each tier is a shop item: businesses Lemon Stand 50k (300$/h) → Coffee Shop 120k (700$/h) → Diner 300k (1,650$/h) → Restaurant 700k (3,600$/h) → Hotel 1.5M (7,250$/h) → Mega Mall 3.5M (15,500$/h); pets Cat 25k (150$/h) → Wolf 35k (200$/h) → Fox 50k (325$/h) → Turtle 60k (400$/h) → Hawk 80k (500$/h) → Dragon 150k (900$/h) → Phoenix 400k (2,250$/h) → Griffin 800k (4,000$/h); houses Cottage 80k (450$/h) → Townhouse 200k (1,150$/h) → Villa 600k (3,250$/h) → Mansion 1.5M (7,500$/h) → Estate 4M (19,000$/h); farms Farm Plot 45k (375$/h) → Hydroponic 150k (1,300$/h) → Orchard 400k (3,500$/h) → Ranch 1M (8,000$/h). Buying a new tier of the same slot replaces the old one.
  - **Upgrades:** every business/pet/house/farm and property has **Lv 1–5**. Each level adds **+40% of the base rate**; upgrading from level L costs **60% of base price × L** (deducted from your cash and paid into the casino treasury, so it is not free and not burned). `.upgrade business`, `.upgrade pet`, `.upgrade house`, `.upgrade farm`, `.upgrade property <name|#>`. `.sellpassive all` (or `.sellpassive business|pet|house|farm`) sells a passive slot for **55%** of everything invested, same as properties.
  - **Properties (multi-slot, max 8):** bought from the shop or `.buyproperty <name|#>`: Studio Apartment 200k (650$/h), Corner Cafe 500k (2,000$/h), Artisan Bakery 1M (4,750$/h), Warehouse 2M (11,500$/h), Grand Hotel 5M (32,500$/h), Shopping Mall 12M (90,000$/h), Luxury Villa 24M (200,000$/h), Private Island 60M (550,000$/h). Upgradable to Lv 5 like the other slots. `.sellproperty <name|#>` sells for **55%** of everything invested (base price + upgrades) and removes it from the slot.
  - **Hourly totals:** best single slot each (Mega Mall + Griffin + Estate + Ranch) = **46,500$/h** at Lv 1, **120,900$/h** at Lv 5. All 8 properties one-of-each = **891,400$/h** at Lv 1, **2,317,640$/h** at Lv 5. 8× Private Island = **4,400,000$/h** at Lv 1, **11,440,000$/h** at Lv 5.
  - `.collect` pays every full hour since the last collect and shows a per-item breakdown; when nothing is ready it lists each source with a **next in Xm** timer. `.income` shows all owned sources, levels, hourly total, what is ready now, next payout and upgrade costs. `.properties` (and `.prop`) posts the rendered **Properties & Assets card** (`renderPropertiesCard` in `src/card-render.js`, pure Node, no dependencies): header with live `PASSIVE INCOME` pill, Businesses / Pets / Houses / Farms / Properties & Real Estate tiles with real names, green `+$X/h`, counts and `Lv.N`, plus the embed footer with hourly total + ready to collect; only owned assets are listed and the height follows the content. `.inventory` / `.inv` posts the rendered **Inventory card** (`renderInventoryCard` in `src/card-render.js`, pure Node, no dependencies) as a **direct PNG attachment** (1072 px wide = 1040 px card + 16 px margins, dynamic height), outside any embed so Discord shows it full width. Larger type/padding/icons: EQUIPPED pill with the real equipped axe + rod, 5-column material tiles (all 19 materials, 12 ores + 7 fish; **x0 tiles hidden by default**) with live counts, Axes & Rods cards with durability bars (green full / purple worn Netherite / amber-red low) and enchant pills incl. the Power Double Haul %, Enchanted Books grid (5 columns), and Items & Perks with live Insurance / Bank Protection timers. Under the image: a **Show All / Hide Empty** button (re-renders the original message; owner-locked) and a **StringSelectMenu** listing owned materials — picking one replies privately (ephemeral) with the item's icon, full name, rarity, quantity, per-unit sell price and `.sell <material> <amount>` example. Button edits are a **single clean in-place edit**: `interaction.update` always sends `attachments: []` (plus `embeds: []`) alongside one fresh `files: [inventory-<timestamp>.png]` attachment, so old images are removed and the message keeps one header line (`Inventory — X/19 materials shown`) and one PNG. Icon art: `assets/cards/icons` (70 PNGs — 49 from the user's sheets, 4 farms, 2 headers, 15 materials); tests: `node tools/test-card-render.js`. Both commands fall back to their old text embeds if rendering fails. `.bal` / `.balance [@user]` posts the classic breakdown embed: text lines (Cash, Bank, Net worth, Properties, Passive income, Hourly income, Bank protected), Liquid / Property resale / Passive resale fields and the animated night-island pixel-art banner (`assets/bal-banner.gif`: 1200×420 looping GIF89a, 12 frames ≈1.3s — rippling lake + wobbling reflections, flowing waterfall, twinkling stars, drifting fireflies; generated from the reference art `assets/bal-banner-src.png` by `node tools/make-bal-banner.js`, with `assets/bal-banner.png` as the static frame-0 fallback). `renderProfileBanner()` / `renderProfileBannerPNG()` in `src/profile-card.js` load and cache those assets; if the GIF asset is missing or unreadable `.bal` falls back to the PNG. `.profile [@user]` posts the rendered **profile card** (900×620 PNG): big circular avatar with gold ring + username on top, Rank / Total earned pills with comfortable gaps, title / ECONOMY PROFILE subtitle, a 7-day weekly activity graph, and six padded stat tiles (Tile 256×150, grid gap 26×24) for Cash, Bank, Net worth (highlighted), Properties, Passive income and Hourly income. Net worth = cash + bank + property resale + passive resale (55% each). Avatar is fetched from Discord; if it fails the card falls back to initials.
- **Grow House (crime-tycoon idle game, all fictional & abstract — timers, coins, XP, DB rows only):** runs on the same wallet as the rest of the bot (**cash + bank**; `.balance` shows both). Rewards are **minted**, purchases/upgrades/fines are **burned**, and nothing touches the casino treasury. Start with `.grow` — it posts your **hideout card** (an original pixel-art PNG rendered in code by `src/grow-card.js`: isometric hideout room showing your equipped cosmetics, grow plots, crew, level bar and HUD chips). `.hideout` / `.card` posts the card on its own, and `.design` attaches it with your bonuses. Data lives in `grow_*` tables (`src/grow-store.js`, `src/grow-game.js`, `src/grow-content.js`, `src/grow-commands.js`).
  - **Grow & sell:** `.products [page]` `.plant <product> [n]` `.plots` `.harvest` `.stock` `.sellstock <product|all> [qty]`. 20 fictional products (Green Leaf 10$, 2m, 12$/unit → Eclipse Extract Lv70, 100k$, 95m, 22k$/unit), 1–8 plots unlocked at Lv 1/5/10/18/28/38/50/60, use-based product **mastery Lv 0–10** (+2% yield & price per level). Every plant shows a **timer**: how long it has been running, total grow time, a progress bar and how much time is left — on the hideout card (countdown pill + bar above each pot), in `.plots`, and in the `.grow`/`.hideout` embeds.
  - **Basement view:** `.hood` (alias `.basement`) — posts the **basement card** (pixel-art concrete basement rendered by `renderBasement` in `src/grow-card.js`: boiler, pipes, stock shelves with jars that reflect your stock, plants with countdown pills + growth bars, crew) and a dashboard (plants with running/left timers, stock, fronts accruing, courier routes, orders, crew, heat, net worth). Nothing refreshes automatically: the message carries a **🔄 Refresh button** — click it to rebuild the snapshot (timers, heat, fronts, routes, orders, wallet, card picture) on demand. Only the player who opened the view can press it (others get a private hint). In the auto-cleanup channel the command message is removed but the basement message stays so the button keeps working.
  - **Customer orders:** `.orders` `.serve <#>` — 3 rotating buyers, ×1.15–1.90 price, 35–70m expiry.
  - **Hideout:** `.design` `.cosmetics` `.buycosmetic <id|#>` `.equipcos <id|#>` — 20 cosmetics across walls/floors/furniture/lighting/theme with small capped bonuses (sell/grow/yield/heat/raid).
  - **Delivery routes:** `.routes` `.dispatch <route|#>` `.deliveries` — 8 fictional cities (10m/350$ → 24h/150,000$), 1–4 courier slots by level.
  - **Crew:** `.crew` `.recruit` `.train <#>` — max 12, Common 60% / Rare 27% / Epic 10% / Legendary 3%, six abilities (grow/yield/heat/raid/sell/route), Lv 1–10.
  - **Front businesses:** `.fronts` `.buyfront <name|#>` `.upgradefront <name|#>` `.collectfronts` — 7 passive fronts (Laundromat → Marina), offline cap 6h (+2h/level), Lv 1–5.
  - **Heat & raids:** `.heat` `.notices` — selling/harvesting/serving raise heat (decays 0.65/min); above 55 heat every sale/harvest can trigger a raid (up to 32% at 100) that confiscates 30% of stock and fines 8% of coins (+100/level), then heat drops to 20. Crew/hideout reduce heat gain and raid chance.
  - **Co-op:** `.coop` `.coop invite @user` `.coop accept` `.coop leave` `.coop kick @user` — a fresh partner's wallet and empty operation merge into the leader's; an established partner keeps their own profile and is linked as partner. Leaving/kicking a merged partner detaches them into a fresh solo operation (their economy wallet becomes its coins).
  - **Leaderboards:** `.glb` (global net worth), `.slb` (server net worth), `.soldlb` (total sold), `.levellb` (level).
  - **Season pass:** `.pass` `.pass premium` `.pass claim` — monthly 20-tier pass, free coin track + cosmetic-only premium track (25,000$ coins + titles at tiers 5/10/15/20), pass XP from harvesting/selling/orders/routes/fronts.
  - **Guide:** `.guide [1-8]` (aliases `.tutorial`, `.howto`) — 8-page in-Discord walkthrough from 0$ start to Lv 100 endgame; full written version in `GROW_HOUSE_TUTORIAL.md`.
  - Economy `.daily`/`.streak`, `.lb`, `.sell` (materials), `.equip` (gear), `.shop`/`.buy` are unchanged.
- **Casino games (random per-round odds):** `.coinflip`, `.dice`, `.gamble` and `.slots` roll a fresh win chance every round inside a medium band, so the odds are never the same twice and the payout stays below the stake on average (house edge protected):
  - `.coinflip` — 45–52% win chance, ×1.9 payout
  - `.dice` — 42–49% win chance, 5% tie (stake returned), ×1.9 payout
  - `.gamble` — 40–55% win chance; winning tier rolled per round ×1.2 / ×1.6 / ×2.5
  - `.slots` — 35–50% win chance; pair ×1.7, triple ×8, 💎 triple ×22
  The rolled win chance is kept hidden from players (not shown in messages). `.roulette` keeps its standard wheel odds.
  Rolls use OS cryptographic randomness and are independent each round. A per-player streak guard lowers the win chance after consecutive wins (up to −12%) and raises it slightly after consecutive losses (+6% max, never above the game's cap), so "win small twice then `.gamble all`" cannot ride a guaranteed hot streak. Streaks are stored in the DB across restarts.
- **`.pray` (timed luck boost):** `.pray gamble`, `.pray dice`, `.pray slots` or `.pray coinflip` blesses that game for **15 minutes**: your win-chance roll gets **+15%**, but the final chance is always clamped to the game's break-even max (coinflip 52%, dice 49%, slots 50%, gamble 55%) — so pray raises low/penalised rolls up to the cap and can **never** make the expected value positive (no praying money printer). When the 15 minutes end the boost expires and odds go back to normal. One active boost per game per player; running `.pray` with no game lists your active boosts and expiry countdowns. Result messages show `🙏 Pray boost: +15% win chance — X left` while it is active. Stored in the settings table so it survives restarts, expires on its own by timestamp.
- `.slots`, `.dice`, `.gamble` accept any bet from 100$ upward. `special` ore only spawns during a mining event (Thursday/Saturday or admin-forced). Doubling applies only during that event — to mined materials, fish, and sell prices; Luck enchants work normally every day.
- `.equip` and `.repair` accept a name/tier or an index (e.g. `.equip axe iron`, `.repair iron axe`).
- Pets in shop: Cat, Wolf, Fox, Turtle, Hawk, Dragon, Phoenix, Griffin — used by `.petbattle`.
- **Casino-bankroll treasury (prize pool):** the server treasury is the **casino bankroll** (seeded with **1,000,000$** after the full reset). Losing bets and gambles (slots, dice, roulette, coinflip, gamble, PvP pots, lottery tickets, raid entries, auction bids — net of refunds/pots) flow **into** it; gambling wins and **event prizes** (the weekly 95,000$ mining leaderboard prize and future event prizes) are paid **from** it. Normal rewards — `.mine`, `.fish`, `.sell`/`.sellall`, `.beg`, `.crime`, `.quest`, `.streak`, `.collect`, `.daily`, `.work`, `.quiz`, drops and voice — are **minted** and never reduce the pool. Passive **upgrades** (business/pet/house/farm/property) are deducted from cash and **paid into the treasury**; shop purchases, repairs, durability/title/nickname fees, taxes and fines are **burned** (removed from circulation). `.gift`/`.give money` between players is neutral (no money created or destroyed).
- **Betting & reserve rules:** bets require the treasury to be able to cover the maximum possible win **and** that worst-case payout may cost at most **`bankrollRiskPercent` % of the treasury per bet** (`config.bankrollRiskPercent`, default **10%**, 1–50 editable in `/admin` → Treasury → Bank settings → Max payout per bet / Economy settings). So `eco.maxBet(maxMult) = floor(treasury × risk% / (maxMult − 1))`: at a 1,000,000$ treasury a coinflip/dice max bet is 111,111$ (not 1.11M$) and a slots max bet is 4,166$ — one lucky whale bet can never zero the casino; max bets shrink automatically as the bank shrinks. Bets over the limit get `That bet is over the bankroll limit right now. Max bet is X.` Payouts that are part of a wager (win, push/tie refund, duel pot, raid/auction settlement, lottery jackpot, weekly/event prize) come from the pool; PvP pots, raid entry/prize and auction bid/sale are treasury-neutral (entry fees fund the payout). Admins can switch modes, adjust limits/reserves and add/remove treasury funds in the admin panel (`/admin` → Treasury); Discord admin commands are view-only. **Paying players from the treasury is only possible from the password-protected admin panel** (`/admin` → Treasury → Pay from treasury); Discord commands cannot pay from the treasury, and `.sell` prices are fixed (no longer scaled by the reserve). If the pool runs dry, refill it from `/admin` → Treasury → Add to treasury.
- `.rob @user` has a 1h cooldown **per target** — rob one user, then another immediately.
- `.bankrob` has a 2h cooldown, a **50/50 success chance**, and steals **10–50%** of the bank on success.
- **Bank Protection (3d)** is in `.shop` for 10000$ — blocks all `.bankrob` attempts on your bank for 3 days.
- Voice rewards: **$300 at 30 min**, **+$1,000 at 1 hour** per session.
- Phase 6 (Discord Activity 2D game) is intentionally **not included** — parked for later.

## Browser control panels

- **Chat panel:** open the Railway service domain (`/`) in a browser. Enter `PANEL_PASSWORD` **and your Discord user ID** (must be listed in `OWNER_IDS`), pick any channel, and type a message — it is posted as the bot. You can paste a GIF/image URL or attach a file, and mention recent users from the dropdown. The token never reaches the browser. Only the owner ID is allowed.
- **Admin panel:** open `<railway-domain>/admin` and unlock with `PANEL_PASSWORD` **and the owner Discord ID**. Tabs: **Overview** (treasury, money supply, 24h flows, richest players, live event status), **Events** (instant On/Off/Auto toggles for ⛏️ mining, 🎣 fishing, 🏪 passive income and 💱 sell prices, with shared multiplier and optional auto-end timer; "All" row controls every kind), **Treasury** (treasury add/remove/pay, tax all, lottery draw, mode, overdraft limit, target reserve, ledger, **🏦 All players — wallets, banks & assets** — every account (not just bank holders) with bank, cash, assets and net worth = the `.lb` value, sorted by net worth or bank/cash/assets, searchable, click Open to edit), **Economy** (edit daily/work/gamble/weekly/tax/bank values, sell prices, shop prices), **Players** (search by ID/name, sort by net worth/assets/cash/bank/$/h/name — net worth is the `.lb` value: cash + bank + 55% resale of owned properties/passives, shown with an Assets column; quick give/take cash, cooldowns, jail/unjail; **Open** any player for the full editor), **Announce** (send an embed to any channel; optional tag of every player with bank/cash/total above $X — large groups are split across messages of 60 tags each with a live preview of how many players/messages), **Logs** (filters by user/action/transaction type: full player activity log of every command, every money transaction, and the admin audit), and **Backup** (download a JSON snapshot). The panel uses a dark navy/gold console layout: icon sidebar, sticky status bar (treasury, supply, bank mode, live events), card sections with stat tiles, styled tables, a slide-over player editor, toast notifications and a responsive mobile layout. Every admin action is written to the `admin_log` table.
- **Full player editor (Players → Open):**
  - **Money:** give cash, take cash, set exact cash; give bank, take bank, set exact bank. Give mints from nowhere, take burns, set adjusts the difference — none of them touch the casino treasury. The Grow House coin mirror is kept in sync.
  - **Items:** give/take any material, consumable (loot box, key), axe tier, rod tier, or enchant book (choose book level 1–16). One-click ✕ on any owned material/consumable/book removes it; axe/rod rows let you set durability and Luck/Power/Critical levels (0–16), equip, save, or delete.
  - **Passives & properties:** see all slots (business/pet/house/farm) and every property with level and $/h; set any level 1–5, remove any passive/property, or give any passive from the shop by slot and level (business/pet/house/farm replaces the slot; properties add, max 8).
  - **Account:** set/clear title, jail (minutes), unjail, insurance (minutes, 0 = off), reset cooldowns, toggle drop DMs, reset stats, and full reset (wipes wallet, inventory, passives, properties, stats, cooldowns and Grow House progress).
  - Also shows net worth, $/h, Grow House level, and the player's last transactions and last activity commands.

See `ECONOMY_BOT_GUIDE.md` for the permission checklist and teaching notes for your friend.
