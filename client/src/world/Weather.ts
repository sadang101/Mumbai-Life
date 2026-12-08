import * as THREE from 'three';
import type { WeatherNow } from '@ml/shared';

/**
 * Rain you can see: falling streaks in a box around the camera (one instanced draw call) and, in heavy rain,
 * splash rings on the ground near the camera (a second one). Nothing is drawn at rain 0.
 *
 * This class only draws. It never touches the Sky or the road materials: it exposes `skyDim`, `fogBoost` and
 * `wetness` and the game applies them itself.
 */

/** Streak count at full rain, by graphics quality name. */
const STREAKS: Record<string, number> = { high: 6000, medium: 3500, low: 1500 };
const RINGS: Record<string, number> = { high: 320, medium: 180, low: 0 };

/** The rain box around the camera, in metres. */
const BOX = new THREE.Vector3(40, 22, 40);
const FALL_SPEED = 16;
const WIND = new THREE.Vector2(2.6, 1.2);

const STREAK_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uBox;
uniform vec2 uWind;
uniform float uSpeed;
uniform float uDensity;
varying float vAlong;
varying float vFade;
void main() {
  // Thin out smoothly: each streak has its own threshold
  float keep = fract(aSeed.w * 7.13);
  if (keep > uDensity) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlong = 0.0; vFade = 0.0; return; }
  vec3 camMin = uCam - vec3(uBox.x * 0.5, uBox.y * 0.45, uBox.z * 0.5);
  vec3 q = aSeed.xyz * uBox;
  q.y -= uSpeed * uTime * (0.9 + 0.2 * fract(aSeed.w * 3.7));
  q.xz += uWind * uTime;
  vec3 w = camMin + mod(q - camMin, uBox);
  vec3 d = normalize(vec3(uWind.x, -uSpeed, uWind.y));
  float len = 0.7 + 0.5 * fract(aSeed.w * 11.3);
  vec3 toCam = w - cameraPosition;
  float dist = length(toCam);
  vec3 v = toCam / max(dist, 0.001);
  vec3 right = normalize(cross(d, v));
  float width = max(0.016, dist * 0.0017);
  vec3 p = w + d * len * (position.y - 0.5) + right * position.x * width;
  vAlong = position.y;
  // Fade at the edge of the box, and when very close to the lens
  float edge = 1.0 - smoothstep(0.55, 1.0, dist / (uBox.x * 0.5));
  float near = smoothstep(0.6, 2.5, dist);
  vFade = edge * near;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const STREAK_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vAlong;
varying float vFade;
void main() {
  // Brighter towards the leading end
  float a = uAlpha * vFade * (0.25 + 0.75 * (1.0 - vAlong));
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

const RING_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uCam;
uniform float uGround;
uniform float uCount;
varying float vLife;
void main() {
  if (aSeed.w * 0.999 > uCount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vLife = 1.0; return; }
  float period = 0.5 + 0.35 * fract(aSeed.w * 9.1);
  float life = fract(uTime / period + aSeed.z * 7.0);
  float cell = floor(uTime / period + aSeed.z * 7.0);
  // A new spot each time a ring starts, within 13 m of the camera
  vec2 rnd = fract(vec2(aSeed.x + cell * 0.6180339, aSeed.y + cell * 0.7548776));
  vec2 off = (rnd - 0.5) * 26.0;
  vec3 c = vec3(uCam.x + off.x, uGround, uCam.z + off.y);
  float r = 0.04 + life * 0.28;
  vec3 p = c + vec3(position.x * r, 0.0, position.z * r);
  vLife = life;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const RING_FRAG = /* glsl */ `
uniform float uAlpha;
varying float vLife;
void main() {
  float a = uAlpha * (1.0 - vLife) * (1.0 - vLife);
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.85, 0.9, 0.95, a);
}
`;

export class Weather {
  /** 0..0.55: how much the game should darken the sun and sky light. */
  skyDim = 0;
  /** Extra fog density factor (0 = none): apply as density * (1 + fogBoost). */
  fogBoost = 0;
  /** 0..1 how wet the ground should look. */
  wetness = 0;
  /** Height of the ground splashes (metres). Set it if the ground near the camera is not at 0. */
  groundY = 0.03;
  /** How lit the rain is (1 by day; the game lowers it at night so the streaks do not glow). */
  light = 1;

  private scene: THREE.Scene;
  private streaks: THREE.InstancedMesh;
  private streakMat: THREE.ShaderMaterial;
  private rings: THREE.InstancedMesh | null = null;
  private ringMat: THREE.ShaderMaterial | null = null;
  private maxStreaks: number;
  private maxRings: number;
  private time = 0;
  private started = false;

  constructor(scene: THREE.Scene, quality: { name: string }) {
    this.scene = scene;
    this.maxStreaks = STREAKS[quality.name] ?? 3500;
    this.maxRings = RINGS[quality.name] ?? 0;

    // A unit quad: x -0.5..0.5 across, y 0..1 along the streak
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    const seeds = new Float32Array(this.maxStreaks * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    this.streakMat = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uBox: { value: BOX },
        uWind: { value: WIND },
        uSpeed: { value: FALL_SPEED },
        uDensity: { value: 0 },
        uColor: { value: new THREE.Color(0.78, 0.84, 0.92) },
        uAlpha: { value: 0.4 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.streaks = new THREE.InstancedMesh(quad, this.streakMat, this.maxStreaks);
    this.streaks.frustumCulled = false;
    this.streaks.visible = false;
    this.streaks.renderOrder = 10;
    scene.add(this.streaks);

    if (this.maxRings > 0) {
      // A flat ring (a disc with the middle cut out), in the xz plane
      const ring = new THREE.RingGeometry(0.8, 1, 14);
      ring.rotateX(-Math.PI / 2);
      const rs = new Float32Array(this.maxRings * 4);
      for (let i = 0; i < rs.length; i++) rs[i] = Math.random();
      ring.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rs, 4));
      this.ringMat = new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uCam: { value: new THREE.Vector3() },
          uGround: { value: this.groundY },
          uCount: { value: 0 },
          uAlpha: { value: 0.35 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.rings = new THREE.InstancedMesh(ring, this.ringMat, this.maxRings);
      this.rings.frustumCulled = false;
      this.rings.visible = false;
      this.rings.renderOrder = 9;
      scene.add(this.rings);
    }
  }

  update(dt: number, camPos: THREE.Vector3, now: WeatherNow) {
    this.time = (this.time + dt) % 3600;
    const rain = Math.max(0, Math.min(1, now.rain));
    // The numbers the game reads ease towards their targets, so a sudden change (the story's storm) is not a pop
    const targetDim = Math.min(0.55, 0.3 * now.cloud + 0.3 * rain);
    const targetFog = 1.4 * rain + 0.35 * now.cloud;
    const k = this.started ? 1 - Math.exp(-dt * 1.2) : 1;
    this.started = true;
    this.skyDim += (targetDim - this.skyDim) * k;
    this.fogBoost += (targetFog - this.fogBoost) * k;
    this.wetness += (Math.max(0, Math.min(1, now.wet)) - this.wetness) * k;

    const show = rain > 0.01;
    this.streaks.visible = show;
    if (show) {
      this.streaks.count = Math.max(1, Math.ceil(this.maxStreaks * Math.min(1, rain * 1.05)));
      const u = this.streakMat.uniforms;
      u.uTime.value = this.time;
      (u.uCam.value as THREE.Vector3).copy(camPos);
      // Density thins streaks by their own threshold; alpha rises a little with the rain
      u.uDensity.value = Math.min(1, rain * 1.05);
      u.uAlpha.value = (0.4 + 0.35 * rain) * this.light;
    }
    if (this.rings && this.ringMat) {
      const on = rain > 0.5;
      this.rings.visible = on;
      if (on) {
        const u = this.ringMat.uniforms;
        u.uTime.value = this.time;
        (u.uCam.value as THREE.Vector3).copy(camPos);
        u.uGround.value = this.groundY;
        u.uCount.value = Math.min(1, (rain - 0.5) * 2.2);
        u.uAlpha.value = 0.35 * this.light;
        this.rings.count = this.maxRings;
      }
    }
  }

  dispose() {
    this.scene.remove(this.streaks);
    this.streaks.geometry.dispose();
    this.streakMat.dispose();
    this.streaks.dispose();
    if (this.rings && this.ringMat) {
      this.scene.remove(this.rings);
      this.rings.geometry.dispose();
      this.ringMat.dispose();
      this.rings.dispose();
    }
  }
}
