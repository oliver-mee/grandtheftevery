import * as THREE from 'three/webgpu';
import { Fn, positionWorld, normalWorld, fract, floor, step, float, vec3, mix, abs, hash, uniform, sin, smoothstep, max, min } from 'three/tsl';

/** Small shader library (PRD §3.6b): standard PBR, car paint (carmesh), glass, emissive neon, water, wet ground. */
export function makeMaterials(uNight: any) {
  const uWet = uniform(0), uFlash = uniform(0);
  // ground blend: puddles appear where a noise mask is low, roads get glossy when wet
  const puddle = Fn(() => { const p = positionWorld.xz.mul(0.08); const n = hash(floor(p)).mul(0.6).add(hash(floor(p.mul(2.3))).mul(0.4)); return smoothstep(0.55, 0.75, n).mul(uWet); })();
  const asphalt = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, vertexColors: true });
  asphalt.roughnessNode = mix(float(0.9), float(0.28), uWet).sub(puddle.mul(0.22));
  asphalt.colorNode = vec3(1, 1, 1).mul(float(1).sub(uWet.mul(0.35)));
  const sidewalk = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true });
  sidewalk.roughnessNode = mix(float(0.85), float(0.45), uWet);
  const ground = new THREE.MeshStandardNodeMaterial({ color: 0x5f7a4a, roughness: 1 });
  const swamp = new THREE.MeshStandardNodeMaterial({ color: 0x4a5a32, roughness: 0.95 });
  const sand = new THREE.MeshStandardNodeMaterial({ color: 0xe8d4a8, roughness: 1 });
  const marking = new THREE.MeshStandardNodeMaterial({ color: 0xeeeeee, roughness: 0.6, vertexColors: true });
  marking.emissiveNode = vec3(0.04, 0.04, 0.04).mul(uNight);
  // buildings: facade window grid lit at night, tinted per instance
  const building = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0.1 });
  const winMask = Fn(() => {
    const p = positionWorld; const side = float(1).sub(abs(normalWorld.y));
    const fy = fract(p.y.div(3.4)); const hz = fract(p.x.add(p.z).div(2.6));
    const m = step(0.35, fy).mul(step(fy, 0.85)).mul(step(0.18, hz)).mul(step(hz, 0.82));
    return m.mul(side).mul(step(4.5, p.y));
  })();
  const winRand = hash(floor(positionWorld.y.div(3.4)).mul(131).add(floor(positionWorld.x.add(positionWorld.z).div(2.6)).mul(17)));
  const lit = step(0.45, winRand);
  const warm = mix(vec3(1.0, 0.72, 0.42), vec3(0.55, 0.85, 1.0), step(0.8, winRand));
  building.emissiveNode = warm.mul(lit).mul(winMask).mul(uNight).mul(1.6);
  building.roughnessNode = mix(mix(float(0.75), float(0.15), winMask), float(0.3), uWet.mul(0.5));
  building.metalnessNode = mix(float(0.05), float(0.6), winMask);
  const plain = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.05 });
  const metal = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.7 });
  const leaf = new THREE.MeshStandardNodeMaterial({ color: 0x3f8f3a, roughness: 0.8, side: THREE.DoubleSide });
  const water = new THREE.MeshStandardNodeMaterial({ color: 0x0f4a6a, roughness: 0.06, metalness: 0.25 });
  water.colorNode = Fn(() => { const w = sin(positionWorld.x.mul(0.05).add(positionWorld.z.mul(0.03))).mul(0.5).add(0.5); return mix(vec3(0.03, 0.2, 0.3), vec3(0.05, 0.38, 0.48), w.mul(0.4)).add(vec3(0.5, 0.55, 0.7).mul(uFlash)); })();
  const neonCache = new Map<string, THREE.MeshStandardNodeMaterial>();
  const neon = (c: number, k = 3) => { const key = c + ':' + k; let m = neonCache.get(key); if (m) return m; m = new THREE.MeshStandardNodeMaterial({ color: 0x111111, roughness: 0.4 }); const col = new THREE.Color(c); m.emissiveNode = vec3(col.r, col.g, col.b).mul(float(0.35).add(uNight.mul(k))); neonCache.set(key, m); return m; };
  const lampHead = new THREE.MeshStandardNodeMaterial({ color: 0x222222 }); lampHead.emissiveNode = vec3(1, 0.82, 0.55).mul(uNight.mul(6).add(0.05));
  /** Mission / shop / safehouse marker rings: neon rendered on both faces so the ring stays visible from inside (0.6.1). */
  const markerCache = new Map<string, THREE.MeshStandardNodeMaterial>();
  const marker = (c: number, k = 3) => { const key = c + ':' + k; let mk = markerCache.get(key); if (!mk) { mk = neon(c, k).clone(); mk.side = THREE.DoubleSide; markerCache.set(key, mk); } return mk; };
  return { asphalt, sidewalk, ground, swamp, sand, marking, building, plain, metal, leaf, water, neon, marker, lampHead, uWet, uFlash };
}
export type Materials = ReturnType<typeof makeMaterials>;
