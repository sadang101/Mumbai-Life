# Step 1: solid world + walk bot (CITY-PLAN.md)

Goal: nothing that looks solid can be walked, driven or looked through. A bot proves this, area by area,
with a report that ends at zero real issues.

## State on 2026-12-10 (from the code)
- **Solid:** the Rapier trimesh per chunk (`soup` in builders.ts). It holds ground, roads, footpaths,
  building walls, roofs, compound walls, society balconies, shops and doors, and parked-vehicle hulls.
  Also solid: stalls and police jeeps (`addStaticBox`), and walkers as capsules.
- **Not solid:** trees, lamp posts, hoarding poles, rooftop water tanks, street clutter (bins, carts,
  junction boxes, barricades), bus stops / station signs, landmarks (to check).
- **Camera:** CameraRig does no collision. It can sit inside a building, and the culled walls then show
  floating ledges.
- **Player car/bike** (Transport.ts): three forward rays at 0.7 m plus traffic footprints. Nothing at the
  sides or corners, so a turning car can swing its flank through a wall. Nothing low (kerb posts, bins
  under 0.7 m are fine, but anything lower is missed).
- **Walkers:** stay on footpath lines. Since 2026-12-10 they steer round clutter. Not checked: walkers
  vs trees and lamp posts, which stand at the kerb.

## Work
### A. Colliders (Opus, builders.ts + streetClutter.ts, after the chawl hook)
Cheap shapes into the chunk's collider soup (`hull()` boxes, or a 6-sided prism for round things). No new
bodies per object.
- Tree trunks: r 0.25, 2.5 m high.
- Lamp posts: r 0.1, full height.
- Hoarding poles / legs.
- Rooftop water tanks: their real size. They stand on walkable roofs.
- Station signs, bus stops: posts plus the shelter roof.
- Street clutter: `ClutterCtx` gets `solid(cx, cz, fx, fz, hw, hl, h)`, which writes into the chunk's shell.
  Use the same sizes as the obstacle radii.
- Landmarks: check that each has a collider. List any that don't.
Budget: collider triangles per chunk +15% at most, or +1.5k triangles, whichever is larger (relaxed by Planner 2026-12-10: sparse chunks with 2–5k base triangles cannot meet a pure percentage). Measure.

#### A results (2026-12-10)
- Every piece is one shape in the chunk's collider soup (builders.ts `solids`, never drawn):
  - Tree trunks, lamp posts and hoarding legs: open three-sided prisms (`post`, 6 tris), faces r from the
    centre: trunk 0.25 m × 2.5 m, lamp 0.1 m × full height, hoarding leg 0.12 m up to the board.
  - Rooftop tanks: a box at the tank's real size with a top (`hull`, 10 tris), so nobody drops inside one.
  - Street clutter: `ClutterCtx.solid()` → `hull` at each piece's footprint (`HALF` × scale) and kit height
    (bin 1.06, handcart 0.85, junction box 1.38, barricade 1.0 m).
- Station name boards (builders.ts) are sprites 16 m up, so they need no collider. The platform boards in
  Railway.ts already have posts. There are no bus stops in the code yet.
- Landmarks: all six have colliders. Gateway, Haji Ali, Marine Drive and Sea Link use `solids` boxes; CSMT
  and Taj use `meshes` (prismCollider).
- Collider triangles (all loaded chunks round each spot):

| Spot | Chunks | Base tris | Added | Overall | Chunks over +15% |
|---|---|---|---|---|---|
| Spawn (−113, −316) | 40 | 334k | 25.1k | +7.5% | 1 (+17%) |
| Andheri (300, −11250) | 36 | 315k | 34.2k | +10.9% | 6 (+16% to +27%) |
| Chawl belt (−1333, 2869) | 40 | 266k | 15.4k | +5.8% | 1 (+17%) |

  - The chunks over +15% are near-empty ones (1.8k–4.5k base tris, the city edge and open ground), where
    about 450 added triangles is a big share. No chunk adds more than 1.4k triangles.
- In game (Andheri): walking straight at a lamp post, the player stops 0.47 m from its centre; at a tree,
  0.59 m. At a bin they slide round it at 0.68 m and never pass through. Shot:
  production/qa/evidence/solid_lamp_post_stop.jpg.
- Not measured: physics ms per frame (static trimesh, expected negligible).

### B. Camera, car, walkers (Sonnet: CameraRig.ts, Transport.ts, Crowd.ts)
- **Camera:** a ray from the player's head to the wanted camera spot (`physics.castRay`, scenery only).
  Pull the camera in to the hit point minus 0.25 m, with a short ease back out. It must never end inside
  a footprint: check `insideBuilding(camera, 0)`. If that is true, pull it in further.
- **Car/bike:**
  - Add corner rays: front-left and front-right corners, angled 30° outward. Add side rays at the
    front axle while turning.
  - Add one low ray at 0.35 m.
  - A side hit pushes the car out, along the hit normal, instead of passing through.
  - Keep the cost to 8 rays a frame at most.
- **Walkers:** steer round trees and lamp posts that stand on the footpath, using the `footObstacles` map
  (streetClutter.ts). Register these from builders.ts through a small exported `addFootObstacle`. Ask Opus
  for the hook.

### C. Walk bot (Sonnet: new `client/src/dev/walkBot.ts`, dev builds only)
Runs in the real game on a scratch server. Start it from the console: `__walkBot.run({ areas, spots,
seconds })`. Probes, at sampled spots in each area:
1. **Walk lines:** from a footpath point, walk straight in 8 directions for 25 m with real player input.
   Log:
   - `through-building` when the player's centre gets inside a footprint (`insideBuilding(x, z, 0)`)
   - `fell` when y drops more than 1 m below the ground ray
   - `stuck` when the player makes no progress for 3 s with open ground ahead
2. **Prop probe:** walk straight at the nearest tree, lamp, clutter piece, parked vehicle and compound
   wall. Log `through-prop` (kind) if the player gets within 0.15 m of its centre or crosses the wall line.
3. **Drive lines:** in a car and on a scooter, drive 60 m along a road, then take a random turn into a
   side street at speed. Log:
   - `car-through-building` if any corner of the vehicle's footprint gets inside a footprint or crosses a
     compound wall
   - `car-through-prop`
4. **Camera:** while walking, log `camera-inside` when the camera is inside a footprint.
5. **Walkers:** count walkers inside footprints, or within 0.15 m of a clutter, tree or lamp centre, over
   60 s.

Output: `production/qa/walkbot/<date>-<area>.json`, via the local capture receiver (docs/HANDOFF.md).
Each issue has kind, x, z, area and a time. There is also a summary table by kind and area. For the
first 3 issues of each kind there is a jpg next to it.

Areas (spots each): Andheri (12), chawl belt (12), Colaba/Fort (8), Dadar (8), Bandra (8), Kurla/BKC (8),
Powai (6), Borivali (6). Some areas only build when the player is near: teleport with the dev command,
and check that the server did not snap the player back to spawn (Opus saw this happen).

### D. Loop (Planner)
Run the bot, then fix by kind, then run again, until the report shows zero real issues. Each issue left
must be explained in this file, as a false positive or as accepted.

## Acceptance
- A walk bot report for all 8 areas with 0 `through-building`, `through-prop` and `car-through-*`
  issues, and `camera-inside` under 1% of frames.
- Collider triangles and ms/frame within budget (A).
- Shots: camera pulled in against a wall, a car stopped by a lamp post, a walker passing a tree.
