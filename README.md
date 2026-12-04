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
ADMIN_ROLE_ID=your_admin_role_id
OPENAI_API_KEY=            # optional, for .ask
PANEL_PASSWORD=            # password for the browser chat control page
DB_FILE=./data/economy.db
```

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

**Core:** `.help` `.balance`/`.bal` [@user] `.daily` `.work` `.donate @user amt` `.leaderboard`/`.lb` `.lb weekly` `.stats` `.history` `.wallet`

**Earn:** `.beg` `.fish` `.mine` `.crime` `.rob @user` `.bankrob @user` `.quest` `.streak flag|box` `.voice`

**Gamble:** `.coinflip amt` `.gamble amt|all` (100–100000$) `.duel @user amt` / `.duel` (accept) `.lottery buy` `.lottery draw` (admin)

**Bank:** `.deposit`/`.dep` `amt|all`, `.withdraw`/`.wit` `amt|all`, `.tax %` (admin), `.treasury` / `.treasury give @user amt` (admin)

**Shop:** `.shop` `.buy name|number` `.craft diamond|netherite` `.sell material amt` `.sellall` `.inventory` `.buyrole @role` `.open`

**Gear:** `.equip axe|rod name|#` `.repair name|#` `.combine # #` `.upgrade axe|rod name|#` `.enchant kind item book` `.inventory`/`.inv`

**Passive:** `.collect` `.title text` `.nickname text` `.gift @user amt` `.give @user money|material|item amt`


**Games:** `.slots amt|all` `.dice amt` `.roulette red|black|number amt` `.rps @user rock|paper|scissors amt` `.flagquiz` `.treasure` `.raid` `.tournament` `.tournamentpay` (admin) `.petbattle @user amt` `.auction axe|rod|book # price` `.auctions` `.bid # amount`

**Other:** `.say [channel] message` (admin, sends as the bot — mentions and GIF attachments work), `.ask question`, `.notify`

---

## Notes

- Drops run automatically every **1–2 minutes** in `GENERAL_CHANNEL_ID`, alternating pirate box / flag.
- Only one drop is live at a time; each lasts **60s**. Unclaimed drop messages are deleted.
- Pirate codes are **4 characters** (uppercase, lowercase, digits). First to type the code wins.
- Flag names work in **English or Arabic**, with or without a dot (e.g. `france`, `.france`, `تركيا`). Meme aliases work too: `.trump` (USA), `.crips` (USA), `.shawarma`/`.tea`/`.mbc4` (Turkey), `.pizza` (Italy), `.sushi` (Japan), etc.
- Flag and box streaks are separate; `.streak flag` / `.streak box` pays **1.3% of those 5 wins' total** at 5.
- Everyone starts with **0$** — money must be earned. Shop prices are **10x** the old values.
- In `#chat` (1476370453722300609), **every command and bot reply** self-deletes after 5s — except `.shop`, which stays until `.buy <number>` is used, then both `.shop` and `.buy` are deleted. In `#commands` (1476395143417434254), messages stay normal.
- `.daily` pays **700–2000$** (24h), `.work` pays **500–1200$** (1h).
- Craft axes with `.craft diamond` (300 diamond) or `.craft netherite` (500 netherite); diamond/netherite mining is now rarer.
- `Luck` books boost ore rarity/rare-fish chance and guarantee at least one 2+ diamond/netherite hit every 10 mines. `Durability` books restore an axe to full via `.enchant axe itemIndex bookIndex`.
- Fish species and prices: fish 35$, salmon 60$, tuna 120$, pufferfish 250$, rarefish 400$, shark 900$, goldenfish 3000$. `.fish` has **no cooldown**.
- `.mine`/`.fish` use a fun bar UI with a live countdown, sweet-spot zone, combo streak, and flavor text on perfect hits. Free to play, no money spent, miss = smaller reward only. A 2-second per-user cooldown on `.mine`, `.fish` and every game command prevents double-start glitches.
- Material sell prices: dirt 20$, stone 50$, sand 30$, copper 70$, iron 200$, **gold 1200$**, diamond 6000$, netherite 11000$ each.
- **Every Thursday and Saturday (24h)**: double everything mined and double sell prices. Force-test with env `FORCE_MINING_EVENT=1`.
- Higher axe tiers are stronger and drop more **per mine**: iron 2–3, gold 3–5, diamond 5–8, netherite 8–10 total materials. Diamond and netherite stay the rarest ores. Blocks (stone/dirt/sand/gravel), coal, copper, silver and gold are back in the loot table. Doubling only runs Thursday/Saturday.
- `.durability axe name|#` adds +20 max durability and fills it: iron/gold 3500$, diamond 25000$, netherite 40000$. Netherite Axe now costs 200000$, Netherite Rod 180000$.
- `.minelb` shows the weekly mining leaderboard (score = mines × 100 + mined value). Every Sunday 00:00 UTC the #1 gets 95000$ and all banks over 10000$ pay a random 1–10% weekend tax into the treasury.
- `.slots`, `.dice`, `.gamble` accept any bet from 100$ upward. `special` ore only spawns during the Thursday/Saturday double event. Doubling applies only during that event — to mined materials, fish, and sell prices; Luck enchants work normally every day.
- `.equip` and `.repair` accept a name/tier or an index (e.g. `.equip axe iron`, `.repair iron axe`).
- Pets in shop: Cat, Wolf, Fox, Turtle, Hawk, Dragon — used by `.petbattle`.
- Server treasury collects `.tax`, all jail fines, and **every losing bet** (coinflip, gamble, slots, dice, roulette, duel, RPS, pet battles). Admins can pay out with `.treasury give @user amt`.
- `.rob @user` has a 1h cooldown **per target** — rob one user, then another immediately.
- `.bankrob` has a 2h cooldown, a **50/50 success chance**, and steals **10–50%** of the bank on success.
- **Bank Protection (3d)** is in `.shop` for 10000$ — blocks all `.bankrob` attempts on your bank for 3 days.
- Voice rewards: **$300 at 30 min**, **+$1,000 at 1 hour** per session.
- Phase 6 (Discord Activity 2D game) is intentionally **not included** — parked for later.

## Browser chat control panel

Open the Railway service domain in a browser. Enter `PANEL_PASSWORD`, pick any channel, and type a message — it is posted as the bot. You can paste a GIF/image URL or attach a file, and mention recent users from the dropdown. The token never reaches the browser.

See `ECONOMY_BOT_GUIDE.md` for the permission checklist and teaching notes for your friend.
