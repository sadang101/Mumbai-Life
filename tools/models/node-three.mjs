// Makes three.js loaders/exporters usable in Node for offline asset conversion.
import * as THREE from 'three';

THREE.TextureLoader.prototype.load = function () {
  return new THREE.Texture();
};
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); this.onload?.({ target: this }); });
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((r) => {
      this.result = `data:${blob.type || 'application/octet-stream'};base64,` + Buffer.from(r).toString('base64');
      this.onloadend?.();
      this.onload?.({ target: this });
    });
  }
};
globalThis.self ??= globalThis;

export { THREE };
export { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
export { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

export function loadFBX(FBXLoader, file, fs) {
  const buf = fs.readFileSync(file);
  return new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}
