# Andheri Pilot — Mumbai buildings and streets, first area

Approved by Sarang 2026-12-08: "start applying in the city, first Andheri; lighting, balconies,
compounds, random objects on the street, posters and street lights; must not cost a lot when
playing. Simple." Part of the building track in ART-PIPELINE.md.

## Scope
Andheri only (OSM area `andheri` in tools/osm/areas.json: lat 19.075–19.135, lon 72.815–72.875).
Archetype: **1970s–90s housing society** (most of Andheri), plus the existing shop rows on main roads.
Other areas keep today's look until the pilot is approved.

## What already exists (reuse, don't rebuild)
Street lamps + light-pool glows (`props.ts`, placed in `builders.ts` every 28–36 m), trees,
rooftop hoardings (ad atlas), shop bays + sign atlas, lit windows at night (facade emissive),
rooftop water tanks, balconies/grilles on ~12% of bays.

## What the pilot adds
1. **Housing-society buildings:** chajja (concrete sunshade) over every window, balcony stacks
   (open with MS grille railing, or enclosed with a grille box), a lift/stair cabin on the roof,
   G+4 to G+7 heights, pastel paint with weathering.
2. **Compounds:** a plastered compound wall around each society building, offset 2–4 m from the
   footprint and stopping at the road edge, with pillars, a sliding MS gate facing the road, a
   watchman cabin and a society name board. A few parked scooters/cars and a tree inside.
3. **Street clutter:** posters pasted on compound walls (fictional: films, coaching classes,
   festivals; no real brands), BMC garbage bins, handcarts, electrical junction boxes, police
   barricades, all scattered along footpaths with seeded randomness.
4. **Lighting:** existing lamps kept; balcony tube-lights glow at night (emissive, no real lights);
   gate lamp on compound pillars (emissive).

## Performance rules
- Every new piece is an `InstancedMesh` per chunk (one draw call per piece type per chunk).
- No new real-time lights; night lighting is emissive + the existing glow decals.
- Clutter and posters draw only within ~80 m; kit pieces (chajjas, balconies) drop on far chunks.
- Budget at the Andheri test spot vs. the same spot before: draw calls not higher (the draw-call
  cut should make them lower), triangles at most +20%, texture memory at most +16 MB,
  ms/frame not worse beyond noise.

## Work split
- **Planner (Blender):** the kit as `tools/models/raw/kit/andheri_kit.glb`: chajja (2 widths),
  3 balconies, roof cabin, compound wall segment, pillar, gate, watchman cabin, name board,
  bin, handcart, junction box, barricade. One node per piece; shared materials named
  `plaster` (tinted per instance), `concrete`, `metal_dark`, `metal_paint`, `glass`,
  `plastic`, `emissive`.
- **Opus (code):** Andheri archetype rules in `builders.ts`, compound generation, clutter and
  poster placement, the poster atlas (canvas, like the existing ad atlas), instancing,
  the draw-call cut, and before/after measurements and screenshots.

## Acceptance
- Before/after screenshots at the same Andheri West spot, day and night, in
  `production/qa/evidence/andheri_*`.
- Numbers within the budget above, written in this file.
- Sarang approves the look before it spreads to other areas.

## Results (2026-12-10, waiting for Sarang's look approval)

**Within budget on all four rules.** Spot: SV Road, Andheri West (208, −11088), camera yaw −2.8 (`_a`)
and 0.3 (`_b`), pitch 0.15, canvas 768×576.

How it was measured:
- **Before:** the build before the pilot (HEAD).
- **Off / On:** the same build with `client/public/models/kit/andheri_kit.glb` renamed away (Off: no
  societies, compounds, clutter or posters, but the draw-call cut stays) and back (On).
- Dynamic resolution was pinned for Off/On (pixel ratio 0.75, draw distance 1). `adaptResolution`
  otherwise changes both mid-run.
- "City" counts only the `city` group in one frame, shadow pass included. Whole-scene totals swing
  ±50 calls and ±0.2M tris between runs with crowd and traffic, so the pilot's effect is read from city.
- City ms: median of 60 city-only renders, each closed by a 1 px read-back; three runs each.

| | Before | Off (cut only) | On (pilot) | Budget |
|---|---|---|---|---|
| City draw calls, day / night | 333 / – | 300 / 296 | **292 / 290** | not higher ✔ |
| City triangles, day / night | – | 266k / 257k | **288k / 281k** (+8% / +9%) | +20% max ✔ |
| Texture memory | 140 MB | 139 MB | **144 MB** (+5 MB: poster atlas, 1024²) | +16 MB max ✔ |
| City render ms, day / night | – | 8.5 / 7.4 | **6.5 / 7.2** | not worse ✔ |
| Whole frame, day (calls, tris, ms) | 519, 1.43M, 12.3 | 593–640, 1.70–1.78M, 13.1–16.1 | 545–553, 1.54–1.61M, 12.1–12.6 | (crowd noise) |
| Whole frame, night | 525, 1.50M, 12.1 | 562–566, 1.52–1.55M, 12.4–13.8 | 545–547, 1.39–1.46M, 11.2–11.9 | (crowd noise) |

Street clutter and posters alone (shown vs hidden, same frame): +4 draw calls, +7.9k triangles,
city render 7.7 vs 7.4 ms (noise).

Notes:
- **Draw-call cut:** walls and ledges merge per style on near chunks, and parapets merge into the
  roof mesh. City calls went 333 → 296 (measured as an A/B of the cut alone).
- **Kit merged instead of instanced:** each chunk bakes its kit pieces into one vertex-coloured mesh on
  one shared material (`societyKit.ts` `KitSink`). An `InstancedMesh` would need one draw call per piece
  type; the merged mesh needs one.
  - The base kit (chajjas, compound walls, roof cabins) merges into the roof mesh: no extra call.
  - The near kit (balconies, gates, pillars, cabins, boards) is built only within 80 m, one chunk per
    frame, and freed beyond 200 m. It is about 20k triangles per near chunk.
- **Night:** tube lights, gate and pillar lamps are emissive. No new real lights.
- **Leak fix (found during this work):** live textures now stay at 145–155 over four rounds of
  teleports. Before the fix they climbed every round. Details are in ART-PIPELINE.md.

Shots:
- `andheri_before_{day,night}_{a,b}.jpg` and `andheri_after_{day,night}_{a,b}.jpg`.
- This SV Road spot is mostly large blocks that do not qualify as societies. The society look shows best in
  `andheri_wip2_{a,b}.jpg`, and Sonnet's clutter shots `andheri_clutter_{day,night}_{a,b,c}.jpg` at (300, −11250).

Not done or not checked:
- Low-end device frame rate: only the load was measured (see Follow-up fixes).
- The chawl kit is not placed. It waits for this approval.

## Follow-up fixes (2026-12-10)
- **Walls clear the footpath:** compound walls stop 1.5 m from a carriageway and 0.3 m behind its footpath
  (`SegmentIndex.near(..., walk)`), so walkers no longer clip through them.
- **Walls see roads and buildings in neighbouring chunks:** a chunk's own road and building lists miss what
  is filed under its neighbours. Before this fix, 204 of 2,734 wall points stood on a road or footpath, three
  quarters of them within 12 m of a chunk border. `BuildOptions.onRoad` (the citywide
  `RoadNetwork.onCarriageway`, `walk` adds footpaths) and `BuildOptions.insideBuilding`
  (`ChunkManager.insideBuilding`) now feed every compound check. After: 0 of 2,220 wall points on a road
  or footpath, and none of 38 parked vehicles inside a footprint or on a road or footpath.
  - Limit: a neighbour chunk that is not loaded yet is not checked for buildings. Chunks load nearest
    first, so this is rare; the road check is citywide and has no such gap.
- **Gates:** clearing footpaths and neighbour roads leaves less straight wall for a gate. Of the societies
  in about 36 chunks round (300, −11250), 70% had a gate before these fixes, 63% after the footpath rule and
  59% after the neighbour-road rule. Societies without a gate keep their side walls and stay open to the street.
- **Parked vehicles:** 1–2 scooters and sometimes a car inside each gated compound, with solid collider
  hulls. The player is pushed along their sides and cannot walk through them.
- **Clutter steering:** walkers step round bins, carts, junction boxes and barricades (Crowd.ts).
- **Numbers at SV Road after these fixes**, same settings as the table above:
  - City draw calls: 292 day, 291 night.
  - City triangles: 298k day (+12% over Off), 294k night (+14%).
  - City render: 5.2 ms day, 5.0 ms night.
  - Textures: 144 MB.
- **Low-end load:** lowest quality setting with draw distance 0.6, at SV Road and at (300, −11250):
  99–108 draw calls, 0.12M triangles, 1.3–1.8 ms per frame. The test machine has an RTX 4050 Laptop GPU,
  so these numbers show the load, not frame times on a low-end device.
