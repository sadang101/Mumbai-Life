import * as THREE from 'three';
import { alongEdges, ashlar, box, column, cone, dome, facet, finial, footprintCap, footprintWalls, gothicBay, merge, prismCollider, projectUV, shadowed, sphere, stoneMat, toLocal, type P2 } from './kit.ts';
import type { LandmarkDef } from './types.ts';

/** OSM footprint of the station building (world x, z pairs). */
const FOOTPRINT = [-725.1, 8613.7, -719.3, 8664.7, -624.9, 8654.1, -611.5, 8652.6, -618.2, 8593.9, -630, 8595.2, -635.3, 8547.9, -653.3, 8549.7, -733.9, 8557.7, -730.9, 8587.8, -728.3, 8587.5, -673, 8582.1, -670.6, 8603.3, -670.1, 8607.4, -668.9, 8617.7, -657, 8616.4, -655.8, 8626.7, -691.2, 8630.6, -693.5, 8610.1];

const WALL = 26; // four storeys of the Gothic bay

/**
 * Chhatrapati Shivaji Maharaj Terminus (Victoria Terminus): Victorian Gothic in sandstone and basalt.
 * The real footprint carries four storeys of pointed windows (lit at night), a parapet of pinnacles, and
 * gables and spired corner towers on the two wings that face the forecourt. Behind the forecourt rises
 * the great octagonal ribbed dome on its drum, with a lantern and the statue of Progress on top, ~68 m.
 * Local +z faces the forecourt and the BMC across the road.
 */
export const csmt: LandmarkDef = {
  id: 'csmt',
  name: 'Chhatrapati Shivaji Maharaj Terminus',
  hide: [107441517],
  site: { x: -672.9, z: 8605.2, yaw: -1.459, w: 108, d: 111.4 },
  build(site, ctx) {
    const group = new THREE.Group();
    const pts = toLocal(FOOTPRINT, site);

    // ---- facade: the footprint walls in Gothic bays, and the roof
    const bay = gothicBay(7);
    const facadeMat = stoneMat(bay.map, { emissive: bay.emissive, rough: 0.85 });
    facadeMat.emissive.set(0xffd9a0);
    group.add(new THREE.Mesh(footprintWalls(pts, 0, WALL, bay.tileW, bay.tileH), facadeMat));
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x7a5a48, roughness: 0.9 });
    group.add(new THREE.Mesh(footprintCap(pts, WALL - 0.05), roofMat));

    // ---- stone details: parapet, pinnacles, gables, corner towers, the drum
    const T = 3;
    const det: THREE.BufferGeometry[] = [];
    det.push(projectUV(footprintWalls(pts, WALL, WALL + 1.3, T, T), T));
    for (const p of alongEdges(pts, 9, 0.5)) {
      det.push(column(0.45, 2.2, p.x, WALL + 1.3, p.z));
      det.push(cone(0.55, 2.6, p.x, WALL + 3.5, p.z));
    }
    // Gables on the two forecourt wings and the back range, with a rose roundel each.
    const gable = (cx: number, cz: number, w: number, h: number, rotY = 0) => {
      const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
      const g = new THREE.ExtrudeGeometry(s, { depth: 1.4, bevelEnabled: false });
      g.translate(0, WALL + 1.3, -0.7);
      g.rotateY(rotY);
      g.translate(cx, 0, cz);
      det.push(g, finial(cx, WALL + 1.3 + h, cz, 1.4)!);
    };
    gable(-38.9, 55, 16, 9);
    gable(28.3, 52.2, 18, 10);
    gable(-10.6, -2, 20, 11);
    // Spired towers at the front corners of the wings and either side of the forecourt.
    const tower = (x: number, z: number, r: number, h: number) => {
      det.push(column(r, h, x, 0, z));
      det.push(column(r * 1.12, 0.8, x, WALL, z));
      det.push(column(r * 1.12, 0.8, x, h - 0.8, z));
      det.push(facet(dome(r, r * 2.4, x, h, z, 'pointed', 8)));
      det.push(finial(x, h + r * 2.4, z, 1.2)!);
    };
    tower(-50.5, 51.8, 3.6, 34);
    tower(50.5, 49.2, 3.6, 34);
    tower(-26.6, 52.4, 2.6, 32);
    tower(5.8, 49.6, 2.6, 32);
    // The drum (octagonal, with corner pinnacles) under the great dome, just behind the forecourt.
    const DX = -5, DZ = -15;
    det.push(facet(column(10.8, 1.2, DX, WALL, DZ)));
    det.push(facet(column(10.2, 14, DX, WALL + 1.2, DZ)));
    det.push(facet(column(11, 0.9, DX, WALL + 15.2, DZ)));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = DX + Math.cos(a) * 10.6, z = DZ + Math.sin(a) * 10.6;
      det.push(column(0.75, 17, x, WALL, z));
      det.push(cone(0.85, 3.6, x, WALL + 17, z));
    }
    const detail = merge(det)!;
    projectUV(detail, T);
    const stone = ashlar('#c9a47a', 23, 8);
    const stoneM = stoneMat(stone, { emissive: stone, rough: 0.88 });
    stoneM.emissive.set(0xffc27a);
    stoneM.side = THREE.DoubleSide;
    group.add(new THREE.Mesh(detail, stoneM));

    // ---- the dome, lantern and statue
    const domeY = WALL + 16.1;
    const domeG = merge([
      facet(dome(10.6, 16, DX, domeY, DZ, 'pointed', 8)),
      facet(column(2, 3.4, DX, domeY + 15.3, DZ)),
      facet(dome(2.2, 2.6, DX, domeY + 18.7, DZ, 'pointed', 8)),
    ])!;
    projectUV(domeG, 2.5);
    const domeTex = ashlar('#9c7b57', 29, 10);
    const domeMat = stoneMat(domeTex, { emissive: domeTex, rough: 0.8 });
    domeMat.emissive.set(0xffc27a);
    domeMat.side = THREE.DoubleSide;
    group.add(new THREE.Mesh(domeG, domeMat));
    // Progress: a figure holding up a torch, in dark bronze.
    const sy = domeY + 21.2;
    const statue = merge([
      column(0.9, 0.8, DX, sy, DZ),
      column(0.45, 2.6, DX, sy + 0.8, DZ, 8, 0.32),
      sphere(0.32, DX, sy + 3.7, DZ, 8),
      box(0.18, 1.6, 0.18, DX + 0.35, sy + 4.1, DZ),
      cone(0.22, 0.6, DX + 0.35, sy + 4.9, DZ),
    ])!;
    group.add(new THREE.Mesh(statue, new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.5, metalness: 0.6 })));
    shadowed(group, ctx.shadows);

    return {
      group,
      meshes: [prismCollider(pts as P2[], WALL)],
      tick(_dt, night) {
        const k = Math.max(0, (night - 0.3) / 0.7);
        facadeMat.emissiveIntensity = 1.1 * k;
        // Floodlit stonework: the towers and dome glow at night.
        stoneM.emissiveIntensity = 0.28 * k;
        domeMat.emissiveIntensity = 0.3 * k;
      },
    };
  },
};
