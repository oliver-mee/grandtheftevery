import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
declare const __MANIFEST__: Record<string, string>;
/** Hashed asset manifest (built by tools/build.mjs). */
export const assetUrl = (k: string) => './' + (__MANIFEST__[k] || 'assets/' + k);
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<any>>();
export function loadGLB(k: string) { if (!cache.has(k)) cache.set(k, loader.loadAsync(assetUrl(k))); return cache.get(k)!; }
