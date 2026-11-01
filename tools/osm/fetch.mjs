// Downloads raw OpenStreetMap data for each area in areas.json via the Overpass API.
// Areas are split into small tiles (public Overpass servers time out on big queries).
// Finished tiles are cached in raw/<area>/ so an interrupted run resumes where it stopped.
// Usage: node tools/osm/fetch.mjs [areaId]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(here, 'areas.json'), 'utf8'));
const rawDir = path.join(here, 'raw');

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const TILE_DEG = 0.015; // ~1.6 km
const ATTEMPTS = 8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const header = '[out:json][timeout:180];';
const footer = 'out body;\n>;\nout skel qt;';

function featureQuery(b) {
  return `${header}
(
  way["highway"](${b});
  way["railway"~"^(rail|subway|light_rail|monorail|platform)$"](${b});
  node["railway"~"^(station|halt)$"](${b});
  way["building"](${b});
  relation["building"](${b});
  way["natural"~"^(water|beach|wood|scrub|wetland)$"](${b});
  relation["natural"~"^(water|wetland)$"](${b});
  way["waterway"~"^(riverbank|river|canal|stream)$"](${b});
  way["landuse"~"^(grass|recreation_ground|cemetery|forest|village_green|meadow)$"](${b});
  way["leisure"~"^(park|garden|pitch|stadium|playground|golf_course)$"](${b});
  relation["leisure"~"^(park|garden)$"](${b});
  node["amenity"~"^(restaurant|cafe|fast_food|food_court|bar|pub|ice_cream)$"](${b});
  way["amenity"~"^(restaurant|cafe|fast_food)$"](${b});
  node["shop"](${b});
  node["natural"="tree"](${b});
);
${footer}`;
}

/** Coastline is fetched with a margin so the land/water flood fill can close it. */
function coastQuery({ south, west, north, east }) {
  const m = 0.04;
  return `${header}
way["natural"="coastline"](${south - m},${west - m},${north + m},${east + m});
${footer}`;
}

/** Landmark amenities (one point each) used for story places, jobs and services. */
function amenityQuery({ south, west, north, east }) {
  const b = `${south},${west},${north},${east}`;
  return `[out:json][timeout:180];
(
  nwr["amenity"~"^(police|hospital|clinic|school|college|university|bank|atm|cinema|theatre|marketplace|place_of_worship|fuel|bus_station|parking|post_office|library|courthouse|prison|fire_station|townhall)$"](${b});
  nwr["shop"="mall"](${b});
  nwr["tourism"~"^(attraction|museum|hotel|viewpoint)$"](${b});
  nwr["historic"](${b});
  nwr["leisure"="stadium"](${b});
);
out center tags;`;
}

async function runQuery(q, label) {
  const body = 'data=' + encodeURIComponent(q);
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': 'mumbai-life-map-builder/0.1 (personal game project)',
        },
        signal: AbortSignal.timeout(240_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json.elements)) throw new Error('bad response');
      // Overpass reports timeouts/memory errors as a 200 with a "remark" and partial or no data.
      if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error(`server remark: ${json.remark.slice(0, 80)}`);
      return json.elements;
    } catch (err) {
      const wait = Math.min(60_000, 5000 * 2 ** attempt);
      console.warn(`  ${label}: ${new URL(url).host} failed (${err.message}), retrying in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
  throw new Error(`${label}: all attempts failed`);
}

async function cached(file, label, q) {
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const t0 = Date.now();
  const elements = await runQuery(q, label);
  fs.writeFileSync(file, JSON.stringify(elements));
  console.log(`  ${label}: ${elements.length} elements in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  return elements;
}

async function fetchArea(area) {
  const dir = path.join(rawDir, area.id);
  fs.mkdirSync(dir, { recursive: true });
  const { south, west, north, east } = area.bbox;
  const tiles = [];
  for (let lat = south; lat < north - 1e-9; lat += TILE_DEG) {
    for (let lon = west; lon < east - 1e-9; lon += TILE_DEG) {
      tiles.push([lat, lon, Math.min(lat + TILE_DEG, north), Math.min(lon + TILE_DEG, east)].map((v) => +v.toFixed(5)));
    }
  }
  console.log(`[${area.id}] ${tiles.length} tiles + coastline`);
  const byKey = new Map();
  const add = (els) => {
    for (const el of els) {
      const k = el.type[0] + el.id;
      const prev = byKey.get(k);
      if (!prev || (el.tags && !prev.tags) || (el.nodes && !prev.nodes) || (el.members && !prev.members)) byKey.set(k, el);
    }
  };
  add(await cached(path.join(dir, 'coast.json'), 'coastline', coastQuery(area.bbox)));
  add(await cached(path.join(dir, 'amenities.json'), 'amenities', amenityQuery(area.bbox)));
  for (let i = 0; i < tiles.length; i++) {
    const [s, w, n, e] = tiles[i];
    add(await cached(path.join(dir, `tile_${s}_${w}.json`), `tile ${i + 1}/${tiles.length}`, featureQuery(`${s},${w},${n},${e}`)));
  }
  const out = path.join(rawDir, `${area.id}.json`);
  fs.writeFileSync(out, JSON.stringify({ elements: [...byKey.values()] }));
  console.log(`[${area.id}] merged ${byKey.size} elements -> ${out}`);
}

const only = process.argv[2];
for (const area of config.areas) {
  if (!only || area.id === only) await fetchArea(area);
}
