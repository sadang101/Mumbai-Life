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
