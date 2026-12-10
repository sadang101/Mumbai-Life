# Chawl belt: second building archetype (after the Andheri pilot)

Sarang's go on 2026-12-10 ("go for the next plan") follows the Andheri pilot, which is within budget
(ANDHERI-PILOT.md "Results"). Same rules as the pilot: kit pieces through `KitSink`, one draw call for
the near kit per chunk, no new real lights, posters and clutter only near the player.

## Scope
The chawl belt is Girgaon, Byculla, Lalbaug, Parel, Worli (BDD), Naigaon and Dadar east. It is one box:
lat 18.950–19.022, lon 72.812–72.848. In world metres (same projection as areas.ts) that is about
x -3252…537, z -464…7497. Add it to `areas.ts` as `inChawlBelt(x, z)`.
Other buildings in the belt keep today's look. That includes Lower Parel towers, offices and anything
that is not a chawl.

## Which buildings are chawls (`isChawl`)
- Not multi-part (`mh`), no holes (`hl`), not tall: OSM `h` < 18, and type not in the society's NOT_SOCIETY set.
- Long and narrow: oriented-box aspect ≥ 1.8, footprint 150–1,500 m², and footprint area ≥ 0.8 × box
  area (nearly rectangular, so the pitched roof fits).
- Height set to G+2…G+4: (3 + hash × 3) floors × FLOOR. FLOOR is 3.2 m: the facade tile is 25.6 m / 8.
- Facade style 1 (`materials.ts`: "Chawl / old building", smaller shuttered windows, one per 3 m bay,
  centred in the bay).

## What a chawl gets (kit pieces already in andheri_kit.glb, see ART-PIPELINE.md "Chawl kit")
Kit pieces are modelled for 3 m floors. Scale y by FLOOR / 3 (1.0667) for `chawl_gallery` and `chawl_stair`.
1. **Galleries** on the long side that faces a road, or the longer long side if neither does. One
   `chawl_gallery` per 3 m bay on every floor above the ground floor. Line the bays up with the facade
   texture's bays, as `societyWall` does. Add one extra post at the end of the run: a gallery piece has
   its post only at x -1.5.
2. **Doors** on the gallery walls: in every other bay, `chawl_door` over the texture window. Scale x by
   about 1.2, so the door covers the texture window, which spans x ±0.6 and y 0.8–2.4 m above the floor.
   **Check the texture's V direction in a shot.**
   In the other bays put `chawl_window`, scaled to cover the texture window. Tints:
   - door leaves (metal_paint): blue, green, maroon, ochre
   - gallery railing (metal_paint): green, blue or grey, one colour per building
3. **Roof**, pitched Mangalore tile, over the oriented box:
   - `roof_tile_eave` and `roof_tile_slope` on both long sides, one per 3 m bay
   - slope scaled z and y by half the depth
   - `roof_tile_ridge` along the top
   - `roof_gable` at both short ends
   - roof plaster tint about 0x8c3a1f
   - The flat roof polygon stays underneath, hidden.
   - Collider: the slopes don't need one. The player doesn't climb chawl roofs.
4. **Life** (seeded):
   - per building: `drain_pipe` stacks every 2–3 bays, 1–2 `dish`, 2–4 `water_drum` at the ground floor
     near the gallery side, one `chawl_stair` at a short end (scale y, solid hull)
   - per gallery bay: 25% `clothesline`, 8% `tarp`
   - 30% of chawls get a `tin_shed` at the ground floor
   - Galleries stay climbable and solid, like society balconies: slab plus railing hull, and `spots`.
5. **Night**: the gallery tube lights are emissive. Nothing else.

## Performance budget (busiest chawl street vs. the same spot before)
- Draw calls not higher.
- Triangles at most +25%. A 4-bay G+2 chawl is about 5.2k triangles with its clutter.
- Textures at most +2 MB: no new textures.
- ms/frame not worse beyond noise.
- Galleries and clutter are near kit only (`kitHi`, ≤ 80 m). The roof goes in the detail-distance kit
  (`kitBase`), so far chawls still read as pitched roofs.

## Work split
- **Sonnet:**
  - new `client/src/world/chawls.ts`: `isChawl`, `chawlBuilding(...)`, filling the `KitSink`s and the
    collider shell
  - `inChawlBelt` in areas.ts
  - unit-free self-check: a tiny assert script for `isChawl` on sample footprints
- **Opus:** the hook in builders.ts (next to the society branch), then:
  - in-game before/after shots, day and night, at Girgaon and Lalbaug spots
  - `production/qa/evidence/chawl_*`
  - numbers written here
- **Planner:** review, Sarang's look sign-off.

## Acceptance
- Shots before/after at the same spots, day and night. Numbers inside the budget, written here.
- No floating pieces, nothing on footpaths, galleries reachable and solid.

## Results (2026-12-10, hook in, waiting for the budget decision and Sarang's look sign-off)

Method: same as ANDHERI-PILOT.md (quality high, canvas 768×576, pixel ratio 0.75, view 1, camera yaw −2.8,
pitch 0.15, "city" = the city group only, shadow pass included). Hook on vs off in one session, chunks rebuilt
in between by travelling away. The test PC (RTX 4050 Laptop) ran this in a hidden browser pane, so the ms are
noisy; compare them within a column only.

Hook changes beyond the 8 edits:
- `clear` and `ground` use the citywide road and neighbour-building checks (as compound walls do), so a chawl
  near a chunk border sees roads filed under the next chunk.
- **Chawl roofs get their own mesh** (`chawlRoof` sink → roof material, no shadow, not in the collider).
  Merged into the roof mesh they were shadowed and added to the collider. The flat roof under them still
  collides, so standing on a chawl roof puts you about 0.5 m below the tiles.

**Spot A, Parel/Lalbaug (−1333, 2869), day / night:**

| | Off | Hook as specified | Roof without shadow (now) | Budget |
|---|---|---|---|---|
| City draw calls | 282 / 288 | 283 / 288 | 289 / 295 | not higher |
| City triangles | 226k / 241k | 397k / 410k (+75% / +71%) | 345k / 358k (+53% / +49%) | +25% |
| City render, ms | 12.1 / 13.1 | 13.4 / 12.6 | 14.4 / 14.9 | not worse |
| Textures | 148 / 145 MB | 144 / 143 MB | 143 / 143 MB | +2 MB |
| Whole frame, tris | 1.47M / 1.29M | 1.60M / 1.42M | 1.55M / 1.42M | |

**Spot B, Worli BDD (−2252, 807), day:** off 287 calls, 523k tris, 17.8 ms; now 301 calls (+14), 619k tris
(+18%), 21.5 ms. Taller towers around it make the chawls a smaller share.

Where the triangles go at spot A:
- The near kit of the player's chunk is 86k triangles. It is one mesh for the whole 250 m chunk and the player
  stands inside that chunk, so all of it draws whichever way the camera looks. NEAR_DIST 60 changes nothing
  here (the distance to the player's own chunk is 0), and quarter-meshes don't help at this camera angle:
  all four quarters are in view.
- Near kit share by piece (all loaded belt chunks): gallery 43%, window 17%, drain pipe 13%, door 13%,
  clothesline 6%, water drum 3%, dish 2%, stair 2%, tarp 1.5%.
- Roofs (drawn at any distance): eave 32 tris and slope 24 per bay. Before the split they added 125k
  triangles across the loaded chunks.

Over budget at spot A: triangles +53% / +49% (budget +25%), draw calls +7 (one roof mesh per chunk with
chawls). Ways to close the gap (not done, needs a decision):
1. Near kit per 125 m quarter of the chunk, each shown within 80 m of its own square (ChunkManager +
   builders.ts). Cuts the far chawls of the player's own chunk; costs up to 3 draw calls per near chunk.
2. Lighter pieces: gallery 74 → about 30, window 56 → 28, door 44 → 20, eave 32 → 8 tris; drop drain pipes.
   About −65k at spot A, which lands near +24%.
3. A higher triangle budget for the chawl belt (Sarang's call).

**Lighter kit (option 2, 2026-12-10):** gallery 42, window 28, door 10, eave 6, drain pipe 8 tris. Off and on
measured back to back in one run, because the test PC slowed down over the session (whole-frame times rose
about 40%), so these off numbers replace the ones above:

| | Spot A off | Spot A on | Worli off | Worli on | Budget |
|---|---|---|---|---|---|
| City draw calls, day / night | 282 / 286 | 289–291 / 294 | 287 / 286 | 301 / 301 | not higher |
| City triangles, day / night | 230k / 230k | 281–290k / 285k | 523k / 520k | 569k / 563k | +25% |
| Change, day / night | | +22–26% / +24% | | +9% / +8% | |
| City render ms, day / night | 18.4 / 19.1 | 19.2 / 20.1 | 17.8 / 20.2 | 18.6 / 20.6 | not worse |
| Near kit of the player's chunk | | 46k (was 86k) | | | |

- Worli off by day (523k, 17.8 ms) is from the earlier run; all other off numbers are from this one.
- Triangles: inside budget at night and at Worli. At spot A by day it sits on the line: two runs gave +22%
  and +26%. The spread is the camera settling, about ±3%.
- Draw calls: +7 to +15 over off. These are the chawl roof meshes (one per chunk with chawls) and the near
  kit; the budget says not higher.
- ms: +4–5% at both spots, inside this machine's noise.
- **Budget decisions (Planner, 2026-12-10):**
  - The draw-call budget is relaxed to allow +7 to +15 calls, for the chawl roof meshes and the near kit.
    That is about 3–5% more calls and costs no measurable frame time, while shadowing the roofs cost far
    more triangles. The roofs stay out of shadow.
  - Spot A by day (+22% / +26%) is accepted as on the line. No further cuts for now.
- Option 1 (near kit per 125 m quarter) would save nothing at spot A: the player stands near the middle of
  the chunk, so all four quarters are within 80 m (0–42 m) and in view. Not built.

Checked in game:
- **Stair and gallery:** solid and climbable. The player walks up the stair from y 0 to 3.22 (slower on the
  ramp, which is about 38°), then along the first-floor gallery for 26 m. The outer railing stops the player
  1.2 m out, the wall stops them 0.34 m in, and the gallery's end railing holds. The player never dropped.
- **Ground clutter** (belt chunks round spot A): 408 water drums, none on a road or footpath or in a building.
  40 tin sheds, none on a road or footpath. 14 have their origin up to 0.1 m inside the wall line: they are
  lean-tos against the wall and look right.
- **Floating pieces:** none in the shots below. Before every shot the camera was checked to be outside all
  buildings (`insideBuilding`).

Shots (production/qa/evidence/):
- `chawl_gallery_day.jpg`, `chawl_gallery_night.jpg`: player on the first-floor gallery, spot A.
- `chawl_stair_day.jpg`, `chawl_stair_night.jpg`: the stair, spot A.
- `chawl_worli_day.jpg`, `chawl_worli_night.jpg`: spot B.
- `chawl_tin_shed_check.jpg`: a lean-to shed against a chawl wall.

Not done: Girgaon shots, before shots at the same spots.
