import * as THREE from 'three';
import { COLORWAYS } from '@ml/shared';
import type { ClothInfo } from './AvatarLibrary.ts';

/**
 * Crowd colour variety: each crowd avatar has three clothing colourways (from the player look system's
 * COLORWAYS) and each person is given one by a hash of their id. The recolour reuses the look system's
 * rule (only the main garment's hue band changes; skin, jeans and shoes keep their colours), run in the
 * fragment shader, so it costs no extra draw calls: far people carry the variant number in the instance
 * attribute `aAnim.w`, near people in a uniform. Variants are chosen so none of them is skin-toned.
 */

export const VARIANTS = 3;

/** Circular distance between two hues (0..1). */
const hueDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d);
};

const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** A person keeps their colour: variant index from their id. */
export function variantOf(pedId: number) {
  return (Math.imul(pedId + 1, 2654435761) >>> 0) % VARIANTS;
}

/**
 * The three (hue shift in turns, saturation multiplier) pairs for an avatar. Candidates are the
 * look-system colourways whose resulting garment colour is not close to this avatar's skin; the avatar's
 * own colour counts only when it isn't skin-toned itself (m_casual2's tan sweater is).
 */
export function pickVariants(id: string, cloth: ClothInfo): THREE.Vector2[] {
  const skinHue = cloth.skin.x;
  const cands: [number, number][] = [];
  if (hueDist(cloth.clothHue, skinHue) > 0.09) cands.push([0, 1]);
  for (const cw of COLORWAYS) {
    if (cw.target == null) {
      if (cw.sat < 1 && cw.name !== 'Original') cands.push([0, cw.sat]); // charcoal: desaturated, never skin
      continue;
    }
    if (hueDist(cw.target, skinHue) > 0.09) cands.push([cw.target - cloth.clothHue, cw.sat]);
  }
  // Rotate by a per-avatar offset so neighbouring avatars don't all share the same three.
  const start = hashStr(id) % cands.length;
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < VARIANTS; i++) {
    const c = cands[(start + i) % cands.length];
    out.push(new THREE.Vector2(c[0], c[1]));
  }
  return out;
}

export interface TintInfo {
  skinRef: THREE.Vector3;
  clothHue: number;
  /** 1 when the garment colour is skin-like: the skin test is made much stricter. */
  strict: number;
  variants: THREE.Vector2[];
}

const FRAG_DECL = `
uniform vec3 uSkinRef; uniform float uClothHue; uniform float uStrict; uniform vec2 uVar[3];
flat varying float vZone; varying float vVar;
vec3 ml_rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 ml_hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
void main() {`;

const FRAG_BODY = `#include <map_fragment>
{
  vec2 vr = uVar[int(vVar + 0.5)];
  if (vr.x != 0.0 || vr.y != 1.0) {
    vec3 srgb = pow(max(diffuseColor.rgb, 0.0), vec3(1.0 / 2.2));
    vec3 hsv = ml_rgb2hsv(srgb);
    float dh = abs(hsv.x - uSkinRef.x); dh = min(dh, 1.0 - dh);
    float kk = mix(1.0, 0.4, uStrict);
    // (smoothstep with edge0 > edge1 is undefined in GLSL and returns 0 on some GPUs, so the falling edges are written as 1 - smoothstep.)
    float looksSkin = (1.0 - smoothstep(0.03 * kk, 0.06 * kk, dh)) * (1.0 - smoothstep(0.12 * kk, 0.22 * kk, abs(hsv.y - uSkinRef.y))) * (1.0 - smoothstep(0.25 * kk, 0.4 * kk, abs(hsv.z - uSkinRef.z)));
    float skinMask = vZone > 1.5 ? 1.0 : vZone > 0.5 ? looksSkin : 0.0;
    float gh = abs(hsv.x - uClothHue); gh = min(gh, 1.0 - gh);
    float band = (1.0 - smoothstep(0.07, 0.14, gh)) * smoothstep(0.06, 0.15, hsv.y);
    // Garments that sit next to the skin tone can't be told apart by hue: every coloured, not-dark pixel outside the skin zones turns.
    float anyCloth = smoothstep(0.08, 0.18, hsv.y) * smoothstep(0.18, 0.32, hsv.z);
    float garment = mix(band, anyCloth, uStrict);
    // Street clothes, not highlighter pens: saturation is capped, and capped harder on light cloth
    // (pale khaki trousers turned neon green before this).
    float satCap = mix(0.62, 0.32, smoothstep(0.55, 0.9, hsv.z));
    vec3 turned = ml_hsv2rgb(vec3(fract(hsv.x + vr.x + 1.0), min(hsv.y * vr.y, satCap), hsv.z));
    vec3 cloth = mix(srgb, turned, garment);
    diffuseColor.rgb = pow(max(mix(cloth, srgb, skinMask), 0.0), vec3(2.2));
  }
}`;

/** Adds the recolour to a compiled-on-demand material's shader. `varying` says where vVar comes from. */
export function patchTint(shader: THREE.WebGLProgramParametersWithUniforms, info: TintInfo, source: 'instance' | { uniform: { value: number } }) {
  shader.uniforms.uSkinRef = { value: info.skinRef };
  shader.uniforms.uClothHue = { value: info.clothHue };
  shader.uniforms.uStrict = { value: info.strict };
  shader.uniforms.uVar = { value: info.variants };
  const vSet = source === 'instance' ? 'vVar = aAnim.w;' : 'vVar = uVarIdx;';
  if (source !== 'instance') shader.uniforms.uVarIdx = source.uniform;
  shader.vertexShader = shader.vertexShader
    .replace('void main() {', `attribute float aZone;\nflat varying float vZone; varying float vVar;\n${source === 'instance' ? '' : 'uniform float uVarIdx;\n'}void main() {\n  vZone = aZone; ${vSet}`);
  shader.fragmentShader = shader.fragmentShader.replace('void main() {', FRAG_DECL).replace('#include <map_fragment>', FRAG_BODY);
}

export { FRAG_DECL as CROWD_FRAG_DECL };

/** Near (full-skinned) people: the same recolour on their own copy of the body material, so near and far match. */
export function tintNear(model: THREE.Object3D, tint: TintInfo, variant: number) {
  const uniform = { value: variant };
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const apply = (mat: THREE.Material) => {
      if (!/body/i.test(mat.name)) return mat;
      const m = mat.clone();
      m.onBeforeCompile = (shader) => patchTint(shader, tint, { uniform });
      m.customProgramCacheKey = () => 'crowd_near_body';
      return m;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(apply) : apply(mesh.material);
  });
}
