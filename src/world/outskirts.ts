import * as THREE from 'three/webgpu';
import type { Game } from '../core/game';
import type { System } from '../core/registry';
import { CHUNK, CORE_HALF } from '../data/city';
import { hash2, mulberry32 } from '../core/rng';
import type { Physics } from '../physics/physics';

/** Endless procedural outskirts west of the core: swampy land, a grid of country roads, a highway, gas stations.
 * Streamed in 200 m chunks seeded from chunk coordinates, so the same place always looks the same. */
export class OutskirtsSystem implements System {
  id = 'outskirts'; deps = ['world', 'physics'];
  g!: Game; ph!: Physics; w: any; chunks = new Map<string, { group: THREE.Group; colliders: any[] }>(); radius = 3; t = 0;
  mats: any;
  init(g: Game) {
    this.g = g; this.ph = g.registry.get<Physics>('physics')!; this.w = g.registry.get('world');
    const m = this.w.mats; this.mats = { grass: m.ground, swamp: m.swamp, road: new THREE.MeshStandardNodeMaterial({ color: 0x3c3c42, roughness: 0.9 }), line: new THREE.MeshStandardNodeMaterial({ color: 0xf2c230 }), plain: m.plain, neon: m.neon(0xff3ea5, 3), water: m.water };
    // west of the core is land (outskirts); the edge stops one sidewalk short of the first core street
    this.w.landProviders.push((x: number, z: number) => x < -CORE_HALF - 8 && Math.abs(z) < 6000 && !this.isPond(x, z));
    g.debug.action('outskirts.info', () => ({ chunks: this.chunks.size }));
  }
  isPond(x: number, z: number) { const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK); const h = hash2(cx, cz, 913) / 4294967296; if (h > 0.18) return false; const px = cx * CHUNK + 100, pz = cz * CHUNK + 100; return Math.hypot(x - px, z - pz) < 34 && !this.onRoad(x, z); }
  onRoad(x: number, z: number) { return (((z % 400) + 400) % 400) < 7 || (((x % 600) + 600) % 600) < 7; }
  build(cx: number, cz: number) {
    const key = cx + ',' + cz; const group = new THREE.Group(); const colliders: any[] = []; const x0 = cx * CHUNK, z0 = cz * CHUNK; const r = mulberry32(hash2(cx, cz, 4242));
    const swampy = hash2(cx >> 2, cz >> 2, 77) / 4294967296 < 0.5;
    const ground = new THREE.Mesh(new THREE.BoxGeometry(CHUNK, 1, CHUNK).translate(x0 + CHUNK / 2, -0.5, z0 + CHUNK / 2), swampy ? this.mats.swamp : this.mats.grass); ground.receiveShadow = true; group.add(ground);
    // ground collider (holes only where a pond is: ponds get a lower floor)
    colliders.push(this.ph.addStaticBox(x0 + CHUNK / 2, -0.5, z0 + CHUNK / 2, CHUNK / 2, 0.5, CHUNK / 2, swampy ? 'grass' : 'grass'));
    // roads: east-west every 400 m (a highway on z = 0), north-south every 600 m
    for (let z = Math.ceil(z0 / 400) * 400; z < z0 + CHUNK; z += 400) { const hw = z === 0 ? 11 : 4.5; const road = new THREE.Mesh(new THREE.BoxGeometry(CHUNK, 0.08, hw * 2).translate(x0 + CHUNK / 2, 0.02, z + 3.5), this.mats.road); road.receiveShadow = true; group.add(road); const ln = new THREE.Mesh(new THREE.BoxGeometry(CHUNK, 0.1, 0.25).translate(x0 + CHUNK / 2, 0.03, z + 3.5), this.mats.line); group.add(ln); }
    for (let x = Math.ceil(x0 / 600) * 600; x < x0 + CHUNK; x += 600) { const road = new THREE.Mesh(new THREE.BoxGeometry(9, 0.08, CHUNK).translate(x + 3.5, 0.025, z0 + CHUNK / 2), this.mats.road); road.receiveShadow = true; group.add(road); }
    // pond
    if (hash2(cx, cz, 913) / 4294967296 <= 0.18) { const p = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 0.2, 24).translate(x0 + 100, 0.01, z0 + 100), this.mats.water); group.add(p); }
    // gas station near a junction
    if (hash2(cx, cz, 1234) / 4294967296 < 0.08) {
      const gx = x0 + 60, gz = z0 + 60; const shop = new THREE.Mesh(new THREE.BoxGeometry(16, 5, 10).translate(gx, 2.5, gz - 14), this.mats.plain); const canopy = new THREE.Mesh(new THREE.BoxGeometry(18, 0.6, 12).translate(gx, 5.6, gz + 6), this.mats.plain);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.3, 12.2).translate(gx, 5.2, gz + 6), this.mats.neon); group.add(shop, canopy, trim);
      for (const dx of [-5, 0, 5]) { const pump = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 0.6).translate(gx + dx, 0.8, gz + 6), this.mats.plain); group.add(pump); }
      colliders.push(this.ph.addStaticBox(gx, 2.5, gz - 14, 8, 2.5, 5));
    }
    // scrub / cypress trees as simple cones
    const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(2.2, 8, 6).translate(0, 4, 0), this.w.mats.leaf, 14); let k = 0; const d = new THREE.Object3D();
    for (let i = 0; i < 14; i++) { const x = x0 + r() * CHUNK, z = z0 + r() * CHUNK; if (this.onRoad(x, z) || this.isPond(x, z)) continue; d.position.set(x, 0, z); d.scale.setScalar(0.6 + r() * 0.8); d.updateMatrix(); trees.setMatrixAt(k++, d.matrix); }
    trees.count = k; trees.castShadow = true; group.add(trees);
    this.g.world.add(group); this.chunks.set(key, { group, colliders });
  }
  update(dt: number) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.5;
    const f = this.g.focus; const fcx = Math.floor(f.x / CHUNK), fcz = Math.floor(f.z / CHUNK); const want = new Set<string>();
    if (f.x < -CORE_HALF + 700) for (let dx = -this.radius; dx <= this.radius; dx++) for (let dz = -this.radius; dz <= this.radius; dz++) { const cx = fcx + dx, cz = fcz + dz; if ((cx + 1) * CHUNK > -CORE_HALF - 8) continue; want.add(cx + ',' + cz); }
    for (const k of want) if (!this.chunks.has(k)) { const [cx, cz] = k.split(',').map(Number); this.build(cx, cz); }
    for (const [k, c] of this.chunks) if (!want.has(k)) { this.g.world.remove(c.group); c.group.traverse((o: any) => { if (o.isMesh) o.geometry.dispose(); }); for (const col of c.colliders) this.ph.world.removeCollider(col, false); this.chunks.delete(k); }
  }
}
