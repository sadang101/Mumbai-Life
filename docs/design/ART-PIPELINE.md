# Art Pipeline — Mumbai Life

Approved by Sarang on 2026-12-08. Goal: models that look AAA but run light on low-end
devices and phones. Casual game: keep process light (see ENGINEERING-STANDARD.md status note).

## Current state (2026-12-08)
- **glTF:** 33 `.glb` in `client/public/models/`: 28 Rocketbox avatars (~450–500 KB each),
  cow, beagle, shepherd, sparrow, cat. 83 textures, plain 1024² JPG/PNG.
- **Procedural (code-built):** vehicles (`client/src/world/vehicleModels.ts`, kinds hatch,
  sedan, suv, taxi, auto, bus, scooter, police, bicycle), buildings (`builders.ts`),
  furniture, goods, trains, landmarks, pets.
- **No compression or LOD:** no Draco/Meshopt/KTX2, no `THREE.LOD`. A 1024² RGBA texture
  is ~5.3 MB of VRAM with mips; 83 of them can reach ~400 MB.
- three r170 ships what we need: `three/examples/jsm/loaders/KTX2Loader.js`,
  `three/examples/jsm/libs/basis/` (transcoder), `three/examples/jsm/libs/meshopt_decoder.module.js`.

## Budgets (casual browser game; below AAA PC numbers)

| Asset | Triangles near → far | Textures |
|---|---|---|
| Player characters (Sarang, Anna) | 15–25k | 2048², KTX2 |
| Crowd NPCs | 8k → 3k → 800 | 1024², KTX2 |
| Ridable/drivable vehicles | 8–20k | 1024², one material |
| Traffic vehicles | 3–6k → 1k | shared atlas |
| Props / furniture | 200–3k | shared atlas |
| Landmarks | 20–60k with LOD | 2048² |
| Buildings | stay procedural; better trim-sheet textures + normal maps | shared trim sheet |

Frame targets (measured, not promised): < 300 draw calls; < 1M tris desktop,
< 300k tris phone; < 256 MB texture memory.

## Pipeline
1. **Source:** `.blend` files in `G:\My Drive\MumbaiLife-assets\blender\` (not in the repo).
   Assets from Poly Haven / Sketchfab / Poly Pizza (via the Blender MCP), `generate_3d`
   (costs credits), or hand-modeled. Every third-party asset keeps a `LICENSE.txt` next to
   its `.glb` (as `client/public/models/pets/cat/`).
2. **Blender:** low-poly mesh; bake normal + AO from a high-poly; one material where possible;
   LOD meshes named `_LOD0/_LOD1/_LOD2`; export `.glb` (+Y up, metres, applied transforms).
3. **Optimize:** `tools/models/optimize.mjs` wraps gltf-transform: Meshopt compression,
   KTX2 textures (UASTC for normal maps, ETC1S for colour), dedupe, prune, resize to budget.
   Needs `@gltf-transform/cli` (dev dependency) and KTX-Software `toktx` on PATH.
4. **Game:** one shared loader (GLTFLoader + KTX2Loader + MeshoptDecoder); `THREE.LOD` for
   LOD sets; `InstancedMesh` for repeats.
5. **Check:** Profiler (draw calls, tris, texture memory, ms/frame) before and after at the
   same three spots; retained screenshot in `production/qa/evidence/`.

## Order
- **Step 0 — Baseline:** record Profiler numbers at three fixed spots (busy street with
  traffic + crowd, a station, a landmark view) on desktop. Write them here.
- **Step 1 — Pipeline + loader:** `optimize.mjs`, shared loader with KTX2 + Meshopt,
  recompress the existing 33 models. No visual change expected; texture memory should
  drop ~4–8×. Re-measure the three spots.
- **Step 2 — First hero asset: auto-rickshaw.** Modeled in Blender, replaces the `auto`
  kind in `vehicleModels.ts` (keep its seat/hip anchors and collider size).
- **Step 3 — Then:** cars, scooter, bus; crowd LODs; landmarks, one at a time.

## Step 2 status — auto-rickshaw model (done 2026-12-08, not yet in game)
- Source: `G:\My Drive\MumbaiLife-assets\blender\auto_rickshaw.blend` (collection `Auto` = editable
  parts, `Export` = what ships). Export: `tools/models/raw/vehicles/auto/auto.glb` (337 KB, uncompressed).
- Nodes: `auto_LOD0` / `auto_LOD1` / `auto_LOD2`, each with 7 meshes named by `vehicleModels.ts` slot
  (`paint, canopy, glass, trim, rubber, light, tail`; LOD1/2 add a `_LOD1`/`_LOD2` suffix). Materials
  carry the slot names too, so the game can keep its own `vehicleMaterials()` per slot and its
  per-slot instancing and night lights.
- Triangles: LOD0 7,312, LOD1 3,300, LOD2 1,064. No textures (flat slot materials).
- Conventions match `auto()` in `vehicleModels.ts`: faces +z, +x left, origin at ground centre,
  wheel radius 0.24, front wheel z 1.0, rear wheels x ±0.56 z -0.78, seats unchanged
  (driver (0, 0.62, 0.22), bench (±0.3, 0.62, -0.72)). Bounds x ±0.67, y 0–1.76, z -1.43…1.37
  (bumper and exhaust overhang the 2.6 m body slightly).
- To do (studio-fe or Opus): run it through `optimize.mjs`, load it with the shared loader, and
  replace the `auto` kind's `parts` with the glb meshes by slot (LOD via `THREE.LOD` for traffic).
  Then compare with the Step 0 street numbers and keep a screenshot.

## Roles
- **Opus (lead):** Steps 0–1 (shared loader and tools touch shared files).
- **Planning chat:** Blender modeling via the Blender MCP.
- **studio-fe (Sonnet):** swaps each finished model into the game.

## Baseline numbers
Measured 2026-12-08 on the dev build (alt server/client pair, its own save), RTX 4050 Laptop,
1:1 browser pane, noon, clear weather, third-person camera. Each spot: teleport, let streaming,
traffic and crowd settle (300 frames), then time 3 × 60 frames with `gl.finish()` and take the
median. Screenshots: `production/qa/evidence/baseline_{street,station,landmark}.jpg`.

| Spot | Where (x, z), camera yaw | Draw calls | Triangles | Texture memory | ms/frame | Crowd / traffic |
|---|---|---|---|---|---|---|
| Busy street, Dadar West | (-268, 166), yaw -2.47 | 557 | 1.63M | 253 MB (151 textures) | 13–17 | 167 / 60 |
| Dadar station | (19, -55), yaw -2.35 | 473 | 1.51M | 265 MB (157) | 8.6 | 131 / 60 |
| Gateway of India | (-915, 10560), yaw 0.79 | 202 | 0.48M | 253 MB (148) | 8.5 | 78 / 60 |

- **Texture memory** is an estimate: every texture used by a material in the scene, width ×
  height × 4 bytes, plus a third for mipmaps (render targets left out). WebGL has no exact figure.
  It splits into **~138–149 MB of model textures** (the avatar and animal JPG/PNGs, what Step 1
  compresses) and **~115 MB of procedural canvas textures** (facades, shop signs, ground; Step 1
  does not touch these).
- **ms/frame** is noisy on this laptop (the street read 13.2–17.9 over several runs); compare
  before/after with the same method, not across machines.
- Already over the frame targets: draw calls at the street and station (target < 300) and
  triangles (target < 1M desktop). Neither comes from the 33 glTF models; buildings, balconies,
  grilles, trains and the crowd dominate.
- `renderer.info.memory.textures` kept climbing while teleporting between spots (126 → 229 live
  textures, while the scene used ~150): textures from unloaded areas may not be disposed. Not
  investigated yet.

## Step 1 numbers (pipeline + loader, 2026-12-08)
Same method, same spots, same build otherwise. Screenshots: `production/qa/evidence/after_{street,station,landmark}.jpg`,
close-up `after_closeup_player.jpg`.

| Spot | Draw calls | Triangles | Texture memory (model textures) | ms/frame |
|---|---|---|---|---|
| Busy street | 585 | 1.64M | **150 MB** (was 253) — models **35 MB** (was 138) | 13.7 |
| Dadar station | 508 | 5.75M* | **159 MB** (was 265) — models **42 MB** (was 149) | 10.1 |
| Gateway of India | 188 | 0.47M | **149 MB** (was 253) — models **35 MB** (was 138) | 6.4 |

- Model textures use **4× less GPU memory** (BC7 on this PC, 1 byte/pixel instead of 4). The total
  drops ~40%, not 4–8×, because ~115 MB is procedural canvas textures (next target if memory matters).
- *Station triangles depend on whether a train stands at the platform (5.75M with one, 1.51M without).
  Draw calls and triangles otherwise unchanged: Step 1 doesn't touch geometry. ms/frame is within noise.
- Download: textures 16.6 MB → 15.3 MB (colour maps about the same size as the JPGs; the players' UASTC
  normal maps are 2.5–3× bigger than their JPGs); .glb geometry 12.8 MB → 8.1 MB (Meshopt, lossless).
- Characters look the same: optimize.mjs flips pixels before encoding (the avatars' UVs need three's
  flipY, which compressed textures can't do), and a check confirmed all 33 .glb keep identical nodes,
  skins, primitives, materials and vertex values.

**How it works now**
- `tools/models/optimize.mjs` (run after `convert.mjs` / `convert-pets.mjs` or a new export; idempotent):
  loose textures in `manifest.json` → `.ktx2` (ETC1S colour, UASTC+zstd normal maps, capped to the
  budget size), every `.glb` → dedupe (not materials), prune (keeping UVs and leaf bones), embedded
  textures → KTX2, Meshopt (lossless, no quantization: `VAT.ts` copies Float32 arrays). Copies the Basis
  transcoder to `client/public/basis/`. Encoder: npm `ktx2-encoder` (Basis Universal as WASM), so no
  `toktx` binary is needed. JPG/PNG sources are deleted; `convert.mjs` recreates them from the raw files.
- Body colour maps also ship a 256 px `*.s.jpg`: `measureCloth` and VAT `torsoHue` read skin and cloth
  colours from pixels on the CPU, which a GPU-compressed texture can't give back.
- `client/src/engine/loaders.ts`: the shared `gltfLoader` (Meshopt + KTX2) and `ktx2Loader`; `Game` calls
  `initLoaders(renderer)`. `AvatarLibrary` and `PetModel` use them. New models should too.

## Step 2 in game (auto-rickshaw, 2026-12-08)
- `client/public/models/vehicles/auto/auto.glb`: the Blender export run through `optimize.mjs`
  (337 → 199 KB). `loadVehicleModels()` (vehicleModels.ts, awaited in `Game.init` before Traffic is
  built) reads `auto_LOD0..2`, groups meshes by material name = slot, and makes LOD0 the auto's `parts`,
  so the player's own auto, ride-hail and remote players get it through `buildVehicle` unchanged
  (seats, size, colliders, `vehicleMaterials`, night lights). If the file fails, the procedural auto stays.
- Traffic: one instanced set per LOD for kinds with a Blender model (`vehicleLods`), picked per vehicle by
  distance from the player: LOD0 < 30 m, LOD1 < 80 m, LOD2 beyond (`LOD_NEAR` / `LOD_FAR` in Traffic.ts).
- Cost at the busy street (A/B in the same frame, autos hidden vs shown): 17 autos (1 at LOD1, 16 at
  LOD2) = **18 draw calls, 33k triangles** including shadows. The procedural auto was 2,704 triangles
  each (≈46k for 17), so with LOD the new model is lighter in traffic than the old one.
  Absolute street numbers this session: 747 calls, 2.02M tris, 14.4 ms. They are higher than the Step 1
  run (585 / 1.64M) because of the city and crowd groups, which vary between sessions; the autos account for 18 of those calls.
- Screenshots: `production/qa/evidence/step2_auto_front34.jpg`, `step2_auto_rear34.jpg`, `step2_traffic_auto.jpg` (in traffic), `step2_street.jpg`.
- Nose lamps: the first export had them in the `tail` slot (red at night). The re-export moves them to
  `light` (light 148 tris, tail 216, LOD0 still 7,312); optimize.mjs → 201 KB.
- Riding (hailed auto, player as passenger): sits on the rear bench, feet y 0.11 = seat 0.62 − `SIT_HIP`
  0.55 + 0.04, no clipping through the new floor or canopy. `step2_ride_side.jpg`, `step2_ride_rear.jpg`.
- Night (`/time 21:00`): nose lamps glow white, the two tail lights red. `step2_night_front.jpg`,
  `step2_night_rear.jpg`.
