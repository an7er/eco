# Grow House — Player Tutorial (economy bot)

Your economy wallet is the game's coin purse: everything you earn in Grow House goes straight into `.balance`, and everything you spend comes out of it. Old commands (`.daily`, `.mine`, `.sell`, `.shop`, `.collect`, casino…) still work as before — Grow House is a second layer on top of the same money.

---

## 1. Your first 10 minutes

| Step | Type | What happens |
| --- | --- | --- |
| 1 | `.grow` | Opens your operation: wallet, level, heat, plots, crew, fronts + command list |
| 2 | `.products` | Shows the 20 products; only Green Leaf is unlocked at Lv 1 |
| 3 | `.plant green leaf` | Plants on **all free plots** (1 plot at Lv 1) for 10$ — ready in **2 minutes** |
| 4 | `.plots` | Check the timer (`⏳ 1m 42s` → `✅ READY`) |
| 5 | `.harvest` | Collects stock (2–4 Green Leaf) + a little mastery XP + a tiny bit of heat |
| 6 | `.sellstock all` | Sells stock at 12$ each → **24–48$** and XP |
| 7 | `.orders` then `.serve 1` | If a customer wants what you have, you get **×1.15–×1.90** the price + more XP |
| 8 | `.dispatch riverside` | Courier run: 10 minutes → **350$ + 40 XP** when you `.deliveries` |
| 9 | `.daily` | Your normal economy daily (coins) still works — use it |

Repeat 2–6: every sale gives XP, and your level unlocks better products, more plots, routes, crew and fronts.

**Your first goals:** level 2 (80 XP), then level 5 (second plot + Laundromat front + Purple Haze).

---

## 2. The ten systems (and how to use them well)

### 1) Grow & sell
- `.products [1|2]` lists cost, grow time, yield, unit price, XP, heat and unlock level.
- `.plant <product> [how many]` — omit the number to fill every free plot. Example: `.plant green leaf 1` (only one plot), `.plant emerald bud` (all free plots).
- `.plots` shows each slot's timer; `.harvest` collects everything that is ready.
- `.stock` shows what you hold (and its base value); `.sellstock <product|all> [qty]` sells it.
- **Plots:** 1 at start, then 2 at Lv 5, 3 at Lv 10, 4 at Lv 18, 5 at Lv 28, 6 at Lv 38, 7 at Lv 50, 8 at Lv 60.
- **Mastery:** every product levels up from use (Lv 0–10, each level needs more uses). Each mastery level gives **+2% yield and +2% sell price** for that product. Stick with a product for a while to build mastery instead of hopping forever.

Product table (20 tiers):

| Tier | Product | Unlock | Seed | Time | Yield | Price | XP |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Green Leaf | Lv 1 | 10$ | 2m | 2–4 | 12$ | 6 |
| 2 | Emerald Bud | Lv 2 | 25$ | 3m | 3–5 | 18$ | 10 |
| 3 | Frost Mint | Lv 3 | 45$ | 4m | 3–6 | 26$ | 14 |
| 4 | Purple Haze | Lv 5 | 80$ | 5m | 4–6 | 40$ | 20 |
| 5 | Amber Resin | Lv 7 | 140$ | 6m | 4–7 | 62$ | 28 |
| 6 | Blue Crystal | Lv 9 | 240$ | 8m | 5–8 | 95$ | 38 |
| 7 | Velvet Night | Lv 12 | 420$ | 10m | 5–9 | 150$ | 52 |
| 8 | Solar Flare | Lv 15 | 700$ | 12m | 6–10 | 230$ | 70 |
| 9 | Red Dust | Lv 18 | 1,100$ | 15m | 6–11 | 340$ | 90 |
| 10 | Crystal Dawn | Lv 22 | 1,800$ | 18m | 7–12 | 520$ | 118 |
| 11 | Golden Haze | Lv 26 | 2,900$ | 22m | 7–13 | 780$ | 150 |
| 12 | Silver Mist | Lv 30 | 4,500$ | 26m | 8–14 | 1,150$ | 190 |
| 13 | Midnight Oil | Lv 34 | 6,800$ | 30m | 8–15 | 1,650$ | 235 |
| 14 | Royal Jelly | Lv 38 | 10,000$ | 36m | 9–16 | 2,400$ | 290 |
| 15 | Neon Nectar | Lv 42 | 15,000$ | 42m | 9–17 | 3,500$ | 350 |
| 16 | Phantom Bloom | Lv 46 | 22,000$ | 48m | 10–18 | 5,000$ | 420 |
| 17 | Ruby Sap | Lv 50 | 32,000$ | 56m | 10–20 | 7,200$ | 500 |
| 18 | Gold Powder | Lv 55 | 47,000$ | 66m | 11–22 | 10,500$ | 600 |
| 19 | Cosmic Dust | Lv 60 | 68,000$ | 78m | 12–24 | 15,000$ | 720 |
| 20 | Eclipse Extract | Lv 70 | 100,000$ | 95m | 13–27 | 22,000$ | 880 |

*(Higher-tier products also add more heat per sale — see §7.)*

### 2) Customer orders
- `.orders` shows 3 buyers, each wanting a product you've unlocked, at **×1.15–×1.90** price. They expire in 35–70 minutes and are replaced automatically.
- `.serve <#>` hands over the stock for coins + **+20% sale XP** (0.6× XP per unit instead of 0.5×) + a little heat.
- **Tip:** keep a little stock of everything; a ×1.8 order pays far more than `.sellstock`. Serve the highest multiplier first.

### 3) Hideout customization
- `.cosmetics` lists 20 cosmetic items for **walls, floors, furniture, lighting, theme** (one equipped per slot).
- `.buycosmetic <id|#>` buys and auto-equips; `.equipcos <id|#>` swaps an owned item; `.design` shows your current hideout and bonuses.
- Some cosmetics give small bonuses: sell price, grow speed, yield, heat reduction, raid reduction. Bonuses are capped (sell/grow/heat 25%, raid 30%, yield 15%) and stack with crew.

### 4) Delivery routes
- `.routes` → `.dispatch <name|#>` sends a courier; `.deliveries` claims every finished run (works offline).
- Routes are **free** and give coins + XP + pass XP. You start with **1 courier**, +1 every 15 levels (max 4) — keep them busy as much as possible.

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

### 5) Crew
- `.recruit` hires a random crew member (max 12). Cost starts at 1,800$ and grows ×1.12 per member.
- Rarities: Common 60% / Rare 27% / Epic 10% / Legendary 3%. Six ability types: faster grow, more yield, lower heat, lower raid chance, higher sell price, higher route payouts.
- Each member starts at Lv 1 and can be trained to Lv 10 with `.train <#>` (cost rises per level). Bonus per level: Common +1.0%, Rare +1.4%, Epic +1.9%, Legendary +2.6%.
- **Tip:** crew bonuses apply automatically to everything — recruit early and train your best rarity first.

### 6) Front businesses (passive income)
- `.fronts` lists the 7 locations; `.buyfront <name|#>` opens one; `.upgradefront <name|#>` levels it to Lv 5 (+50% of base rate per level, cost = 80% × price × current level).
- They earn **while offline**, up to a cap of 6h at Lv 1 (+2h per level). `.collectfronts` takes everything that has piled up.

| Front | Unlock | Cost | Base income | Cap |
| --- | --- | --- | --- | --- |
| Laundromat | Lv 5 | 15,000$ | 120$/h | 6h |
| Car Wash | Lv 10 | 40,000$ | 300$/h | 6h |
| Vape Shop | Lv 15 | 90,000$ | 700$/h | 6h |
| Pawn Shop | Lv 22 | 220,000$ | 1,600$/h | 6h |
| Nightclub | Lv 30 | 550,000$ | 4,000$/h | 6h |
| Casino Lounge | Lv 40 | 1,400,000$ | 10,000$/h | 6h |
| Marina | Lv 50 | 3,500,000$ | 26,000$/h | 6h |

### 7) Heat & raids (the risk system)
- Selling, serving orders and harvesting add **Heat** (0–100). `.heat` shows your heat, decay and current raid chance. `.notices` shows recent raid reports.
- Heat decays by **0.65 per minute** automatically (100 → 55 takes about 69 minutes).
- **Below 55 heat you can never be raided.** Above 55, every `.sellstock` / `.harvest` / `.serve` rolls a raid: chance = up to **32%** at 100 heat, reduced by crew/hideout raid bonuses.
- A raid **confiscates 30% of every stock you hold** (at least 1 of each) and fines `max(200$, 8% of your coins + 100$ × level)` (never more than your wallet), then heat drops to 20.
- Higher-tier products add much more heat. **Tips:** check `.heat` before harvesting a big batch; sell high-heat stock in smaller batches / keep heat under 55 when you're about to go offline with valuable stock; recruit heat/raid crew (lookouts, enforcers) and buy heat/raid cosmetics early if you like high-tier products.

### 8) Co-op profiles
- `.coop invite @user` → they run `.coop accept`. `.coop` shows your partnership, `.coop leave` ends it, `.coop kick @user` removes a partner (leader only).
- **Fresh partner** (never sold anything, no stock/crew/fronts): their wallet and empty operation merge into the inviter's profile — one shared wallet, stock, crew, fronts, hideout and level.
- **Established partner:** both keep their own progress and wallet, and are linked as co-op partners on `.grow` / `.coop` and grouped on the leaderboards.

### 9) Leaderboards
- `.glb` — global net worth (wallet + stock at base price)
- `.slb` — your server's net worth
- `.soldlb` — total items sold
- `.levellb` — level (XP)
All show the top 10.

### 10) Season pass (cosmetic & coin rewards only — never power)
- `.pass` shows the monthly pass: **20 tiers**, 150 pass XP per tier.
- Pass XP comes from playing: harvesting (+4 per plot), selling (sale XP ÷ 6), serving orders (XP ÷ 5), deliveries (route XP ÷ 12), collecting fronts (coins ÷ 500).
- **Free track:** coins every tier (550$ at T1, 800$ T2, 1,050$ T3 … rising by 250$/tier).
- **Premium track:** 25,000$ to unlock with `.pass premium`; extra coins every tier plus cosmetic titles at tiers 5, 10, 15 and 20 (Haze Runner, Neon Baron, Shadow Tycoon, Eclipse Kingpin).
- `.pass claim` collects every unclaimed tier you've reached. Pass resets each month.

---

## 3. Progression roadmap

**Levels 1–4 (first 15–20 min)**
- `.plant green leaf` on cooldown → `.harvest` → `.sellstock all` or `.serve` good orders.
- Keep `.dispatch riverside` running every 10 minutes (350$ + 40 XP is huge at low level).
- `.pass claim` whenever you've gained a tier or two.

**Levels 5–12**
- Lv 5: second plot, **Purple Haze**, **Laundromat** (15,000$) — your first offline income.
- Lv 7: Amber Resin · Lv 9: Blue Crystal · Lv 12: Velvet Night.
- Routes: Old Town (Lv 4), Harbor Docks (Lv 8).
- Buy your first crew member (1,800$) and a cheap cosmetic (Peeling Brick 3,000$ = +2% sell).

**Levels 13–30**
- Routes: Neon District (Lv 13), Desert Junction (Lv 19), Mountain Pass (Lv 26).
- Fronts: Car Wash (Lv 10, 40k), Vape Shop (Lv 15, 90k), Pawn Shop (Lv 22, 220k). Upgrade the Laundromat a couple of times early — it pays back fast.
- Crew: 3–6 members, train the epics/legendaries. Start watching heat once you sell Blue Crystal and above.
- More plots at Lv 18 and Lv 28.

**Levels 30+**
- Fronts: Nightclub (Lv 30), Casino Lounge (Lv 40), Marina (Lv 50) become your main offline income.
- Routes: Border City (Lv 35), Offshore Hub (Lv 45) — send them before bed / work and claim later.
- Products: Royal Jelly → Eclipse Extract. Before sleeping, either keep heat low or harvest and sell before going offline so a raid can't eat a full stock.

---

## 4. Command cheat sheet

| What | Command |
| --- | --- |
| Hub / hideout card | `.grow` (`.operation`, `.op`) · `.hideout` / `.card` posts just the pixel-art hideout card |
| Products | `.products [1|2]` |
| Plant / plots / harvest | `.plant <product> [how many]` · `.plots` · `.harvest` |
| Stock & sell | `.stock` · `.sellstock <product\|all> [qty]` |
| Orders | `.orders` · `.serve <#>` |
| Hideout | `.design` · `.cosmetics` · `.buycosmetic <id\|#>` · `.equipcos <id\|#>` |
| Routes | `.routes` · `.dispatch <name\|#>` · `.deliveries` |
| Crew | `.crew` · `.recruit` · `.train <#>` |
| Fronts | `.fronts` · `.buyfront <name\|#>` · `.upgradefront <name\|#>` · `.collectfronts` |
| Heat | `.heat` · `.notices` |
| Co-op | `.coop` · `.coop invite @user` · `.coop accept` · `.coop leave` · `.coop kick @user` |
| Leaderboards | `.glb` · `.slb` · `.soldlb` · `.levellb` |
| Season pass | `.pass` · `.pass premium` · `.pass claim` |
| Help | `.help` (Lists every command, including the Grow House row) |

---

## 5. Quick FAQ

- **Where did my money go / come from?** Everything is your normal economy wallet — check `.balance` and `.history`. Grow House income shows as `growhouse` transactions.
- **Does Grow House affect the casino treasury?** No. Rewards are minted, purchases and fines are burned; the treasury only moves for casino/event flows.
- **Do I need to stay online?** No. Plot timers, routes and front businesses all progress while offline. Fronts stop at their cap, so collect when you can.
- **Why didn't `.serve` work?** The customer wants a product you don't have enough of — check `.stock`, or serve a different order.
- **Can I get raided while offline?** Raids only roll when you sell/serve/harvest. If you go offline with high heat, the next harvest/sale rolls with that heat — so cool down first (it decays by itself) or keep heat below 55.
- **Is any of this real?** No — everything is fictional names, timers and numbers. No real-world instructions of any kind.

*A copy of this tutorial is saved in the repo as `GROW_HOUSE_TUTORIAL.md`.*
