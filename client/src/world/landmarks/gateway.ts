import * as THREE from 'three';
import { archedWallShape, ashlar, box, column, dome, extrude, finial, jali, merge, mirrorX, projectUV, shadowed, stoneMat } from './kit.ts';
import type { LandmarkDef, Solid } from './types.ts';

/**
 * The Gateway of India, Apollo Bunder: yellow basalt, a 26 m triumphal arch facing the harbour. Local +z
 * is the sea. The central block (18 m wide, 18.5 m deep) has the great pointed arch running through it
 * front to back; side halls with smaller arches flank it, four octagonal turrets with little domes stand
 * at the block's corners, a pierced jali attic and a low dome crown it. Floodlit warm yellow at night.
 *
 * You can walk through all three arches; the piers, wings and turrets are solid.
 */
export const gateway: LandmarkDef = {
  id: 'gateway',
  name: 'Gateway of India',
  hide: [28845634],
  site: { x: -877.7, z: 10597.1, yaw: 0.659, w: 43.6, d: 19.8 },
  build(_site, ctx) {
    const group = new THREE.Group();
    const T = 3; // metres per stone texture tile

    // ---- the arched masses (extruded with their passages)
    const central = extrude(archedWallShape(18, 18, 8.5, 14.5), 18.5, 0, T);
    const wingShape = archedWallShape(12, 11, 5, 8.2);
    const wingR = extrude(wingShape, 13.6, 0, T);
    wingR.translate(15, 0, 0);
    const wingL = extrude(wingShape, 13.6, 0, T);
    wingL.translate(-15, 0, 0);
    const arches = merge([central, wingR, wingL])!;
    projectUV(arches, T);

    // ---- everything else in the same stone
    const parts: THREE.BufferGeometry[] = [];
    // Plinth and the steps down to the water on the sea side.
    parts.push(box(46, 0.4, 22, 0, 0.2, 0));
    parts.push(box(30, 0.2, 1.2, 0, 0.1, 11.6));
    // Cornices: a projecting band at the top of the central block and of each wing.
    parts.push(box(19.2, 0.7, 19.7, 0, 18.35, 0));
    parts.push(box(18.6, 0.4, 19.1, 0, 14.9 + 0.2, 0)); // impost band just above the arch apex
    const half: THREE.BufferGeometry[] = [];
    half.push(box(12.6, 0.6, 14.2, 15, 11.3, 0));
    // Wing parapet: little merlons along the front and back.
    for (let x = 9.6; x <= 20.6; x += 1.4) {
      half.push(box(0.7, 0.9, 0.5, x, 12.05, 6.85));
      half.push(box(0.7, 0.9, 0.5, x, 12.05, -6.85));
    }
    // Corner turrets of the wings: slim octagons with a cupola.
    for (const z of [-6.6, 6.6]) {
      half.push(column(1, 13, 21, 0, z));
      half.push(dome(1.15, 1.6, 21, 13, z, 'onion', 12));
      half.push(finial(21, 14.5, z, 0.7)!);
    }
    // The four big turrets flanking the central arch, rising above the block.
    for (const z of [-8.2, 8.2]) {
      half.push(column(1.7, 23, 8.3, 0, z));
      half.push(column(1.95, 0.5, 8.3, 18.7, z)); // a collar where it clears the roof
      half.push(column(1.95, 0.5, 8.3, 22.6, z));
      half.push(dome(1.8, 2.6, 8.3, 23, z, 'onion', 16));
      half.push(finial(8.3, 25.5, z, 1)!);
    }
    // Engaged columns either side of the great arch, front and back.
    for (const z of [-9.45, 9.45]) {
      half.push(column(0.45, 14, 5.2, 0.4, z, 12));
      half.push(column(0.45, 9, 6.6, 0.4, z, 12));
      half.push(column(0.32, 6.5, 13.6, 0.4, Math.sign(z) * 7.05, 12)); // and by the wing arches
      half.push(column(0.32, 6.5, 16.4, 0.4, Math.sign(z) * 7.05, 12));
    }
    const halfG = merge(half)!;
    parts.push(halfG, mirrorX(halfG));
    // Crown: the low central dome behind the attic.
    parts.push(column(6.3, 1, 0, 20.7, 0, 16));
    parts.push(dome(6, 3.6, 0, 21.7, 0, 'hemi', 24));
    parts.push(finial(0, 25.3, 0, 1.2)!);
    const rest = merge(parts)!;
    projectUV(rest, T);

    const stone = ashlar('#c7a46a', 41, 8);
    const mat = stoneMat(stone, { rough: 0.9, emissive: stone });
    mat.emissive.set(0xffcf8a);
    mat.side = THREE.DoubleSide; // lathe and mirrored pieces never show a missing face
    group.add(new THREE.Mesh(merge([arches, rest])!, mat));

    // The attic: a pierced jali screen round the top of the central block.
    const jt = jali('#c7a46a');
    jt.repeat.set(1, 1);
    const attic = merge([box(18, 2, 0.6, 0, 19.7, 8.95), box(18, 2, 0.6, 0, 19.7, -8.95), box(0.6, 2, 17.9, 8.7, 19.7, 0), box(0.6, 2, 17.9, -8.7, 19.7, 0)])!;
    projectUV(attic, 2);
    const atticMat = stoneMat(jt, { rough: 0.9, emissive: jt });
    atticMat.emissive.set(0xffcf8a);
    group.add(new THREE.Mesh(attic, atticMat));
    shadowed(group, ctx.shadows);

    // ---- collision: piers, spandrel, wings and turrets; the three passages stay open.
    const solids: Solid[] = [];
    const pier = (x0: number, x1: number, h: number, d: number) => solids.push({ x: (x0 + x1) / 2, y: h / 2, z: 0, hx: (x1 - x0) / 2, hy: h / 2, hz: d / 2 });
    for (const s of [1, -1]) {
      const p = (a: number, b: number, h: number, d: number) => (s > 0 ? pier(a, b, h, d) : pier(-b, -a, h, d));
      p(4.25, 9, 18, 18.5); // great arch pier
      p(9, 12.5, 11, 13.6); // wing, inner pier
      p(17.5, 21.4, 11, 13.6); // wing, outer pier
    }
    solids.push({ x: 0, y: 17.5, z: 0, hx: 4.25, hy: 3.5, hz: 9.25 });
    solids.push({ x: 15, y: 10, z: 0, hx: 2.5, hy: 1.2, hz: 6.8 }, { x: -15, y: 10, z: 0, hx: 2.5, hy: 1.2, hz: 6.8 });

    return {
      group,
      solids,
      tick(_dt, night) {
        // Floodlights: the stone glows warm once it is dark.
        const k = Math.max(0, (night - 0.35) / 0.65);
        mat.emissiveIntensity = 0.26 * k;
        atticMat.emissiveIntensity = 0.26 * k;
      },
    };
  },
};
