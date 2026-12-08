/** Shapes of the JSON files written by tools/osm/build.mjs. Flat arrays are [x0, z0, x1, z1, ...]. */

export interface RoadData { k: string; w: number; n?: string; b?: 1; tu?: 1; o?: 1; p: number[] }
export interface RailData { k: string; s?: string; b?: 1; tu?: 1; p: number[] }
export interface PlatformData { closed: 0 | 1; p: number[]; n?: string }
export interface BuildingData { id: number; h: number; mh?: number; n?: string; t?: string; p: number[]; hl?: number[][] }
export interface GreenData { k: 'park' | 'pitch' | 'cemetery' | 'wood' | 'scrub' | 'beach' | 'grass'; n?: string; p: number[] }
export interface WaterLineData { w: number; p: number[] }
export interface StationData { n: string; x: number; z: number; k: 'rail' | 'metro' | 'monorail' }
export interface PoiData { k: string; s?: string; n?: string; cu?: string; x: number; z: number; osm: string }

export interface ChunkData {
  cx: number;
  cz: number;
  roads: RoadData[];
  /** Junction patches, compact (client/src/world/junctions.ts decodeJunction). Older maps have none. */
  junctions?: number[][];
  rails: RailData[];
  platforms: PlatformData[];
  buildings: BuildingData[];
  green: GreenData[];
  waterLines: WaterLineData[];
  /** undefined = all land, 'all' = all water, else VERTS*VERTS '0'/'1' string (row-major, z then x). */
  water?: string;
  trees: number[];
  pois: PoiData[];
  stations: StationData[];
}

export interface Manifest {
  version: number;
  origin: { lat: number; lon: number; name: string };
  chunkSize: number;
  cell: number;
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  chunks: string[];
  spawn: [number, number, number];
  stations: StationData[];
}

export interface Overview {
  roads: { k: string; n?: string; p: number[] }[];
  rails: { k: string; n?: string; p: number[] }[];
  water: { x0: number; z0: number; cell: number; w: number; h: number; startsWith: 0 | 1; rle: number[] };
}
