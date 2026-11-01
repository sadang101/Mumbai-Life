export interface Quality {
  name: 'high' | 'medium' | 'low';
  pixelRatio: number;
  antialias: boolean;
  shadowMapSize: number;
  /** Chunks loaded in each direction around the player (chunk = 250 m). */
  chunkRadius: number;
  /** Trees, lamps and rooftop props are drawn within this distance (m). */
  detailDistance: number;
  bloom: boolean;
  /** Max fully animated NPCs near the player. */
  crowdNear: number;
  /** Max instanced (far) crowd NPCs. */
  crowdFar: number;
}

export const QUALITY: Record<Quality['name'], Quality> = {
  high: { name: 'high', pixelRatio: 2, antialias: true, shadowMapSize: 4096, chunkRadius: 3, detailDistance: 520, bloom: true, crowdNear: 40, crowdFar: 400 },
  medium: { name: 'medium', pixelRatio: 1.75, antialias: true, shadowMapSize: 2048, chunkRadius: 2, detailDistance: 380, bloom: false, crowdNear: 24, crowdFar: 250 },
  low: { name: 'low', pixelRatio: 1.5, antialias: true, shadowMapSize: 0, chunkRadius: 2, detailDistance: 260, bloom: false, crowdNear: 12, crowdFar: 120 },
};

export function autoQuality(): Quality['name'] {
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch) return 'low';
  return (navigator.hardwareConcurrency ?? 4) >= 8 ? 'high' : 'medium';
}
