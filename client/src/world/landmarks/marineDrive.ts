import * as THREE from 'three';
import { ashlar, box, merge, projectUV, shadowed, stoneMat } from './kit.ts';
import type { LandmarkDef, Solid } from './types.ts';

/**
 * The sea wall along Marine Drive, from Nariman Point to the start of Chowpatty beach (2.5 km), traced
 * from the map's own land/water edge (chunk water masks) so it sits on the shore the city is built on.
 * Metres from the site, every 10 m, from Nariman Point northwards; the sea lies along (dz, -dx) of the
 * direction of travel (west, then south-west round the bay).
 */
const WALL = [
  64.4, 1181, 68.3, 1171.8, 72.2, 1162.5, 76.2, 1153.3, 80.1, 1144.1, 83.9, 1134.8, 87.9, 1125.6, 91.8, 1116.3,
  95.7, 1107.1, 99.5, 1097.8, 103.2, 1088.5, 106.9, 1079.1, 110.5, 1069.8, 114.1, 1060.4, 117.7, 1051, 121.3,
  1041.7, 124.8, 1032.3, 128.2, 1022.9, 131.7, 1013.4, 135.1, 1004, 138.5, 994.5, 141.7, 985, 144.9, 975.5,
  147.9, 966, 150.8, 956.3, 153.6, 946.7, 156.4, 937.1, 159, 927.4, 161.5, 917.7, 164, 907.9, 166.5, 898.2,
  168.8, 888.5, 171.2, 878.7, 173.5, 868.9, 175.8, 859.2, 178.1, 849.4, 180.2, 839.6, 182.2, 829.8, 184.2,
  819.9, 186.1, 810.1, 187.8, 800.2, 189.5, 790.3, 191.1, 780.4, 192.5, 770.4, 194.1, 760.5, 195.8, 750.6,
  197.4, 740.7, 199, 730.8, 200.5, 720.9, 202, 711, 203.5, 701.1, 205, 691.1, 206.3, 681.2, 207.3, 671.2, 208.1,
  661.2, 208.7, 651.2, 209.2, 641.2, 209.6, 631.1, 209.8, 621.1, 210, 611.1, 210, 601, 210, 591, 210.1, 581,
  210.1, 570.9, 210.1, 560.9, 210, 550.9, 210, 540.8, 210, 530.8, 209.9, 520.8, 209.9, 510.7, 209.8, 500.7,
  209.8, 490.7, 209.8, 480.6, 209.7, 470.6, 209.7, 460.5, 209.6, 450.5, 209.6, 440.5, 209.6, 430.4, 209.6,
  420.4, 209.6, 410.4, 209.6, 400.3, 209.7, 390.3, 209.6, 380.3, 209.5, 370.2, 209.2, 360.2, 208.8, 350.2,
  208.2, 340.2, 207.5, 330.1, 206.6, 320.2, 205.6, 310.2, 204.5, 300.2, 203.4, 290.2, 202.4, 280.2, 201.3,
  270.3, 200.3, 260.3, 199.2, 250.3, 198.2, 240.3, 197, 230.4, 195.6, 220.4, 194.1, 210.5, 192.5, 200.6, 190.9,
  190.7, 189.1, 180.8, 187.2, 171, 185.1, 161.1, 183, 151.3, 181, 141.5, 179.1, 131.6, 177.2, 121.8, 175.1, 112,
  173.1, 102.1, 171.2, 92.3, 169.2, 82.4, 167.3, 72.6, 165.2, 62.8, 162.8, 53, 160.4, 43.3, 158, 33.6, 155.4,
  23.8, 152.6, 14.2, 149.8, 4.6, 146.9, -5, 143.8, -14.6, 140.7, -24.1, 137.6, -33.6, 134.3, -43.1, 130.9,
  -52.6, 127.5, -62, 123.9, -71.4, 120.2, -80.7, 116.5, -90, 112.7, -99.3, 108.9, -108.6, 105.1, -117.9, 101.1,
  -127.1, 96.9, -136.2, 92.8, -145.4, 88.6, -154.5, 84.4, -163.6, 80.2, -172.7, 76, -181.8, 71.8, -190.9, 67.5,
  -200, 63.3, -209.1, 59.2, -218.3, 55, -227.4, 50.8, -236.5, 46.4, -245.6, 42, -254.6, 37.6, -263.6, 33.2,
  -272.6, 28.8, -281.6, 24.1, -290.5, 19.5, -299.4, 15, -308.4, 10.4, -317.3, 5.9, -326.3, 1.4, -335.2, -3.1,
  -344.2, -7.5, -353.2, -11.8, -362.3, -16.2, -371.3, -20.7, -380.3, -25.3, -389.2, -30, -398.1, -34.9, -406.8,
  -39.9, -415.5, -45, -424.1, -50.3, -432.7, -55.6, -441.2, -60.9, -449.7, -66.3, -458.2, -71.8, -466.6, -77.3,
  -475, -82.6, -483.5, -88.2, -491.8, -93.7, -500.2, -99.2, -508.6, -104.7, -517, -110.3, -525.3, -115.9,
  -533.6, -121.4, -542.1, -127.1, -550.3, -132.6, -558.7, -138.2, -567, -143.9, -575.3, -149.6, -583.5, -155.3,
  -591.8, -161, -600.1, -166.8, -608.2, -172.6, -616.4, -178.4, -624.6, -184.3, -632.7, -190.2, -640.9, -196.1,
  -649, -202, -657.1, -208, -665.1, -213.9, -673.2, -219.9, -681.3, -225.9, -689.3, -232, -697.3, -238, -705.4,
  -244.1, -713.4, -250.1, -721.4, -256.1, -729.4, -262.3, -737.3, -268.4, -745.3, -274.6, -753.2, -280.8,
  -761.1, -287, -768.9, -293.3, -776.8, -299.7, -784.5, -306, -792.3, -312.4, -800, -318.9, -807.7, -325.3,
  -815.4, -331.7, -823.2, -338.1, -830.9, -344.5, -838.6, -351, -846.2, -357.5, -853.9, -363.9, -861.6, -370.2,
  -869.5, -376.4, -877.3, -382.7, -885.2, -388.9, -893, -395.1, -900.9, -401.3, -908.8, -407.6, -916.7, -414,
  -924.4, -420.7, -931.9, -427.5, -939.2, -434.5, -946.4, -441.7, -953.4, -449.2, -960, -456.9, -966.5, -464.7,
  -972.8, -472.5, -979, -480.4, -985.2, -488.4, -991.3, -496.5, -997.3, -504.6, -1003.2, -512.6, -1009.2,
  -520.6, -1015.3, -528.5, -1021.4, -536.6, -1027.4, -544.7, -1033.4, -552.7, -1039.4, -560.7, -1045.5, -568.8,
  -1051.4
];

const TOP = 0.85; // the low wall people sit on
const LAMP_EVERY = 25; // metres
const TETRA_ROWS: [number, number][] = [[1.4, 1.6], [3.4, 2.3]]; // [distance out to sea, spacing]

/** One concrete tetrapod: four stubby legs from the centre in tetrahedral directions. */
function tetrapod() {
  const dirs = [[0, 1, 0], [0.943, -0.333, 0], [-0.471, -0.333, 0.816], [-0.471, -0.333, -0.816]];
  const legs = dirs.map(([x, y, z]) => {
    const g = new THREE.ConeGeometry(0.42, 1.25, 5, 1, true);
    g.translate(0, 0.62, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, z)));
    return g;
  });
  return merge(legs)!;
}

/** A soft round dot for the lamp glow points. */
function glowDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/** Deterministic noise so both players see the same tetrapods. */
function rnd(i: number) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Marine Drive, the Queen's Necklace: the low sea wall and its coping, a jumble of concrete tetrapods in
 * the surf below it, and a lamp every 25 m whose warm heads string the curve of the bay with light at
 * night. You can sit on (and walk along) the wall; the tetrapods are only to look at.
 */
export const marineDrive: LandmarkDef = {
  id: 'marine_drive',
  name: "Marine Drive (Queen's Necklace)",
  site: { x: -2215.0, z: 8393.6, yaw: 0, w: 0, d: 0 },
  radius: 2600,
  build(_site, ctx) {
    const group = new THREE.Group();
    const n = WALL.length / 2;
    const P = (i: number) => new THREE.Vector2(WALL[i * 2], WALL[i * 2 + 1]);
    /** Unit tangent at point i and the seaward normal. */
    const frame = (i: number) => {
      const a = P(Math.max(0, i - 1)), b = P(Math.min(n - 1, i + 1));
      const t = b.sub(a).normalize();
      return { t, s: new THREE.Vector2(t.y, -t.x) };
    };

    // ---- the wall and its coping, one box per 10 m segment
    const wall: THREE.BufferGeometry[] = [];
    const solids: Solid[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = P(i), b = P(i + 1);
      const len = a.distanceTo(b);
      const mx = (a.x + b.x) / 2, mz = (a.y + b.y) / 2;
      const rot = Math.atan2(-(b.y - a.y), b.x - a.x);
      wall.push(box(len + 0.5, TOP + 1.6, 0.5, mx, (TOP - 1.6) / 2, mz, rot));
      wall.push(box(len + 0.5, 0.12, 0.75, mx, TOP + 0.06, mz, rot));
      solids.push({ x: mx, y: (TOP - 1.6) / 2, z: mz, hx: (len + 0.5) / 2, hy: (TOP + 1.6) / 2, hz: 0.3, yaw: rot });
    }
    const wallG = merge(wall)!;
    projectUV(wallG, 2);
    const concrete = ashlar('#aaa59b', 51, 4);
    const wallMat = stoneMat(concrete, { rough: 0.95 });
    group.add(new THREE.Mesh(wallG, wallMat));

    // ---- tetrapods in the surf (instanced, no shadows: there are thousands)
    const spots: THREE.Matrix4[] = [];
    let k = 0;
    for (const [out, step] of TETRA_ROWS) {
      let along = 0;
      for (let i = 0; i < n - 1; i++) {
        const a = P(i), b = P(i + 1);
        const len = a.distanceTo(b);
        const { s } = frame(i);
        for (; along < len; along += step) {
          const f = along / len;
          const r = rnd(k++), r2 = rnd(k++), r3 = rnd(k++);
          const off = out + (r - 0.5) * 1.1;
          const x = a.x + (b.x - a.x) * f + s.x * off, z = a.y + (b.y - a.y) * f + s.y * off;
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r * 6.28, r2 * 6.28, r3 * 6.28));
          spots.push(new THREE.Matrix4().compose(new THREE.Vector3(x, -0.95 + r2 * 0.6 - out * 0.08, z), q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.85 + r3 * 0.3)));
        }
        along -= len;
      }
    }
    const tetraMat = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.97 });
    const tetras = new THREE.InstancedMesh(tetrapod(), tetraMat, spots.length);
    spots.forEach((m, i) => tetras.setMatrixAt(i, m));
    tetras.computeBoundingSphere();
    tetras.receiveShadow = ctx.shadows;
    group.add(tetras);

    // ---- the necklace: lamp posts on the promenade, arms over the walkway
    const post = merge([
      new THREE.CylinderGeometry(0.07, 0.11, 7, 6).translate(0, 3.5, 0),
      new THREE.CylinderGeometry(0.16, 0.2, 0.5, 6).translate(0, 0.25, 0),
      box(1.4, 0.07, 0.07, -0.65, 6.95, 0),
    ])!;
    const head = box(0.55, 0.16, 0.26, -1.25, 6.86, 0);
    const posts: THREE.Matrix4[] = [];
    let along = LAMP_EVERY / 2;
    for (let i = 0; i < n - 1; i++) {
      const a = P(i), b = P(i + 1);
      const len = a.distanceTo(b);
      const { s } = frame(i);
      for (; along < len; along += LAMP_EVERY) {
        const f = along / len;
        // 1.8 m inland of the wall, the arm reaching back over the walkway (towards the sea).
        const x = a.x + (b.x - a.x) * f - s.x * 1.8, z = a.y + (b.y - a.y) * f - s.y * 1.8;
        const rot = Math.atan2(-s.y, s.x) + Math.PI; // local -x (the arm) points out to sea
        posts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(1, 1, 1)));
      }
      along -= len;
    }
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3d4247, roughness: 0.6, metalness: 0.5 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf2e6c8, roughness: 0.4, emissive: 0xffbf55, emissiveIntensity: 0, fog: false });
    const postsM = new THREE.InstancedMesh(post, postMat, posts.length);
    const headsM = new THREE.InstancedMesh(head, headMat, posts.length);
    posts.forEach((m, i) => {
      postsM.setMatrixAt(i, m);
      headsM.setMatrixAt(i, m);
    });
    postsM.computeBoundingSphere();
    headsM.computeBoundingSphere();
    group.add(postsM, headsM);
    // Seen from Malabar Hill the heads are smaller than a pixel: a glow point per lamp (a few pixels at
    // any distance, through the haze) is what draws the necklace.
    const glowPos = new Float32Array(posts.length * 3);
    const v = new THREE.Vector3();
    posts.forEach((m, i) => {
      v.set(-1.25, 6.8, 0).applyMatrix4(m);
      glowPos.set([v.x, v.y, v.z], i * 3);
    });
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
    const glowMat = new THREE.PointsMaterial({ color: 0xffc061, size: 5, sizeAttenuation: false, map: glowDot(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 });
    const glow = new THREE.Points(glowGeo, glowMat);
    glow.frustumCulled = false;
    group.add(glow);
    shadowed(group, ctx.shadows);
    tetras.castShadow = false;

    return {
      group,
      solids,
      tick(_dt, night) {
        // Lamps come on at dusk, a little before full dark; bloom turns them into the necklace.
        const on = Math.min(1, Math.max(0, (night - 0.2) / 0.4));
        headMat.emissiveIntensity = 6 * on;
        glowMat.opacity = on;
        glow.visible = on > 0;
      },
    };
  },
};
