import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { dlog, dwarn } from './devlog';
declare const __MANIFEST__: Record<string, string>;
/** Hashed asset manifest (built by tools/build.mjs). */
export const assetUrl = (k: string) => './' + (__MANIFEST__[k] || 'assets/' + k);
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<any>>();
/** Load a glTF once (cached). Logs [asset] with time, meshes and clips; a failure is logged with the key and URL. */
export function loadGLB(k: string) {
  if (!cache.has(k)) {
    const t0 = performance.now(); const url = assetUrl(k);
    cache.set(k, loader.loadAsync(url).then(gl => { let meshes = 0; gl.scene?.traverse((o: any) => { if (o.isMesh) meshes++; }); dlog('asset', k + ' loaded in ' + Math.round(performance.now() - t0) + ' ms · ' + meshes + ' meshes · ' + (gl.animations?.length || 0) + ' clips', { key: k, every: 0 }); return gl; }, e => { dwarn('asset', 'failed to load ' + k + ' (' + url + '): ' + (e?.message || e)); throw e; }));
  }
  return cache.get(k)!;
}
