# Mumbai Life — Roadmap

A private, two-player (Sarang + Anna) online life simulation set in a 3D Mumbai built
from real OpenStreetMap data. Everyone else in the world is a bot.

## Decisions (locked in)

| Area | Decision |
|---|---|
| Platform | Web browser. Three.js client, Node.js server, WebSocket multiplayer |
| Visual style | Semi-realistic 3D (PBR materials, real-scale city, chunk streaming) |
| Map | Real Mumbai roads, railways, stations, buildings and coastline from OSM; key landmarks hand-modelled later |
| Bots | Rule-based AI (schedules, jobs, routines, pre-written dialogue) |
| Story | Rags-to-riches mixed with wholesome life; heavy acts with peaceful stretches between |
| Co-op | Shared world; separate businesses possible; can marry, run a joint business, play missions together |
| Time | 1 game day = 48 real minutes (30x real time) |
| Persistence | World pauses when both are offline; server is built so a flag switches to always-running for later hosting |
| Devices | PC (keyboard + mouse) and mobile (touch controls, lower graphics preset) |
| Camera | Third-person, with V to toggle first-person |
| Login | Name + secret passcode; only `sarang` and `anna` accounts exist |
| Characters | Character creator at first login: pick face/body from several realistic models (male for Sarang, female for Anna), skin tone, hair; outfits and accessories bought in the mall |
| Start | Sarang starts at Dadar; Anna arrives at CSMT with her own opening chapter, and they meet later in Act 1 |
| Economy | Scaled for the game: Mumbai-like prices, but a flat is reachable in ~2 weeks of play (e.g. 1BHK rent ₹12k, buy ₹25 lakh) |
| Restaurants | Hybrid: ~10 enterable sit-down places (Irani café, Udupi, bar, fine dining, mall food court) with table, waiter, plated food, bill; ~300 walk-up counters; food delivery via the Zappy app |
| Furniture | Free placement build mode (buy, drag, rotate, grid snap) |
| Stocks | ~40 parodies of real Indian companies with news-driven prices; market open 9:15–15:30 game time on weekdays |
| Options | Medium: option chain, strikes, weekly/monthly expiry, buy calls/puts, premiums from price and time, P&L. No writing or margin |
| Crime | Petty crime, fist fights, shady side jobs for Bhau's gang, and big crimes (money laundering etc.). Traffic offences not chosen |
| Jail | Playable stay of a few game days in Arthur Road jail: jobs, inmates, good-behaviour early release, partner can pay bail |
| Pets | Indie dog, cat, and breed dogs from a pet shop |
| Story | Merge: keep the strangers-meet-in-Mumbai start and romance; from Act 2 the Byculla black bag / Project Raat crime thriller takes over (factions: Syndicate, Red Circle, Dockyard Boys, Black File, Crime Branch), Sarang framed into Arthur Road jail while Anna investigates, wedding mid-story, monsoon finale with 5+ endings plus hidden ones. Couple trust system, NPCs that remember you, random city events |
| NPC dialogue | Written dialogue plus memory (schedules, moods, reactions to past actions); no LLM |
| Offline partner | The online player can do everything (earn, sleep, shop) except advance the storyline while the other is offline |
| Map | Expand north to Andheri and Powai |
| Requested polish | Mobile forced landscape; smaller UI and touch buttons; bag icon; no pixelation; partner shown on minimap and Mindicator; phone app to text and call each other; player-to-player interactions; clothing shop with outfits; joint bank account plus separate ones; better graphics and character motion |
| Wedding | Both traditions: Maharashtrian mandap and Kerala church wedding, plus haldi, sangeet and reception cutscenes with both families |
| Story direction | Merge: strangers-meet-in-Mumbai start and romance stay; the Byculla black-bag incident and Project Raat crime thriller take over from Act 2 with factions, jail, Anna investigating, mid-story wedding, monsoon finale, 5+ endings (see docs/STORY.md) |
| NPC dialogue | Written dialogue plus NPC memory, moods, schedules and reputation (no LLM) |
| Solo play | When only one of you is online, everything works (jobs, money, sleep, shopping) except the main storyline, which advances only with both online |
| Map | Expand north to Andheri and east to Powai |
| Mobile | Landscape only; compact UI |
| Money | Separate personal accounts plus a joint account both can spend from |

## Phases

Each phase ends with something playable.

### Phase 1 — Foundation  ✅ done
- Monorepo: `client/` (Vite + TS + Three.js + Rapier physics), `server/` (Node + ws), `shared/`, `tools/osm/`
- OSM pipeline: download a starter area (Dadar / Lower Parel / Worli / Mahim), convert to streamed 250 m chunks
  (roads with real names, railways, stations, buildings with heights, coastline/water, parks)
- Server: passcode login for the two accounts, authoritative world clock (pauses when empty), player sync, JSON saves
- Client: city rendering with chunk streaming, day/night cycle with sun, sky and lit windows at night
- Real Rocketbox characters with blended animations, walk/run/jump, third/first-person camera
- Mobile touch controls; minimap in the top-right; phone shell with the Mindicator map app

### Phase 2 — Life core  ✅ done (story: Prologue, Act 1, start of Act 2 playable)
- Needs: hunger, energy, hygiene, mood, health
- Wallet, bank account, UPI-style payments on the phone
- Inventory; food items; sleep at home
- Occupations: pick a job (delivery rider, chai stall, office clerk, shop owner, ...) with shifts and pay
- Task / quest framework (also used by the story later)

### Phase 3 — Transport  ✅ done (all trains slow; no fast trains yet)
- Mumbai local trains on the real Western, Central and Harbour lines with timetables, fast/slow trains, tickets and passes
- Mindicator app: route planner, next train timings, live train positions
- Cars: buy, drive, fuel, park; bikes and autos
- Uber-style ride app with bot drivers; bot traffic on the road network

### Phase 4 — Smart bots  ✅ done (crowds are local to each player)
- Thousands of lightweight NPCs with daily routines (home → train → work → food → home)
- Crowds at stations, markets; conversations; reactions to the players
- Police patrols

### Phase 5 — Food, shops and property  ✅ built (restaurants, Zappy delivery, cooking, the mall and outfits, flats to rent or buy, furniture)
- A few hundred restaurants generated from real OSM restaurant locations: menus, ordering, waiting, eating, bills
- Cooking at home: recipes, groceries, skill level
- The mall: 30–50 brand stores (fictional, parody-style brands like GTA uses), clothing that changes appearance
- Real estate: rent / buy flats, shops and offices; furniture; assets

### Phase 6 — Markets  ✅ built (stocks, news, options, broker app)
- Simulated stock exchange with ~40 companies, news-driven price moves, candles
- Options (calls/puts, expiry, premiums), portfolio, P&L, broker app on the phone

### Phase 7 — Crime and justice  ✅ built (wanted stars, police, arrest, court, Arthur Road jail, bail)
- Wanted level, police chases, arrests, court, jail time with jail activities, bail

### Phase 8 — Relationships and family  ✅ built (pets, bond and trust, proposal, wedding, joint account, shared home)
- Pets (dogs, cats) with care needs
- Relationship between Sarang and Anna, proposal, wedding cutscene, shared home, joint business

### Phase 9 — Story  ✅ done (Prologue to Act 5, eight endings, the Epilogue and credits)
- Multi-act storyline (arrival in Mumbai with nothing → struggle → temptation → rise → family → empire)
- Solo and co-op missions, branching choices, cutscenes

### Phase 10 — Polish  ✅ done (audio, music, monsoon weather, characters, six landmarks, the full Greater Mumbai map)
- Real character models + animation set, outfits, hair
- Landmark models (CST, Gateway of India, Sea Link, Marine Drive, Haji Ali), audio, weather (monsoon!)
- Expand the map to the full city

### Phase 11 — Deployment  🔶 ready to host (docs/DEPLOY.md); waiting on where to host it
- Always-on server (world keeps running) ✅, database instead of JSON (SQLite) ✅, backups (hourly/daily
  snapshots, backup and restore commands) ✅, Docker image, Caddy HTTPS and systemd files ✅; the host,
  the domain and going live are Sarang's call

## Team and design docs

- **Opus session (main chat):** Creative Director and Lead Architect: game design, story, world,
  characters, architecture, NPC AI design, economy, missions, relationship system, technical review.
- **Sonnet session:** implementation, testing and debugging from approved specs.
- Specs with acceptance criteria live in [docs/design/](docs/design/ARCHITECTURE.md). Change the spec
  before changing the design.

## Running locally

See `README.md`. What's built so far and what to test: `docs/HANDOFF.md`.
