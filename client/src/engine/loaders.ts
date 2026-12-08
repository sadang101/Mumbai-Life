import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * The one place models and compressed textures are loaded from (docs/design/ART-PIPELINE.md).
 * tools/models/optimize.mjs writes Meshopt-compressed .glb and Basis .ktx2 textures; these loaders read
 * both. The Basis transcoder lives in public/basis/ (copied there by optimize.mjs).
 * Call {@link initLoaders} once with the renderer before loading a .ktx2 (it picks the GPU format:
 * BC7/S3TC on desktop, ASTC/ETC2 on phones).
 */
export const ktx2Loader = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`);

/** GLTFLoader with Meshopt and KTX2 support. */
export const gltfLoader = new GLTFLoader().setKTX2Loader(ktx2Loader).setMeshoptDecoder(MeshoptDecoder);

/** Detects the renderer's compressed texture formats. Must run before the first .ktx2 load. */
export function initLoaders(renderer: THREE.WebGLRenderer) {
  ktx2Loader.detectSupport(renderer);
}
