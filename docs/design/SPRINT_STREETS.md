# Sprint: streets, touch and speed (Sarang's feedback, 1 Nov)

Priority over Phase 6/7 (market, crime): Sarang playtested and these block fun. Implementer: Sonnet.
Opus does the shopfronts and graphics in parallel (§5) and the cursor fix (done: `:where(#ui) > *` in
styles.css, so full-screen overlays no longer swallow the click that starts pointer lock).

File ownership this sprint (to avoid collisions):
- **Sonnet:** `client/src/world/Crowd.ts`, `client/src/world/RoadNetwork.ts`, the roads/pavements
  section of `client/src/world/builders.ts` (lines around "roads, pavements, street lights"),
  `client/src/engine/Physics.ts`, new files for interactions, server `world.ts` emote section.
- **Opus:** `client/src/world/props.ts`, `client/src/world/materials.ts`, `client/src/world/Sky.ts`,
  new `client/src/world/shopfront.ts`, post-processing in `Game.ts` (init around the composer).

## 1. Footpaths (S1)
Problem: pedestrians walk on the road; footpaths are flat 3.5 cm ribbons only on roads ≥ 6 m.
- Footpaths on **both sides of every drivable road ≥ 4 m** (not footways/service alleys): width
  3.0 m on major roads, 2.2 m on minor, 1.4 m on roads 4–6 m. Raised **0.15 m** with a visible kerb
  face (vertical strip, painted black/yellow on major roads as today). Skip segments where
  `blocked()` says a building is there (pavement runs into a wall → no footpath there).
- Colliders: one thin box (or trimesh) per chunk for footpath tops so the player and peds stand on
  them; the player's autostep already climbs 0.15 m.
- Put the offset rule in one shared function (`pavementOffset(kind, w)` in RoadNetwork.ts) used by
  both the builder and the crowd so they can't drift apart.
- Pedestrians walk at `pavementOffset` (centre of the footpath), never on the carriageway, except
  **crossing at junctions**: when a ped's next lane leaves the node on the far side, it walks
  straight across the junction (that's the only time it's on the road), and traffic already yields
  to obstacles.
- Gullies (roads < 4 m): no footpath; peds walk the edge (0.5 m from the side). That's Mumbai.

## 2. Collisions (S2)
- **Peds vs peds:** spatial hash (cell 2 m); peds within 0.6 m push apart sideways (steering, not
  physics). Oncoming peds keep left.
- **Player vs peds:** the ~20–24 nearest peds get kinematic capsule colliders from a fixed pool
  (created once, moved each frame, parked far away when unused) so the player can't walk through
  them. Peds sidestep around the player (extend the existing `avoid`).
- **Peds vs buildings:** with footpaths offset correctly this mostly disappears; additionally, skip
  spawning/routing on lanes whose footpath point is inside a building (`blocked`).
- Standing groups and stall customers keep their spots off the walking line.

## 3. Interactions with Anna, v2 (S3)
Builds on `shared/src/game/couple.ts`, `world.ts` emote handling, `AnimatedCharacter.POSES`
(solve new poses the same way: hand/elbow targets in character-local space).
- **Hold hands while walking.** Not a timed pose. A server **link** state `{ leader, follower, kind:
  'hold' }`. The follower's client stops reading movement input and places the follower at the
  leader's right (0.6 m), matching the leader's yaw and speed with smoothing (like `Transport.carry`).
  Both play locomotion plus the `hold` / `hold_l` arm pose. Either player presses E (or moves hard for
  the follower) to let go. Survives running; breaks on vehicles, trains, interiors, or > 3 m gap.
- **Pick up (carry).** Stage `close`+, asks. Link kind `'carry'`: the carrier walks at 70% speed with a
  `carry` arm pose (arms forward and under); the carried partner is attached to the carrier's chest at
  a bridal-carry offset, root rotated to lie back, with `carried` pose (arm around the carrier's neck,
  knees bent). Put down with E. No running, no stairs/trains while carrying.
- **Give from bag.** In the bag (I), each item gets "Give to Anna/Sarang" when the partner is within
  3 m. Server action `{ k: 'give'; item; qty }` moves the item atomically (validate distance from
  saved positions ≤ 4 m). Both clients play the handover: the giver turns to the receiver, `give`
  pose (right arm extends forward at chest height), a small item model/sprite (the item's emoji on a
  sprite is fine) travels from the giver's right hand bone to the receiver's right hand over 0.8 s,
  and the receiver plays `receive` (arm extends, then returns). A notification names the item.
- Two-player checks are mandatory for all three (two tabs, separate logins; foreground both while
  checking, since background tabs stop sending state).

## 4. Performance (S4, after S1–S3)
**Done by Opus (1 Nov):** fixed-timestep simulation with render interpolation (`engine/FixedStep.ts`,
`LocalPlayer.simulate/present`), the F3 frame profiler (`engine/Profiler.ts`), minimap dirty flag and
10 Hz marker rebuild with a cached shop-kind map, allocation-free traffic update. **Still open for
Sonnet next session:** measure with F3 at High/Medium/Low on a busy street and report; per-frame
allocations in `Crowd`, `RemotePlayer`, the look-target lines in `Game.frame`; shadow camera size;
staggered far-ped updates; AO cost; lazy-loading `roads.json` by region.

Targets: High ≥ 90 fps on a busy Dadar street at 10 AM, Medium ≥ 75, Low phone-size ≥ 60.
Measure with `game.debug()` (draws, triangles) and the Performance panel before/after, and report
numbers. Known suspects (verified in code):
- `Game.frame` builds minimap markers every frame, including `this.places.shops.find(...)` per shop
  dot (O(dots × 800 shops)) and `inter.near(...)` per frame. Throttle the minimap to 10 Hz and cache
  the shop kind on the interaction.
- The minimap redraws a large baked canvas every frame; redraw at 10 Hz or only when moved > 0.5 m or
  rotated > 1°.
- Per-frame allocations in hot paths (`new THREE.Vector3/Quaternion`, `.clone()` in Game, Crowd,
  Traffic, RemotePlayer). Replace with reused temporaries.
- Shadow map: tighten the sun shadow camera to ~120 m around the player on High, 80 m on Medium.
- Chunk detail: check meshes per chunk; merge static props per material where not instanced.
- Crowd near-pool count by quality (keep), VAT draw range (keep), and skip updating far peds at 60 Hz
  (update in 3 interleaved groups).
Don't change look-defining things (shadows on/off per preset, bloom, chunk radius) without
asking Opus.

## Acceptance criteria
1. Walking a Dadar street at 10 AM: no pedestrian walks on the carriageway except crossing at a
   junction; footpaths are raised with kerbs on both sides of every road ≥ 4 m.
2. The player can't walk through pedestrians; peds don't overlap each other.
3. Hold hands: two players walk and run together for 30 s across a street, then let go with E.
4. Carry: Sarang picks Anna up, walks 20 m, puts her down; both clients show it.
5. Give: Sarang gives Anna a vada pav from his bag; both see the handover; the item moves inventories.
6. FPS targets met (or a report of what blocks them), with before/after numbers.
7. tsc (server, client) and vite build pass.

## As built: crowd colour variety (Sonnet)
`client/src/characters/crowdTint.ts`, `VAT.ts`, `AvatarLibrary.ts` (exports), `Crowd.ts`. Each crowd avatar gets three clothing colourways from the player look system's `COLORWAYS` (`pickVariants`): the avatar's own colour counts only when it isn't skin-toned, colourways whose result is near the avatar's skin hue are dropped, and the three are rotated by a hash of the avatar id so avatars don't share a set. Each person gets one by a hash of their id (`variantOf`), so a person keeps their colour while on screen. **Mechanism (no extra draw calls):** the variant number rides in the per-instance attribute `aAnim.w` of the existing instanced batches (far people, full and LOD meshes) and in a uniform on a per-person clone of the body material for near (skinned) people (`tintNear`); the colour table is a 3×vec2 uniform per avatar (hue shift in turns, saturation multiplier). Skin is protected by a per-vertex zone (hands skin; forearms, calves, feet, neck maybe-skin; everything else clothing) read as a flat per-triangle value (`provokeLowestZone` rotates each triangle so a big far-LOD torso triangle touching a shoulder vertex stays "clothing"), plus a pixel skin test for the maybe-skin zones; garments that sit next to the skin tone (all ten avatars measured as such, e.g. m_casual2's tan sweater) use a much stricter skin test and recolour every coloured, non-dark pixel outside the skin zones. Falling smoothstep edges are written as `1 - smoothstep(...)` (edge0 > edge1 is undefined GLSL and returned 0 here). The far LOD clustering key also includes an 8×8 UV cell (`lodConfig.uvCells`). **Numbers (High, Dadar, 10:00):** LOD triangles 1,937 per avatar on average (was 1,503), draw calls unchanged by design (the recolour is inside the existing materials). **Not measured:** a before/after frame time (the pane was hidden), and Low quality.
