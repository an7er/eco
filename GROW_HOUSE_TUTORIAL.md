# 🏠 Grow House — Full Player Guide (Start → End)

Grow House is a fictional, abstract crime-tycoon idle game that runs **on top of the economy bot's normal wallet**. Your `.balance` is your coin purse: everything the game earns is minted into it, everything it costs (seeds, upgrades, crew, cosmetics, front businesses, pass premium, raid fines) is burned from it. The casino treasury is never touched, and nothing in the game is real-world — it's all timers, coins, XP and database rows.

> In Discord, the same guide is available as **`.guide [1-8]`** (`.tutorial`, `.howto`). Each page covers one section below.

---

## 1. Starting from zero (0$ → first harvest)

New players start with **0$**. The game gives you a free route, and the regular economy gives free money that lands in the same wallet:

| Source | Pays | Cooldown / time |
| --- | --- | --- |
| `.daily` (economy) | 700–2,000$ | 24h |
| `.work` (economy) | 500–1,200$ | 1h |
| `.beg` (economy) | 50–250$ | 1h |
| `.dispatch riverside` → `.deliveries` (Grow House) | 350$ + 40 XP | **free**, 10 min |

### Your first 10 minutes

| Step | Command | What happens |
| --- | --- | --- |
| 1 | `.grow` | Opens your operation and posts your pixel-art hideout card (every plot shows a countdown + progress bar) |
| 2 | `.plant green leaf` | Plants on all free plots (1 at Lv 1) — 10$ per plot, ready in **2 min** |
| 3 | `.plots` | Shows each slot's timers: ran / total, progress bar, time left (⏳ → ✅ READY) |
| 4 | `.hood` | **Live basement view** — picture + auto-updating dashboard with moving progress bars and interactive buttons (`.hood stop` pauses) (see §2.11) |
| 5 | `.harvest` | Adds 2–4 Green Leaf to stock, gives mastery XP + pass XP |
| 6 | `.sellstock all` | Sells at 12$/unit → **24–48$**, gives level XP + heat |
| 7 | `.orders` → `.serve 1` | If a buyer wants your stock: ×1.15–×1.90 price and more XP |
| 8 | `.dispatch riverside` | Repeatable free 10-minute run → 350$ + 40 XP |

Repeat steps 2–7. **First goals:** Level 2 (80 XP), then **Level 5** (2nd plot + Purple Haze + Laundromat front).

### How XP works

- **Level-up cost:** `80 × level^1.55` XP for the next level. Lv 1→2 = 80, Lv 2→3 = 234, Lv 3→4 = 439, Lv 4→5 = 666, Lv 5→6 = 969, … Lv 30 = 15,582, Lv 50 = 34,394, Lv 70 = 57,941, Lv 99→100 = 100,714. **Max level = 100** (3,899,287 total XP).
- **Sources:** selling = product XP × qty × 0.5 · serving an order = product XP × qty × 0.6 · routes = flat XP. Harvesting gives no level XP (it gives mastery and pass XP).
- Level-ups unlock products, plots, routes, front businesses and courier slots — see the timeline in §8.

---

## 2. The 11 systems

### 2.1 Grow & sell
- `.products [1|2]` lists all 20 products; `.plant <product> [how many]` plants (no number = fill every free plot, a number = only some).
- `.plots` → `.harvest` (collects every ready plot) → `.stock` → `.sellstock <product|all> [qty]` (aliases `.sellprod`, `.ssell`). `.sell` stays the economy materials sell.
- **Plots:** 1 at start, then 2 at Lv 5, 3 at Lv 10, 4 at Lv 18, 5 at Lv 28, 6 at Lv 38, 7 at Lv 50, 8 at Lv 60.
- **Grow time:** product time ÷ (1 + grow bonus, cap +25%).
- **Yield per plot:** random(yieldMin–yieldMax) × (1 + yield bonus, cap +15%) × (1 + 2% × mastery), minimum 1.
- **Mastery (per product, Lv 0–10):** +2% yield and +2% sell price per level. XP: harvest +6 per plot, sale +2 per unit, order +3 per unit. Level cost: 100, 200, 300 … 1,000 mastery XP (5,500 total). Stick with a product to build mastery — it becomes permanently better.

| Tier | Product | Unlock | Seed | Time | Yield | Price | XP | Heat |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Green Leaf | Lv 1 | 10$ | 2m | 2–4 | 12$ | 6 | 0.4 |
| 2 | Emerald Bud | Lv 2 | 25$ | 3m | 3–5 | 18$ | 10 | 0.5 |
| 3 | Frost Mint | Lv 3 | 45$ | 4m | 3–6 | 26$ | 14 | 0.6 |
| 4 | Purple Haze | Lv 5 | 80$ | 5m | 4–6 | 40$ | 20 | 0.8 |
| 5 | Amber Resin | Lv 7 | 140$ | 6m | 4–7 | 62$ | 28 | 1.0 |
| 6 | Blue Crystal | Lv 9 | 240$ | 8m | 5–8 | 95$ | 38 | 1.2 |
| 7 | Velvet Night | Lv 12 | 420$ | 10m | 5–9 | 150$ | 52 | 1.5 |
| 8 | Solar Flare | Lv 15 | 700$ | 12m | 6–10 | 230$ | 70 | 1.8 |
| 9 | Red Dust | Lv 18 | 1,100$ | 15m | 6–11 | 340$ | 90 | 2.1 |
| 10 | Crystal Dawn | Lv 22 | 1,800$ | 18m | 7–12 | 520$ | 118 | 2.4 |
| 11 | Golden Haze | Lv 26 | 2,900$ | 22m | 7–13 | 780$ | 150 | 2.8 |
| 12 | Silver Mist | Lv 30 | 4,500$ | 26m | 8–14 | 1,150$ | 190 | 3.1 |
| 13 | Midnight Oil | Lv 34 | 6,800$ | 30m | 8–15 | 1,650$ | 235 | 3.4 |
| 14 | Royal Jelly | Lv 38 | 10,000$ | 36m | 9–16 | 2,400$ | 290 | 3.8 |
| 15 | Neon Nectar | Lv 42 | 15,000$ | 42m | 9–17 | 3,500$ | 350 | 4.1 |
| 16 | Phantom Bloom | Lv 46 | 22,000$ | 48m | 10–18 | 5,000$ | 420 | 4.5 |
| 17 | Ruby Sap | Lv 50 | 32,000$ | 56m | 10–20 | 7,200$ | 500 | 4.9 |
| 18 | Gold Powder | Lv 55 | 47,000$ | 66m | 11–22 | 10,500$ | 600 | 5.4 |
| 19 | Cosmic Dust | Lv 60 | 68,000$ | 78m | 12–24 | 15,000$ | 720 | 5.9 |
| 20 | Eclipse Extract | Lv 70 | 100,000$ | 95m | 13–27 | 22,000$ | 880 | 6.5 |

### 2.2 Customer orders
- `.orders` shows up to **3 buyers**. Each wants one unlocked product at **×1.15–×1.90** base price, expires in **35–70 min**, then is replaced. Quantity: 1–5 (tiers 1–5), 1–3 (tiers 6–11), 1–2 (tiers 12+). Higher tiers are favoured.
- `.serve <#>` pays price × qty × mult × sell bonuses, gives **20% more XP** than a normal sale (×0.6 instead of ×0.5), less heat (heat × qty × 0.2 instead of × 0.35) and mastery +3/unit.
- **Tip:** keep a little stock of everything and serve the highest multiplier first.

### 2.3 Hideout & cosmetics
- `.cosmetics` → `.buycosmetic <id|#>` (buying auto-equips) → `.equipcos <id|#>` (swap owned items). `.design` shows your hideout, bonuses and attaches the card; `.hideout` / `.card` posts the pixel-art hideout card image (`.grow` attaches it too).
- **Bonuses apply for every cosmetic you own** (not just the equipped one) and stack with crew, under the caps: sell +25%, grow +25%, heat −25%, raid −30%, yield +15%, route +50%.
- Equipping only changes how the card looks (walls, floor, furniture, lighting, theme).

| Slot | Item | Price | Bonus |
| --- | --- | --- | --- |
| walls | 🧱 Peeling Brick | 3,000$ | sell +2% |
| walls | 🟪 Neon Panels | 25,000$ | sell +3% |
| walls | 🧵 Velvet Wallpaper | 80,000$ | sell +5% |
| walls | ⬛ Obsidian Planks | 250,000$ | sell +7% |
| floors | ⬜ Concrete Floor | 2,000$ | — |
| floors | 🏁 Checkered Tile | 12,000$ | heat −2% |
| floors | 🧶 Persian Rugs | 60,000$ | heat −4% |
| floors | 🪞 Mirror Floor | 180,000$ | heat −6% |
| furniture | 🃏 Card Table | 5,000$ | grow +2% |
| furniture | 📺 Big Screen | 30,000$ | grow +3% |
| furniture | 🕹️ Arcade Cabinets | 90,000$ | grow +5% |
| furniture | 🍸 Chrome Bar | 220,000$ | grow +7% |
| lighting | 💡 Warm Bulbs | 4,000$ | raid −2% |
| lighting | 🔆 UV Lamps | 20,000$ | yield +2% |
| lighting | 🔦 Laser Rig | 75,000$ | yield +4% |
| lighting | 🌇 Sunset Lamps | 200,000$ | yield +6% |
| theme | 🛋️ Cozy Den | 15,000$ | sell +2% |
| theme | 🌃 Neon Underground | 60,000$ | heat −3% |
| theme | 🏛️ Mansion Vault | 150,000$ | grow +3% |
| theme | 💚 Emerald Empire | 400,000$ | sell +5% |

*(heat/raid bonuses reduce heat gain / raid chance; e.g. heat −4% multiplies heat gain by 0.96.)*

### 2.4 Delivery routes
- `.routes` → `.dispatch <name|#>` → `.deliveries` claims every finished run (works offline). **Free.** Coins scale with your route bonus; pass XP = route XP ÷ 12.
- Courier slots: **1**, +1 at **Lv 15, 30 and 45** (max 4). Keep them busy at all times.

| Route | Unlock | Time | Payout | XP |
| --- | --- | --- | --- | --- |
| Riverside | Lv 1 | 10m | 350$ | 40 |
| Old Town | Lv 4 | 30m | 1,000$ | 110 |
| Harbor Docks | Lv 8 | 1h | 2,400$ | 240 |
| Neon District | Lv 13 | 2h | 5,600$ | 480 |
| Desert Junction | Lv 19 | 4h | 12,500$ | 900 |
| Mountain Pass | Lv 26 | 8h | 29,000$ | 1,700 |
| Border City | Lv 35 | 12h | 62,000$ | 3,200 |
| Offshore Hub | Lv 45 | 24h | 150,000$ | 6,500 |

### 2.5 Crew
- `.crew` · `.recruit` · `.train <#>` — max **12** members.
- **Recruit cost:** 1,800$ × 1.12 per member you already own. All 12 cost **43,440$** in total.
- **Rarity on recruit:** ⚪ Common 60% · 🔵 Rare 27% · 🟣 Epic 10% · 🟡 Legendary 3%.
- **Six abilities** (one per role line, names change with rarity):

| Ability | What it boosts | Common → Legendary names |
| --- | --- | --- |
| ⏱️ grow | faster grow time | Backroom Chemist → Mix Master → Formula Chef → Grand Alchemist |
| 📦 yield | more yield per plot | Pack Runner → Stack Counter → Crate Boss → Warehouse Keeper |
| 🧊 heat | lower heat gain | Street Lookout → Rooftop Spotter → Signal Watcher → Ghost Eye |
| 🛡️ raid | lower raid chance | Corner Enforcer → Muscle → Vault Guard → Iron Boss |
| 💰 sell | higher sell price | Street Seller → Hustler → Broker → Kingpin's Voice |
| 🚚 route | higher route payouts | Getaway Driver → Courier → Wheelman → Phantom Rider |

- **Bonus per level:** Common +1.0% · Rare +1.4% · Epic +1.9% · Legendary +2.6% (Lv 10 = 10% / 14% / 19% / 26%).
- **Training cost:** rarity base (400 / 700 / 1,400 / 2,800$) × current level. Lv 1→10 totals 18,000 / 31,500 / 63,000 / 126,000$; Lv 10 is the cap.
- **Priority:** recruit early (each one helps), train epics/legendaries first, keep any 🧊/🛡️ crew if you farm high tiers.

### 2.6 Front businesses (offline passive income)
- `.fronts` → `.buyfront <name|#>` → `.upgradefront <name|#>` → `.collectfronts`.
- Each front earns offline up to its cap. **Lv 1–5:** +50% of base rate per level, +2h cap per level (6h → 14h). Upgrade cost = 80% × price × current level (Lv 1→5 total = 8× the price).
- Collecting gives pass XP = coins ÷ 500 (min 2).

| Front | Unlock | Price | Lv 1 rate | Lv 5 rate | Lv 1→5 upgrade cost |
| --- | --- | --- | --- | --- | --- |
| Laundromat | Lv 5 | 15,000$ | 120$/h | 360$/h | 120,000$ |
| Car Wash | Lv 10 | 40,000$ | 300$/h | 900$/h | 320,000$ |
| Vape Shop | Lv 15 | 90,000$ | 700$/h | 2,100$/h | 720,000$ |
| Pawn Shop | Lv 22 | 220,000$ | 1,600$/h | 4,800$/h | 1,760,000$ |
| Nightclub | Lv 30 | 550,000$ | 4,000$/h | 12,000$/h | 4,400,000$ |
| Casino Lounge | Lv 40 | 1,400,000$ | 10,000$/h | 30,000$/h | 11,200,000$ |
| Marina | Lv 50 | 3,500,000$ | 26,000$/h | 78,000$/h | 28,000,000$ |

All 7 at Lv 5 = **128,160$/h**, and a full 14h collection = **1,794,240$**.

### 2.7 Heat & raids (the risk system)
- `.heat` shows heat, decay, raid chance and your bonuses; `.notices` shows recent raid reports.
- **Heat gain** (× (1 − heat bonus), multiplier min ×0.2):
  - Harvest: product heat × 0.2 × min(qty, 10) per plot
  - Sale: product heat × qty × 0.35 (×0.85 when qty > 1)
  - Order: product heat × qty × 0.2
- **Decay:** **0.65 per minute**, online or offline (100 → 55 in ~69 min).
- **Raids** roll once after each `.harvest`, `.sellstock` or `.serve` (never on plant, routes, fronts, pass):
  - **Below 55 heat → 0% chance, completely safe.**
  - At 55+: chance = (heat − 55) ÷ 45 × **32%**, × (1 − raid bonus, cap −30%): 60 → 3.6% · 70 → 10.7% · 80 → 17.8% · 90 → 24.9% · 100 → 32.0%.
  - A raid **confiscates 30% of every stock stack** (rounded, at least 1 each) and fines `min(wallet, max(200$, floor(8% × wallet + 100$ × level)))`. Then heat drops to **20** and raids survived +1.
- **Tips:** keep heat under 55 while holding valuable stock; harvest/sell before going offline so a raid can't hit a full stock; heat cools while you're away; Grow House fines never touch `.bank`; get 🧊/🛡️ crew and Warm Bulbs/floor cosmetics if you farm high tiers.

### 2.8 Co-op
- `.coop` · `.coop invite @user` · `.coop accept` · `.coop leave` · `.coop kick @user`.
- **Fresh partner** (no sales, stock, crew or fronts yet): their wallet and empty operation **merge into the inviter's profile** — one shared wallet, level, stock, crew, fronts, hideout and plots. Total money is conserved.
- **Established partner:** both keep their own wallet and progress and are linked as partners (shown on `.grow` / `.coop`, grouped on the worth boards).
- `.coop leave` (either side) or `.coop kick @user` (leader only) ends it. A partner who was merged gets a **fresh solo operation** back, with their own economy wallet as coins; the leader keeps the merged operation.

### 2.9 Leaderboards
- `.glb` global net worth · `.slb` server net worth · `.soldlb` total items sold · `.levellb` level (top 10 each).
- **Net worth** = wallet + stock valued at base price. Co-op partners that share a profile appear once; established partners are grouped under the leader.

### 2.10 Season pass (cosmetic & coin rewards only — never power)
- `.pass` · `.pass premium` · `.pass claim` — monthly pass (resets on the 1st, UTC), **20 tiers × 150 pass XP = 3,000 pass XP** to max.
- **Pass XP from playing:** harvest +4 per plot · sale = XP ÷ 6 · order = XP ÷ 5 · delivery = route XP ÷ 12 · collecting fronts = coins ÷ 500.
- **Free track:** 550$ at T1, +250$ per tier → 5,300$ at T20. Total **58,500$**.
- **Premium track:** `.pass premium` costs 25,000$ → 1,000$ at T1, +400$ per tier → 8,600$ at T20. Total **96,000$** (net +71,000$) plus cosmetic titles at tiers 5, 10, 15, 20: **Haze Runner → Neon Baron → Shadow Tycoon → Eclipse Kingpin**. The highest unlocked title is applied automatically.
- `.pass claim` collects every reached tier on both tracks.

### 2.11 Basement view & plant timers (`.hood`)

- **Plant timers everywhere:** on the **hideout card** each growing pot shows a countdown pill (`M:SS`, or `1H35` over an hour) above a progress bar, and `OK` when ready. `.plots`, `.grow` and `.hideout` print the full line for every slot: how long it has been running (`ran 1m 48s / 4m 0s`), a 10-block progress bar + %, and how much time is left (`2m 12s left`) — or `✅ READY`.
- **`.hood`** (alias `.basement`) posts the **basement card** — a pixel-art concrete basement (boiler, pipes, stock shelves with jars reflecting your stock, hatch light, crew, plants with countdown pills + growth bars) — plus a **live dashboard** under it, grouped into field cards:
  - 🪴 every plot: animated `▰`/`░` bar with a moving `◆` runner, percent and time left (or READY / empty)
  - 🚚 couriers: animated progress bar, percent, time left and payout (or ARRIVED)
  - 🔥 heat: live bar + status pill (🟢 SAFE / 🟡 WARM / 🔴 RAID RISK) that also shifts the embed color
  - 📦 stock quantity, value and items
  - 🏪 fronts: level, ready amount vs cap, $/h and time until the cap
  - 🧾 orders: time left and whether you have enough stock to `.serve`
  - 👥 crew, wallet and net worth in the header
- **Live auto-refresh every 5 seconds:** a background ticker updates the dashboard embed (bars, countdowns, heat, fronts, routes, orders) so the loading lines visibly move on their own without clicking anything. The ticker stops after 30 minutes, on `.hood stop`, or if the message is deleted; the **🔄 Refresh** button forces an instant update while keeping the original picture attachment in place (so its link never expires; type `.hood` again for a freshly drawn picture). Each sub-menu button opens an ephemeral panel to play without typing commands.
- Only the player who opened the basement can press its Refresh button; anyone else gets a private "This basement belongs to someone else — type `.hood` to open your own." hint. Typing `.hood` again posts a new basement view. In the auto-cleanup channel the command message is removed but the basement message stays so the button keeps working.

---

## 3. Level → unlock timeline

| Level | Unlocks |
| --- | --- |
| 1 | Green Leaf, Riverside route, 1 plot, 1 courier |
| 2 | Emerald Bud |
| 3 | Frost Mint |
| 4 | Old Town route |
| 5 | Purple Haze · **2nd plot** · Laundromat front |
| 7 | Amber Resin |
| 8 | Harbor Docks route |
| 9 | Blue Crystal |
| 10 | **3rd plot** · Car Wash front |
| 12 | Velvet Night |
| 13 | Neon District route |
| 15 | Solar Flare · Vape Shop front · **2nd courier** |
| 18 | Red Dust · **4th plot** |
| 19 | Desert Junction route |
| 22 | Crystal Dawn · Pawn Shop front |
| 26 | Golden Haze · Mountain Pass route |
| 28 | **5th plot** |
| 30 | Silver Mist · Nightclub front · **3rd courier** |
| 34 | Midnight Oil |
| 35 | Border City route |
| 38 | Royal Jelly · **6th plot** |
| 40 | Casino Lounge front |
| 42 | Neon Nectar |
| 45 | Offshore Hub route · **4th courier** |
| 46 | Phantom Bloom |
| 50 | Ruby Sap · **7th plot** · Marina front |
| 55 | Gold Powder |
| 60 | Cosmic Dust · **8th plot** |
| 70 | Eclipse Extract |
| 100 | **MAX LEVEL** |

---

## 4. Roadmap: start → end

**Lv 1–9 · First steps (first 30–60 min)**
- Plant/harvest every 2–5 minutes, sell or serve orders, keep Riverside and then Old Town running nonstop.
- Lv 5: start Purple Haze when you can afford the seeds, buy the **Laundromat** (15,000$) for offline income, collect it each session.
- Buy `.pass premium` only once your income is comfortable; claim free pass tiers as you go.

**Lv 10–24 · Build the engine**
- 3rd plot at Lv 10, Car Wash front (40,000$), Vape Shop (90,000$) at Lv 15, Pawn Shop (220,000$) at Lv 22.
- Recruit 2–4 crew, train the best rarity; buy cheap cosmetics first (Peeling Brick 3k sell +2%, Card Table 5k grow +2%, UV Lamps 20k yield +2%).
- Upgrade Laundromat and Car Wash 1–2 levels each; start watching `.heat` once you sell Blue Crystal+.

**Lv 25–44 · Scale up**
- Nightclub at Lv 30 is the big offline earner; upgrade it and collect twice a day.
- 6–8 crew; mid hideout set (Arcade Cabinets, Persian Rugs, Laser Rig, Cozy Den/Neon Underground).
- Send Border City (12h) before bed/work; keep 3 couriers busy.

**Lv 45–69 · Tycoon**
- **Marina** at Lv 50 (Lv 5 = 78,000$/h) — the single biggest passive upgrade; upgrade it as soon as you can.
- 4th courier at Lv 45 for Offshore Hub runs (150,000$ + 6,500 XP each).
- Max your crew (train legendaries to Lv 10), buy the remaining cosmetics that boost your main product.
- 7th plot at Lv 50, 8th at Lv 60; products Gold Powder (55) and Cosmic Dust (60).

**Lv 70–100 · Endgame**
- Plant **Eclipse Extract** (Lv 70): 100k seed → 13–27 units × 22,000$ = **286k–594k$** per plot per harvest before bonuses — with max yield/grow/sell bonuses and 8 plots it's millions per cycle.
- Sell through ×1.9 orders when possible, keep heat under control, collect all 7 fronts at cap, run 4 Offshore Hub couriers.
- Grind the last levels to **Lv 100** (max level).

---

## 5. The "end" — 100% completion checklist

Grow House has no prestige/wipe; the "end" is completing everything:

- [ ] **Level 100**
- [ ] **8 grow plots** unlocked and working
- [ ] **All 20 products at Mastery 10**
- [ ] **12 crew, all Lv 10** (aim for Legendaries)
- [ ] **All 7 front businesses at Lv 5**
- [ ] **All 20 hideout cosmetics owned**
- [ ] **Season pass tier 20 + Eclipse Kingpin title**
- [ ] **#1 on `.glb` / `.slb` / `.soldlb` / `.levellb`**

After that the monthly season pass keeps resetting (claim it every month), the leaderboards keep running, and you can keep harvesting Eclipse Extract for fun. Nothing is ever wiped.

---

## 6. Command cheat sheet

| What | Command |
| --- | --- |
| Hub / hideout card | `.grow` (`.operation`, `.op`) · `.hideout` / `.card` |
| Basement view (🔄 Refresh button) | `.hood` (`.basement`) |
| Guide | `.guide [1-8]` (`.tutorial`, `.howto`) |
| Products | `.products [1\|2]` |
| Plant / plots / harvest | `.plant <product> [n]` · `.plots` · `.harvest` |
| Stock & sell | `.stock` · `.sellstock <product\|all> [qty]` (`.sellprod`, `.ssell`) |
| Orders | `.orders` · `.serve <#>` |
| Hideout | `.design` · `.cosmetics` · `.buycosmetic <id\|#>` · `.equipcos <id\|#>` |
| Routes | `.routes` · `.dispatch <name\|#>` · `.deliveries` |
| Crew | `.crew` · `.recruit` · `.train <#>` |
| Fronts | `.fronts` · `.buyfront <name\|#>` · `.upgradefront <name\|#>` · `.collectfronts` |
| Heat | `.heat` · `.notices` |
| Co-op | `.coop` · `.coop invite @user` · `.coop accept` · `.coop leave` · `.coop kick @user` |
| Boards | `.glb` · `.slb` · `.soldlb` · `.levellb` |
| Season pass | `.pass` · `.pass premium` · `.pass claim` |

Economy commands (`.balance`, `.daily`, `.work`, `.beg`, `.bank`, `.sell`, `.shop`, `.equip`, `.lb`, casino…) are unchanged.

---

## 7. FAQ

- **Where's my money?** One wallet: `.balance` shows Cash and Bank. Grow House counts **cash + bank** as its wallet (`.grow`, `.hideout`, `.hood` say `Wallet (cash + bank)`): grow rewards mint to cash and grow costs take cash first, then bank — so `.deposit all` never makes your money vanish from Grow House or stops `.plant`. `.history` shows Grow House entries as `growhouse`.
- **Does it touch the casino treasury?** No — rewards are minted, costs and fines are burned.
- **Why is my wallet 0$?** New players start at 0$; run `.daily`, `.work`, `.beg` or the free `.dispatch riverside`.
- **Do timers run offline?** Yes — plots, routes and fronts. Fronts stop at their cap; collect when you can.
- **Can I be raided offline?** Raids only roll when you harvest/sell/serve, and heat decays while you're away.
- **Why did `.serve` fail?** The buyer wants more of that product than you hold — check `.stock` or serve another order.
- **Why did `.plant` fail?** Unknown/locked product, all plots busy, or not enough money.
- **`.daily` / `.streak`?** Those are the economy bot's rewards; the Grow House pass is `.pass` and is fed by gameplay.
- **How do the timers on `.hood` move?** The basement is a live monitor: it auto-updates every 5 seconds, with `▰`/`░` progress bars filling up and a `◆` runner shifting along each bar for plants, couriers and heat so you can track time left at a glance. Type `.hood stop` to pause (or press **🔄 Refresh** for an instant update); live edits keep the original picture attachment untouched so it never shows "Image failed to load" — run `.hood` again for a freshly drawn picture. Use `.plots` for plain text timers any time.
- **Why can't I press someone else's Refresh button?** Only the player who ran `.hood` can refresh that view; run `.hood` yourself to open your own basement.
- **Is any of this real?** No — everything is fictional names, timers and numbers. No real-world instructions of any kind.
