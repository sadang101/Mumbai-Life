# Raw source assets moved to Google Drive (8 Dec 2026)

`tools/models/raw` and `tools/osm/raw` are now junctions to `G:\My Drive\MumbaiLife-assets\models-raw` and
`...\osm-raw` (Google Drive for desktop, stream mode). Scripts read them unchanged; first read of a file
downloads it. If `G:` is not mounted, `convert.mjs` / `build.mjs` / `fetch.mjs` fail to find raw files: start
Google Drive. New large source assets (Blender .blend, textures, high-poly) go in `G:\My Drive\MumbaiLife-assets`;
the repo keeps only game-ready files. To move to an external drive later: copy the folder, re-point the junctions
(`rmdir tools\models\raw` then `mklink /J tools\models\raw <new path>`).

# Balconies and window grilles (8 Dec 2026)

Sarang: "add balconies and grilles too". builders.ts `bayExtras`, on the outer walls of plastered buildings,
first floor and up, lined up with the facade texture's windows (3 m bays from the wall's u, window in the middle):
- **Balconies:** about 12% of bay columns on ordinary blocks (style 0), every floor of the column: a 1.1 m slab
  and, on half the columns, a 1 m parapet (ledges mesh, wall material); the other half get a 1 m steel railing
  with a 5 cm handrail (grille mesh, the wall's grille colour).
- **You can climb onto balconies** (Sarang: "make balconies solid so i can stand on them"). Each balcony has a
  hidden collision shell (slab plus the three sides, 1 m up; `balconyShell` in the chunk collider), and the chunk
  lists them (`BuiltChunk.balconies`: wall point, normal, floor height). `balconyClimb` (builders.ts) answers a
  Space tap: facing the wall under a balcony 1.5-3.7 m up, a half-second pull-up over its rail onto it (so you
  can go floor by floor); on a balcony facing out, over the rail and down to the street (no fall damage). A
  "Space Climb" prompt shows when a climb is on. LocalPlayer `climbStep` moves the feet along the path, through
  the rails, in CLIMB_TIME (0.95 s), eased.
- **Climbing animation** (Sarang: "add a climbing animation"). The clip library has no climb, so AnimatedCharacter
  poses the bones itself (`CLIMB_KEYS`): reach up with knees bent, pull up with knees tucked, one leg over the rail
  pushing down on it, stand. New anim state `'climb'` (shared AnimState) times it, so the partner's copy plays it
  too from the state messages. teleport/carry/follow now cancel a climb in progress. Checked in game: up, rail and side walls hold you, up again, vault off, land. ~11.5k balcony floors
  loaded at Dadar, about 140k extra collider triangles; the per-frame prompt lookup costs about 6 µs.
- **Box grilles:** 30% of the other windows: a 25 cm deep cage of bars (front, sides) with solid top and bottom,
  painted one of five colours per wall. New `mats.grille`: a 64 px canvas of bars (one tile per 0.5 m),
  alpha-tested, double-sided, no shadow casting.
- Both live in the chunk's detail group only. Measured at Dadar, day: +5 draw calls, about 110k grille triangles
  drawn, about 330k held across the loaded chunks; frame time within noise on this PC. Far away the bars
  thin out to the frame (mipmapped alpha), which reads fine.
- Not done: grilles on shop-wall first floors (the shop sign
  hides half that window), grilles on chawls' balconies/galleries.

# Buildings with depth: carved windows, ledges, entrances (8 Dec 2026)

Sarang: "work on the building, give it structure, carve windows and doors, make it more realistic".
Real cut-outs on every window across the city would multiply the triangle count, so:
- **Windows (materials.ts `recessWindows`, no extra triangles).** The facade shader draws the glass
  30 cm behind the wall (12 cm on office glass): the texture is looked up where the view ray meets
  the sunken glass, and where it hits the opening's side first that pixel is shadowed wall (the
  reveal). Lit windows at night move with the glass. Uses the roughness map as the window mask.
- **Sunshade ledges (chajjas)** over each floor's windows on plastered buildings (builders.ts
  `ledge`), drawn only on nearby chunks (detail group): +16 draw calls, +25k triangles on screen
  in a street at Dadar, frame time unchanged within noise. They hold ~177k triangles in memory for
  the loaded chunks.
- **Entrances** (builders.ts `entrance`): one per plastered building with its ground floor at street
  level, on the longest wall that isn't shops (a road-facing one first), centred on a window bay. The
  wall is cut around a real opening 30 cm deep, with a two-leaf door (solid) and a concrete canopy.

**Not done:** balconies, grilles and AC units as geometry; office towers keep flat glass with no
ledges; doors don't open (the buildings have no insides).

# Stations, real-feeling locals, and a bicycle (7 Dec 2026, fourth round)

Sarang: "add stations, also fix the trains and local. physics of the local ... actual train like model, with
you catching a train, people inside as well. add bicycle as your default vehicle to roam around. keep
testing ... till you see it working fine". Tested on the alt copy (alt-server 2667, alt-client 5273).

**Tracks (client/src/world/railLayout.ts, new).** The map traced Western and Harbour (Mahim–Goregaon) and
Harbour and the Kurla branch (out of CSMT) on the very same track, so their trains drove through each
other. Each line now gets its own centreline, moved sideways in 13 m slots where it would sit on a line
laid out before it, easing in and out over ~200 m. Stops keep their place along the new path.

**Stations (client/src/world/Railway.ts, new).** 130 platforms at 52 stations, built from the timetable:
- Ballast, sleepers, rails and overhead wires with portals every 60 m along every line.
- Side platforms 1 m high (shared as an island where two lines run side by side), yellow edge,
  ramps at the ends, a canopy with tube lights over the middle 150 m, columns, benches, a booking
  office, a tea stall, hanging yellow name boards and a train indicator.
- A footbridge 50 m past the middle with stairs down to each platform. Walkable: up, across, down
  (checked at Dadar: 1.0 m to 8.2 m and down to the far platform; the deck ends have walls).
- People waiting: the platform fills up until the next train and empties while it stands there.
- OSM rail lines, platforms, buildings and station signs that fall on the new tracks are dropped.
- At the ends of a line (Churchgate, CSMT, ...) the station is built where the train really stops,
  as far in as it fits (`stationMiddle`), not on the end of the line.

**Trains (Trains.ts, trainModel.ts new, shared/src/game/rail.ts).**
- Bogies with wheels, underframe boxes, couplers, roof vents, pantographs, cab nose with
  headlights and marker lamps (glow at night), and the destination on the cab ("S  MULUND").
- Trains stop with their middle at the platform (they used to stop with their head there).
  Acceleration 0.8 m/s², a slight sway with speed.
- Catching a train: walk into an open door while it stands or is still pulling out (under 4 m/s).
  E on the platform also boards. Inside: walk the aisle and doorways, E sits on a free seat or
  gets off at a stop, hang at the open door while it moves, J skips to the next stop. Stepping
  out of the door at speed is refused ("Too fast to jump off").
- The side of a car is a wall. A moving train hits anyone on the track (knocked down), and now
  also blocks vehicles and throws a cyclist off.
- Fixed on test: J skipped two stops (Dadar to Mahim instead of Matunga Road).

**Bicycle (Transport.ts, vehicleModels.ts).** B (or the cycle button on touch) gets on your
bicycle anywhere outdoors; B again parks it on its stand beside you ("Ride your cycle (B)").
Pedal W, Shift to pedal hard (top 7.5 / 9.5 m/s), no fuel, the wheels and cranks turn, it leans
into turns. Your partner sees you on it (with the two-wheeler pose, fixed on test).

**Checks:** typecheck, `npm test` (now also `server/src/rail.test.ts`: stops centred, termini inside
the line, the stop after a standing train), validate-story, `npm run build` all pass.

**After review (same day)**
- Riding to the end of a line dropped you onto the track (the train vanished on arrival). Trains now
  stand a dwell at the terminus too, and if you stay on you step out onto the platform (checked at CSMT).
- Harbour and Kurla tracks crossed other lines' platforms at Jogeshwari, Andheri, Sandhurst Road,
  Cotton Green and Goregaon. Platforms now stop short of another line's trains (`platformSpan` in
  railLayout.ts, 11 of 144 platform sides trimmed, shortest 76 m; no footbridge where the stairs
  wouldn't fit). `server/src/rail.test.ts` checks this on the real rail.json.
- Track is built only near you and freed 400 m past the view distance (all of it was ~100 MB of
  vertices built at load). Overhead-wire masts on platforms are solid.
- Smaller: no per-frame matrix allocations for car ends; the "Board" prompt only looks at nearby cars.

**View distance that adapts to the device.** The Detail setting (auto: low on touch devices, high
on 8+ cores) already sets how far chunks load, props draw and how many people walk about, and slow
frames already lower the resolution. New: when frames stay slow at the lowest resolution, the game
draws less far (whole chunks, trains and track) in steps down to 60%, with thicker haze so the city
fades out; when it runs smooth again the distance comes back first, then the resolution
(`adaptResolution` in Game.ts, `ChunkManager.view`).

**Still open**
- No buffer stops at the ends of the lines; the stairs pass through the canopy roof.
- Calling B away from your parked cycle brings it to you (no walking back to it).
- A car (not a cycle) hit by a train is only pushed aside, no crash damage.
- Not checked: frame rate at full speed (test pane is throttled; stations and trains add ~35 draw
  calls), a real phone, how the reduced view distance looks by day.

# Gap hunt, reliability and speed (7 Dec 2026, third round)

Sarang: "complete other phases ... look for any gaps ... refer some game reports online ... a fully fledged
game which can work, look good and is efficient for system and reliable". Phases 1–10 are built; Phase 11
waits on the hosting choice. Tested on copies (servers 2777/2787 on scratch saves, vite 5175).

**What the reading said, and what was applied**
- Measure draw calls before optimising; instancing/merging cut calls; cost often is per pixel
  (three.js forum, 3lens guide). Measured: about 245 calls and 11–12 ms a frame at 1024×768 in the city.
- Life-sim reviews (inZOI, Sims) blame hollow worlds, shallow social play and bugs that break
  immersion; GTA interviews credit crowds and police that react, and a world that runs on its own.
- Game-feel writing: every action needs clear feedback (sound already covers buttons and notices).

**Fixed / added**
- Server crash: one `null` (or any non-object JSON) message, even before login, killed the server.
  Now refused; every message and the world tick are wrapped (logged, server keeps running), and an
  uncaught error saves the world and exits so systemd/Docker restart it. Checked: 1,688 junk messages
  of every type plus the 769-action fuzzer, server alive, no money or NaN issues.
- Speed: the 13 point lights of the rooms built off the map (restaurant, mall, jail, shops, flat...)
  were lit all the time, so every city pixel paid for them; now only lights within 150 m of you while
  you are inside one (Game.ts). ~10% faster frame at 1024×768, more on high-DPI screens and phones.
- Dynamic resolution (Game.ts `adaptResolution`): 2 s under 45 fps drops the pixel ratio a step (to 60%
  of the setting at most), 15 s over 58 fps raises it back. Checked by forcing slow frames.
- Relationship gaps closed (server/src/dates.ts): Bandstand walk, Juhu Beach sunset, Gateway of India
  evening (new places `bandstand`, `juhu_beach`, `gateway`, also in tools/osm/build.mjs), street food
  together, and a rose as a once-a-day +3 gift. Checked with two scripted players.
- Crowds react: a fight or police jumping out of a jeep sends nearby walkers hurrying away and makes
  people standing about turn and stare (`Crowd.scatter`).
- Docs: CRIME_JAIL.md no longer says jeeps/roadblocks/raids are missing (they are in PoliceOps.ts).

**Looked at and fine:** the spawn at Dadar fills with people within seconds at real frame rates (my
first empty shots came from a throttled test loop); shops, mall, jail as in the round below.

**Still open**
- Fast trains: each direction has one track in the map, so an express would drive through the slow
  train ahead. Needs a second track pair per corridor (map + platforms), a bigger job.
- Wedding outfits (no sherwani/nauvari models in the Rocketbox set).
- Station areas are platforms only (no station buildings); building facades are simple repeating boxes.
- Not checked: a real phone, a real full-speed frame rate (the test pane is throttled).

# Wedding, police chase, walk-in shops (7 Dec 2026, second round)

Sarang: "test wedding and police chase, also can we enter malls and shops, with actual things displayed?
model everything well". A Sonnet session built the goods kit, the mall restock and the jail barrack.
Tested on copies (server 2777 with a copy of the QA save, vite 5175); the real server/data was not touched.

**Wedding:** played in the browser from proposal to married (ring from Tanishka Jewellers, propose
emote, wedding talk, Shaadi Planner booking, haldi, sangeet, mandap, church, reception). No server errors.
- The phone home screen is now redrawn when the phone opens, so stage-gated apps (Shaadi Planner) appear.
- The five venues have dressed sets (client/src/world/WeddingSets.ts), built within 600 m while that
  quest step is active and taken down after. Each scene's `turn` in shared/src/story/wedding.ts matches
  its set. Four venue points moved off roads/drops (places.json, and the same shifts in tools/osm/build.mjs).
- Still a gap: the Shaadi Planner says wedding outfits are "coming later".

**Police chase:** 3 stars brings 3 constables. They used to walk through walls and bunch up. Now
CrimeClient steers around solids by raycast, rejoins from a clear bearing when stuck 2 s, takes a slot
around you and keeps 0.7 m apart. Checked: 0 wall crossings in 588 moves, arrest and Arthur Road work.
Not tested: escaping by running, bribes.

**Walk-in shops:** E at a kirana or clothes shop on the street now enters a stocked room
(client/src/world/ShopInterior.ts, client/src/game/ShopVisit.ts), off the map at x 70000 like the
restaurant. Kirana: back-wall and side shelving of packets, counter with sweets jars and scale, chips
strips, rice sacks, vegetable platform, a cold-drinks fridge, eggs and pav. Clothes: shirt rails, kurta and
dress rails, shoe shelf, mirror, saree pigeonholes and gaddi, counter, folded tables, two trial rooms,
mannequins. Buying uses the same panels and server prices (counter = shop panel; racks, trial room and
counter = try-on). Closed hours give a toast. Other shop kinds keep the pavement panel.
- One room per kind: every kirana looks the same inside; only the board changes.
- After a reload inside, "Step out" goes to the first shop of that kind (the visited one is not saved).

**Mall and jail (Sonnet):** client/src/world/goodsModels.ts is a kit of ~59 goods kinds in 3 shared
materials. MallInterior stocks every store by category (rails, TVs, shoes, jewellery cases, shelves).
JailInterior's barrack has double-deckers with bedding, roof and fans, barred windows, a toilet corner and
a matka. I halved the mall's six hall lights (90/70 to 45/35): store fronts were blown out.
Still: the big mall hall looks hazy/bright at distance and point lights make bright ceiling patches in
the jail and the shops (bloom); goods in the mall are one mesh per material (no culling, ~110k tris).

Checks: client tsc, `npm test`, `tools/validate-story.ts`, `npm run build` all pass.

# Whole-game QA pass (7 Dec 2026)

Sarang: "go through all the phases and remove all errors and bugs ... test all ... start till ending".
Everything ran on copies (a fresh save on 2767, a copy of server/data on 2777 + vite 5175); the real
server/data was not touched.

**Fixed**
- Server: `pay()` accepted NaN or negative amounts (a client bug could have made balances NaN); `fare`
  crashed on a non-string text; `task` quality is clamped and NaN-safe (server/src/life.ts). Found by a
  fuzzer that sends every action with garbage values.
- Review items: the proxy IP is the last `X-Forwarded-For` entry; `HOST` listen address (127.0.0.1 in the
  systemd unit); restore refuses while the server runs; Docker passcode and restore steps; a store test
  (`npm test`: 40 simulated days of snapshot rotation, reopen, backup copy).
- Sea: the water normal map stored height instead of normals, so the sea showed camouflage-like bands.
  Real normals now (materials.ts `waterNormalCanvas`); checked by day, night and at Marine Drive.
- Driver: the 'sit' clip puts the hips 0.55 m above the feet, but seats were given at the cushion, so the
  driver sat 0.55 m high with the head through the roof. `SIT_HIP` in vehicleModels.ts now lowers the
  rider (driving, hail rides, the partner's vehicle), and a 'drive' pose swings the shins forward so the
  feet stay in the footwell (not on scooters). Checked: hips on the cushion, eyebrows 0.25 m under the
  roof, no feet under the car, pose released on getting out.
- HUD: the one-line hint ran under the needs panel on windows under 1100 px; hidden there now.

**Checked and fine**
- The whole story, by an auto-player for both players (scratch harness): both picks play from the
  Prologue to an ending (`ordinary`, `empire`), 52 quests done, 0 stuck, no server errors. Not reached
  by it: the other endings, `w1_plan` (needs the proposal) and `rel_something_wrong` (low trust).
- All 29 cutscenes load every actor and end with input back. Dialogue with choices, small talk.
- Every map shop's menu; clothes shops and mall brands open their catalogue; buying works.
- Traffic: 60 cars of 7 kinds, all moving, no overlaps. Crowd: 153 of 154 walking, no car hits.
- Roads in Bandra, Andheri, Ghatkopar, Marine Drive. Driving a bought sedan (~41 km/h, brakes, parks,
  fuel and position saved).
- Mobile: landscape 740x360 HUD, portrait "turn sideways", all 12 phone apps, the shop sheet. No console
  errors.
- Typecheck, `npm test`, tools/validate-story.ts (no problems), production build.

**Not checked:** a real phone, play at full frame rate (the test browser runs at a few fps), the
wedding/proposal path in the browser, Uber/auto, train rides, jobs, police chase, pets, dining and
furnishing in the browser (their server actions passed the fuzzer and the auto-player).

# The full city, the last landmarks, and the deployment kit (Phase 10–11, 7 Dec 2026)

Sarang: "continue where you left and also proceed to next phase".
- **Sea Link and Haji Ali** (Sonnet, client/src/world/landmarks/seaLink.ts, hajiAli.ts), reviewed by the
  lead. Fixed on review: Haji Ali's causeway had railings but no deck to stand on over the sea, and the
  platform had no floor (the island is partly sea on the map), so you fell in and were pulled back to
  shore; both are solid now (checked: standing mid-causeway over the sea and on the platform). A stray
  23 m OSM block (1349899600) stood on the island next to the dargah; it is hidden now.
- **The full city.** Six more OSM areas (tools/osm/areas.json): Jogeshwari to Dahisar in the west,
  Vikhroli, Kanjur Marg, Bhandup, Mulund, Govandi, Mankhurd and Trombay in the east. The map now runs
  from Colaba to Dahisar (12,141 chunks, was 6,048). Trains run further: Western to Dahisar (35.9 km, 23
  stops), Central to Mulund (30.3 km, 18), Harbour to Goregaon (26.3 km, 17), Kurla branch to Mankhurd
  (21.2 km, 14). Homes in Chembur, Goregaon, Malad, Borivali and Mulund (60 listings, was 40; appended,
  so the old ones keep their names). Checked against a backup of the old map: all 36 story places and all
  85 old stations are exactly where they were, and only the 286 chunks along the old northern edge
  changed. In the game: Borivali and Mulund stream with roads, rail, buildings, crowds and traffic, and
  a frame costs the same there as in Dadar; login to playable took 3.8 s (dev server). roads.json is 12 MB
  now (loaded once at start; brotli in production). Overpass was overloaded on 6 Dec and two areas needed
  a second run; fetch.mjs caches finished tiles, so just run it again.
  OSM names to know: "Jogeshwari (Western Line)", "Jogeshwari (Harbour Line)", "Kanjur Marg".
- **Phase 11 is ready to host** (docs/DEPLOY.md): SQLite world store with hourly and daily snapshots
  (server/src/store.ts `SqliteStore`, production default, imports world.json once), `npm run backup`,
  `npm run backup:list`, `npm run restore -- <id|file>`, `CONFIG_DIR` and `TRUST_PROXY`, a Dockerfile,
  deploy/Caddyfile (HTTPS) and deploy/mumbai-life.service. Development still uses world.json
  (`STORE=json` default outside production), so nothing changes for local play.
- **PowerShell note:** PowerShell's npm wrapper drops a bare `--`, so flags like `--list` never reach a
  script; that is why the snapshot list is its own script (`backup:list`). Positional arguments
  (`npm run restore -- 12`) do arrive.

# Landmarks (Phase 10, 6 Dec 2026)

Sarang: "Landmarks next". Famous places were plain grey OSM blocks; now they are hand-built models at their
real footprints (client/src/world/landmarks/).
- **How it works.** Each landmark is a `LandmarkDef` in its own file, listed in `registry.ts`: OSM ids it
  replaces (`hide`, which builders.ts leaves out of chunk meshes and colliders), a site (x, z, yaw; local +z
  is the front), and `build()`. `Landmarks.ts` (Game field `sights`) builds each one the first time you come
  within 1.6 km, one per frame, keeps it, adds its colliders, and ticks its night lights. A model that
  throws is logged and skipped, never taking the city down. `kit.ts` has the shared parts: canvas-drawn
  stone and facade textures (no image files), pointed arches, domes, footprint walls and roofs, and the
  collision prism of a footprint.
- **Gateway of India.** The great pointed arch and two side arches (you can walk through all three),
  four turrets with domes, a jali attic and the low central dome. Floodlit at night.
- **CSMT.** The real footprint in four storeys of Gothic windows (lit at night), pinnacled parapet,
  gables and spired towers round the forecourt, and the octagonal ribbed dome on its drum with Progress on
  top (~68 m).
- **Taj Mahal Palace.** Six storeys of red-arched windows with white balconies (all lit at night), the
  great red dome, four corner towers with red domes, chhatris along the sea front.
- **Marine Drive, the Queen's Necklace.** The 2.5 km sea wall from Nariman Point to Chowpatty, traced
  from the map's own land/water edge (so it sits on the shore), with its coping (you can stand and sit on
  it), about 2,600 tetrapods in the surf (one instanced draw call, no shadows), and a lamp every 25 m. At
  night the lamp heads and a fog-free glow point per lamp string the curve of the bay with light, visible
  from across Back Bay.
- **Cost.** 2 to 5 draw calls and about 8k triangles each (Marine Drive: 5 draw calls, ~110k instanced
  triangles for the tetrapods).
- **Checked in the game** by day and night (the isolated 2767/5174 pair): all three build without
  errors, the old blocks are gone (their colliders too), and rays through the Gateway's arches pass while
  its piers, wings and turrets stop you.

# Act 5, the endings, the epilogue, and the monsoon (6 Dec 2026)

Sarang: "continue with your remaining phases". Phases 5 to 8 were already in the game; Phase 9 was missing
its last act. Now the whole story can be played to the end.
- **Act 5, "The Last Monsoon" (shared/src/story/act5.ts).** Starts after Bhau's Downfall (a4_sting).
  Flood City (Kadam's red-alert text, the flooded lane at Shanti Niwas, Sunil, where the tin sleeps, Kadam
  at the station); Thomas (Anna gets a text only family could write and goes to Mount Mary; Sarang asks
  Pinto about an old Padmini), then The Caretaker (Thomas Joseph, alive); Vicky Returns (out on his deal at
  Dadar market, or behind the Arthur Road mesh, from `vicky_deal`), forgiveness or justice decided together;
  Two Halves (Sarang: Kadam's call and Rohan's offer; Anna: Thomas and whoever you saved at the gala); The
  Final Decision on the terrace, where each of you tells your half and you choose together.
- **Eight endings.** A The Ordinary Life (court, Rane arrested, an informant's reward), B The Business
  Empire (Mehta Ventures signed over, ₹20 lakh), C The Underworld (the docks, ₹5 lakh clean plus dirty
  money, 2 police stars), D The Truth (the court steps, Papa calls), E Together, Always (the pages burnt on
  the terrace). Hidden, checked first: Two Monsoons (trust between you below 30, whatever you chose),
  The City Testifies (Truth + you saved Vora + Meera was forgiven), Raja of the Docks (Underworld + you
  saved Salim + you forgave Vicky). Each sets `finale` and `act5_done`.
- **Epilogue.** Chotu's Annual Day (Kohinoor Hall; the speech changes with Chotu's books and Vicky) and
  Sapno Ka Sheher (Marine Drive at sunset). It sets `story_done`, and the **end credits** roll once
  (client/src/ui/Credits.ts: the ending you reached, the cast, "Back to Mumbai"). The city keeps going.
- **Engine.** Conditions can now check trust between you (`couple`, `coupleBelow`) and combine (`all`,
  `any`). Branches after a chapter for two count both players' flags (Anna forgave Meera, Sarang paid for
  Chotu's books). Number keys 1 to 9 pick dialogue choices (the final choice has five).
- **Monsoon weather (Phase 10).** shared/src/game/weather.ts decides rain from the game clock, the same for
  both of you: roughly one day in four or five has a spell of 1 to 4 hours, light or heavy. Act 5 forces a
  storm from the moment Flood City opens until an ending. client/src/world/Weather.ts draws the rain (and
  splashes on High), the sky goes overcast and the fog thickens (Sky.weather), roads and pavements go dark
  and glossy (materials.setWet), and RainSound adds rain and distant thunder (muffled indoors; it follows
  the City sounds switch). Weather.ts, RainSound.ts and weather.ts were written by Sonnet from my spec; I
  wired them in and tuned the look (no white glare on wet roads, a readable night storm).
- **Checked.** A two-player script plays Act 5 and the Epilogue on a fresh save for every ending, plus a
  run where you disagree before agreeing: 9 runs, 47 to 49 checks each, all passing. In the game: the
  credits, the storm by day and by night, and the Flood City cutscene in the rain. Heavy rain costs under
  about 1 ms a frame on High. Typechecks, the story validator and the production build are clean.
- **Not done.** The other Act 5 cutscenes were checked by script, not each on screen. There is no
  flooded-street water (rain, wet roads and fog only), and trains still run during the storm.

# The phone as a handset, and a full-screen map (20 Nov 2026)

Sarang: clicking the map should open it and let him close it; the phone should be "an actual phone ... how it
is in GTA 5", not a panel down one side.
- **Phone (Phone.ts, systems.css):** below 700 px wide or 520 px tall an old rule turned the phone into a
  full-height side panel (the app's browser pane is narrower than that). Now it is always a handset: a fixed
  360 x 760 design (bezel, side buttons, notch, status bar) scaled to fit the window (--ps), rising into the
  bottom-right corner with a slight tilt. Home screen: wallpaper with a skyline, big clock and date, the app
  grid; apps open inside the screen. The bar at the bottom goes home, and from home puts the phone away;
  the ⌄ button, P, Esc, or a click anywhere outside the phone also put it away.
- **Map (BigMap.ts, MapView.ts):** clicking the minimap or pressing M opens a full-screen map (drag, scroll or
  pinch to zoom, + / - and centre-on-me buttons, a legend, the area name); ✕, Esc, M or a click on the dark
  surround close it. Before, M opened the Mindicator app inside the phone and the minimap did nothing.
  Opening the map puts the phone away and the other way round. Mindicator's map tab and the big map share
  MapView (drag, zoom, markers).
- Checked in the game at 1280 x 720 and 812 x 375 (landscape phone size): every way of opening and closing
  both, an app inside the phone, Mindicator's map and station list. Not checked on a real touch phone.

# Streets, junctions, trains with insides, ragdolls, new vehicles (18-20 Nov 2026)

From Sarang's request: ragdoll physics; trains like real ones with an interior, people sitting, fans and
seats; better autos, cars and all vehicles ("glitchy and broken"); zig-zag roads, and people walking
through footpaths as if they did not exist.

- **Roads (tools/osm/streets.mjs, new; tools/osm/build.mjs).** What was wrong: every OSM way was drawn as
  its own ribbon, so at junctions several ribbons overlapped with their lane markings and kerb stripes
  crossing at angles, footpath slabs of one road sat in the middle of another's carriageway, roundabouts
  were octagons of stripes, and the road drawn (simplified at 0.5 m) and the road walked and driven
  (simplified at 0.8 m) were not the same line. Now one shape is used for both: roads are split at
  junctions, small digitising wobbles removed (1.2 m), every bend rounded into a curve sized to the road,
  and each road cut back where it meets others. The junction is filled with one asphalt patch whose
  outline follows each road's edges with rounded kerb corners (radius about half the narrower road),
  footpaths continue round each corner, and zebra crossings are painted at junctions of three or more
  roads (not round roundabouts, not on short stubs between close junctions). Junctions are stored
  compactly in the chunks (per road end: direction, half width, footpath width, cut-back, flags) and drawn
  by client/src/world/junctions.ts (patch triangulated by ear clipping). Map: 21.6 MB (was 14.2).
  roads.json edges carry trimA and trimB, and a "junctions" list gives the roads round each junction.
- **Walkers (Crowd.ts).** The footpath now ends where the road is cut back, and there people walk round
  the junction: along the corner footpaths, across zebras only, choosing the way with fewer crossings
  (`ringRoute`). Mid-block they no longer cut across the road when the footpath is blocked; they turn
  back. Footpaths on one-way roads are walked both ways. Measured near Dadar: 3.9% of sightings on a
  carriageway, 2.7% of those on a zebra or corner, 0.35% anywhere else (before: 30 of 168 people on the
  road at once, most crossing mid-block).
- **Vehicles (Sonnet; vehicleModels.ts, Traffic.ts).** All eight rebuilt (Bajaj auto, Padmini kaali-peeli
  taxi, hatch, sedan, SUV, BEST bus, police Bolero, Activa-style scooter) with real windows, pillars,
  bumpers, lights and wheels in arches; traffic headings no longer snap at polyline vertices, no
  hairpins, smaller jumps at junctions, fewer overlaps (details in Sonnet's report; a few overlaps
  remain on two coincident road edges). Footprints now include speed.
- **Trains (Trains.ts, trainInterior.ts new).** Windows (with bars) and doorways are cut out of the
  coaches so you see in and out; cars within 80 m get an inner lining, floor, facing steel benches in
  bays, luggage racks, grab poles and handle rails at each doorway, tube lights and ceiling fans that
  spin; cars within 55 m are filled with passengers (seated on the benches, standing in doorways and the
  aisle; packed in the rush hours, few at night), drawn by the instanced crowd with a new baked "sit"
  pose (VAT_CLIP.sit). Riders now stand on the car floor. 576 passengers beside you: 10.2 ms a frame.
- **Ragdolls (characters/Ragdoll.ts new).** Eleven capsules jointed at hips, knees (hinges with limits),
  shoulders, elbows, neck and spine, with a per-step correction keeping ball joints in natural range.
  A traffic vehicle that hits you knocks you down; the person gets up where they land after lying still.
  The vehicle you drive knocks down pedestrians (close ones as ragdolls, who then get up and walk on).
  Traffic now brakes for people at a realistic emergency stop (9 m/s^2) instead of instantly, so stepping
  out right in front of a fast car gets you hit. Ragdolls land on a floor only they collide with (most
  ground has no collider); new collision groups keep ragdolls off the player's capsule, walkers and camera
  rays. Dev: `/ragdoll` in chat.
- **Story places checked against the new roads (tools/osm/build.mjs):** places are now picked against the uncut
  roads (a junction patch is road too), long straight segments are found by the lookup (a 300 m stretch was
  invisible), flyovers count as road (they are drawn on the ground here), and pavement spots must be off every
  carriageway. No story place is on a road any more; Rohan's office and the hotel entrance were on one before
  today. Compared with the old map: the chawl and Kaka are unchanged; the hotel moved 11 m, CSMT exit 9 m,
  Chotu 5.6 m, Rohan's office 5 m, the rest under 4 m.
- **Tests on the final map:** trust 23/23, raid 8/8, wedding 20/20, Act 3 35/35, Act 4a 23/23, Act 4b 43/43 with
  both gala choices, full story 101/101 on all three bag branches.
- **Tooling note:** a map rebuild rewrites 6,000 chunk files in client/public; a running Vite dev server can
  hang on that (it stopped serving roads.json). Restart the client dev server after `npm run map:build`.

Not done or not checked: the chase-and-crash with police cars and the player's own car hitting traffic
cars are not ragdoll events; nobody has played a full session by hand on the new roads; Sonnet's report
lists the remaining traffic overlaps.

# Module check before Sarang's play-test (18 Nov 2026)

Every module run and checked; three small fixes.
- **Scripted, each on a fresh save:** trust 23/23, raid 8/8, wedding 20/20, Act 3 35/35, Act 4a 23/23,
  Act 4b 43/43 (Vora) and 43/43 (Salim), full story 101/101 on all three bag branches (police, keep, return).
  No errors in any server log. Typechecks, the story validator and the production build are clean.
- **In the game, on a copy of Sarang's save:** login (a wrong passcode is refused), all 12 phone apps open, the
  delivery job from the Jobs app through pickup and hand-over (+₹160), buying food with UPI and eating it, talking
  to Fatima (her chapter advanced), entering Shanti Niwas and sleeping (the night speeds up), an auto booked in
  the Uber app (arrives, drives, charges ₹31), a Western line local from Dadar (boards with a ticket, J skips to
  Matunga Road), the Esc menu, "I'm stuck", sound and music running. No console errors.
- **Fixed:** (1) at a restaurant the delivery "Pick up" prompt lost to the restaurant's own "Eat in" prompt (equal
  priority, same spot), so an order could not be picked up there; delivery prompts now come first
  (`jobs.ts`, priority 6). (2) App jobs pay into the bank, but the HUD showed only cash, so pay looked like
  nothing; the money chip now shows the bank balance too (`Hud.setMoney`). (3) A booked auto waiting at the
  chawl gate lost its "Get in" prompt to Kaka's rent prompt; a waiting ride now comes first (`Transport.ts`).
- Test script fix only: act3.mjs still expected the old ₹1,50,000 bail.

# Act 4, second half: eight chapters, three built sets, scene staging tools (17 Nov 2026)

`shared/src/story/act4b.ts` (STORY.md ch. 38 to 43; the table is in STORY.md). Everything through the end of
Act 4 is now playable; Act 5 and the epilogue are not written.
- **Chapters:** The Double Agent, The Hotel Incident, The Great Mumbai Chase, A White Bolero, Missing, The Black
  File, Kheema at Ten, Bhau's Downfall. 8 quests, 14 conversations, 4 scenes, 4 text threads, 3 new characters.
- **Engine additions (small):** `reward.move` (the server puts a player in front of a place; used when Anna is
  taken; skipped if she is in jail). Scenes can `face` a place or `'road'` (the scene's +z points there), park
  `vehicles` for as long as they play, and keep ordinary walkers out of a 13 m circle while filming
  (`Crowd.keepClear`), because a passer-by filled the frame in one take. The music is tense during any timed step
  or chase (`Missions.urgent`).
- **Built sets** (the map has nothing there; each is one merged mesh with colliders, built when you come near):
  `client/src/world/DockYard.ts`, the yard behind Godown 7: ribbed shipping containers on three sides, the
  shed with its board, drums, pallets and a yellow gantry crane; it opens towards the dock gate.
  `client/src/world/StorySets.ts`: the Gateway Palace sea deck (piles, railings, a shamiana with fairy lights
  and one warm lamp, stage and backdrop, lectern, signing table, six tables with banquet chairs, a bar), and
  Bhau's pavement (tarpaulin and board, carrom board and stools, a folding table with a cash-counting machine
  and the red diary).
- **Map:** two new places from `tools/osm/build.mjs`: `docks_godown` (332 m inside from the dock gate) and
  `gala_deck` (the deck's centre: 10 m past the promenade edge, found by walking from the hotel to the sea and
  stopping 3 m after the last carriageway). No existing place moved.
- **Verified:** the two-player script `act4b.mjs` plays all eight chapters on a fresh save (43 of 43 with the
  Vora choice), including: the gala waiting for evening, the scene waiting for both, a disagreement that
  argues and is chosen again, each role finishing separately, the server moving Anna, trust changes, the
  money choice, and a chase that cannot be won in under 4 seconds. All four scenes were filmed frame by frame
  and restaged until they read: the gala was first standing on a seafront road, the deck was then half on that
  road (the water mask is only good to 10 m), the van blocked its own shot.
- **Played by hand in the browser** (Anna, with a scripted Sarang online): "A White Bolero" and "Missing" from the
  unknown number's text to the dock gate. The text reply, the walk to the gate, the van scene, the server
  moving her into the yard, Munna standing there with his prompt, the conversation and its choice, and the
  finish at the gate all worked.
- **A countdown for timed steps** (there was none, in Act 2's Byculla escape either): a clock at the top of the
  screen, red in the last 30 seconds, hidden during scenes (`Missions.updateClock`, `.countdown`).
- **Regression after all of the above:** act4b.mjs 43 of 43 with the Salim choice, act4.mjs 23 of 23, the full
  story (police branch) 101 of 101, each on a fresh save.
- **Not done:** the gala, the chase to Dalal Street, the Black File, Fatima's and the sting were not played by
  hand (scripts and filmed scenes only); the timed runs (six minutes Colaba to Dalal Street, 200 seconds godown
  to gate) were not walked in real time; the gala's "lights go out" is told in the caption, the fairy lights
  stay on; a `goto` step is still accepted on the client's word (true of every chapter, not new).

# Music, scenes without the HUD, phone layout fixes, frame rate measured (16 Nov 2026, second pass)

Closing the list left open by the pass below.
- **Music.** `client/src/engine/Music.ts`, composed as it plays (no files): a tanpura-style drone on Sa
  and Pa, a bass note each bar and a plucked melody wandering over a five-note raga scale in phrases
  with rests. Three moods on the same instruments: calm by day (Bhupali, 66 bpm), night (darker scale,
  50 bpm, an octave lower), tense while you have police stars (flat-second scale, 104 bpm, a low pulse).
  A mood change lands at the next phrase. Its own slider in the menu (0 = off; `ml.music`). Checked in
  the game: notes are scheduled and all three moods are reached with `/wanted 2` and `/time 23:00`.
  **Not judged by ear**: whether it is pleasant is for Sarang to say.
- **Scenes hide the HUD.** While a scene plays, the status bars, minimap, buttons, prompt, tracker and
  touch controls fade out (`#ui.in-scene`, set by `cutscene()` in `crimeUi.ts`). A narrator line with no
  speaker no longer starts with a stray colon.
- **Kaka's letter scene** looked at on screen: all four shots are in front of the door and the last looks
  up the building. (On the test save Kaka was still alive, so he stood where Sunil will.)
- **Phone layout (emulated Pixel 8, 740 by 360):** two real bugs. The on-screen Phone button was classed
  `phone`, so it also took the phone panel's `.phone` rules and floated over the minimap; the touch
  buttons are now classed `tb-<action>` and sit in their 3 by 2 grid. The menu's sliders ran together
  on one line because of the general touch rule for modal labels; fixed. Still no test on a real phone.
- **Frame rate**, measured as the time of a whole frame including the GPU finishing, High detail,
  1920 by 1080, RTX 4050 laptop: Shanti Niwas 12.9 ms average (p95 14.7), Dadar station 11.7 (13.4),
  Marine Drive 14.8 (18.2). About 68 to 85 frames a second, never under 50.
- **Bag branches re-run** on fresh saves after every change above the line: keep 101 of 101; return 99 of 101, the
  two misses being the test reading Sarang's save before the update arrived (he had the "Completed"
  notice and every later chapter passed). The re-run with a longer wait: police 101 of 101; return 100 of 101, and this time the miss was at a different
  check of the same kind (`a1_package`: Sarang done, Anna's copy still on step 2 although the "Completed" notice had
  arrived and every later chapter passed). So in a chapter for two, the partner's copy of the quest can reach their
  screen a moment after the notice. **Fixed:** after any action the server now sends every changed save at once, not only the acting player's
  (`case 'act'` in `server/src/world.ts`); before, the partner's copy waited for the once-a-second tick. With the fix and the original short waits, all three branches ran again on fresh saves: return 101 of 101, keep 101 of 101, police 101 of 101.
- Sounds checked in the game: one per conversation line (7 lines, 7 cues), doors in and out of the chawl, footsteps.
- A hidden tab goes quiet (the audio context is suspended while `document.hidden`), since nothing steers the sound there.
- The arrest scene was checked for the HUD: hidden while it plays, back afterwards.
- **A brand-new game looked at on screen** (fresh save): creator, then Sarang on the pavement by Chotu's cart with the
  Prologue tracker and the "Talk to Chotu" prompt. One overlap fixed: the gear, bag and phone buttons sat under the
  creator's turn buttons; they are now hidden while the creator or clothes mirror is open (`#ui:has(.creator)`).

# Sound, the game menu, bail you can afford, arrivals outside the door (16 Nov 2026)

An audit of the basics every game needs, through Act 3. Three real gaps and one bug found on the way.
- **Sound (there was none).** `client/src/engine/Sound.ts` synthesises everything with Web Audio, no audio
  files: a city bed (traffic rumble, crowd murmur by how many people are near, louder by day, muffled
  indoors), crickets at night, footsteps in step with walking or running, an engine note while driving,
  horns down the road when traffic is thick, and short tones for buttons, money, story news, warnings,
  each line of a conversation and going through a door. It starts on the first click or key (browser
  rule). Measured in the running game at the default volume: bed about 0.04 RMS, 7 footsteps in 3 s of
  walking, cues play. **There is no music**, and nobody has listened to it with ears yet: levels were set
  by measurement.
- **Game menu (there was none).** Esc, or the gear button (bottom right; beside the minimap on phones):
  volume, city sounds on/off, graphics level (takes effect at the next sign-in), look speed, invert
  up/down, the controls list (keyboard or touch), "I'm stuck, take me home" (not in jail, with police
  stars, in a vehicle or asleep), sign out, and on a development build the testing commands as buttons.
  The city does not stop while it is open (the partner is still playing). `client/src/ui/PauseMenu.ts`;
  Esc with the mouse captured is detected through `pointerlockchange` (`Input.onLockLost`), because the
  browser keeps that key press for itself.
- **Act 3 bail was out of reach.** `STORY_BAIL` was 1,50,000 with no story income; jobs pay roughly
  500 to 2,000 a game day. It is now 25,000 (`shared/src/game/crime.ts`), and every line that names
  the figure was changed with it (act3.ts, STORY.md). The other savings targets (rent 6,000, Aaji
  20,000, cart 25,000) were left as designed: none has a deadline that can dead-end the story.
- **Bug: leaving the chawl put you in the wall.** After the entrance moved, "Go down to the street", a newly
  bought scooter and the stray dog still used fixed offsets from the old gate and landed inside or against
  the building. New shared helper `streetSpot(place, out, along)` (`shared/src/game/places.ts`) places
  them straight out of the recorded door; used by the chawl exit, "I'm stuck", `/tp`, vehicle delivery
  (each scooter a little further along the wall) and the stray. Checked in the game: all seven spots
  are off the road and outside buildings.
- **Characters drew black for a moment** while their textures loaded. An avatar is now handed out only
  once its colour maps have arrived (`AvatarLibrary.template`).
- Small: a refused mouse capture no longer logs an uncaught error.

Verified: three typechecks clean, `tools/validate-story.ts` clean, client production build OK, the scripted
two-player story run on a fresh save (Prologue to wedding, police branch) 100 of 101 with the one miss
being the script's own old bail figure (corrected; not re-run since). The run was before the arrival-spot
fix; that fix was checked on screen only.

Still open through Act 3: no music; sound not judged by ear; no real phone test; no frame-rate
measurement; the "keep" and "return" bag branches were not re-run today; Kaka's letter scene not looked
at since the last camera change.

# Play-test fixes: stuck after the Prologue, the chawl door, stalls, smarter crowds (15 Nov 2026)

From Sarang's first play-through on the D: copy.
- **"Nothing after Prologue 3" (stuck).** Every chapter that wasn't marked solo waited for both players to be
  online, so playing alone the story stopped after "Calling Home". Now only chapters for two (`who: 'both'`)
  wait for your partner; your own chapters (work, rent, Fatima, Vicky, Meera, Aaji...) go on alone.
  The Diary also has a **Coming up** list: the next chapters and exactly when they open ("from Day 4",
  "between 7 PM and 11 PM", "when Anna is online").
- **Shanti Niwas had no entrance, and Ramu Kaka stood in the road.** The map tool now records which wall the
  door is on and picks a chawl whose door has room in front of it. The game builds a real entrance there:
  green double doors in a stone frame, a step, the SHANTI NIWAS board with a tube light, letter boxes and
  Kaka's bench. Kaka stands beside the door, off the road.
- **Stalls.** Chotu now has his own chai cart at the station exit, Fatima keeps hers, and every vada pav,
  chai and chaat seller on the map gets a cart with a striped umbrella and a name board (the nearest 14
  around you; 3 draw calls each).
- **People clumping and blocking paths.** Pedestrians now walk round slower people instead of queuing behind
  them, keep their side while passing, take the other half of the footpath when jammed, and turn back (or
  quietly leave if out of sight) if still stuck. Far fewer people stand about, and those who do stand at
  the wall side of the footpath. Corners keep them on the footpath. Measured after a simulated minute
  near Dadar: 131 walkers, 2 slowed, 0 bunched.
- **Characters inside walls.** Inspector Kadam (police station), Mrs. Shah (office) and Rohan (Bandra) stood
  inside buildings; any story character whose spot is inside a wall or on the road now steps to the nearest
  clear spot. Sarang now starts the game on the pavement by Chotu's cart, not in the carriageway.
- **Cutscenes** turn to face open space: written with fixed camera offsets, they used to film the inside of a
  neighbouring building depending on how the street ran. Each scene now tries four directions and keeps
  the most open one, and any camera that ends up behind a wall is pulled in front of it. A scene can fix
  its direction (`SceneDef.turn`); Marine Drive does, so it faces the sea. Marine Drive's story spot was
  on the inland carriageway and is now on the promenade. Checked on screen: Marine Drive, Byculla, the
  bag on the terrace, the raid at the chawl door.
- **The chawl door, second pass:** the first new door opened onto a 3 m alley between two buildings. The map
  tool now also needs 8 m of open ground straight out from the door wall (`door.open`), so Shanti Niwas's
  entrance is on the street front, between the ground-floor shops. Doorway scenes face out of the door.
- **Cutscene actors** are loaded once each: a second shot asking for an actor that was still loading made a
  copy that was never removed (a constable stayed at the chawl door for good).
- Cutscene camera clearance is measured from where the players stand, not from the look target (a shot
  looking up at a building has its target inside it), and ignores the player's own body.
- Final check on an empty save: **101 of 101**.
- **Auto-rickshaws** look like Mumbai autos: black body, yellow hood, open sides, seats inside.
- **Crowd clothes** (Sonnet's colour variety) are muted: no more neon trousers.
- New tool: `npx tsx tools/validate-story.ts` checks every conversation (ends, no unreachable lines,
  real speakers), chapter, place, character, cutscene and text. It reports no problems.
- Checks: the full story on an empty save, two scripted players, 100 of 101 (the miss is the test reading
  one chapter a moment too early; the same check passed in the two runs before). Pictures of the door,
  Chotu's cart, street carts, the new auto and the crowd were looked at.
- Your own save from 01:15 is kept as `server/data/world.user-save-2026-11-15.json`. The lead tested on
  the live save (time jumps to 10:30, teleports), so if anything about your progress looks odd, stop the
  server and copy that file over `world.json`.

# The move to D:, a full play-through, and Act 3 (14 Nov 2026, afternoon)

- **The project now lives at `D:\Projects\Claude Proj\RL simulation`.** The whole `C:\Projects` folder was moved
  to `D:\Projects` at about 11:30. Nothing was lost (files, git history, uncommitted work). The workspace
  links in `node_modules/@ml` did not survive the move; `npm install` re-made them. If the folder is ever
  moved again, run `npm install` once in the new place.
- **The whole story was played on an empty save by two scripted players using the real game actions**
  (days and hours jumped with dev commands, money targets met with `/bank`): Prologue, all of Act 1, all of
  Act 2 to the bag decision, Act 3, then asking out, the proposal, the Shaadi Planner booking and the five
  ceremonies. See the result line in the report for this date. Things it showed:
  - "The Vada Pav Plan" asks you to cook aloo sabzi, which needs cooking skill 10. A new player has about 5
    after Fatima's chapter. The step text now says so (cook chai or poha first).
  - Nothing else blocked. Every chapter opens when its day, hour and earlier chapters are met.
- **Act 3 is written and playable** (`shared/src/story/act3.ts`, table in `docs/STORY.md`): the Dongri contact,
  Vicky's offer, the raid and Sarang's arrest, Anna's fight for bail (lawyer, a chase, a confession), Kaka's
  death told in the jail visiting room, bail from the joint account, Kaka's letter, and Kadam naming the
  floor the frame-up came from. The story now runs from the first train to the end of Act 3, plus the
  relationship path to the wedding. Acts 4 and 5 are not written.
- Story characters no longer stand inside each other when two are at one place, and after Kaka's death his
  nephew Sunil keeps the gate and takes the rent.
- Test scripts for all of this are outside the repo (the lead's scratch folder): `story.mjs` (everything),
  `act3.mjs`, `trust.mjs`, `wedding2.mjs`, `raid.mjs`, `fresh.mjs`. They need a throwaway server:
  `PORT=2767 SERVER_PORT=2767 DATA_DIR=<empty folder> npx tsx server/src/index.ts`.

# Bug hunt, reconnect and trust (13–14 Nov 2026)

The main chat (now Fable) went through the game from scratch before a play-test: every place captured
to pictures, every interior tested for gaps with collision rays, the new-player path run on an empty
save. How to capture pictures with the app window in the background is in the last section here.

**Found and fixed**
- **Half the city was knee-high.** The map tool's random number for building heights could be
  negative, so about half the untagged buildings got 0–2 floors and many were 0.6 m slabs. Fixed in
  `tools/osm/build.mjs` (`hash()`), map rebuilt. The skyline is the intended one now.
- **No street lamps and no roadside trees anywhere.** A placement test rejected every one of them
  (they stand 0.5 m off the road, the test excluded road + 0.6 m). Fixed in `builders.ts`
  (`kerbBlocked`). Nights have lamp glow again.
- **The ground looked like beach sand** from above. New darker city ground in `materials.ts`.
- **People waded waist-deep through station platforms.** Walkers ignored ground above 0.5 m; platforms
  are 0.9 m. Fixed in `Crowd.ts`.
- **You could walk out of the restaurant, the mall and your flat and fall forever**, and their doorways
  showed the open sea. Each now has a real, solid door. Every interior (also jail, cinema, chawl) was
  ray-tested: no gaps left. The chawl terrace parapet is solid too, so you can't walk off the roof.
- **Story markers inside buildings.** Marine Drive, the Gateway hotel, the hospital, 313 shops and 99
  ATMs sat inside building footprints. The map tool now moves any such spot to clear pavement.
- **A dropped connection meant "reload the page".** The game now shows "Connection lost ·
  Reconnecting…" and signs back in by itself in a few seconds (tested by restarting the server under a
  running game). If you sign in on a second device, the first shows "Playing on another device" with
  a "Play here" button.
- Two server lookups accepted made-up ids such as "constructor" (free pet, corrupted bag). Guarded.

**New: trust** (`docs/design/RELATIONSHIP.md`, "Trust, as built")
- Each of you has a trust score (how far your partner can trust you), starting at 50, shown in the
  partner menu with the last thing that moved it.
- Some story choices move it (the terrace pact, the Marine Drive promise).
- Some choices are **decisions for two** (calling in Vicky against Bhau's man, lending Vicky your
  delivery ID). The button says so. Make one without your partner beside you and it costs 10 trust
  and leaves an argument: the prompt on your partner becomes "Talk it out", a short conversation
  where you can apologise, explain, or make it worse.
- If trust falls to 30, the side chapter "Something's Wrong" opens: meet at Marine Drive and have the
  long talk. Both get 20 back.
- You can't propose while your partner's trust in you is under 40.

**New: sunset date and fading bond**
- Standing together at Marine Drive between 5:30 and 7:30 PM for five game minutes is a date (+8).
- Dates now give different bond: dinner 10, film 8, sunset 8, cooking 6.
- After more than 3 game days with nothing done together, bond drops 1 a day, never below the floor of
  your stage (dating 60, married 70), and never while one of you has been away.

**Sonnet, same days**
- **Pets:** the stray near the chawl (feed it on three days, then adopt), four breeds at Paws & Claws in
  the mall, a cat from the Bandra shelter; feed, play, bath, walk, vet; neglect sends the pet to the
  shelter. Your partner now sees your pet walking with you.
- **Shaadi Planner** (phone app, appears once engaged): books the wedding from the joint account at
  ₹1.5L, ₹3.5L or ₹6L and shows the guest list (people who trust either of you). Booking is what
  starts the ceremony chapters. The whole path (talk, booking, haldi, sangeet, mandap, church,
  reception, married) passes with two scripted players, 20 checks. Wedding outfits are not in: the
  character set has no sherwani or saree.
- **Fatima's stall:** a handcart with a striped umbrella, a name board and a warm bulb at night. (The
  lead fixed its position: she was standing on top of it.)
- Still open with Sonnet: the phone and touch audit of all panels, and police at ★3–5.

**Checks**
- New-player path on an empty save: Sarang's Prologue to "Calling Home", Anna's from CSMT to Dadar.
- Trust, arguments, the chapter, proposal gate, sunset date, fading: 23 checks, two scripted players.
- In the game client: reconnect banner, partner menu with trust, both argument conversations.
- Not checked on a real phone. Frame rate was not measured (the app window was in the background).

**Seeing the game with the window in the background** (screenshots time out, animation is throttled):
in the page, call `game.frame()` in a loop yourself, then `game.renderer.domElement.toDataURL()` right
after a frame and POST it to a ten-line local Node receiver that writes a .jpg; read the file.
`game.devTeleport('<place id>')` and the `/time` chat command put you anywhere at any hour. Only the
3D view is captured; check panels by reading the DOM.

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
- **Phoenix Pallazo mall** (Sonnet): at Palladium in Lower Parel, three floors with escalators, 36 parody
  brand stores (fashion, shoes, watches, jewellers, electronics, home, salon, books, toys, sports), a
  food court, and Pallazo Cinemas. The salon lets you change your face, skin or hair once per visit
  (₹1,500). Indoor rooms are now lit properly (no more blown-out interiors).
- **Zappy Eats** (Sonnet): order food on the phone from restaurants within 3 km, to where you are or home;
  a rider scooter brings it. If your partner is on a delivery shift, your order goes to them (♥).
- **The wedding chapters** (Opus): after you're engaged and have booked it, haldi on the chawl terrace,
  sangeet in Dadar, the pheras at Shivaji Park, vows at Mount Mary in Bandra, and the reception at the
  Worli Dome. The reception makes you married. (The booking app is next for Sonnet.)
- **Movie dates and the proposal** (Opus): watching a film together counts as a date. Once you're dating,
  buy a ring at Tanishka Jewellers and, with a strong enough bond, "Propose 💍": your partner gets a
  full-screen "Will you marry me?". A yes makes you engaged and the ring goes to them.
- **Furniture and build mode** (Sonnet): 61 pieces (beds, sofas, a jhoola, a Ganpati mandir corner,
  desks, plants, rugs...) from the Homes app's Furnish tab. Press B inside your flat to place them
  anywhere: grid snap, rotate, red when it doesn't fit. A shared flat updates live for both of you.
- **Furniture that does something** (Opus): a better bed (and AC) makes sleep at home refill energy
  up to 60% faster, comfy seating and decor slowly lift your mood while you're home, and a desk makes
  freelance design gigs pay up to 30% more when you work from home. Measured: king bed ×1.45 sleep,
  L-shaped workstation ₹840 vs ₹700 per gig.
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
