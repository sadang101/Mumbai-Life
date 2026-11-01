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
