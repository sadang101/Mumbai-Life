import * as THREE from 'three';
import { alongEdges, ashlar, box, column, dome, facet, finial, footprintCap, footprintWalls, merge, palaceBay, prismCollider, projectUV, shadowed, stoneMat, toLocal } from './kit.ts';
import type { LandmarkDef } from './types.ts';

/** OSM footprint of the Taj Mahal Palace (the heritage wing), world x, z pairs. */
const FOOTPRINT = [-1098.1, 10659, -1087.3, 10634.3, -1041.9, 10653.9, -1018.7, 10600.8, -1053.6, 10585.7, -1039.5, 10553.2, -1030.7, 10533.2, -1040, 10529.2, -1035.4, 10518.8, -1000.2, 10534.2, -1004.6, 10544.1, -975.1, 10556.9, -983.6, 10576.5, -996.7, 10570.8, -1000.7, 10579.9, -984.5, 10586.9, -1029, 10688.8];

const WALL = 25.2; // six storeys of the palace bay

/**
 * The Taj Mahal Palace hotel, Apollo Bunder: cream stone with red arched windows and white balconies
 * on six storeys (lit at night), the great red ribbed dome over the grand staircase, square corner
 * towers with smaller red domes, and white chhatris along the sea front. Local +z faces the harbour.
 */
export const taj: LandmarkDef = {
  id: 'taj',
  name: 'Taj Mahal Palace',
  hide: [28846517],
  site: { x: -1032.9, z: 10603.7, yaw: 1.158, w: 153.6, d: 75.3 },
  build(site, ctx) {
    const group = new THREE.Group();
    const pts = toLocal(FOOTPRINT, site);

    const bay = palaceBay(11);
    const facadeMat = stoneMat(bay.map, { emissive: bay.emissive, rough: 0.85 });
    facadeMat.emissive.set(0xffd59a);
    group.add(new THREE.Mesh(footprintWalls(pts, 0, WALL, bay.tileW, bay.tileH), facadeMat));
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a5a44, roughness: 0.9 });
    group.add(new THREE.Mesh(footprintCap(pts, WALL - 0.05), roofMat));

    // ---- cream stone: parapet, corner towers, drum, chhatris
    const T = 3;
    const det: THREE.BufferGeometry[] = [];
    det.push(footprintWalls(pts, WALL, WALL + 1.1, T, T));
    for (const p of alongEdges(pts, 3, 0.25)) det.push(box(0.6, 0.7, 0.6, p.x, WALL + 1.45, p.z));
    const red: THREE.BufferGeometry[] = [];
    // Square towers at the corners, two storeys above the roof, each with a red dome.
    const tower = (x: number, z: number) => {
      det.push(box(7.4, WALL + 8, 7.4, x, (WALL + 8) / 2, z));
      det.push(box(8.2, 0.8, 8.2, x, WALL + 8.4, z));
      det.push(column(3.2, 1.2, x, WALL + 8.8, z, 8));
      red.push(facet(dome(3.4, 5.4, x, WALL + 10, z, 'pointed', 12)));
      det.push(finial(x, WALL + 15.4, z, 1.1)!);
    };
    tower(-72.6, 33.6);
    tower(30.8, 33.6);
    tower(-72.6, -33.4);
    tower(72.4, -32.2);
    // The great dome on its drum, over the middle of the sea front.
    const DX = -21, DZ = 24.5;
    det.push(column(9.4, 1.2, DX, WALL, DZ, 16));
    det.push(facet(column(8.4, 6.5, DX, WALL + 1.2, DZ, 16)));
    det.push(column(9, 0.8, DX, WALL + 7.7, DZ, 16));
    red.push(facet(dome(8.6, 12.5, DX, WALL + 8.5, DZ, 'pointed', 16)));
    det.push(column(1.2, 2.2, DX, WALL + 20.4, DZ, 8));
    red.push(facet(dome(1.5, 2.2, DX, WALL + 22.6, DZ, 'pointed', 8)));
    det.push(finial(DX, WALL + 24.8, DZ, 1.6)!);
    // Chhatris (little open pavilions) along the front parapet.
    for (const x of [-58, -42, 0, 16]) {
      const z = 35.8;
      for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) det.push(box(0.35, 2.4, 0.35, x + dx, WALL + 1.2, z + dz));
      det.push(box(3.2, 0.35, 3.2, x, WALL + 2.55, z));
      red.push(dome(1.5, 1.8, x, WALL + 2.7, z, 'onion', 10));
    }
    const detail = merge(det)!;
    projectUV(detail, T);
    const stone = ashlar('#e2d1ae', 31, 8);
    const stoneM = stoneMat(stone, { emissive: stone, rough: 0.88 });
    stoneM.emissive.set(0xffd59a);
    stoneM.side = THREE.DoubleSide;
    group.add(new THREE.Mesh(detail, stoneM));
    const domes = merge(red)!;
    projectUV(domes, 1.5);
    const tile = ashlar('#a4432a', 37, 12);
    const domeMat = stoneMat(tile, { rough: 0.7 });
    domeMat.side = THREE.DoubleSide;
    group.add(new THREE.Mesh(domes, domeMat));
    shadowed(group, ctx.shadows);

    return {
      group,
      meshes: [prismCollider(pts, WALL)],
      tick(_dt, night) {
        const k = Math.max(0, (night - 0.3) / 0.7);
        facadeMat.emissiveIntensity = 1.2 * k;
        stoneM.emissiveIntensity = 0.22 * k;
      },
    };
  },
};
