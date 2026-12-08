import * as THREE from 'three';
import { Sky as SkyShader } from 'three/examples/jsm/objects/Sky.js';

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Day/night cycle for Mumbai (19°N): sunrise ~06:15, sunset ~18:45, sun arcs through the southern sky.
 */
export class DayNight {
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6b5a45, 1);
  readonly sky = new SkyShader();
  readonly stars: THREE.Points;
  readonly sunDir = new THREE.Vector3();
  /** 0 = full day, 1 = full night. */
  night = 0;

  private fog: THREE.FogExp2;
  private dayFog = new THREE.Color(0xbfcbd3);
  private duskFog = new THREE.Color(0xd09a7a);
  private nightFog = new THREE.Color(0x0b1220);
  private stormDay = new THREE.Color(0x5f676d);
  private stormNight = new THREE.Color(0x10151b);

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, shadowSize: number) {
    this.sky.scale.setScalar(4500);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 6; // Mumbai haze
    u.rayleigh.value = 1.6;
    u.mieCoefficient.value = 0.008;
    u.mieDirectionalG.value = 0.85;
    scene.add(this.sky);

    this.sun.castShadow = shadowSize > 0;
    if (shadowSize > 0) {
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      const cam = this.sun.shadow.camera;
      // Shadows only near the player (PRINCIPLES.md A4): 120 m across on High, 80 m on Medium. Fewer
      // casters per frame, and the same map resolution covers less ground, so edges are sharper too.
      const half = shadowSize >= 4096 ? 60 : 40;
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.near = 100;
      cam.far = 500;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.6;
    }
    scene.add(this.sun, this.sun.target, this.hemi);

    this.fog = new THREE.FogExp2(this.dayFog.getHex(), 0.0011);
    scene.fog = this.fog;

    // Stars: a sphere of points that fades in at night.
    const n = 1500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection();
      v.y = Math.abs(v.y) + 0.05;
      v.normalize().multiplyScalar(4000);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }),
    );
    scene.add(this.stars);
  }

  /** dayFraction: 0..1 through the day. focus: where the shadow camera should centre. */
  update(dayFraction: number, focus: THREE.Vector3) {
    // Solar hour angle with noon at 12:30 local (Mumbai is west of IST's meridian).
    const hourAngle = (dayFraction - 12.5 / 24) * Math.PI * 2;
    const decl = 0; // equinox-ish; seasons can come with the weather system
    const lat = (19 * Math.PI) / 180;
    // Local east/up/north components of the sun direction; scene axes are x = east, z = south.
    const up = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
    const east = -Math.cos(decl) * Math.sin(hourAngle);
    const north = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(hourAngle);
    this.sunDir.set(east, up, -north).normalize();

    const e = this.sunDir.y;
    const day = smooth(-0.08, 0.12, e);
    const dusk = smooth(-0.1, 0.02, e) * (1 - smooth(0.02, 0.25, e));
    this.night = 1 - smooth(-0.15, 0.02, e);

    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    // At night the "sun" light becomes the moon: opposite side, cool and dim.
    const lightDir = e > -0.05 ? this.sunDir : this.sunDir.clone().negate().setY(Math.max(0.35, -e));
    this.sun.position.copy(focus).addScaledVector(lightDir, 300);
    this.sun.target.position.copy(focus);
    this.sun.color.setRGB(1, 0.75 + 0.25 * smooth(0, 0.35, e), 0.55 + 0.45 * smooth(0, 0.4, e));
    if (e <= -0.05) this.sun.color.setRGB(0.55, 0.65, 0.95);
    // Strong sun against a softer sky fill gives readable shadows and form in daylight.
    this.sun.intensity = e > -0.05 ? 4.4 * day : 0.25 * this.night;

    // At night the sky light becomes the city's orange sodium-lamp glow
    this.hemi.intensity = 0.75 + 0.6 * day;
    const n = this.night;
    this.hemi.color.setRGB(0.55 + 0.2 * day + 0.25 * n, 0.62 + 0.22 * day + 0.02 * n, 0.85 + 0.1 * day - 0.35 * n);
    this.hemi.groundColor.setRGB(0.25 + 0.17 * day + 0.25 * n, 0.22 + 0.13 * day + 0.1 * n, 0.2 + 0.07 * day);

    this.fog.color.copy(this.nightFog).lerp(this.dayFog, day).lerp(this.duskFog, dusk * 0.6);
    this.renderer.toneMappingExposure = 0.3 + 0.25 * day;
    (this.stars.material as THREE.PointsMaterial).opacity = this.night * 0.9;
    this.sky.position.copy(focus);
    this.stars.position.copy(focus);
    this.sky.visible = this.night < 0.98;
    this.scene.background = this.sky.visible ? null : this.nightFog;
  }

  /**
   * Weather on top of the time of day (call after update): `dim` 0..0.55 darkens the sun and the sky,
   * `fogBoost` thickens the haze (density x (1 + fogBoost)), and the sky turns a flat monsoon grey;
   * `haze` thickens it further when the view distance is cut, so the city fades out instead of ending.
   */
  weather(dim: number, fogBoost: number, haze = 1) {
    const k = dim / 0.55;
    // By day the storm takes the sun away; at night there is little light left to take, so it mostly
    // thickens the haze (a dark night storm stays readable under the street lamps).
    const dayK = k * (1 - 0.8 * this.night);
    this.sun.intensity *= 1 - 0.85 * k;
    this.hemi.intensity *= 1 - 0.3 * dayK;
    this.fog.density = 0.0011 * (1 + fogBoost * 2.2) * haze;
    this.fog.color.lerp(this.night > 0.5 ? this.stormNight : this.stormDay, 0.75 * k);
    this.renderer.toneMappingExposure *= 1 - 0.38 * dayK;
    const u = this.sky.material.uniforms;
    // Overcast: a flat grey dome with no bright halo round the sun.
    u.turbidity.value = 6 + 6 * k;
    u.rayleigh.value = 1.6 - 1.3 * k;
    u.mieCoefficient.value = 0.008 - 0.006 * k;
    u.mieDirectionalG.value = 0.85 - 0.6 * k;
    (this.stars.material as THREE.PointsMaterial).opacity *= 1 - k;
  }
}
