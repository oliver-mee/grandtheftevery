import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { ISim, TsSim, CAR_CAP, CF, LF } from './sim';
import { createRustSim } from './rustsim';
import { SPEED_KMH, districtAt, LinkFlag } from '../../data/city';
import { MODELS, SPAWN } from '../../data/vehicles';
import { buildCar } from '../../render/carmesh';
import { GROUP, groups, Physics } from '../../physics/physics';
import type { VehicleSystem } from '../vehicles/vehicles';
import { mulberry32 } from '../../core/rng';

const geoCache = new Map<string, { paint: THREE.BufferGeometry; dark: THREE.BufferGeometry }>();
const sharedPaint = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.35, metalness: 0.5, clearcoat: 1 } as any), sharedDark = new THREE.MeshStandardNodeMaterial({ color: 0x0d1016, roughness: 0.3, metalness: 0.4 });
/** Instanced (paint + dark) meshes for a car model, built once from the procedural car body. */
export function carInstanced(id: string, cap: number, name: string) {
  let gg = geoCache.get(id);
  if (!gg) { const m = MODELS[id]; const vis = buildCar(m.profile, 0xffffff, m.extras || []); vis.root.updateMatrixWorld(true); const paintG: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
    vis.root.traverse((o: any) => { if (!o.isMesh || !o.visible) return; if (vis.fpOnly.includes(o) || vis.interior.children.includes(o)) return; let g2 = o.geometry.clone().applyMatrix4(o.matrixWorld); for (const k of Object.keys(g2.attributes)) if (k !== 'position' && k !== 'normal') g2.deleteAttribute(k); if (g2.index) { const ng = g2.toNonIndexed(); g2.dispose(); g2 = ng; } (o.material === vis.paint ? paintG : darkG).push(g2); });
    gg = { paint: mergeGeometries(paintG)!, dark: mergeGeometries(darkG)! }; geoCache.set(id, gg); }
  const paint = new THREE.InstancedMesh(gg.paint, sharedPaint, cap), dark = new THREE.InstancedMesh(gg.dark, sharedDark, cap);
  for (const mesh of [paint, dark]) { mesh.count = 0; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = name; }
  return { paint, dark };
}
const CAPS: Record<string, number> = { low: 24, medium: 40, high: 48, ultra: 56 };
const KIN = 16;
const TRAFFIC_MODELS = ['pico', 'coastline', 'brawler', 'riptide', 'vanta', 'mangrove', 'gator', 'cab', 'wasp'];

/** Traffic: batch-simulated cars on the lane graph (gte-sim, Rust or TS reference), instanced rendering,
 * kinematic colliders near the player, converted to physical cars when hit or carjacked. */
export class TrafficSystem implements System {
  id = 'traffic'; deps = ['world', 'vehicles', 'physics'];
  g!: Game; sim!: ISim; impl = 'ts'; ms = 0; compare: any = null;
  carModel = new Array<string>(CAR_CAP).fill(''); carColor = new Array<number>(CAR_CAP).fill(0);
  meshes: Record<string, { paint: THREE.InstancedMesh; dark: THREE.InstancedMesh }> = {};
  kin: { body: any; col: any; car: number }[] = [];
  linkMid: { x: number; z: number; i: number }[] = [];
  rng = mulberry32(42); spawnT = 0; sigT = 0; sigCache: number[] = []; enabled = true;
  private dummy = new THREE.Object3D();
  async init(g: Game) {
    this.g = g; const w: any = g.registry.get('world'); const c = w.city;
    // road arrays (lane graph)
    const links = new Float32Array(c.links.length * LF);
    c.links.forEach((l: any, i: number) => { const a = c.nodes[l.a], b = c.nodes[l.b]; const o = i * LF; links.set([a.x, a.z, b.x, b.z, Math.hypot(b.x - a.x, b.z - a.z), SPEED_KMH[l.speed] / 3.6, l.lanesAB, l.a, l.b, Math.abs(b.z - a.z) > Math.abs(b.x - a.x) ? 0 : 1], o); this.linkMid.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, i }); });
    const start = new Int32Array(c.nodes.length + 1); const adj: number[] = [];
    c.nodes.forEach((n: any, i: number) => { start[i] = adj.length; for (const li of n.links) adj.push(li); }); start[c.nodes.length] = adj.length;
    const sig = new Uint8Array(c.nodes.length); for (const s of w.signals) sig[s.node] = 1;
    const blocks: number[] = []; for (const b of c.blocks) if (b.x1 - b.x0 > 6 && b.z1 - b.z0 > 6) blocks.push(b.x0, b.z0, b.x1, b.z1);
    const road = [links, new Int32Array(adj), start, sig, new Float32Array(blocks)] as const;
    this.road = road;
    const want = g.params.get('sim');
    let rust: ISim | null = null;
    try { rust = await createRustSim(); rust.setRoad(...road); } catch (e) { console.warn('[traffic] gte-sim WASM unavailable, using TS reference:', (e as any)?.message || e); }
    const ts = new TsSim(); ts.setRoad(...road);
    if (rust && want !== 'ts') {
      this.compare = this.measure(rust, ts);
      this.sim = want === 'rust' || this.compare.rustMs <= this.compare.tsMs ? rust : ts;
      console.log('[traffic] gte-sim rust ' + this.compare.rustMs.toFixed(3) + ' ms/tick vs TS ' + this.compare.tsMs.toFixed(3) + ' ms/tick -> using ' + this.sim.impl);
      // fresh state for the chosen sim
      this.sim.cars.fill(0); this.sim.peds.fill(0);
    } else this.sim = ts;
    this.impl = this.sim.impl;
    (g as any).sim = this.sim;
    this.buildMeshes();
    const ph = g.registry.get<Physics>('physics')!; const R = ph.R;
    for (let i = 0; i < KIN; i++) { const body = ph.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, i * 10)); const col = ph.world.createCollider(R.ColliderDesc.cuboid(0.9, 0.7, 2.2).setTranslation(0, 0.75, 0).setCollisionGroups(groups(GROUP.VEHICLE, 0xffff)).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS), body); this.kin.push({ body, col, car: -1 }); }
    ph.forceListeners.push((h1, h2, f) => { if (f < 2500) return; for (const k of this.kin) if (k.car >= 0 && (k.col.handle === h1 || k.col.handle === h2)) { this.toPhysical(k.car, 'hit'); return; } });
    g.debug.action('traffic.info', () => ({ impl: this.sim.impl, cars: this.activeCars(), ms: +this.ms.toFixed(3), compare: this.compare }));
    g.debug.action('traffic.impl', async (which: string) => { await this.switchImpl(which === 'rust' ? 'rust' : 'ts'); return this.sim.impl; });
    g.debug.action('traffic.fill', () => { for (let i = 0; i < 30; i++) this.spawnCar(true); return this.activeCars(); });
    g.debug.action('traffic.toggle', (on: string) => { this.enabled = on !== 'off'; if (!this.enabled) this.sim.cars.fill(0); return this.enabled; });
  }
  road: any;
  /** Time both implementations on the same workload (40 cars, 60 peds, 300 ticks). */
  measure(a: ISim, b: ISim) {
    const seedCars = (s: ISim) => { const C = s.cars; C.fill(0); for (let i = 0; i < 40; i++) { const o = i * CF; C[o] = i * 7 % (this.road[0].length / LF); C[o + 1] = i % 2; C[o + 2] = (i * 13) % 60; C[o + 3] = 0; C[o + 8] = 1; C[o + 11] = 14; C[o + 9] = i; } };
    const run = (s: ISim) => { seedCars(s); for (let k = 0; k < 30; k++) s.tick(1 / 60); const t0 = performance.now(); for (let k = 0; k < 300; k++) s.tick(1 / 60); return (performance.now() - t0) / 300; };
    return { rustMs: run(a), tsMs: run(b) };
  }
  async switchImpl(which: 'rust' | 'ts') {
    if (which === this.sim.impl) return;
    const next: ISim = which === 'rust' ? await createRustSim() : new TsSim(); next.setRoad(...(this.road as [any, any, any, any, any]));
    next.cars.set(this.sim.cars); next.peds.set(this.sim.peds); this.sim = next; this.impl = next.impl; (this.g as any).sim = next;
  }
  buildMeshes() { for (const id of TRAFFIC_MODELS) { const mm = carInstanced(id, CAR_CAP, 'traffic-' + id); this.g.scene.add(mm.paint, mm.dark); this.meshes[id] = mm; } }
  activeCars() { let n = 0; const C = this.sim.cars; for (let i = 0; i < CAR_CAP; i++) if (C[i * CF + 8]) n++; return n; }
  pickModel(x: number, z: number) { const d = districtAt(x, z); const list = SPAWN[d] || SPAWN.downtown; const tot = list.reduce((a, b) => a + b[1], 0); let r = this.rng() * tot; for (const [m, w] of list) { r -= w; if (r <= 0) return m; } return list[0][0]; }
  spawnCar(anywhere = false) {
    const C = this.sim.cars; let slot = -1; for (let i = 0; i < CAR_CAP; i++) if (!C[i * CF + 8]) { slot = i; break; } if (slot < 0) return -1;
    const f = this.g.focus; const L = this.road[0] as Float32Array;
    for (let tries = 0; tries < 12; tries++) {
      const m = this.linkMid[Math.floor(this.rng() * this.linkMid.length)]; const d = Math.hypot(m.x - f.x, m.z - f.z);
      if (!anywhere && (d < 70 || d > 260)) continue; if (anywhere && d > 400) continue;
      const lo = m.i * LF; const w: any = this.g.registry.get('world'); if (w.city.links[m.i].flags & LinkFlag.Causeway) continue;
      const len = L[lo + 4]; const dir = this.rng() < 0.5 ? 0 : 1; const lane = Math.floor(this.rng() * L[lo + 6]); const t = 12 + this.rng() * Math.max(1, len - 30);
      let clash = false; for (let j = 0; j < CAR_CAP; j++) { const p = j * CF; if (C[p + 8] && (C[p] | 0) === m.i && (C[p + 1] | 0) === dir && Math.abs(C[p + 2] - t) < 14) { clash = true; break; } } if (clash) continue;
      const o = slot * CF; C[o] = m.i; C[o + 1] = dir; C[o + 2] = t; C[o + 3] = lane; C[o + 4] = L[lo + 5] * 0.6; C[o + 8] = 1; C[o + 9] = Math.floor(this.rng() * 900); C[o + 10] = 0; C[o + 11] = L[lo + 5] * (0.85 + this.rng() * 0.25);
      const model = this.pickModel(m.x, m.z); this.carModel[slot] = MODELS[model] && TRAFFIC_MODELS.includes(model) ? model : 'coastline';
      const pal = MODELS[this.carModel[slot]].paints; this.carColor[slot] = pal[Math.floor(this.rng() * pal.length)];
      return slot;
    }
    return -1;
  }
  despawn(i: number) { this.sim.cars[i * CF + 8] = 0; this.kin.forEach((k, ki) => { if (k.car === i) { k.car = -1; k.body.setTranslation({ x: ki * 10, y: -50, z: 0 }, true); } }); }
  /** Swap a simulated car for a full physical Vehicle (hit or carjacked). The driver flees on foot. */
  toPhysical(i: number, why: 'hit' | 'carjack') {
    const C = this.sim.cars; const o = i * CF; if (!C[o + 8]) return null;
    const vs = this.g.registry.get<VehicleSystem>('vehicles')!;
    const x = C[o + 5], z = C[o + 6], yaw = C[o + 7], v = C[o + 4];
    this.despawn(i);
    const veh = vs.spawn(this.carModel[i], new THREE.Vector3(x, 0.05, z), yaw, this.carColor[i]); veh.locked = false;
    if (why === 'hit') veh.body.setLinvel({ x: Math.sin(yaw) * v, y: 0, z: Math.cos(yaw) * v }, true);
    const side = new THREE.Vector3(-1.4, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.g.events.emit('driverFled', { x: x + side.x, z: z + side.z, from: { x, z }, why });
    return veh;
  }
  /** Nearest simulated car whose driver door is within r of p and which is (almost) stopped, for carjacking. */
  nearestJackable(p: THREE.Vector3, r: number) {
    const C = this.sim.cars; let best = -1, bd = r;
    for (let i = 0; i < CAR_CAP; i++) { const o = i * CF; if (!C[o + 8] || C[o + 4] > 4) continue; const yaw = C[o + 7]; const dx = C[o + 5] + (-Math.cos(yaw)) * 1.4 * 0 - Math.cos(yaw) * 1.4, dz = C[o + 6] + Math.sin(yaw) * 1.4; const d = Math.hypot(dx - p.x, dz - p.z); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  fixedUpdate(dt: number) {
    if (!this.enabled || this.g.mode !== 'play') return;
    const g = this.g; const C = this.sim.cars; const f = g.focus;
    // obstacles: player (on foot), physical vehicles, peds standing in the road
    const O = this.sim.obstacles; let n = 0; const pl: any = g.registry.get('player'); const vs = g.registry.get<VehicleSystem>('vehicles')!;
    if (pl && pl.state === 'foot') { O[0] = pl.cur.x; O[1] = pl.cur.z; O[2] = 0.3; n = 1; }
    for (const v of vs.list) { if (n >= 23) break; if (Math.abs(v.curPos.x - f.x) > 200 || Math.abs(v.curPos.z - f.z) > 200) continue; O[n * 3] = v.curPos.x; O[n * 3 + 1] = v.curPos.z; O[n * 3 + 2] = 0.5; n++; }
    const peds: any = g.registry.get('peds'); if (peds) n = peds.roadObstacles(O, n, 23);
    this.sim.setObstacleCount(n);
    const t0 = performance.now(); this.sim.tick(dt); this.ms = this.ms * 0.9 + (performance.now() - t0) * 0.1;
    // spawn / despawn around the player
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 0.4; const cap = Math.round((CAPS[g.render.presetKey] || 40) * this.density());
      let active = 0; for (let i = 0; i < CAR_CAP; i++) { const o = i * CF; if (!C[o + 8]) continue; const d = Math.hypot(C[o + 5] - f.x, C[o + 6] - f.z); if (d > 330 || C[o + 10] > 40) this.despawn(i); else active++; }
      for (let k = 0; k < 3 && active < cap; k++) if (this.spawnCar() >= 0) active++;
    }
    // kinematic colliders follow the nearest simulated cars
    const near: [number, number][] = []; for (let i = 0; i < CAR_CAP; i++) { const o = i * CF; if (!C[o + 8]) continue; const d = Math.hypot(C[o + 5] - f.x, C[o + 6] - f.z); if (d < 60) near.push([d, i]); }
    near.sort((a, b) => a[0] - b[0]); const want = new Set(near.slice(0, KIN).map(x => x[1]));
    // assignment changes teleport the body (setTranslation): moving a kinematic body tens of metres in one step
    // would give it a huge velocity and launch whatever it sweeps through
    this.kin.forEach((k, ki) => { if (k.car >= 0 && !want.has(k.car)) { k.car = -1; k.body.setTranslation({ x: ki * 10, y: -50, z: 0 }, true); } });
    for (const i of want) { if (this.kin.some(k => k.car === i)) continue; const free = this.kin.find(k => k.car < 0); if (free) { free.car = i; const o = i * CF; const yaw = C[o + 7]; free.body.setTranslation({ x: C[o + 5], y: 0.05, z: C[o + 6] }, true); free.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true); } }
    for (const k of this.kin) {
      if (k.car < 0) continue;
      const o = k.car * CF; const yaw = C[o + 7]; k.body.setNextKinematicTranslation({ x: C[o + 5], y: 0.05, z: C[o + 6] }); k.body.setNextKinematicRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    }
  }
  density() { const h = this.g.state.world.time; const night = h < 6 || h > 22 ? 0.55 : h < 8 || h > 19 ? 0.85 : 1; const d = districtAt(this.g.focus.x, this.g.focus.z); return night * (d === 'downtown' ? 1 : d === 'port' ? 0.6 : d === 'keys' ? 0.4 : 0.85); }
  update(dt: number) {
    const C = this.sim.cars; const counts: Record<string, number> = {}; const d = this.dummy; const col = new THREE.Color();
    for (const id in this.meshes) counts[id] = 0;
    for (let i = 0; i < CAR_CAP; i++) {
      const o = i * CF; if (!C[o + 8]) continue; const id = this.carModel[i]; const mm = this.meshes[id]; if (!mm) continue; const k = counts[id]++;
      d.position.set(C[o + 5], 0.05, C[o + 6]); d.rotation.set(0, C[o + 7], 0); d.updateMatrix();
      mm.paint.setMatrixAt(k, d.matrix); mm.dark.setMatrixAt(k, d.matrix); col.setHex(this.carColor[i]); mm.paint.setColorAt(k, col);
    }
    for (const id in this.meshes) { const mm = this.meshes[id]; mm.paint.count = mm.dark.count = counts[id]; mm.paint.instanceMatrix.needsUpdate = mm.dark.instanceMatrix.needsUpdate = true; if (mm.paint.instanceColor) mm.paint.instanceColor.needsUpdate = true; }
    // traffic lights follow the simulated signal phases
    this.sigT -= dt; if (this.sigT <= 0) { this.sigT = 0.25; const w: any = this.g.registry.get('world'); const S = this.sim.signalState;
      w.signals.forEach((h: any, i: number) => { const ph = S[h.node]; const st = ph < 0 ? 2 : h.axis === 0 ? (ph === 0 ? 2 : ph === 1 ? 1 : 0) : (ph === 2 ? 2 : ph === 3 ? 1 : 0); if (this.sigCache[i] !== st) { this.sigCache[i] = st; w.setSignal(i, st); } }); }
  }
}
