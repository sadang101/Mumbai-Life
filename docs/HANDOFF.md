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
