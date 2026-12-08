import type * as THREE from 'three';

/**
 * Landmarks (ROADMAP Phase 10): hand-built models of Mumbai's famous places that replace the plain OSM
 * extrusion at their real footprint. Each one is a LandmarkDef in its own file, listed in registry.ts.
 *
 * Frames: a landmark is built in its own local frame and placed at `site` on the ground. Local +z is the
 * landmark's front (the side people look at it from: the Gateway's sea face, CSMT's dome face).
 * world = site + R(yaw) * local, where R(yaw) maps local (x, z) to world (x cos + z sin, -x sin + z cos),
 * the same turn DockYard uses, so local +z points along world (sin yaw, cos yaw).
 *
 * A landmark that follows a world line (the Sea Link) uses site { x: 0, z: 0, yaw: 0 } and builds in
 * world coordinates directly (ground y 0).
 */
export interface LandmarkSite {
  x: number;
  z: number;
  /** Radians; local +z points along world (sin yaw, cos yaw). */
  yaw: number;
  /** Footprint size in metres along local x (width) and local z (depth), for reference. */
  w: number;
  d: number;
}

/** A static collision box in the landmark's local frame (half sizes; y is the box centre above the ground). */
export interface Solid {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** Extra turn of this box about the vertical axis, on top of the site's yaw. */
  yaw?: number;
}

export interface BuiltLandmark {
  /** Everything visible, in the local frame. Shadows: set castShadow/receiveShadow yourself (ctx.shadows). */
  group: THREE.Group;
  /** Collision boxes (local frame). */
  solids?: Solid[];
  /** Collision triangle meshes in the LOCAL frame (for shapes boxes fit badly: a footprint prism). */
  meshes?: { vertices: Float32Array; indices: Uint32Array }[];
  /** Called every frame while the landmark exists (lights at night, flags). night: 0 day .. 1 night. */
  tick?(dt: number, night: number): void;
}

export interface LandmarkCtx {
  shadows: boolean;
  /** 'high' | 'medium' | 'low' */
  quality: string;
}

export interface LandmarkDef {
  id: string;
  name: string;
  /** OSM building ids whose plain extrusion this replaces (they are left out of the chunk meshes and colliders). */
  hide?: number[];
  site: LandmarkSite;
  /** Built once the player comes within this many metres of the site (default 1600). Never unloaded. */
  radius?: number;
  build(site: LandmarkSite, ctx: LandmarkCtx): BuiltLandmark;
}
