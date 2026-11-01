import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Light colour grade for High quality, applied in linear HDR before tone mapping: a little extra
 * saturation (Mumbai is colourful), a warm lift in the shadows, and a soft vignette.
 */
export function createGradePass() {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uSaturation: { value: 1.12 },
      uWarm: { value: new THREE.Vector3(1.03, 1.0, 0.96) },
      uVignette: { value: 0.22 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uSaturation;
      uniform vec3 uWarm;
      uniform float uVignette;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 col = mix(vec3(lum), c.rgb, uSaturation);
        // warm the darker tones slightly, leave highlights neutral
        col *= mix(uWarm, vec3(1.0), smoothstep(0.0, 1.0, lum));
        vec2 d = vUv - 0.5;
        col *= 1.0 - uVignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
        gl_FragColor = vec4(col, c.a);
      }`,
  });
}
