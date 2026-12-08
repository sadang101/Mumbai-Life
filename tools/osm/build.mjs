// Converts raw OSM JSON (from fetch.mjs) into streamed map chunks for the client.
// Usage: node tools/osm/build.mjs
//
// Output (client/public/map/):
//   manifest.json          origin, chunk size, bounds, chunk list, spawn, stations
//   overview.json          simplified roads/rails/water mask for the minimap and Mindicator
//   pois.json              restaurants, cafes and shops (used by later phases)
//   chunks/<cx>_<cz>.json  full detail geometry per chunk
//
// Coordinates are local metres: +x = east, +z = south (Three.js convention), y = up.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStreets, filletPts, simplifyPts, subPolyline, polyLength } from './streets.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const config = JSON.parse(fs.readFileSync(path.join(here, 'areas.json'), 'utf8'));
const outDir = path.join(root, 'client', 'public', 'map');
const CHUNK = config.chunkSize;
const CELL = 10; // land/water mask resolution in metres (CHUNK must be a multiple)
const VERTS = CHUNK / CELL + 1;

// ---------------------------------------------------------------- projection
const { lat: LAT0, lon: LON0 } = config.origin;
const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const project = (lat, lon) => [(lon - LON0) * M_PER_DEG_LON, -(lat - LAT0) * M_PER_DEG_LAT];
const r1 = (v) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- helpers
function hash(n) {
  let x = (Number(n) * 2654435761) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x45d9f3b) >>> 0;
  x ^= x >>> 16;
  // ">>> 0": the XOR above yields a signed value, and a negative hash gave half the city 0.6 m "buildings".
  return (x >>> 0) / 4294967296;
}

function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return a / 2;
}

function centroid(pts) {
  let x = 0, z = 0;
  for (const p of pts) { x += p[0]; z += p[1]; }
  return [x / pts.length, z / pts.length];
}

function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = pts[a], [bx, bz] = pts[b];
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dz * pts[i][0] - dx * pts[i][1] + bx * az - bz * ax) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const flat = (pts) => pts.flatMap(([x, z]) => [r1(x), r1(z)]);
const chunkOf = (x, z) => [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
const key = (cx, cz) => `${cx}_${cz}`;

// ---------------------------------------------------------------- load raw
const nodes = new Map();
const ways = new Map();
const relById = new Map();
const tagged = [];
// Only areas that have been downloaded are built; the rest are skipped with a warning.
config.areas = config.areas.filter((a) => {
  const ok = fs.existsSync(path.join(here, 'raw', `${a.id}.json`));
  if (!ok) console.warn(`skipping area "${a.id}" (not downloaded yet; run npm run map:fetch)`);
  return ok;
});
if (!config.areas.length) throw new Error('No areas downloaded. Run: npm run map:fetch');
for (const area of config.areas) {
  const file = path.join(here, 'raw', `${area.id}.json`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const el of data.elements) {
    if (el.type === 'node') {
      nodes.set(el.id, project(el.lat, el.lon));
      if (el.tags) tagged.push(el);
    } else if (el.type === 'way') {
      if (!ways.has(el.id) || el.tags) ways.set(el.id, el);
    } else if (el.type === 'relation') {
      // Areas overlap at their edges; keep one copy, preferring the one with members.
      const prev = relById.get(el.id);
      if (!prev || (el.members && !prev.members)) relById.set(el.id, el);
    }
  }
}
const relations = [...relById.values()];
console.log(`nodes ${nodes.size}, ways ${ways.size}, relations ${relations.length}`);

const wayPts = (w) => (w.nodes ?? []).map((id) => nodes.get(id)).filter(Boolean);

// Bounds of the playable area (union of area bboxes), in local metres.
let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
for (const a of config.areas) {
  const [x0, z0] = project(a.bbox.north, a.bbox.west);
  const [x1, z1] = project(a.bbox.south, a.bbox.east);
  minX = Math.min(minX, x0); minZ = Math.min(minZ, z0); maxX = Math.max(maxX, x1); maxZ = Math.max(maxZ, z1);
}
const inBounds = (x, z, m = 0) => x >= minX - m && x <= maxX + m && z >= minZ - m && z <= maxZ + m;

// ---------------------------------------------------------------- multipolygon rings
function assembleRings(memberWays) {
  const segs = memberWays.map((w) => w.nodes.slice()).filter((n) => n.length > 1);
  const rings = [];
  while (segs.length) {
    let ring = segs.shift();
    let guard = 0;
    while (ring[0] !== ring[ring.length - 1] && guard++ < 1000) {
      const end = ring[ring.length - 1];
      const i = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (i < 0) break;
      const s = segs.splice(i, 1)[0];
      ring = ring.concat(s[0] === end ? s.slice(1) : s.reverse().slice(1));
    }
    if (ring[0] === ring[ring.length - 1] && ring.length >= 4) rings.push(ring.map((id) => nodes.get(id)).filter(Boolean));
  }
  return rings;
}

function relationPolygons(rel) {
  const outer = [], inner = [];
  for (const m of rel.members ?? []) {
    if (m.type !== 'way') continue;
    const w = ways.get(m.ref);
    if (!w) continue;
    (m.role === 'inner' ? inner : outer).push(w);
  }
  return { outer: assembleRings(outer), inner: assembleRings(inner) };
}

// ---------------------------------------------------------------- classify
const ROAD_WIDTH = {
  motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8,
  motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6, tertiary_link: 6,
  residential: 6, unclassified: 6, living_street: 5, service: 4, road: 5,
  pedestrian: 5, track: 3, footway: 2, path: 1.6, steps: 2, cycleway: 2, corridor: 2,
};
/** Carriageway width of a highway way (drawn roads and the road graph use the same number). */
function roadWidth(t) {
  let width = ROAD_WIDTH[t.highway] ?? 5;
  const lanes = parseInt(t.lanes, 10);
  if (lanes > 0 && width >= 5) width = Math.max(width, lanes * 3.3);
  return width;
}
/** Footpath width beside a road (the same rule as client/src/world/RoadNetwork.ts pavementWidth). */
const pavementWidth = (w) => (w <= 4 ? 0 : w < 6 ? 1.4 : w < 9.5 ? 2.2 : 3);
const STREET_MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const STREET_MINOR = new Set(['tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street', 'road']);
/** Roads drawn as carriageways (cut back and joined at junctions); footways and paths are not. */
const isStreet = (t) => !!t?.highway && (STREET_MAJOR.has(t.highway) || STREET_MINOR.has(t.highway) || t.highway === 'service') && !t.area && !(t.tunnel && t.tunnel !== 'no');
const SKIP_HIGHWAY = new Set(['proposed', 'construction', 'abandoned', 'platform', 'bus_stop', 'elevator', 'raceway']);

const GREEN_KIND = (t) =>
  t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'village_green' || t.landuse === 'recreation_ground' ? 'park'
    : t.leisure === 'pitch' || t.leisure === 'stadium' || t.leisure === 'playground' || t.leisure === 'golf_course' ? 'pitch'
      : t.landuse === 'cemetery' ? 'cemetery'
        : t.natural === 'wood' || t.landuse === 'forest' ? 'wood'
          : t.natural === 'scrub' || t.natural === 'wetland' ? 'scrub'
            : t.natural === 'beach' ? 'beach'
              : t.landuse === 'grass' || t.landuse === 'meadow' ? 'grass' : null;

function buildingHeight(t, area, id) {
  const r = hash(id);
  const parse = (v) => (v == null ? NaN : parseFloat(String(v).replace(',', '.')));
  const h = parse(t.height);
  if (Number.isFinite(h) && h > 1) return h;
  const levels = parse(t['building:levels']);
  if (Number.isFinite(levels) && levels > 0) return levels * 3.2 + 1;
  const type = t.building;
  let lv;
  if (area < 60) lv = 1 + Math.floor(r * 2);
  else if (area < 200) lv = 2 + Math.floor(r * 3);
  else if (area < 800) lv = 3 + Math.floor(r * 5);
  else if (area < 2500) lv = 4 + Math.floor(r * 9);
  else lv = 5 + Math.floor(r * 14);
  if (type === 'apartments' || type === 'residential') lv = Math.max(lv, 4 + Math.floor(r * 10));
  if (type === 'house' || type === 'hut' || type === 'shed' || type === 'garage' || type === 'roof') lv = Math.min(lv, 2);
  if (type === 'industrial' || type === 'warehouse') lv = Math.min(lv, 3);
  if (type === 'commercial' || type === 'office') lv = Math.max(lv, 6 + Math.floor(r * 12));
  return lv * 3.2 + 0.6;
}

// ---------------------------------------------------------------- collect features
const chunks = new Map();
function chunk(cx, cz) {
  const k = key(cx, cz);
  let c = chunks.get(k);
  if (!c) {
    c = { cx, cz, roads: [], junctions: [], rails: [], platforms: [], buildings: [], green: [], water: [], waterLines: [], trees: [], pois: [], stations: [] };
    chunks.set(k, c);
  }
  return c;
}

/** Splits a polyline into per-chunk pieces by segment midpoint. */
function splitPolyline(pts, push) {
  let cur = null, curKey = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const [cx, cz] = chunkOf((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    const k = key(cx, cz);
    if (k !== curKey) {
      if (cur) push(cur.cx, cur.cz, cur.pts);
      cur = { cx, cz, pts: [a] };
      curKey = k;
    }
    cur.pts.push(b);
  }
  if (cur) push(cur.cx, cur.cz, cur.pts);
}

const overview = { roads: [], rails: [] };
const stations = [];
const pois = [];
const coastlines = [];
const waterPolys = [];
let counts = { roads: 0, rails: 0, buildings: 0, green: 0, water: 0, pois: 0, trees: 0 };

for (const w of ways.values()) {
  const t = w.tags;
  if (!t) continue;
  const pts = wayPts(w);
  if (pts.length < 2) continue;
  const closed = w.nodes[0] === w.nodes[w.nodes.length - 1] && pts.length >= 4;

  if (t.natural === 'coastline') { coastlines.push(pts); continue; }

  if (t.highway && !SKIP_HIGHWAY.has(t.highway) && !t.area) {
    const width = roadWidth(t);
    const road = {
      k: t.highway,
      w: width,
      n: t.name ?? t['name:en'] ?? undefined,
      b: t.bridge && t.bridge !== 'no' ? 1 : undefined,
      tu: t.tunnel && t.tunnel !== 'no' ? 1 : undefined,
      o: t.oneway === 'yes' ? 1 : undefined,
    };
    // Carriageways are added after this loop from the street pieces (streets.mjs); paths are smoothed here.
    if (!isStreet(t)) {
      const simple = filletPts(simplifyPts(pts, 0.6), 4);
      splitPolyline(simple, (cx, cz, p) => chunk(cx, cz).roads.push({ ...road, p: flat(p) }));
    }
    if (!['footway', 'path', 'steps', 'cycleway', 'corridor', 'track'].includes(t.highway)) {
      overview.roads.push({ k: t.highway, n: road.n, p: simplify(pts, 3).flatMap(([x, z]) => [Math.round(x), Math.round(z)]) });
    }
    counts.roads++;
    continue;
  }

  if (t.railway === 'platform') {
    const p = closed ? pts : pts;
    const [cx, cz] = chunkOf(...centroid(p));
    chunk(cx, cz).platforms.push({ closed: closed ? 1 : 0, p: flat(p), n: t.ref ?? t.name });
    continue;
  }

  if (t.railway && ['rail', 'subway', 'light_rail', 'monorail'].includes(t.railway)) {
    const rail = { k: t.railway, s: t.service ?? undefined, b: t.bridge && t.bridge !== 'no' ? 1 : undefined, tu: t.tunnel && t.tunnel !== 'no' ? 1 : undefined };
    splitPolyline(simplify(pts, 0.3), (cx, cz, p) => chunk(cx, cz).rails.push({ ...rail, p: flat(p) }));
    if (!t.service) overview.rails.push({ k: t.railway, n: t.name, p: simplify(pts, 3).flatMap(([x, z]) => [Math.round(x), Math.round(z)]) });
    counts.rails++;
    continue;
  }

  if (t.building && closed) {
    const area = Math.abs(polygonArea(pts));
    if (area < 8) continue;
    const c = centroid(pts);
    if (!inBounds(c[0], c[1])) continue;
    const h = buildingHeight(t, area, w.id);
    const minH = parseFloat(t.min_height) || (parseFloat(t['building:min_level']) || 0) * 3.2;
    const [cx, cz] = chunkOf(...c);
    chunk(cx, cz).buildings.push({ id: w.id, h: r1(h), mh: minH > 0 ? r1(minH) : undefined, n: t.name, t: t.building !== 'yes' ? t.building : undefined, p: flat(pts.slice(0, -1)) });
    counts.buildings++;
    if (t.amenity && /restaurant|cafe|fast_food/.test(t.amenity)) {
      pois.push({ k: t.amenity, n: t.name, cu: t.cuisine, x: r1(c[0]), z: r1(c[1]), osm: `w${w.id}` });
    }
    continue;
  }

  const gk = GREEN_KIND(t);
  if (gk && closed) {
    const c = centroid(pts);
    const [cx, cz] = chunkOf(...c);
    chunk(cx, cz).green.push({ k: gk, n: t.name, p: flat(simplify(pts.slice(0, -1), 0.5)) });
    counts.green++;
    continue;
  }

  if ((t.natural === 'water' || t.waterway === 'riverbank') && closed) {
    waterPolys.push(pts);
    counts.water++;
    continue;
  }

  if (t.waterway && ['river', 'canal', 'stream'].includes(t.waterway)) {
    const width = t.waterway === 'river' ? 20 : t.waterway === 'canal' ? 8 : 3;
    splitPolyline(simplify(pts, 1), (cx, cz, p) => chunk(cx, cz).waterLines.push({ w: width, p: flat(p) }));
    continue;
  }

  if (t.amenity && /restaurant|cafe|fast_food/.test(t.amenity) && closed) {
    const c = centroid(pts);
    pois.push({ k: t.amenity, n: t.name, cu: t.cuisine, x: r1(c[0]), z: r1(c[1]), osm: `w${w.id}` });
  }
}

for (const rel of relations) {
  const t = rel.tags ?? {};
  if (t.type !== 'multipolygon') continue;
  const { outer, inner } = relationPolygons(rel);
  if (!outer.length) continue;
  if (t.building) {
    for (const ring of outer) {
      const area = Math.abs(polygonArea(ring));
      const c = centroid(ring);
      if (!inBounds(c[0], c[1]) || area < 8) continue;
      const holes = inner.filter((h) => {
        const hc = centroid(h);
        return Math.hypot(hc[0] - c[0], hc[1] - c[1]) < Math.sqrt(area);
      });
      const [cx, cz] = chunkOf(...c);
      chunk(cx, cz).buildings.push({
        id: rel.id, h: r1(buildingHeight(t, area, rel.id)), n: t.name,
        p: flat(ring.slice(0, -1)), hl: holes.length ? holes.map((h) => flat(h.slice(0, -1))) : undefined,
      });
      counts.buildings++;
    }
  } else if (t.natural === 'water') {
    waterPolys.push(...outer);
  } else {
    const gk = GREEN_KIND(t);
    if (!gk) continue;
    for (const ring of outer) {
      const [cx, cz] = chunkOf(...centroid(ring));
      chunk(cx, cz).green.push({ k: gk, n: t.name, p: flat(simplify(ring.slice(0, -1), 0.5)) });
      counts.green++;
    }
  }
}

for (const el of tagged) {
  const t = el.tags;
  const [x, z] = nodes.get(el.id);
  if (!inBounds(x, z)) continue;
  if ((t.railway === 'station' || t.railway === 'halt') && t.name) {
    if (t.station === 'subway' || t.station === 'monorail' || t.subway === 'yes' || t.monorail === 'yes') {
      stations.push({ n: t['name:en'] ?? t.name, x: r1(x), z: r1(z), k: t.monorail === 'yes' || t.station === 'monorail' ? 'monorail' : 'metro' });
    } else {
      stations.push({ n: t['name:en'] ?? t.name, x: r1(x), z: r1(z), k: 'rail' });
    }
  } else if (t.amenity && /restaurant|cafe|fast_food|food_court|bar|pub|ice_cream/.test(t.amenity)) {
    pois.push({ k: t.amenity, n: t.name, cu: t.cuisine, x: r1(x), z: r1(z), osm: `n${el.id}` });
  } else if (t.shop) {
    pois.push({ k: 'shop', s: t.shop, n: t.name, x: r1(x), z: r1(z), osm: `n${el.id}` });
  } else if (t.natural === 'tree') {
    const [cx, cz] = chunkOf(x, z);
    chunk(cx, cz).trees.push(r1(x), r1(z));
    counts.trees++;
  }
}
counts.pois = pois.length;

// Landmarks: police stations, hospitals, schools, banks, malls, temples... (one point each)
const LANDMARK = (t) =>
  (t.amenity && /^(police|hospital|clinic|school|college|university|bank|atm|cinema|theatre|marketplace|place_of_worship|fuel|bus_station|parking|post_office|library|courthouse|prison|fire_station|townhall)$/.test(t.amenity) && t.amenity) ||
  (t.shop === 'mall' && 'mall') ||
  (t.tourism && /^(attraction|museum|hotel|viewpoint)$/.test(t.tourism) && t.tourism) ||
  (t.historic && 'historic') ||
  (t.leisure === 'stadium' && 'stadium') || null;
const landmarks = [];
const seenLandmark = new Set();
const pushLandmark = (el, x, z) => {
  const k = LANDMARK(el.tags);
  if (!k || !inBounds(x, z)) return;
  const name = el.tags['name:en'] ?? el.tags.name;
  if (!name && !['police', 'hospital', 'fuel', 'atm', 'bank'].includes(k)) return;
  const id = el.type[0] + el.id;
  if (seenLandmark.has(id)) return;
  seenLandmark.add(id);
  landmarks.push({ k, n: name, x: r1(x), z: r1(z), rel: el.tags.religion });
};
for (const el of tagged) pushLandmark(el, ...nodes.get(el.id));
for (const w of ways.values()) {
  if (!w.tags) continue;
  if (w.center) pushLandmark(w, ...project(w.center.lat, w.center.lon));
  else if (w.nodes) {
    const pts = wayPts(w);
    if (pts.length) pushLandmark(w, ...centroid(pts));
  }
}
for (const rel of relations) if (rel.tags && rel.center) pushLandmark(rel, ...project(rel.center.lat, rel.center.lon));
counts.landmarks = landmarks.length;

// Deduplicate stations with the same name (OSM often has one node per line).
const stationByName = new Map();
for (const s of stations) {
  const k = s.n.toLowerCase().replace(/\s+(railway\s+)?station$/i, '') + '|' + s.k;
  const prev = stationByName.get(k);
  if (!prev) stationByName.set(k, { ...s, n: s.n.replace(/\s+(railway\s+)?station$/i, ''), count: 1 });
  else { prev.x = (prev.x * prev.count + s.x) / (prev.count + 1); prev.z = (prev.z * prev.count + s.z) / (prev.count + 1); prev.count++; }
}
const stationList = [...stationByName.values()].map(({ count, ...s }) => ({ ...s, x: r1(s.x), z: r1(s.z) }));
for (const s of stationList) {
  const [cx, cz] = chunkOf(s.x, s.z);
  chunk(cx, cz).stations.push(s);
}
for (const p of pois) {
  const [cx, cz] = chunkOf(p.x, p.z);
  chunk(cx, cz).pois.push(p);
}

// ---------------------------------------------------------------- land / water mask
// OSM coastlines keep land on the left. We rasterise them as barriers, drop "water seeds"
// just to the right of each segment, then flood fill the sea from those seeds.
const MARGIN = 300;
const gx0 = Math.floor((minX - MARGIN) / CHUNK) * CHUNK;
const gz0 = Math.floor((minZ - MARGIN) / CHUNK) * CHUNK;
const gx1 = Math.ceil((maxX + MARGIN) / CHUNK) * CHUNK;
const gz1 = Math.ceil((maxZ + MARGIN) / CHUNK) * CHUNK;
const GW = (gx1 - gx0) / CELL + 1;
const GH = (gz1 - gz0) / CELL + 1;
const grid = new Uint8Array(GW * GH); // 0 land, 1 water, 2 coast barrier
const gi = (x, z) => {
  const ix = Math.round((x - gx0) / CELL), iz = Math.round((z - gz0) / CELL);
  return ix < 0 || iz < 0 || ix >= GW || iz >= GH ? -1 : iz * GW + ix;
};

function rasterLine(a, b, fn) {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 3)) + 1;
  for (let s = 0; s <= steps; s++) {
    const f = s / steps;
    fn(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f);
  }
}

// Classify land and water: rasterise coastlines as barriers, label the regions between them, and let
// every coastline segment vote (OSM coastlines keep land on the left, water on the right). Voting means a
// few bad samples (e.g. a narrow river where "right of the bank" lands on the far bank) can't flood the map.
const votes = []; // [cellIndex, +1 water | -1 land]
for (const line of coastlines) {
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    rasterLine(a, b, (x, z) => {
      const i0 = gi(x, z);
      if (i0 >= 0) grid[i0] = 2;
    });
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    // In x-east / z-south space, (-dz, dx) points to the right of travel: the water side.
    const nx = -dz / len, nz = dx / len;
    const steps = Math.max(1, Math.round(len / CELL));
    for (let k = 0; k < steps; k++) {
      const f = (k + 0.5) / steps;
      const mx = a[0] + dx * f, mz = a[1] + dz * f;
      votes.push([mx + nx * CELL * 0.9, mz + nz * CELL * 0.9, 1], [mx - nx * CELL * 0.9, mz - nz * CELL * 0.9, -1]);
    }
  }
}
const comp = new Int32Array(GW * GH).fill(-1);
const queue = new Int32Array(GW * GH);
let compCount = 0;
for (let start = 0; start < grid.length; start++) {
  if (grid[start] === 2 || comp[start] >= 0) continue;
  let qh = 0, qt = 0;
  queue[qt++] = start;
  comp[start] = compCount;
  while (qh < qt) {
    const i0 = queue[qh++];
    const x = i0 % GW, z = (i0 / GW) | 0;
    const nbrs = [x > 0 ? i0 - 1 : -1, x < GW - 1 ? i0 + 1 : -1, z > 0 ? i0 - GW : -1, z < GH - 1 ? i0 + GW : -1];
    for (const n of nbrs) if (n >= 0 && grid[n] !== 2 && comp[n] < 0) { comp[n] = compCount; queue[qt++] = n; }
  }
  compCount++;
}
const tally = new Float64Array(compCount);
for (const [x, z, v] of votes) {
  const i0 = gi(x, z);
  if (i0 >= 0 && comp[i0] >= 0) tally[comp[i0]] += v;
}
for (let i0 = 0; i0 < grid.length; i0++) if (comp[i0] >= 0 && tally[comp[i0]] > 0) grid[i0] = 1;
console.log(`land/water: ${compCount} regions, ${votes.length / 2} coastline samples`);
// Coast cells count as water only if most neighbours are water (keeps a clean shoreline).
for (let i0 = 0; i0 < grid.length; i0++) {
  if (grid[i0] !== 2) continue;
  const x = i0 % GW;
  let w = 0;
  if (x > 0 && grid[i0 - 1] === 1) w++;
  if (x < GW - 1 && grid[i0 + 1] === 1) w++;
  if (grid[i0 - GW] === 1) w++;
  if (grid[i0 + GW] === 1) w++;
  grid[i0] = w >= 2 ? 1 : 0;
}

function rasterPolygon(poly, value) {
  let zMin = Infinity, zMax = -Infinity;
  for (const p of poly) { zMin = Math.min(zMin, p[1]); zMax = Math.max(zMax, p[1]); }
  for (let z = Math.ceil((zMin - gz0) / CELL) * CELL + gz0; z <= zMax; z += CELL) {
    const xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j];
      if ((zi > z) !== (zj > z)) xs.push(xi + ((z - zi) / (zj - zi)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil((xs[k] - gx0) / CELL) * CELL + gx0; x <= xs[k + 1]; x += CELL) {
        const i0 = gi(x, z);
        if (i0 >= 0) grid[i0] = value;
      }
    }
  }
}
for (const poly of waterPolys) if (Math.abs(polygonArea(poly)) > 400) rasterPolygon(poly, 1);

let waterCells = 0;
for (const v of grid) if (v === 1) waterCells++;
console.log(`water mask ${GW}x${GH}, ${((100 * waterCells) / grid.length).toFixed(1)}% water, ${coastlines.length} coastline ways`);

// Per-chunk vertex mask: VERTS x VERTS samples, '1' = water.
const cx0 = gx0 / CHUNK, cz0 = gz0 / CHUNK, cx1 = gx1 / CHUNK - 1, cz1 = gz1 / CHUNK - 1;
for (let cx = cx0; cx <= cx1; cx++) {
  for (let cz = cz0; cz <= cz1; cz++) {
    let s = '', any = false, all = true;
    for (let vz = 0; vz < VERTS; vz++) {
      for (let vx = 0; vx < VERTS; vx++) {
        const i0 = gi(cx * CHUNK + vx * CELL, cz * CHUNK + vz * CELL);
        const w = i0 >= 0 && grid[i0] === 1;
        s += w ? '1' : '0';
        any ||= w; all &&= w;
      }
    }
    const c = chunk(cx, cz);
    c.water = all ? 'all' : any ? s : undefined;
  }
}

// ---------------------------------------------------------------- streets: drawn roads, junctions, road graph
// One geometry for what is drawn and what moves on it (streets.mjs): pieces between junctions, cleaned and
// with rounded bends, cut back at junctions which get their own patch, footpath corners and zebras.
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'residential', 'unclassified', 'living_street', 'road']);
const roadGraph = { nodes: [], edges: [], junctions: [] };
/** Every carriageway piece uncut (for picking places off the road; see roadGrid). */
const streetLines = [];
{
  const streetWays = [...ways.values()].filter((w) => isStreet(w.tags) && w.nodes?.length >= 2);
  const input = [];
  for (const w of streetWays) {
    const t = w.tags;
    const ids = w.nodes.filter((id) => nodes.has(id));
    if (ids.length < 2) continue;
    const width = roadWidth(t);
    const major = STREET_MAJOR.has(t.highway);
    const minor = STREET_MINOR.has(t.highway);
    input.push({ way: w, nodes: ids, pts: ids.map((id) => nodes.get(id)), w: width, pw: major || minor ? pavementWidth(width) : 0, major });
  }
  const { pieces, junctions } = buildStreets(input);
  let trimmedAway = 0;
  for (const pc of pieces) {
    const t = pc.road.way.tags;
    const road = {
      k: t.highway, w: pc.road.w, n: t.name ?? t['name:en'] ?? undefined,
      b: t.bridge && t.bridge !== 'no' ? 1 : undefined, o: t.oneway === 'yes' ? 1 : undefined,
    };
    const end = pc.len - pc.trimB;
    if (end - pc.trimA < 0.4) { trimmedAway++; continue; }
    const p = pc.trimA > 0 || pc.trimB > 0 ? subPolyline(pc.pts, pc.trimA, end) : pc.pts;
    // Each end that was cut back at a junction is marked, so the client knows the footpath meets a corner there.
    splitPolyline(p, (cx, cz, q) => chunk(cx, cz).roads.push({ ...road, p: flat(q) }));
  }
  for (const pc of pieces) {
    const t = pc.road.way.tags;
    streetLines.push({ k: t.highway, w: pc.road.w, n: t.name ?? t['name:en'] ?? undefined, b: t.bridge && t.bridge !== 'no' ? 1 : undefined, p: flat(pc.pts) });
  }
  for (const j of junctions) {
    const [cx, cz] = chunkOf(j.x, j.z);
    // Compact: the node and, per road end in order round it, [ux, uz, half width, footpath width, cut-back,
    // main road]. The client draws the patch, kerb corners, corner footpaths and zebras from these
    // (client/src/world/junctions.ts), so the outline is computed in one place only.
    const r3 = (v) => Math.round(v * 1000) / 1000;
    // Last number per end: bit 1 = main road (painted kerbs), bit 2 = a zebra crossing goes across it here.
    // Zebras only at junctions of three or more roads, on roads with footpaths, not round a roundabout,
    // and only where the road is long enough between its two junctions to hold one (short stubs between
    // junctions that sit close together used to get a zebra in the middle of the junction).
    const flags = (e) => {
      const free = e.pc.len - e.pc.trimA - e.pc.trimB;
      const zebra = j.ends.length >= 3 && e.pw > 0 && e.pc.road.way.tags.junction !== 'roundabout' && free >= 9;
      return (e.major ? 1 : 0) | (zebra ? 2 : 0);
    };
    chunk(cx, cz).junctions.push([r1(j.x), r1(j.z), ...j.ends.flatMap((e) => [r3(e.ux), r3(e.uz), r1(e.h), r1(e.pw), r1(e.trim), flags(e)])]);
  }
  console.log(`streets: ${pieces.length} pieces, ${junctions.length} junctions (${trimmedAway} pieces wholly inside a junction)`);

  // The road graph for traffic and pedestrians: the same pieces, uncut, with how far each end is cut back.
  const index = new Map();
  const nodeIdx = (id) => {
    let i = index.get(id);
    if (i === undefined) {
      const p = nodes.get(id);
      i = roadGraph.nodes.length / 2;
      roadGraph.nodes.push(r1(p[0]), r1(p[1]));
      index.set(id, i);
    }
    return i;
  };
  const edgeOf = new Map();
  for (const pc of pieces) {
    const t = pc.road.way.tags;
    if (!DRIVABLE.has(t.highway) || t.access === 'no' || t.motor_vehicle === 'no') continue;
    const mid = pc.pts[Math.floor(pc.pts.length / 2)];
    if (!inBounds(mid[0], mid[1], 200)) continue;
    const oneway = t.oneway === 'yes' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0;
    let a = pc.a, b = pc.b, pts = pc.pts, trimA = pc.trimA, trimB = pc.trimB;
    if (oneway === -1) { pts = [...pts].reverse(); [a, b] = [b, a]; [trimA, trimB] = [trimB, trimA]; }
    edgeOf.set(pc, { idx: roadGraph.edges.length, flipped: oneway === -1 });
    roadGraph.edges.push([nodeIdx(a), nodeIdx(b), r1(pc.road.w), oneway ? 1 : 0, flat(pts), r1(trimA), r1(trimB)]);
  }
  // Junction rings for walkers: the graph edges meeting at each junction in order round it (0 = edge starts here).
  for (const j of junctions) {
    const ring = [];
    for (const e of j.ends) {
      const g = edgeOf.get(e.pc);
      if (!g) continue;
      const atStart = (e.end === 'a') !== g.flipped;
      ring.push([g.idx, atStart ? 0 : 1]);
    }
    if (ring.length >= 2 && index.has(j.node)) roadGraph.junctions.push([index.get(j.node), ring]);
  }
  console.log(`road graph: ${roadGraph.nodes.length / 2} nodes, ${roadGraph.edges.length} edges, ${roadGraph.junctions.length} junctions`);
}

// ---------------------------------------------------------------- spawn point
const dadar = stationList.find((s) => /^dadar/i.test(s.n) && s.k === 'rail') ?? { x: 0, z: 0 };
let spawn = [dadar.x, 1, dadar.z], best = Infinity;
for (const c of chunks.values()) {
  for (const r of c.roads) {
    if (!['primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(r.k) || r.b) continue;
    for (let i = 0; i < r.p.length; i += 2) {
      const d = Math.hypot(r.p[i] - dadar.x, r.p[i + 1] - dadar.z);
      if (d < best && d > 30) { best = d; spawn = [r.p[i], 1, r.p[i + 1]]; }
    }
  }
}

// ---------------------------------------------------------------- story & gameplay places
// Places are picked from real map data with simple rules so they land somewhere sensible
// (a real chawl-sized building, a pavement outside the station, a café near Lower Parel...).
// Carriageways come from the street pieces uncut (`streetLines`): the drawn roads are cut back at
// junctions, and a junction patch is road too (a story spot must not land in one). Other ways (lanes,
// service roads not in the street set) still come from the chunks.
const roadGrid = new Map();
const RG = 40;
for (const c of [{ roads: streetLines }, ...chunks.values()]) {
  for (const r of c.roads) {
    // Bridges count: flyovers are drawn on the ground in this game, so nothing may stand on one.
    if (['footway', 'path', 'steps', 'cycleway', 'corridor', 'track'].includes(r.k) || r.tu) continue;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      // Long straight segments are filed in pieces of at most 20 m (a segment is found by its midpoint's
      // cell, and a 300 m stretch of Marine Drive was invisible from the promenade next to it).
      const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 20));
      for (let j = 0; j < n; j++) {
        const f0 = j / n, f1 = (j + 1) / n;
        const seg = { ax: ax + (bx - ax) * f0, az: az + (bz - az) * f0, bx: ax + (bx - ax) * f1, bz: az + (bz - az) * f1, w: r.w, k: r.k, n: r.n };
        const k = `${Math.floor((seg.ax + seg.bx) / 2 / RG)},${Math.floor((seg.az + seg.bz) / 2 / RG)}`;
        if (!roadGrid.has(k)) roadGrid.set(k, []);
        roadGrid.get(k).push(seg);
      }
    }
  }
}
function nearestRoad(x, z, filter = () => true) {
  let best = null, bd = Infinity;
  const cx = Math.floor(x / RG), cz = Math.floor(z / RG);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    for (const s of roadGrid.get(`${cx + dx},${cz + dz}`) ?? []) {
      if (!filter(s)) continue;
      const vx = s.bx - s.ax, vz = s.bz - s.az, l2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / l2));
      const px = s.ax + vx * t, pz = s.az + vz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bd) { bd = d; best = { ...s, px, pz, d, nx: vz / Math.sqrt(l2), nz: -vx / Math.sqrt(l2) }; }
    }
  }
  return best;
}
const allBuildings = [];
for (const c of chunks.values()) for (const b of c.buildings) allBuildings.push(b);
const ringOf = (b) => { const r = []; for (let i = 0; i < b.p.length; i += 2) r.push([b.p[i], b.p[i + 1]]); return r; };
/** Point just outside the building wall that is closest to a road. */
function doorOf(b) {
  const ring = ringOf(b);
  const c = centroid(ring);
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], q = ring[(i + 1) % ring.length];
    const mx = (a[0] + q[0]) / 2, mz = (a[1] + q[1]) / 2;
    const road = nearestRoad(mx, mz);
    if (!road) continue;
    // Room between this wall and the road's edge. OSM footprints often overlap the carriageway; a
    // door on such a wall opens straight into traffic (the first Shanti Niwas door did), so walls
    // with room for a doorstep win, nearest road first; without any, take the roomiest.
    const clear = road.d - road.w / 2;
    // Open ground straight out from the wall, in metres (up to 14): a door facing the next building
    // 3 m away is an alley, not an entrance (and no camera fits in it).
    const ex = q[0] - a[0], ez = q[1] - a[1], el = Math.hypot(ex, ez) || 1;
    let ux = -ez / el, uz = ex / el;
    if (ux * (mx - c[0]) + uz * (mz - c[1]) < 0) { ux = -ux; uz = -uz; }
    let open = 14;
    for (let t = 1; t < 14; t += 0.75) if (inBuilding(mx + ux * t, mz + uz * t, 0.2)) { open = t; break; }
    const cand = { d: road.d, clear, open, mx, mz, a, q };
    const good = (k) => k.clear >= 1.6 && k.open >= 8;
    const ok = good(cand), bestOk = best && good(best);
    if (!best || (ok && !bestOk) || (ok === bestOk && (ok ? road.d < best.d : clear > best.clear))) best = cand;
  }
  if (!best) return { x: c[0], z: c[1] };
  const ox = best.mx - c[0], oz = best.mz - c[1], ol = Math.hypot(ox, oz) || 1;
  // The wall itself (midpoint, outward normal, length), so the game can hang a real door on it.
  const wx = best.q[0] - best.a[0], wz = best.q[1] - best.a[1], wl = Math.hypot(wx, wz) || 1;
  let nx = -wz / wl, nz = wx / wl;
  if (nx * ox + nz * oz < 0) { nx = -nx; nz = -nz; }
  const wall = { x: r1(best.mx), z: r1(best.mz), nx: Math.round(nx * 1000) / 1000, nz: Math.round(nz * 1000) / 1000, len: r1(wl), clear: r1(best.clear), open: r1(best.open) };
  return { x: r1(best.mx + (ox / ol) * 1.4), z: r1(best.mz + (oz / ol) * 1.4), wall };
}
const railStations = stationList.filter((s) => s.k === 'rail');
const stationNamed = (re) => railStations.find((s) => re.test(s.n));
const places = {};
const put = (id, x, z, extra = {}) => { places[id] = { x: r1(x), z: r1(z), ...extra }; };
// Building lookup so story spots never land inside a wall (Marine Drive's marker sat in a shop).
const BG = 60;
const buildingGrid = new Map();
for (const b of allBuildings) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); }
  for (let gx = Math.floor((x0 - 2) / BG); gx <= Math.floor((x1 + 2) / BG); gx++) for (let gz = Math.floor((z0 - 2) / BG); gz <= Math.floor((z1 + 2) / BG); gz++) {
    const k = `${gx},${gz}`;
    if (!buildingGrid.has(k)) buildingGrid.set(k, []);
    buildingGrid.get(k).push(b);
  }
}
/** True when (x,z) is inside a building footprint or within `margin` metres of one of its walls. */
function inBuilding(x, z, margin = 0.35) {
  for (const b of buildingGrid.get(`${Math.floor(x / BG)},${Math.floor(z / BG)}`) ?? []) {
    const p = b.p, n = p.length / 2;
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
      if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
      if (Math.hypot(x - (ax + vx * t), z - (az + vz * t)) < margin) return true;
    }
    if (inside) return true;
  }
  return false;
}
/**
 * A pavement point beside the nearest proper road, `back` metres from its edge. If that spot is inside
 * a building it tries the other side, then slides along the road, and takes the first clear spot.
 */
function pavement(x, z, back = 1.5, filter) {
  const r = nearestRoad(x, z, filter);
  if (!r) return { x, z };
  const side = Math.sign((x - r.px) * r.nx + (z - r.pz) * r.nz) || 1;
  const tx = -r.nz, tz = r.nx; // along the road
  const off = r.w / 2 + back;
  for (const along of [0, 5, -5, 10, -10, 18, -18, 28, -28]) {
    for (const s of [side, -side]) {
      const px = r.px + tx * along + r.nx * s * off, pz = r.pz + tz * along + r.nz * s * off;
      // Off buildings, and off every carriageway (beside one road can be on another at a junction).
      const other = nearestRoad(px, pz);
      if (!inBuilding(px, pz) && !(other && other.d < other.w / 2 + 0.4)) return { x: px, z: pz, road: r.n };
    }
  }
  return { x: r.px + r.nx * side * off, z: r.pz + r.nz * side * off, road: r.n };
}

const dadarW = stationNamed(/^Dadar$/) ?? railStations[0] ?? { x: 0, z: 0, n: 'Dadar' };
put('dadar_station', dadarW.x, dadarW.z, { name: 'Dadar station' });
{
  const p = pavement(spawn[0], spawn[2], 2.5);
  put('chotu_spot', p.x, p.z, { name: 'Dadar station exit' });
  const f = pavement(dadarW.x - 70, dadarW.z + 25, 1.6, (s) => s.w >= 6);
  put('fatima_stall', f.x, f.z, { name: "Fatima Aunty's stall", road: f.road });
  put('fatima_stall_side', f.x + 2.5, f.z + 1.5);
}
// Platform near Dadar: nearest platform centroid to the station node
{
  let bestP = null, bd = Infinity;
  for (const c of chunks.values()) for (const pl of c.platforms) {
    const ring = []; for (let i = 0; i < pl.p.length; i += 2) ring.push([pl.p[i], pl.p[i + 1]]);
    const cc = centroid(ring);
    const d = Math.hypot(cc[0] - dadarW.x, cc[1] - dadarW.z);
    if (d < bd) { bd = d; bestP = cc; }
  }
  if (bestP && bd < 300) put('dadar_platform', bestP[0], bestP[1], { y: 0.9, name: 'Dadar platform' });
  else put('dadar_platform', dadarW.x, dadarW.z, { name: 'Dadar platform' });
}
// CSMT, where Anna's train from Kochi arrives: a platform near the terminus and the pavement outside.
{
  const csmt = stationNamed(/CSMT|Chhatrapati Shivaji/i) ?? dadarW;
  let bestP = null, bd = Infinity;
  for (const c of chunks.values()) for (const pl of c.platforms) {
    const ring = []; for (let i = 0; i < pl.p.length; i += 2) ring.push([pl.p[i], pl.p[i + 1]]);
    const cc = centroid(ring);
    const d = Math.hypot(cc[0] - csmt.x, cc[1] - csmt.z);
    if (d < bd) { bd = d; bestP = cc; }
  }
  if (bestP && bd < 400) put('csmt_platform', bestP[0], bestP[1], { y: 0.9, name: 'CSMT platform' });
  else put('csmt_platform', csmt.x, csmt.z, { name: 'CSMT' });
  const out = pavement(csmt.x, csmt.z, 2.5);
  put('csmt_exit', out.x, out.z, { name: 'CSMT station exit' });
}
// Crime, justice and market places (Phases 6–7): pavement spots beside the real locations.
{
  // `shift` moves the spot off the pavement by fixed metres (east, south), onto the open ground a set needs.
  const at = (id, lat, lon, name, shift = [0, 0]) => {
    const [x, z] = project(lat, lon);
    const p = pavement(x, z, 1.6);
    put(id, p.x + shift[0], p.z + shift[1], { name });
  };
  at('jail_gate', 18.9733, 72.8258, 'Arthur Road Jail');
  at('court', 18.9295, 72.8322, 'City Civil & Sessions Court');
  at('bse', 18.9298, 72.8337, 'Bombay Stock Exchange, Dalal Street');
  at('docks_pickup', 18.958, 72.845, 'Mazagaon Dock gate');
  at('dongri_contact', 18.957, 72.832, 'Noor Mohammadi Hotel, Dongri');
  at('pawn_shop', 18.947, 72.834, 'Bharat Watch Co. (pawn)');
  at('crime_branch', 18.9465, 72.8347, 'Mumbai Police HQ · Crime Branch');
  at('rohan_office', 19.0596, 72.8295, 'Mehta Ventures, Bandra');
  // Act 2 thriller (STORY.md ch. 18–21)
  // The promenade is the sea side of the road (west). pavement() takes whichever side the point is
  // nearer, which was the inland side: the Marine Drive scenes showed tarmac and no sea.
  {
    // Walk west from the road to the sea (the water grid), and stand a few metres before it: off every
    // carriageway (Marine Drive is several lanes wide here) and on the sea-wall promenade.
    const [mx, mz] = project(18.9440, 72.8232);
    const wet = (x, z) => { const i0 = gi(Math.round((x - gx0) / CELL) * CELL + gx0, Math.round((z - gz0) / CELL) * CELL + gz0); return i0 >= 0 && grid[i0] === 1; };
    const onRoad = (x, z) => { const r = nearestRoad(x, z); return !!r && r.d < r.w / 2 + 0.5; };
    let spot = null;
    for (let t = 0; t < 400; t += 1.5) {
      // Dry means no water cell within a cell and a half (terrain slopes down to the sea across one cell).
      if (wet(mx - t, mz)) { const dry = (x, z) => [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => !wet(x + i * CELL * 1.5, z + j * CELL * 1.5))); for (let back = 2; back < 60; back += 1.5) { const x = mx - t + back; if (dry(x, mz) && !onRoad(x, mz) && !inBuilding(x, mz)) { spot = [x, mz]; break; } } break; }
    }
    if (spot) put('marine_drive', spot[0], spot[1], { name: 'Marine Drive promenade' });
    else at('marine_drive', 18.9440, 72.8232, 'Marine Drive promenade');
  }
  at('byculla_lane', 18.9772, 72.8344, 'Old mill lane, Byculla');
  at('meera_flat', 18.9707, 72.8226, "Meera's building, Agripada");
  // The wedding (STORY.md ch. 37 "Shaadi", RELATIONSHIP.md): haldi is on the chawl terrace.
  // The wedding sets (client/src/world/WeddingSets.ts) stand on open ground found near each pavement spot.
  at('sangeet_hall', 19.0250, 72.8382, 'Kohinoor Hall, Dadar (sangeet)', [4, -10]);
  at('wedding_mandap', 19.0276, 72.8393, 'Shivaji Park lawns (mandap)', [-12, 0]);
  at('mount_mary', 19.0467, 72.8222, 'Mount Mary Basilica, Bandra', [12, -2]);
  at('reception_hall', 19.0160, 72.8170, 'The Dome, Worli (reception)', [8, 14]);
  at('hotel_gala', 18.9217, 72.8330, 'The Gateway Palace Hotel, Colaba');
  // Date spots (server/src/dates.ts): being there together in the evening counts as a date.
  at('bandstand', 19.0458, 72.8196, 'Bandstand promenade, Bandra');
  at('juhu_beach', 19.0990, 72.8265, 'Juhu Beach');
  at('gateway', 18.9220, 72.8347, 'Gateway of India');
  // Act 4 "Missing" (STORY.md ch. 41): where Anna is held, a few hundred metres inside from the dock gate.
  at('docks_godown', 18.9558, 72.8478, 'Godown 7, Mazagaon Dock');
  // The gala (STORY.md ch. 39) is held on a party deck built out over the water next to the hotel
  // (client/src/world/StorySets.ts), along the shortest way from the hotel's pavement to the sea. The
  // water mask is only good to a cell (10 m) and the seafront road runs right along the shore, so the
  // deck's land edge is put 3 m beyond the last carriageway on the way out (on the promenade), or at the
  // mask's shoreline if that is further. The place is the deck's centre, 10 m past that edge.
  {
    const h = places.hotel_gala;
    let best = null;
    for (let cx = -20; cx <= 20; cx++) {
      for (let cz = -20; cz <= 20; cz++) {
        const x = Math.round((h.x - gx0) / CELL) * CELL + gx0 + cx * CELL, z = Math.round((h.z - gz0) / CELL) * CELL + gz0 + cz * CELL;
        const i0 = gi(x, z);
        if (i0 < 0 || grid[i0] !== 1) continue;
        const d = Math.hypot(x - h.x, z - h.z);
        if (!best || d < best.d) best = { x, z, d };
      }
    }
    if (best && best.d > 1) {
      const dx = (best.x - h.x) / best.d, dz = (best.z - h.z) / best.d;
      const shore = Math.max(2, best.d - CELL / 2);
      let lastRoad = 0;
      for (let t = 0; t < shore + 25; t += 0.5) {
        const r = nearestRoad(h.x + dx * t, h.z + dz * t);
        if (r && r.d < r.w / 2 + 0.3) lastRoad = t;
      }
      const edge = Math.max(shore, lastRoad + 3);
      put('gala_deck', h.x + dx * (edge + 10), h.z + dz * (edge + 10), { name: 'The Gateway Palace sea deck', shore: r1(shore), edge: r1(edge) });
    }
  }
}
// The chawl: a 3–5 storey building 150–450 m west of Dadar station with a road at its door
{
  let best = null, score = Infinity;
  for (const b of allBuildings) {
    if (b.h < 9 || b.h > 19 || b.mh) continue;
    const ring = ringOf(b);
    const area = Math.abs(polygonArea(ring));
    if (area < 150 || area > 700) continue;
    const c = centroid(ring);
    const d = Math.hypot(c[0] - dadarW.x, c[1] - dadarW.z);
    if (d < 150 || d > 450 || c[0] > dadarW.x - 40) continue;
    const road = nearestRoad(c[0], c[1]);
    if (!road || road.d > Math.sqrt(area) / 2 + 12) continue;
    // The home needs a real doorstep: a wall with room in front of it, long enough for a door, bench and
    // letter boxes, and not so far from its road that the door faces a back yard.
    const dw = doorOf(b).wall;
    if (!dw || dw.clear < 1.6 || dw.clear > 9 || dw.len < 7 || dw.open < 8) continue;
    const s = Math.abs(d - 260) + Math.abs(area - 350) * 0.05;
    if (s < score) { score = s; best = b; }
  }
  if (best) {
    const door = doorOf(best);
    const c = centroid(ringOf(best));
    put('chawl_gate', door.x, door.z, { name: 'Shanti Niwas Chawl', building: best.id, door: door.wall });
    // Where the caretaker stands: beside the door with his back to the wall, not out in the lane.
    // (Story characters stand 0.6 m east and south of their place, hence the -0.6.)
    if (door.wall) {
      const w = door.wall, side = Math.min(2.0, Math.max(1.3, w.len / 2 - 0.6));
      put('kaka_spot', w.x - w.nz * side + w.nx * 0.7 - 0.6, w.z + w.nx * side + w.nz * 0.7 - 0.6, { name: 'Shanti Niwas gate' });
    }
    put('terrace', c[0], c[1], { y: r1(best.h), name: 'Chawl terrace' });
  } else {
    put('chawl_gate', dadarW.x - 250, dadarW.z, { name: 'Shanti Niwas Chawl' });
    put('terrace', dadarW.x - 260, dadarW.z, { y: 12, name: 'Chawl terrace' });
  }
}
const nearestPoi = (x, z, pred, maxD = 2000) => {
  let best = null, bd = maxD;
  for (const p of pois) { if (!pred(p)) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  return best;
};
const nearestLandmark = (x, z, k, maxD = 4000) => {
  let best = null, bd = maxD;
  for (const l of landmarks) { if (l.k !== k) continue; const d = Math.hypot(l.x - x, l.z - z); if (d < bd) { bd = d; best = l; } }
  return best;
};
{
  const gate = places.chawl_gate;
  const shop = nearestPoi(gate.x, gate.z, (p) => p.k === 'shop' && /convenience|supermarket|general|grocery|kirana/.test(p.s ?? ''), 600);
  const k = shop ? pavement(shop.x, shop.z, 1.2) : pavement(gate.x + 40, gate.z + 30, 1.2);
  put('kirana', k.x, k.z, { name: shop?.n ?? 'Laxmi Kirana Stores' });
  const v = pavement(dadarW.x - 160, dadarW.z - 120, 1.4, (s) => s.w >= 6);
  put('vicky_hangout', v.x, v.z, { name: 'Dadar market' });
  const garageBase = stationNamed(/^Mahim/) ?? dadarW;
  const g = pavement(garageBase.x - 120, garageBase.z + 60, 2);
  put('garage', g.x, g.z, { name: "Pinto's Garage" });
  const bo = pavement(dadarW.x + 380, dadarW.z + 160, 2);
  put('bhau_office', bo.x, bo.z, { name: "Bhau's office" });
}
{
  const lp = stationNamed(/^Lower Parel/) ?? stationNamed(/Parel/) ?? dadarW;
  let best = null, bd = Infinity;
  for (const b of allBuildings) {
    if (b.h < 25 || b.mh) continue;
    const c = centroid(ringOf(b));
    const d = Math.hypot(c[0] - lp.x, c[1] - lp.z);
    if (d < bd && d < 700) { bd = d; best = b; }
  }
  const door = best ? doorOf(best) : pavement(lp.x + 80, lp.z, 2);
  put('office', door.x, door.z, { name: 'Kamala Mills Logistics', building: best?.id });
  const cafe = nearestPoi(lp.x, lp.z, (p) => p.k === 'cafe', 900);
  const cp = cafe ? pavement(cafe.x, cafe.z, 1.2) : pavement(lp.x - 60, lp.z + 40, 1.5);
  put('meera_cafe', cp.x, cp.z, { name: cafe?.n ?? 'Bombay Brew Café' });
}
{
  const pol = nearestLandmark(dadarW.x, dadarW.z, 'police');
  const pp = pol ? pavement(pol.x, pol.z, 1.5) : pavement(dadarW.x + 200, dadarW.z - 200, 1.5);
  put('police_station', pp.x, pp.z, { name: pol?.n ?? 'Dadar Police Station' });
  const hos = nearestLandmark(dadarW.x, dadarW.z, 'hospital');
  const hp = hos ? pavement(hos.x, hos.z, 1.5) : pavement(dadarW.x - 300, dadarW.z + 300, 1.5);
  put('hospital', hp.x, hp.z, { name: hos?.n ?? 'Hospital' });
}
// Street food stalls outside every station, plus restaurants, ATMs and grocery shops as shops
const shopsOut = [];
const stallKinds = ['vada_pav_stall', 'chai_stall', 'chaat_stall'];
railStations.forEach((s, i) => {
  for (let j = 0; j < 2; j++) {
    const ang = (i * 2.4 + j * 2.1) % (Math.PI * 2);
    const p = pavement(s.x + Math.cos(ang) * 45, s.z + Math.sin(ang) * 45, 1.4);
    shopsOut.push({ id: `stall_${i}_${j}`, kind: stallKinds[(i + j) % 3], name: j === 0 ? `${s.n} vada pav` : `${s.n} chai`, x: r1(p.x), z: r1(p.z) });
  }
});
shopsOut.push({ id: 'fatima', kind: 'fatima_stall', name: "Fatima Aunty's stall", x: places.fatima_stall.x, z: places.fatima_stall.z, hours: [6, 23] });
shopsOut.push({ id: 'kirana', kind: 'kirana', name: places.kirana.name, x: places.kirana.x, z: places.kirana.z, hours: [7, 23] });
for (const p of pois) {
  if (!p.n) continue;
  let kind = null;
  if (p.k === 'restaurant') kind = /south_indian|udupi|indian_vegetarian/.test(p.cu ?? '') ? 'udupi' : 'restaurant';
  else if (p.k === 'cafe') kind = /irani|parsi/i.test(p.n + (p.cu ?? '')) ? 'irani_cafe' : 'irani_cafe';
  else if (p.k === 'fast_food') kind = /chaat|bhel|pani/i.test(p.n) ? 'chaat_stall' : 'vada_pav_stall';
  else if (p.k === 'shop' && /convenience|supermarket|general|grocery/.test(p.s ?? '')) kind = 'kirana';
  else if (p.k === 'shop' && /seafood|butcher/.test(p.s ?? '')) kind = 'fish_market';
  else if (p.k === 'shop' && /florist/.test(p.s ?? '')) kind = 'flower';
  else if (p.k === 'shop' && /^(clothes|fashion|boutique|shoes|tailor|fabric|department_store)$/.test(p.s ?? '')) kind = 'clothes';
  if (!kind) continue;
  const q = pavement(p.x, p.z, 0.8);
  shopsOut.push({ id: p.osm, kind, name: p.n, x: r1(q.x), z: r1(q.z), cu: p.cu });
}
const atms = landmarks.filter((l) => l.k === 'atm' || l.k === 'bank').map((l, i) => {
  const q = pavement(l.x, l.z, 0.8);
  return { id: `atm_${i}`, name: l.n ?? 'ATM', x: r1(q.x), z: r1(q.z) };
});
console.log(`places: ${Object.keys(places).length}, shops: ${shopsOut.length}, atms: ${atms.length}, chawl: ${places.chawl_gate.x},${places.chawl_gate.z}`);

// ---------------------------------------------------------------- suburban rail lines
// Each line is traced through the real track network: shortest path between consecutive stations.
const LINES = [
  { id: 'WR', name: 'Western Line', color: '#c1121f', stops: ['Churchgate', 'Marine Lines', 'Charni Road', 'Grant Road', 'Mumbai Central', 'Mahalaxmi', 'Lower Parel', 'Prabhadevi', 'Dadar', 'Matunga Road', 'Mahim Junction', 'Bandra', 'Khar Road', 'Santa Cruz', 'Vile Parle', 'Andheri', 'Jogeshwari (Western Line)', 'Ram Mandir', 'Goregaon', 'Malad', 'Kandivali', 'Borivali', 'Dahisar'] },
  { id: 'CR', name: 'Central Line', color: '#e9a100', stops: ['Mumbai CSMT', 'Masjid', 'Sandhurst Road', 'Byculla', 'Chinchpokli', 'Currey Road', 'Parel', 'Dadar', 'Matunga', 'Sion', 'Kurla', 'Vidyavihar', 'Ghatkopar', 'Vikhroli', 'Kanjur Marg', 'Bhandup', 'Nahur', 'Mulund'] },
  { id: 'HR', name: 'Harbour Line', color: '#6a4c93', stops: ['Mumbai CSMT', 'Masjid', 'Sandhurst Road', 'Dockyard Road', 'Reay Road', 'Cotton Green', 'Sewri', "King's Circle", 'Mahim Junction', 'Bandra', 'Khar Road', 'Santa Cruz', 'Vile Parle', 'Andheri', 'Jogeshwari (Harbour Line)', 'Ram Mandir', 'Goregaon'] },
  { id: 'HK', name: 'Harbour Line (Kurla branch)', color: '#9d4edd', stops: ['Mumbai CSMT', 'Masjid', 'Sandhurst Road', 'Dockyard Road', 'Reay Road', 'Cotton Green', 'Sewri', 'Guru Tegh Bahadur Nagar', 'Chuna Bhatti', 'Kurla', 'Tilak Nagar', 'Chembur', 'Govandi', 'Mankhurd'] },
];
const railLines = [];
{
  const adj = new Map();
  const link = (a, b) => {
    const pa = nodes.get(a), pb = nodes.get(b);
    if (!pa || !pb) return;
    const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push([b, d]);
    adj.get(b).push([a, d]);
  };
  for (const w of ways.values()) {
    const t = w.tags;
    if (!t || t.railway !== 'rail' || !w.nodes) continue;
    if (t.service && /yard|siding|spur/.test(t.service)) continue;
    for (let i = 0; i < w.nodes.length - 1; i++) link(w.nodes[i], w.nodes[i + 1]);
  }
  const graphNodes = [...adj.keys()];
  const nodesNear = (x, z, r) => graphNodes.filter((id) => {
    const p = nodes.get(id);
    return Math.hypot(p[0] - x, p[1] - z) < r;
  });
  /** Shortest track path from any node near station A to any node near station B (binary-heap Dijkstra). */
  const route = (A, B) => {
    const sources = nodesNear(A.x, A.z, 200), targets = new Set(nodesNear(B.x, B.z, 200));
    if (!sources.length || !targets.size) return null;
    const dist = new Map(), prev = new Map(), heap = [];
    const push = (d, id) => {
      heap.push([d, id]);
      let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    for (const s of sources) {
      const p = nodes.get(s);
      const d0 = Math.hypot(p[0] - A.x, p[1] - A.z);
      dist.set(s, d0);
      push(d0, s);
    }
    while (heap.length) {
      const [d, u] = pop();
      if (d > (dist.get(u) ?? Infinity)) continue;
      if (targets.has(u)) {
        const path = [u];
        while (prev.has(path[0])) path.unshift(prev.get(path[0]));
        return path;
      }
      for (const [v, w] of adj.get(u) ?? []) {
        const nd = d + w;
        if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); push(nd, v); }
      }
    }
    return null;
  };
  for (const line of LINES) {
    const stops = line.stops.map((n) => {
      const st = railStations.find((s) => s.n === n);
      if (!st) console.warn(`rail ${line.id}: no station named "${n}" in the map data`);
      return st;
    }).filter(Boolean);
    if (stops.length < 2) continue;
    let pts = [];
    let ok = true;
    for (let i = 0; i < stops.length - 1; i++) {
      const path = route(stops[i], stops[i + 1]);
      if (!path) { console.warn(`rail ${line.id}: no path ${stops[i].n} -> ${stops[i + 1].n}`); ok = false; break; }
      const seg = path.map((id) => nodes.get(id));
      const straight = Math.hypot(stops[i + 1].x - stops[i].x, stops[i + 1].z - stops[i].z);
      let len = 0;
      for (let k = 1; k < seg.length; k++) len += Math.hypot(seg[k][0] - seg[k - 1][0], seg[k][1] - seg[k - 1][1]);
      if (len > straight * 1.8 + 300) console.warn(`rail ${line.id}: long detour ${stops[i].n} -> ${stops[i + 1].n} (${Math.round(len)} m vs ${Math.round(straight)} m)`);
      pts = pts.length ? pts.concat(seg) : seg;
    }
    if (!ok) continue;
    pts = simplify(pts, 0.4);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    // Station stop = closest point on the path to the station node (searched in order along the line)
    let from = 0;
    const stopList = stops.map((s) => {
      let best = from, bd = Infinity, bt = 0;
      for (let i = from; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((s.x - ax) * vx + (s.z - az) * vz) / l2));
        const d = Math.hypot(s.x - (ax + vx * t), s.z - (az + vz * t));
        if (d < bd) { bd = d; best = i; bt = t; }
      }
      from = best;
      return { n: s.n, d: r1(cum[best] + (cum[best + 1] - cum[best]) * bt) };
    });
    railLines.push({ id: line.id, name: line.name, color: line.color, length: r1(cum[cum.length - 1]), pts: flat(pts), stops: stopList });
    console.log(`rail ${line.id}: ${(cum[cum.length - 1] / 1000).toFixed(1)} km, ${stopList.length} stops`);
  }
}

// ---------------------------------------------------------------- overview water mask (RLE @ 20 m)
const OV = 20;
const ow = Math.ceil((gx1 - gx0) / OV), oh = Math.ceil((gz1 - gz0) / OV);
let rle = [], last = -1, run = 0;
for (let z = 0; z < oh; z++) {
  for (let x = 0; x < ow; x++) {
    const i0 = gi(gx0 + x * OV, gz0 + z * OV);
    const v = i0 >= 0 && grid[i0] === 1 ? 1 : 0;
    if (v === last) run++;
    else { if (last >= 0) rle.push(run); last = v; run = 1; }
  }
}
rle.push(run);

// ---------------------------------------------------------------- write
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'chunks'), { recursive: true });
const chunkKeys = [];
let bytes = 0;
for (const [k, c] of chunks) {
  // Every chunk inside the land/water grid is kept, even empty ones, because they still carry ground.
  if (c.cx < cx0 || c.cx > cx1 || c.cz < cz0 || c.cz > cz1) continue;
  const json = JSON.stringify(c);
  bytes += json.length;
  fs.writeFileSync(path.join(outDir, 'chunks', `${k}.json`), json);
  chunkKeys.push(k);
}
const manifest = {
  version: Date.now(),
  origin: config.origin,
  chunkSize: CHUNK,
  cell: CELL,
  bounds: { minX: r1(minX), minZ: r1(minZ), maxX: r1(maxX), maxZ: r1(maxZ) },
  chunks: chunkKeys,
  spawn: spawn.map(r1),
  stations: stationList,
};
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));
fs.writeFileSync(path.join(outDir, 'overview.json'), JSON.stringify({
  roads: overview.roads, rails: overview.rails,
  water: { x0: gx0, z0: gz0, cell: OV, w: ow, h: oh, startsWith: rle.length && grid[gi(gx0, gz0)] === 1 ? 1 : 0, rle },
}));
fs.writeFileSync(path.join(outDir, 'pois.json'), JSON.stringify(pois));
fs.writeFileSync(path.join(outDir, 'landmarks.json'), JSON.stringify(landmarks));
// Every police station (for arrests: you're taken to the nearest one).
const policeStations = landmarks.filter((l) => l.k === 'police').map((l, i) => {
  const q = pavement(l.x, l.z, 1.5);
  return { id: `police_${i}`, name: l.n ?? 'Police station', x: r1(q.x), z: r1(q.z) };
});
fs.writeFileSync(path.join(outDir, 'places.json'), JSON.stringify({ places, shops: shopsOut, atms, policeStations }));
fs.writeFileSync(path.join(outDir, 'rail.json'), JSON.stringify(railLines));
fs.writeFileSync(path.join(outDir, 'roads.json'), JSON.stringify(roadGraph));
console.log(counts);
console.log(`stations: ${stationList.map((s) => s.n).join(', ')}`);
console.log(`spawn ${spawn.map(r1)}, ${chunkKeys.length} chunks, ${(bytes / 1e6).toFixed(1)} MB`);
