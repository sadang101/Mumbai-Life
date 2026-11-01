import RAPIER from '@dimforge/rapier3d-compat';

export type Rapier = typeof RAPIER;

/** Collision group bit for pedestrian capsules (they block the player but not ground/scenery rays). */
const PED_BIT = 0x0002;
/** Interaction groups: high 16 bits = membership, low 16 bits = filter. */
const PED_GROUPS = ((PED_BIT << 16) | 0xffff) >>> 0;
/** Rays that ignore pedestrians. */
const SOLID_RAY = ((0xffff << 16) | (0xffff & ~PED_BIT)) >>> 0;

export class Physics {
  static async create() {
    await RAPIER.init();
    return new Physics();
  }

  readonly R = RAPIER;
  readonly world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

  /** Adds a fixed trimesh; returns a handle used to remove it again. */
  addStaticMesh(vertices: Float32Array, indices: Uint32Array) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices), body);
    return body;
  }

  addStaticBox(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz), body);
    return body;
  }

  /**
   * A kinematic capsule for a pedestrian, parked far below the world until used. The player's
   * character controller collides with it; scenery rays (castRay) pass through it.
   */
  addPedCapsule(halfHeight: number, radius: number) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1000, 0));
    this.world.createCollider(RAPIER.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(PED_GROUPS), body);
    return body;
  }

  remove(body: RAPIER.RigidBody) {
    this.world.removeRigidBody(body);
  }

  /** Distance to the first hit along a ray, or `max` when nothing is hit. Pedestrians are ignored. */
  castRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, exclude?: RAPIER.Collider) {
    const ray = new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz });
    const hit = this.world.castRay(ray, max, true, undefined, SOLID_RAY, exclude);
    return hit ? hit.timeOfImpact : max;
  }

  step(dt: number) {
    this.world.timestep = dt;
    this.world.step();
  }
}
