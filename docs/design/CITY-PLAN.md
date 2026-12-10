# City plan: a well-made Mumbai (approved by Sarang 2026-12-10)

Sarang: "plan the city well, with good roads, good colonies, no going through blocks or walls, good
physics."

The city stays generated from OSM: Greater Mumbai, real streets, story places on real coordinates.
Blender makes the pieces, and code places them on the map:
- kits per area archetype
- street furniture
- hand-built hero spots

Every step keeps a performance budget and gets before/after shots, day and night. Sarang signs off the
look for each area.

| Step | What | Spec |
|---|---|---|
| 1 | **Solid world + walk bot**: everything that looks solid is solid (player, car, camera, walkers), proven by an automatic bot run per area | SOLID-WORLD.md |
| 2 | **Roads**: junctions, footpaths, widths per road type; a Blender street kit (BEST bus stop, signal, divider with plants, skywalk, flyover pillars, foot overbridge) | later |
| 3 | **Colonies by area**, each with a small Blender kit + placement rules: Andheri societies (done), chawl belt (in progress, CHAWL-AREA.md), Bandra/Khar bungalows and gaothans, Lower Parel/BKC towers, dense clusters (tin roofs, tarps, narrow lanes), Koliwada fishing villages, Fort/Colaba heritage | per area |
| 4 | **Hero spots by hand in Blender**: station forecourts and story places | later |

Roles: Planner plans, makes the Blender kits and checks the work. Opus owns builders.ts and the in-game
measurements. Sonnet builds new systems in new files. Nothing is committed without Sarang's word.
