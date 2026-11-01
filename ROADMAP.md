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
| Characters | Fixed male/female base models; outfits, hair, accessories bought in-game change appearance |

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

### Phase 5 — Food, shops and property
- A few hundred restaurants generated from real OSM restaurant locations: menus, ordering, waiting, eating, bills
- Cooking at home: recipes, groceries, skill level
- The mall: 30–50 brand stores (fictional, parody-style brands like GTA uses), clothing that changes appearance
- Real estate: rent / buy flats, shops and offices; furniture; assets

### Phase 6 — Markets
- Simulated stock exchange with ~40 companies, news-driven price moves, candles
- Options (calls/puts, expiry, premiums), portfolio, P&L, broker app on the phone

### Phase 7 — Crime and justice
- Wanted level, police chases, arrests, court, jail time with jail activities, bail

### Phase 8 — Relationships and family
- Pets (dogs, cats) with care needs
- Relationship between Sarang and Anna, proposal, wedding cutscene, shared home, joint business

### Phase 9 — Story
- Multi-act storyline (arrival in Mumbai with nothing → struggle → temptation → rise → family → empire)
- Solo and co-op missions, branching choices, cutscenes

### Phase 10 — Polish
- Real character models + animation set, outfits, hair
- Landmark models (CST, Gateway of India, Sea Link, Marine Drive, Haji Ali), audio, weather (monsoon!)
- Expand the map to the full city

### Phase 11 — Deployment
- Always-on server (world keeps running), database instead of JSON, HTTPS domain, backups

## Running locally

See `README.md`. What's built so far and what to test: `docs/HANDOFF.md`.
