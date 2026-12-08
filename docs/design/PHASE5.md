# Phase 5: food, the mall, homes and furniture

Decisions this builds on (ROADMAP.md): restaurants are **hybrid**, furniture is **free placement**,
prices are **scaled for the game** (ECONOMY.md). Implementer: Sonnet. Rules: PRINCIPLES.md (E9 above
all: prices, menus, listings and ownership live on the server).

Design intent (lenses): **Economy** (desirable things to spend on at every stage), **Cooperation**
(dates, a shared flat, a joint purchase), **Toy** (decorating is play), **Essential Experience**
(Mumbai food is a reason to explore).

---

## 5A. Restaurants

### Counters (the ~600 OSM restaurants, cafés and stalls)
- Keep the existing walk-up `openShop` flow, but menus come from **cuisine × price tier** tables in
  `shared/src/game/menus.ts` instead of the tiny `SHOP_STOCK` lists. Cuisines from the OSM `cuisine`
  tag (`places.shops[].cu`): maharashtrian, south_indian, north_indian, mughlai/biryani, chinese
  (Indian-Chinese), seafood/malvani, irani, fast_food, pizza, cafe. Tier from neighbourhood
  (Colaba/Bandra/Lower Parel high, others mid/low).
- 6–12 items per menu, each an `ItemDef` (hunger/mood effects) with a tier price.

### Sit-down restaurants (about 10, enterable)
Real places from OSM, one per character of neighbourhood. Pick by name match first, else the nearest
restaurant POI to the anchor:
| # | Anchor | Style | Template |
|---|---|---|---|
| 1 | Dadar W (near the chawl) | Maharashtrian thali house | `family` |
| 2 | Matunga | Udupi | `udupi` |
| 3 | Fort / Kala Ghoda | Irani café (Kyani-like) | `irani` |
| 4 | Colaba Causeway | Café-bar (Leopold-like) | `bar` |
| 5 | Lower Parel | Fine dining | `fine` |
| 6 | Bandra (Hill Road) | Café | `cafe` |
| 7 | Mohammed Ali Road | Mughlai | `family` |
| 8 | Juhu/Vile Parle | Seafood (Malvani) | `family` |
| 9 | Palladium (mall) | Food court | `foodcourt` (inside the mall, 5B) |
| 10 | Marine Drive | Rooftop | `fine` (terrace variant) |

- **Interior templates** (`client/src/world/RestaurantInterior.ts`), built procedurally like the chawl,
  at remote origins (one origin per template, reused; the restaurant id selects signage/colours):
  `family`, `udupi`, `irani`, `bar`, `fine`, `cafe`, `foodcourt`. 6–10 tables each, a counter, kitchen
  door, waiter spawn point. Use the open-shop interior palette for consistency.
- **Flow (state machine on the client, prices and timing on the server):**
  1. Enter at the door → fade → inside. A waiter NPC (crowd avatar) greets and seats you at a free
     table (or you pick one: interaction on each chair).
  2. Seated: `sit_table` animation, camera eases to a table shot, the **menu** opens (that
     restaurant's menu from 5A tables).
  3. Order (one or more items; a partner seated at the same table orders separately; both orders
     show). Server `{k:'order', rest, items}` validates menu/prices and returns `readyAt` (2–6 game
     minutes by item).
  4. Waiting: the waiter brings plates at `readyAt`: plate props (procedural: thali, dosa, biryani
     pot, cutting chai glass, coffee) appear on the table.
  5. Eat: hold E / "Eat": 30–60 s of `sit_table` + eating gesture; needs and mood apply on finish
     (server `{k:'eat_order'}`).
  6. Bill: `{k:'pay_bill', rest, split?: boolean, tip}`: one pays all, or split; joint account
     allowed; tip 0/5/10%. Leaving without paying = `crime: 'dine_and_dash'` (CRIME_JAIL, severity 1).
- **Dates (RELATIONSHIP.md):** both seated at one table, both ordered and finished → date credit
  (+10 bond once per game day) and a short end-of-meal scene.
- **NPC diners**: 2–6 seated crowd characters with `sit_table`/`talk`/`laugh` loops (near pool), so it
  feels alive. Night: the bar is busier.

### Zappy Eats ordering (phone)
- The existing "Food" app slot becomes **Zappy Eats** (orders), the same brand as the delivery job.
- Browse restaurants within 3 km (counter + sit-down menus), order to your current location or home.
  Price + ₹30 delivery + 5% fee. Server creates an order with `eta` 15–40 game minutes.
- Delivery: a rider (scooter traffic agent) arrives at your position at `eta`; E to collect. Food goes to
  the bag.
- **Co-op hook:** if your partner is on a Zappy delivery shift, your order goes into *their* job queue
  first (they deliver it, get paid normally, and a heart icon marks it). Otherwise a bot delivers.

### Acceptance (5A)
1. A counter at an udupi restaurant shows a south-Indian menu with tier prices; buying uses server
   prices (E9).
2. Enter the Dadar thali house, get seated, order, see plates arrive at `readyAt`, eat (needs rise),
   pay with a 10% tip, and leave. Walking out before paying gives ★1.
3. Two players at one table: both order, split the bill, and get the date credit once.
4. Order from Zappy to a street location; a rider arrives and the food lands in the bag. With the
   partner on shift, the order appears in their delivery queue instead.
5. Interiors cost ≤ 120 draw calls and load in < 300 ms.

---

## 5B. The mall: Phoenix Pallazo (parody of Palladium, Lower Parel)
- Place: the OSM `Palladium` mall landmark (fall back to Lower Parel station + 300 m). Exterior: the
  existing building plus a big lit facade sign and an entrance canopy at the street door.
- Interior (`client/src/world/MallInterior.ts`, remote origin): a **3-level atrium** (ground: fashion
  and accessories; level 1: electronics, home and furniture, jewellery; level 2: food court and the
  cinema), escalators (walkable ramps), glass railings, a skylight, piped music later (Phase 10).
- **36 brand stores**, parody names (decision: parody brands): fashion ×14 (reuse the 21 outfits
  across brands: each brand sells a subset, men/women), shoes ×4, accessories and watches ×4,
  jewellery ×2 (**rings for the proposal**: ₹40k–₹1.5L), electronics ×3 (phones, a laptop that
  boosts the design job), home and furniture ×3 (the furniture catalogue, 5C), beauty and salon ×2
  (**salon changes hair colour and face after creation**: `look` change allowed there, ₹1,500), books
  ×1, toys ×1, sports ×2.
- Storefronts: the open-shop interior shader (`shopfront.ts`) with brand signage atlases; each store
  is a shallow walk-in bay (6×5 m) with its counter interaction. Clothing stores open `openClothes`
  filtered to that brand.
- **Cinema (Pallazo Cinemas)**: buy 2 tickets, sit together for 1 game hour (time-lapse 10×, both must
  be seated) → date credit; the screen shows a looping procedural "movie" (colour flicker and title
  card).
- Food court: the `foodcourt` template, with counters for 6 cuisines.

### Acceptance (5B)
1. Walk from Lower Parel station to the mall entrance, enter, and use the escalators to all three levels.
2. A fashion brand sells only its outfits; buying one works through `buy_outfit` with that brand's
   shop id (server checks the brand stocks it).
3. The jeweller sells a ring item that RELATIONSHIP.md's Propose interaction requires.
4. The salon lets you change hair colour/face for ₹1,500 (server allows `look` face/skin/hair changes
   only with a fresh salon receipt).
5. The cinema date works for two players and gives the date credit once.
6. The mall interior holds ≥ 60 fps on High (≤ 250 draw calls); stores use the shared shopfront shader.

---

## 5C. Homes and furniture

### Listings ("Homes" phone app, 🏠)
- About **40 listings** generated server-side from real residential buildings
  (`shared/src/game/homes.ts` rules + `tools/osm/build.mjs` picks): 1RK, 1BHK, 2BHK and a few
  sea-view 3BHKs, in Dadar, Parel, Matunga, Kurla, Bandra, Andheri, Powai, Colaba, Worli.
- Price model (ECONOMY.md): base per area × size × floor × view. Examples: Dadar 1BHK rent ₹12k / buy
  ₹25L; Kurla ₹9k / ₹18L; Bandra ₹22k / ₹40L; Worli sea-view 3BHK ₹1.8Cr.
- **Visit** (free): fade into the flat interior for a look around (5 minutes).
- **Rent**: deposit = 2 months + first month; rent auto-debits every 30 game days from bank (or
  joint). Two missed payments → eviction notice; three → evicted (furniture goes to a storage unit).
- **Buy**: 20% down + **home loan** (8.5%/yr, max 80%, 5–20 years scaled to game months); EMI
  auto-debit; three missed EMIs → repossession. Buying requires a job or business income (the server
  checks income over the last 7 game days ≥ EMI × 2).
- Ownership: `PlayerSave.homes: { id, kind: 'rent'|'own', since, loan?, furniture: Placed[] }[]`;
  **joint homes** live in `SharedState.homes` (both can enter, decorate and pay). Marriage makes the
  chosen home shared automatically.
- "Set as home": your sleep spot, wardrobe, kitchen and the map's Home marker move there (the chawl
  stays as a fallback while rented).

### Flat interiors (`client/src/world/FlatInterior.ts`)
- Procedural templates by kind (1RK, 1BHK, 2BHK, 3BHK sea-view) at remote origins, walls with windows
  that show the city view (a skybox/backdrop matching the listing's direction), kitchen counter
  (cooking works), bathroom (shower works), balcony on bigger flats.
- An empty flat has a mattress only; everything else is furniture.

### Furniture: free placement (decision)
- Catalogue (`shared/src/game/furniture.ts`), ~60 items: beds, sofas, dining sets, TV units, rugs,
  plants, lamps, wardrobes, desks, bookshelves, art, a pet bed (Phase 8), a fish tank (Phase 8), a
  Ganpati mandir corner, a jhoola. Procedural models (rounded boxes, cylinders, cloth) in a
  `furnitureModels.ts`, not boxy: bevelled edges, cushions, legs. Each has a footprint, height,
  `wallOnly` flag and effects (bed → sleep quality, sofa → mood when sitting, desk → design skill).
- Bought at the mall's home stores or the Homes app "Furnish" tab; delivered to a chosen home.
- **Effects (built, `server/src/comfort.ts`):** while you're in your set home: sleep points (best bed +
  AC, max 4) speed energy recovery by 15% each; mood points (seating, decor, max 10) add 0.6 mood per
  game hour per point (up to 95); a desk's design level adds 10% per level (max 30%) to freelance
  design pay when the gig is done at home.
- **Build mode** (inside your home, B): top-down-ish camera, pick an item from your storage, move it
  on a 0.25 m grid, rotate in 90° steps (Shift: 15°), red when overlapping walls or other items,
  place with click/tap, pick up again to move or store. Mobile: drag to move, buttons to
  rotate/place.
- Server: `{k:'furnish', home, op: 'place'|'move'|'store', item, x, z, rot}` validates ownership, the
  item in storage, bounds inside the template's floor polygon, and no overlap. The layout is
  persisted.
- Both partners can decorate a joint home; edits sync live to the other player inside it.

### Acceptance (5C)
1. The Homes app lists ~40 real-building flats with server prices; Visit shows the interior.
2. Rent a 1BHK with ₹36k (deposit + month) from bank or joint; rent auto-debits at 30 days; missing
   payments triggers notice then eviction.
3. Buy with a loan when the income rule passes; EMI debits; refusal message when it doesn't.
4. Build mode: place a sofa, rotate it, try to overlap a wall (red, refused), store it again. The layout
   survives logout. A tampered client position outside the floor is refused by the server.
5. A joint home: both decorate, and each sees the other's placements live.
6. "Set as home" moves sleep, kitchen, wardrobe and the Home marker.

---

## Build order for Sonnet
5A counters → 5A sit-down flow (one template first: `family`) → 5C listings + rent + one 1BHK
template → build mode → 5B mall shell + 10 stores → remaining templates, stores, cinema, Zappy app,
loans. Report after each with acceptance results.

## Persistence and protocol summary
- PlayerSave: `homes[]`, `furnitureStorage: Record<itemId, n>`, `orders[]` (Zappy), `salonReceipt?`.
- SharedState: `homes[]` (joint).
- ActionReq (new kinds): `order`, `eat_order`, `pay_bill`, `zappy_order`, `zappy_collect`,
  `home_rent`, `home_buy`, `home_pay`, `set_home`, `buy_furniture`, `furnish`.
- ServerMsg: `{t:'order', ...}` (ready/delivered events), `{t:'home', ...}` (live layout edits).

## As built: street vendor stalls (Sonnet)
`client/src/world/Stalls.ts`: `STALLS` lists the vendors who work from a stall (so far Fatima Aunty at `fatima_stall`, customer side `fatima_stall_side`); add an entry to give another vendor NPC a stall. `buildStall(spec)` builds a procedural handcart (painted body, wooden top, two wheels, striped umbrella with vertex-coloured canopy, tawa, kettle, canvas name board, an emissive bulb and a static additive halo sprite for night; no real light and no per-frame work). `Stalls.update(player)` builds each stall once when the player is within 260 m (the ground height needs the city loaded), places the cart between the vendor and the customer spot facing the customers, and adds a static box collider. Wired from `ClientSystems.update`. Pictures: shots stall_day.jpg and stall_night2.jpg.
