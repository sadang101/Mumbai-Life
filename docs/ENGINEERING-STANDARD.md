# Engineering Standard — Mumbai Life

Applies to every session (lead "Opus", implementer "studio-fe"/Sonnet, planning chat).
Agreed with Sarang on 2026-12-08.

**Status: reference, not a mandate.** Mumbai Life is a casual game, not a AAA one.
Follow these rules where it is cheap and practical; do not refactor working code or
add process just to satisfy them. `docs/design/PRINCIPLES.md` stays the primary
standard that code comments cite. Existing code that predates this file (e.g.
vehicles, traffic and crowd stepping on render dt) is fine as it is.

## Stack (source of truth for APIs)
- three.js r170 (`three@^0.170.0`, `@types/three@^0.170.0`), Vite 5, TypeScript.
- API truth = `node_modules/three` types + source for r170. threejs.org/docs shows
  the latest release, which can differ: check the installed types before using an API.
- Godot / Unity / Unreal docs: concepts only, never API source for this game.

## Rules
1. No mechanic without its principle: name the math/physics before coding.
2. Name the coordinate space in code: world, local, screen, grid, OSM lat/lon.
   Convert at one helper per pair, never inline.
3. Simulation runs on the fixed step (`client/src/engine/FixedStep.ts`); rendering
   interpolates between states. Never put physics in the render loop.
4. Real collision detection + response. No fake physics that looks right but isn't.
5. Animation (visual) and simulation (logical) stay separate; animation reads state,
   never writes it.
6. Modular systems, new systems in new files, data-driven tuning values.
7. Count memory and cost: triangles, draw calls, textures, GC per frame.
   Measure in the real game before/after (`client/src/engine/Profiler.ts`).
8. Prefer three.js built-ins (InstancedMesh, LOD, KTX2Loader, DRACO/Meshopt,
   AnimationMixer) over custom code.
9. Never invent an API. Unsure: check the r170 types first.
10. Never claim "verified" or "tested" unless it was run. Say what was not checked.

## Before each feature (goes in its spec in docs/design/)
1. Mechanic in one paragraph.
2. Principles (math/physics) + source.
3. Systems touched + dependencies.
4. Architecture choice + why.
5. Key decisions.
6. Measurable acceptance criteria (fps, ms/frame, tris, behaviour).
7. Implement, test, retain screenshot evidence.

## Reference priority
Consult in this order; the higher-priority source wins unless the spec records why not.

| Priority | Subject | Primary resource |
|---|---|---|
| 1 | Game fundamentals | Game Programming Patterns (gameprogrammingpatterns.com) |
| 2 | Grids and pathfinding | Red Blob Games (redblobgames.com) |
| 3 | Physics and motion | Gaffer On Games (gafferongames.com) |
| 4 | Natural movement | The Nature of Code (natureofcode.com) |
| 5 | 3D rendering | LearnOpenGL (learnopengl.com) |
| 6 | Game feel | Game Feel, Steve Swink (book; no free online copy) |
| 7 | Engine architecture | Game Engine Architecture (gameenginebook.com) |
| 8 | Advanced rendering | PBRT (pbrt.org) |

Secondary: scratchapixel.com (rendering math), catlikecoding.com (Unity tutorials:
port the concepts only). API source: three.js r170 installed types first, threejs.org/docs
second. Godot/Unreal docs: concepts only.

When sources disagree, write down both views and the choice in the spec.
