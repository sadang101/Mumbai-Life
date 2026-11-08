# Review and city life (1 Nov 2026, later)

- **Qoder's NPC memory reviewed and fixed** (details: `docs/reviews/qoder-npc-memory.md`):
  - Conversations could be used to cheat: the server trusted whatever money, flags and NPC trust the
    game reported after a conversation. It now only accepts what that conversation actually offers.
  - Removed actions that let anyone farm NPC trust and street reputation.
  - "Pay later" at shops now gives you the item.
  - NPCs no longer treat you as if you did what your partner did.
- **Street encounters**: every 20–40 game minutes outdoors, someone may need you: a lost visitor, a
  shopkeeper unloading rice sacks, an auto driver arguing over the fare, a street musician, and (after
  the Missing Package) a man in a black jacket following you. Helping raises your street reputation in
  that neighbourhood.
- **The city remembers you, visibly now:**
  - Shops: after 5 visits you're a regular, with a greeting, 5% off and a "Pay later" tab
    (up to ₹200, settle within 3 days or they stop serving you).
  - NPC small talk changes with what they remember. Fatima has a Chat option: be kind and she warms
    to you (at most a little per day), be rude and she turns curt, or refuses to talk for a while.
  - Gossip: help someone on a Dadar street and Chotu sees it; a day later Fatima and Kaka know too.
    Rudeness spreads the same way.
  - Dev commands: `/npc <id>`, `/rep`, `/event directions` (start an encounter now).
- **Crime, police and jail** (Sonnet, Phase 7 v1): pickpocketing, shoplifting, fights (F, a timing
  game), wanted stars, constables who chase you, lock-up with fines, court hearings, Arthur Road jail
  (workshop wages, roll call, good-behaviour days, inmates including Kabir), bail from the joint
  account, visiting hours, black money, hawala in Dongri, Bhau's smuggling runs, the pawn shop. The
  server decides every outcome. Not yet: police jeeps, roadblocks and home raids at ★3–5.
- **Mission engine upgrades** (Sonnet): branching stories, decisions you must agree on, chapters where
  each of you plays a different part, cutscenes, chases, following someone, timers, and text threads
  from story characters and unknown numbers in Messages.
- **Act 2 thriller chapters** (Opus): Marine Drive at night, walking Anna to Meera's, 11:47 PM in the
  Byculla lane (the injured man, the black bag, a 4-minute escape while Anna gets a worried text), and
  opening the bag on the terrace: ₹25 lakh, a locked phone, a list of police officers, Project Raat,
  and Anna's missing uncle in a photo. You must agree what to do (police / keep / give back); each
  path ends with a message from an unknown number. Played through end to end with two players
  (headless).
- **Restaurant menus** (Sonnet, Phase 5 started): 10 cuisines with prices by neighbourhood.
- **Sit-down restaurants** (Sonnet): nine real places (Adarsha in Dadar, Rama Nayak's in Matunga,
  Flurys in Colaba, New Riyaz in Bandra, Shiv Sagar, Noor Mohammadi and more). Press E at the door,
  pick a chair, order from the menu, the waiter brings the plates, eat, then pay with a tip (or split,
  or from the joint account). Walking out without paying gets you a wanted star.
- **Dinner dates** (Opus): eat at the same table, or cook at home within half an hour of each other,
  and it counts as a date: +10 bond once a day.
- **Homes** (Sonnet): the Homes app lists 40 flats in real buildings across 10 areas. Visit, rent
  (deposit + first month) or buy with a home loan (20% down, 8.5%, the bank checks a week of income),
  and set one as home. Rent and EMIs are taken every 30 days; missed payments lead to a notice, then
  eviction or repossession. Flats have a bed, kitchen and shower. Tested on the server; the in-game
  screens still need a play-test.
- **Was next (now in progress):** mission-engine upgrades for the Act 2 thriller (Sonnet), then Phase 5: restaurants you
  can sit in, the Phoenix Pallazo mall, flats to rent or buy, and furniture
  (`docs/design/PHASE5.md`).
- **Faster crowd** (Sonnet): distant pedestrians use a lighter model, about 71% fewer crowd
  triangles. Kerbs need fewer draw calls, the crowd and partner code no longer waste memory every
  frame, and the server compresses game files (the road data downloads at 1.1 MB instead of 3.6 MB).

# Streets & graphics sprint (1 Nov 2026, Opus lead + Sonnet)

Specs: `docs/design/` (architecture, economy, NPC memory, market, crime/jail, missions, relationship,
and this sprint: `SPRINT_STREETS.md`).

- **Cursor fixed.** You couldn't look around because invisible full-screen layers (fade, dialogue)
  were catching the click that locks the mouse. Click the game once and the mouse look works.
- **Open shopfronts.** Every shop bay shows a lit interior with real depth (a fake room drawn in the
  shader, no extra cost): clothing racks, cake and sweet counters, white pharmacy shelves with a green
  cross, jewellery cases, salon mirrors, eateries with menu boards. Not interactive, just alive.
- **Black buildings fixed.** A hashing bug left about half the buildings without a colour.
- **Graphics.** Stronger sun with softer sky fill (real shadows and form), less haze, ambient occlusion
  on High (soft contact shadows at wall bases, doorways, kerbs), and a light colour grade on High.
- **Footpaths** (Sonnet): raised 15 cm footpaths with kerbs (black/yellow on main roads) on every road
  wider than 4 m, lamps and trees on them, pedestrians walk on them and only cross at junctions.
- **Collisions** (Sonnet): pedestrians keep apart and keep left, and you can no longer walk through them.
- **Anna interactions v2** (Sonnet, done):
  - **Hold hands:** walk or run together; the follower stays at your side (measured within 0.13 m at
    running speed). Either of you presses E to let go.
  - **Pick up** (close friends or more): a bridal carry; the carrier walks at 70% and can't run.
    E puts her down.
  - **Give from your bag** (press I near your partner): the item visibly travels from hand to hand,
    checked by the server (partner online, within 4 m, item owned).
  - Known rough edges: the arm poses for carrying were tuned by hand, so hands may not meet the body
    exactly; the follower's stride can look slightly uneven; carrying doesn't stop you on stairs; the
    link ends if one of you minimises the game (the other walks more than 4.5 m away).
- **NPC memory** (Sonnet, built, not yet checked against its spec): a server module that tracks trust,
  facts and reputation from game events, plus dialogue lines and choices that only appear under
  conditions (trust, flags, relationship stage). Debug commands: `/npc fatima`, `/rep`.
- **Bigger map**: Kurla, Wadala, Chembur, Santacruz, Vile Parle, the airport, Andheri, Ghatkopar,
  Powai. 52,000 buildings, 1,773 shops (308 clothing stores), lines extended to Andheri and Ghatkopar.
- **Market** (Sonnet, Phase 6, mostly done and parked): the Badhao app with 40 parody stocks, news,
  candles and an options chain. The 100-day simulation passes (index stays within 0.9×–1.1×, about
  0.02 ms per game minute). Not yet checked in the browser: option profit/loss, the order-size cap,
  and prices surviving a server restart.

- **Engineering principles** (`docs/design/PRINCIPLES.md`), drawn from *Game Engine Architecture*,
  *Game Programming Patterns* and *The Art of Game Design*: a 16.6 ms frame budget, layered clocks,
  no garbage in hot paths, collision layers, the patterns we use (and where), a player state-machine
  spec, and 12 design lenses applied to this game with decisions.
- **Physics now runs in fixed 60 Hz steps** with smooth interpolated rendering: jumps, walking and
  collisions behave the same at 30, 60 or 144 fps (measured: jump height 0.633 m every time; the old
  variable step gave 0.55 m at 20 fps).
- **F3 shows a frame profiler**: fps, hitches, milliseconds per system against its budget, draw calls,
  triangles, memory.
- **Less work per frame**: the minimap redraws only when something changed; traffic no longer creates
  garbage every frame.
- **New Act 1 chapter, "The Missing Package"** (co-op, Day 8+, night): a parcel at the chawl gate,
  two men from a black car come for it. Your choices are remembered for Act 2. (Written and
  typechecked; not yet played through.)

Next session: finish the performance pass with F3 numbers, the player state machine
(PRINCIPLES.md §C), then NPC memory and crime/jail per their specs.

# Polish pass (1 Nov 2026, after your first look)

- **Phones play landscape only.** Entering the game goes full screen and locks sideways where the
  browser allows (Android). iPhones show a "turn your phone sideways" screen when held upright.
- **Smaller, sharper UI.** The HUD, minimap, needs and touch buttons are smaller. Touch buttons use
  icons, including a 🎒 bag, and PCs get a bag button next to the phone.
- **No more jagged edges.** High quality was losing antialiasing through the bloom pass; Medium and Low
  now render at a higher resolution with antialiasing.
- **Character creator** at first login: face and hairstyle, skin tone, hair colour, starter outfit.
  Faces from any model sit on any outfit's body.
- **Clothing stores** at real shop locations, with try-on: 21 outfits from parody brands, each in
  6 colourways. A **wardrobe** next to your bed changes what you wear.
- **You two can interact.** Walk up to each other and press E: wave, namaste, high five, dance, share a
  joke, hug, hold hands, kiss, ask out. These unlock with your relationship stage (strangers → friends →
  close → dating → engaged → married). Doing things together raises your **bond**.
- **Messages app** for texting each other (works while the other is offline), with **voice calls**
  between your browsers. Calls need https:// or localhost; on plain http over Wi-Fi the browser
  blocks the microphone, so they fully work once the game is hosted.
- **Joint account** in the Bank app: add or take money, and an option to pay for things from it first.
- **See each other on the map**: the partner shows with their name on Mindicator, the minimap edge
  points to them, and indoors they show at the chawl.
- **Character motion:** leaning into turns, turning the head to look at each other, idle glances.
- **Story merged with your crime-thriller concept** (see `docs/STORY.md`): the Byculla black bag,
  Project Raat, five factions, Anna's missing uncle, the inside man, Anna's kidnapping, the monsoon
  finale with five endings plus hidden ones. NPCs remember what you did.
- **Anna now starts at CSMT** with her own opening chapter (porter, UTS ticket, first local to Dadar).
- **The story moves only when you're both online.** Alone you can still work, shop, sleep and explore.
  The arrival chapters are the exception.
- **Map grows** to Kurla, Wadala, Santacruz, Vile Parle, the airport, Andheri, Ghatkopar and Powai,
  with the Western, Central and Harbour lines extended.

# Handoff: Phases 1–4 (built overnight, 1 Nov 2026)

You asked me to build Phases 1 through 4 without stopping for questions. This file covers what's in the
game now, the decisions I made on your behalf, what to try first, and what's known to be rough.

## What's in the game

### World
- **Real Mumbai, 20 km × 6 km**: Colaba to Khar Road, built from OpenStreetMap. That's 27,000 buildings,
  17,000 roads, 57 stations and real coastlines (Back Bay, Mahim Bay, Worli, the docks).
- Buildings have shopfronts with signboards ("Irani Café", "Patel Electronics"...) on walls facing roads,
  rooftop water tanks, parapets and hoardings.
- Streets have pavements, painted black-and-yellow kerbs, street lights with glowing light pools at night,
  and roadside trees.
- Day/night cycle (1 game day = 48 real minutes): sun arc for Mumbai's latitude, stars, lit windows,
  sodium-orange night glow, and bloom on High quality.
- Chunk streaming plus quality presets (High / Medium / Low) for PCs and phones.

### People
- **Real 3D characters** from the Microsoft Rocketbox library (MIT licence): Sarang, Anna, 24 crowd types,
  police, and a child model for Chotu. Skin and hair tones were adjusted for Mumbai during conversion, and
  the police uniform was recoloured to khaki.
- Proper animations: idle, walk and run, blended by speed so feet don't slide. Also sitting, phone use,
  talking, laughing, dancing, waving and more.
- **Crowds**: up to ~240 pedestrians on High, drawn with vertex-animation textures (about a dozen draw
  calls for everyone). Anyone within ~18 m switches to a fully animated character.
  - They walk the pavements, gather around stations, use their phones and chat in pairs.
  - Commuters head towards stations in the morning rush and away in the evening.
  - Numbers follow the time of day.
  - You can talk to anyone (E).
- **Police**: khaki constables patrol near police stations and big stations; white police jeeps drive in
  traffic.

### Life (Phase 2)
- Needs: hunger, energy, hygiene, mood, health. Neglect them and you collapse and wake up in hospital with
  a bill.
- Wallet plus bank account, UPI transfers to each other, ATMs, sending money home, transaction history.
- 800+ shops and food stalls from real OSM data (vada pav, chai, Irani cafés, Udupi places, restaurants,
  kirana stores).
- Your room in **Shanti Niwas chawl** (Dadar West): sleep, cook (9 recipes using kirana groceries), and
  bathe in the common bathroom. The terrace is reachable.
- Sleeping time-lapses the night (20× speed) when everyone online is asleep.
- **Jobs**, each with its own mini-game and level-ups:
  - Zappy Eats delivery partner: real restaurants to real addresses, paid by distance and speed.
  - Stall helper at Fatima Aunty's: an evening-rush serving game.
  - Freelance designer: match the client's brief.
  - Office clerk at Kamala Mills: weekday shifts, a typing game, and getting fired after 3 late days.
- Rent of ₹6,000 is due by Day 10 to Ramu Kaka.

### Story
- The full story bible is in `docs/STORY.md`: 5 acts, ~40 chapters, side arcs, and a cast with helpers and
  betrayers (Vicky, Meera, Bhau, Rohan) related to both of you.
- **Playable now: the Prologue, all of Act 1 and the start of Act 2** (about 20 chapters), with cinematic
  conversations, choices that set flags, and phone calls from Aaji and Papa.
- One co-op chapter so far: "Chai on the Terrace", where both of you must be on the terrace in the evening.
- The pacing gates (game day, time of day, money targets) stretch it over several weeks of play as intended.
- Later acts (jail, markets, the wedding) need Phases 5–9, as planned.

### Transport (Phase 3)
- **Local trains** on the real Western, Central and Harbour routes, traced along the actual tracks.
  - A shared timetable, so both of you see the same trains in the same places.
  - 12-car EMUs with line liveries.
  - Board at an open door while the train stands at the platform, ride standing in the doorway, and press
    E to get off or J to skip ahead.
- Tickets: ₹10 single or ₹150 monthly pass in the **UTS** app. Riding ticketless risks a ₹250 fine from
  the TC.
- **Mindicator** shows live departures per station and plans routes ("no direct train, change at Dadar").
- **Wheels** app: buy a used scooter (₹28,000), hatchback, sedan or SUV, delivered outside the chawl.
  Driving uses fuel; refill at real petrol pumps; parking spots are saved.
- **Uber** app: book an Auto or Uber Go. The driver comes to you along real roads and takes you there; the
  fare is charged per km.
- **Traffic**: autos, kaali-peeli taxis, cars, BEST buses and police jeeps drive on the left, queue, and
  stop for you.
- The other player sees you on your scooter, in your car, or standing in a train doorway.

## Decisions I made without asking (please review)
1. **Character models**: Microsoft Rocketbox (realistic, free, MIT). Mixamo needs an Adobe login, which I
   can't use, and Ready Player Me has shut down. Sarang is Rocketbox "Male_Adult_17" (blue hoodie); Anna is
   "Female_Adult_08" (grey tee, jeans). Clothes can't change yet; the outfit system arrives with the mall
   (Phase 5).
2. **Map extent**: Colaba to Khar Road (the island city plus Bandra). The rest of the suburbs can be added
   later with the same pipeline.
3. **Both of you start at Dadar.** The story says Anna arrives at CSMT, but I kept a shared start so you
   meet early. Easy to change.
4. **Trains are faster than real life** (cruise ~94 km/h, 22 s at each station, every 2.5 minutes per
   direction) so a ride takes a few minutes, not 40. All trains stop everywhere (no fast trains yet).
5. **Traffic and crowds are local**: each of you sees your own (only trains, story NPCs and each other are
   shared). This keeps the network tiny. Fully shared crowds would need a server-side simulation.
6. **Brands are fictional parodies** (Zappy Eats, Kesari Chai, Bombay Cola) to stay clear of trademarks.
   Real place names come from OpenStreetMap.
7. **Pacing**: a delivery pays roughly ₹60–180, a stall shift ₹350 plus tips, a design gig ₹350–1,000 and
   an office day ₹900.

## Try this first
1. `npm install` (if not done), then `npm run dev`, then open http://localhost:5173.
2. Set your passcodes (see README). Until then the dev test passcodes in `server/config/dev-seed.json` work.
3. Play the Prologue: talk to Chotu at Dadar, open Mindicator (M), find Shanti Niwas, then talk to Ramu
   Kaka.
4. Take the Zappy Eats job from the Jobs app (P), go online and do deliveries.
5. Go to Dadar platform, wait for a train in Mindicator → Trains, board with E, and get off with E.
6. In the evening, both of you go up to the chawl terrace for the first co-op chapter.

## Known rough edges
- Station forecourts and platforms are huge raised slabs from OSM data; people walking the roads underneath
  can disappear into them.
- Flyovers and the Sea Link sit at road level (no ramps or elevation yet).
- Pedestrians walk through each other and occasionally through walls where a pavement runs into a building.
- Traffic ignores junction right-of-way (no signals yet) and cars pass through each other at intersections.
- No real interiors except the chawl; offices, cafés and shops are entered via their doorstep.
- The auto-rickshaw canopy is a little boxy; the cars are procedural (smooth, but not photo-real).
- First load takes a few seconds while the crowd animations bake in the background.

## Performance (measured on this PC, High quality)
- Busy Dadar street at 10 AM with crowd and traffic: **~120 fps**, ~420 draw calls, ~1.6 M triangles.
- Low quality at phone size: 140+ fps on this PC (real phones will be slower but should stay playable).

## Next phases (when you're ready)
- **5**: restaurants with full menus, the mall with 30–50 brands and outfits, buying and renting property.
- **6**: stock market and options.
- **7**: crime, police chases, jail (Act 3 of the story).
- **8**: pets, relationship, wedding (Act 5).
- **9**: the remaining story acts and cutscenes.
- **10**: polish (landmarks, audio, monsoon).
- **11**: deployment.
