import * as THREE from 'three/webgpu';
import { dlog } from '../../core/devlog';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { carInstanced } from '../traffic/traffic';
import { MODELS, DAMAGE } from '../../data/vehicles';
import type { Physics } from '../../physics/physics';
import { GROUP, groups } from '../../physics/physics';
import type { VehicleSystem } from '../vehicles/vehicles';
import type { Vehicle } from '../../entities/vehicle';
import { mulberry32 } from '../../core/rng';

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number }
/** Billboard particle pool (smoke, fire, sparks, water spray). */
class Particles {
  mesh: THREE.InstancedMesh; list: Particle[] = []; d = new THREE.Object3D();
  constructor(public cap: number, mat: THREE.Material) { this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, cap); this.mesh.count = 0; this.mesh.frustumCulled = false; }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number) { if (this.list.length >= this.cap) this.list.shift(); this.list.push({ x, y, z, vx, vy, vz, life, max: life, size }); }
  update(dt: number, cam: THREE.Camera, grow: number) {
    this.list = this.list.filter(p => (p.life -= dt) > 0); let k = 0;
    for (const p of this.list) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const s = p.size * (1 + (1 - p.life / p.max) * grow); this.d.position.set(p.x, p.y, p.z); this.d.quaternion.copy(cam.quaternion); this.d.scale.setScalar(s * Math.min(1, p.life / p.max * 2)); this.d.updateMatrix(); this.mesh.setMatrixAt(k++, this.d.matrix); }
    this.mesh.count = k; this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** City life glue: parked-car filler (swapped for real cars when approached), breakable props, vehicle damage
 * (scratches, smoke, fire, explosion after 5 s, detachable parts), drowning, motorbike crash ejection. */
export class CityLifeSystem implements System {
  id = 'citylife'; deps = ['world', 'vehicles', 'traffic', 'physics', 'player'];
  g!: Game; w: any; vs!: VehicleSystem; ph!: Physics; rng = mulberry32(5);
  parkedMeshes: Record<string, { paint: THREE.InstancedMesh; dark: THREE.InstancedMesh; list: any[] }> = {};
  debris: { body: any; mesh: THREE.Object3D; t: number }[] = [];
  smoke!: Particles; fire!: Particles; spray!: Particles; drownT = 0; swapT = 0; flash!: THREE.PointLight;
  init(g: Game) {
    this.g = g; this.w = g.registry.get('world'); this.vs = g.registry.get<VehicleSystem>('vehicles')!; this.ph = g.registry.get<Physics>('physics')!;
    // parked cars
    for (const id in this.w.parkedByModel) {
      const list = this.w.parkedByModel[id]; if (!MODELS[id]) continue; const mm = carInstanced(id, list.length, 'parked-' + id);
      const d = new THREE.Object3D(), c = new THREE.Color();
      list.forEach((p: any, i: number) => { p.idx = i; p.color = MODELS[id].paints[Math.floor(this.rng() * MODELS[id].paints.length)]; d.position.set(p.x, 0.05, p.z); d.rotation.set(0, p.yaw, 0); d.updateMatrix(); mm.paint.setMatrixAt(i, d.matrix); mm.dark.setMatrixAt(i, d.matrix); mm.paint.setColorAt(i, c.setHex(p.color)); });
      mm.paint.count = mm.dark.count = list.length; g.scene.add(mm.paint, mm.dark); this.parkedMeshes[id] = { ...mm, list };
    }
    // particles
    const smokeM = new THREE.MeshBasicNodeMaterial({ color: 0x333333, transparent: true, opacity: 0.45, depthWrite: false } as any);
    const fireM = new THREE.MeshBasicNodeMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending } as any);
    const sprayM = new THREE.MeshBasicNodeMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.5, depthWrite: false } as any);
    this.smoke = new Particles(300, smokeM); this.fire = new Particles(200, fireM); this.spray = new Particles(200, sprayM);
    g.scene.add(this.smoke.mesh, this.fire.mesh, this.spray.mesh);
    this.flash = new THREE.PointLight(0xff9a40, 0, 60, 1.5); g.scene.add(this.flash);
    // crash damage from contact forces
    this.ph.forceListeners.push((h1, h2, f) => {
      for (const h of [h1, h2]) { const v = this.vs.byCollider(h); if (!v) continue; const dmg = v.damage(f); if (dmg > 0 && f > DAMAGE.partDetachImpulse * 60) this.detachPart(v); if (dmg > 0) this.g.events.emit('vehicleDamaged', { id: v.id, dmg, health: v.health });
        const pl: any = this.g.registry.get('player'); if (pl?.vehicle === v && v.isBike && f > v.model.handling.mass * 400) this.ejectRider(v); }
    });
    g.debug.action('vehicle.damage', (amount = 500) => { const pl: any = g.registry.get('player'); const v = pl?.vehicle || this.vs.list[this.vs.list.length - 1]; if (!v) return 'no vehicle'; v.health = Math.max(0, v.health - Number(amount)); return v.health; });
    g.debug.action('world.breakNear', () => { const f = g.focus; const p = this.w.propsNear(f.x, f.z, 30)[0]; if (!p) return 'none'; this.breakProp(p, new THREE.Vector3(1, 0, 0), 8); return p.kind; });
  }
  /** Swap the parked filler car for a real Vehicle (locked most of the time). */
  takeParked(p: any) {
    const mm = this.parkedMeshes[p.model]; if (!mm || p.taken) return null; p.taken = true;
    this.lodT = 0; // re-pack the visible instances now
    // 0.6.1: never spawn a real car into occupied space (a crashed car that slid into the filler's spot, the player, a car
    // being entered). The filler is dropped instead; it comes back once the spot is clear and the player has left.
    if (this.spotOccupied(p.x, p.z, p.yaw)) { p.blockedAt = this.g.state.playTime; this.droppedParked.add(p); dlog('physics', 'parked ' + p.model + ' at ' + p.x.toFixed(0) + ',' + p.z.toFixed(0) + ' not spawned: spot occupied', { key: 'parkedBlocked', every: 5000 }); return null; }
    const v = this.vs.spawn(p.model, new THREE.Vector3(p.x, 0.05, p.z), p.yaw, p.color); v.locked = this.rng() < 0.7; (v as any).fromParked = p; return v;
  }
  droppedParked = new Set<any>();
  /** True when a car-sized box at (x, z, yaw) would overlap a physical vehicle or the player. */
  spotOccupied(x: number, z: number, yaw: number, halfL = 2.7, halfW = 1.1) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const hit = (px: number, pz: number, r: number) => { const dx = px - x, dz = pz - z; return Math.abs(dx * fx + dz * fz) < halfL + r && Math.abs(dx * fz - dz * fx) < halfW + r; };
    for (const v of this.vs.list) { const r = Math.max(v.model.profile.length, v.model.profile.width) / 2; if (hit(v.curPos.x, v.curPos.z, r * 0.85)) return true; }
    const pl: any = this.g.registry.get('player'); if (pl && pl.state === 'foot' && hit(pl.cur.x, pl.cur.z, 0.35)) return true;
    return false;
  }
  breakProp(p: any, dir: THREE.Vector3, speed: number) {
    if (p.broken) return; p.broken = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0); p.mesh.setMatrixAt(p.idx, zero); p.mesh.instanceMatrix.needsUpdate = true; if (p.head) { p.head.setMatrixAt(p.idx, zero); p.head.instanceMatrix.needsUpdate = true; }
    const R = this.ph.R; const tall = p.kind === 'lamp'; const h = tall ? 7.5 : 0.75, r = tall ? 0.1 : 0.16;
    const body = this.ph.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x, h / 2 + 0.2, p.z).setLinearDamping(0.3));
    this.ph.world.createCollider(R.ColliderDesc.cuboid(r, h / 2, r).setDensity(tall ? 60 : 300).setCollisionGroups(groups(GROUP.DEBRIS, GROUP.WORLD | GROUP.VEHICLE | GROUP.DEBRIS)), body);
    body.applyImpulse({ x: dir.x * speed * (tall ? 30 : 60), y: 40, z: dir.z * speed * (tall ? 30 : 60) }, true); body.applyTorqueImpulse({ x: dir.z * speed * 40, y: 0, z: -dir.x * speed * 40 }, true);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(r * 2, h, r * 2), tall ? this.w.mats.metal : new THREE.MeshStandardNodeMaterial({ color: 0xd62828 })); mesh.castShadow = true; this.g.world.add(mesh);
    this.debris.push({ body, mesh, t: 0 });
    if (p.kind === 'hydrant') (p as any).sprayT = 12; this.sprays.push(p);
    this.g.events.emit('propBroken', { kind: p.kind, x: p.x, z: p.z });
  }
  sprays: any[] = [];
  detachPart(v: Vehicle) {
    const parts = v.model.damageParts.filter(x => v.vis.parts[x] && !v.detached.has(x)); if (!parts.length) return;
    const d = v.detach(parts[Math.floor(this.rng() * parts.length)]); if (!d) return;
    const R = this.ph.R; const body = this.ph.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(d.pos.x, d.pos.y, d.pos.z));
    this.ph.world.createCollider(R.ColliderDesc.cuboid(0.8, 0.1, 0.1).setDensity(200).setCollisionGroups(groups(GROUP.DEBRIS, GROUP.WORLD | GROUP.DEBRIS)), body);
    const lv = v.body.linvel(); body.setLinvel({ x: lv.x * 0.7 + (this.rng() - 0.5) * 3, y: 2, z: lv.z * 0.7 + (this.rng() - 0.5) * 3 }, true);
    this.g.world.add(d.obj); this.debris.push({ body, mesh: d.obj, t: 0 });
  }
  explode(v: Vehicle) {
    v.exploded = true; v.health = 0; (v.vis.paint as any).color.setHex(0x151515); (v.vis.paint as any).roughness = 1; (v.vis.paint as any).clearcoat = 0;
    const p = v.curPos; v.body.applyImpulse({ x: 0, y: v.model.handling.mass * 7, z: 0 }, true); v.body.applyTorqueImpulse({ x: v.model.handling.mass * 1.5, y: 0, z: v.model.handling.mass }, true);
    for (const o of this.vs.list) { if (o === v) continue; const d = o.curPos.distanceTo(p); if (d < 10) { const k = (10 - d) / 10; const dir = o.curPos.clone().sub(p).normalize(); o.body.applyImpulse({ x: dir.x * o.model.handling.mass * 8 * k, y: o.model.handling.mass * 5 * k, z: dir.z * o.model.handling.mass * 8 * k }, true); o.health = Math.max(0, o.health - 600 * k); } }
    const peds: any = this.g.registry.get('peds'); if (peds) for (const i of peds.pedsNear(p.x, p.z, 9)) { const P = peds.sim().peds; const dx = P[i * 14] - p.x, dz = P[i * 14 + 1] - p.z, d = Math.hypot(dx, dz) || 1; peds.knock(i, dx / d * 9, 7, dz / d * 9, 120); }
    for (let i = 0; i < 40; i++) this.fire.emit(p.x, p.y + 1, p.z, (this.rng() - 0.5) * 14, this.rng() * 12, (this.rng() - 0.5) * 14, 0.8 + this.rng() * 0.6, 2.4);
    this.flash.position.set(p.x, p.y + 3, p.z); this.flash.intensity = 4000;
    const cam: any = this.g.registry.get('camera'); const pl: any = this.g.registry.get('player');
    const dist = this.g.camera.position.distanceTo(p); cam?.shake(Math.max(0, 1 - dist / 60)); this.g.input.rumble(Math.max(0.2, 1 - dist / 40), 400);
    if (pl?.vehicle === v) this.g.events.emit('playerDamaged', { amount: 200, cause: 'explosion' });
    else if (pl && pl.cur.distanceTo(p) < 8) this.g.events.emit('playerDamaged', { amount: Math.round(100 * (1 - pl.cur.distanceTo(p) / 8)), cause: 'explosion' });
    this.g.events.emit('explosion', { x: p.x, y: p.y, z: p.z, vehicle: v.id });
  }
  ejectRider(v: Vehicle) {
    const pl: any = this.g.registry.get('player'); if (!pl || pl.vehicle !== v) return;
    const lv = v.body.linvel(); pl.exitVehicleNow(false); pl.teleport(v.curPos.x, v.curPos.y + 1.2, v.curPos.z); pl.vy = 5;
    pl.play?.('fall', 0.05); this.g.events.emit('playerDamaged', { amount: 25, cause: 'bike crash' }); this.g.events.emit('riderEjected', { speed: Math.hypot(lv.x, lv.z) });
  }
  fixedUpdate(dt: number) {
    if (this.g.mode !== 'play') return;
    const pl: any = this.g.registry.get('player'); const f = this.g.focus;
    // parked cars become real when the player walks up
    this.swapT -= dt;
    if (this.swapT <= 0 && pl) {
      this.swapT = 0.25;
      // on foot: cars within 7 m become real (to break in). Driving: the fillers have no collider, so cars within 9 m of
      // the player's car become real too and a crash hits a real car instead of passing through it (0.6.1).
      const r = pl.state === 'foot' ? 7 : pl.vehicle ? 9 : 0; const c = pl.vehicle ? pl.vehicle.curPos : pl.cur;
      if (r) for (const id in this.parkedMeshes) for (const p of this.parkedMeshes[id].list) if (!p.taken && Math.abs(p.x - c.x) < r && Math.abs(p.z - c.z) < r) this.takeParked(p);
      // recycle: untouched swapped-in parked cars far from the player go back to being fillers; dropped fillers return when clear
      for (const v of [...this.vs.list]) { const p = (v as any).fromParked; if (!p || v === pl.vehicle || v.exploded) continue; if (v.curPos.distanceTo(c) > 80 && Math.hypot(v.curPos.x - p.x, v.curPos.z - p.z) < 0.6 && v.health >= 999) { this.vs.remove(v); p.taken = false; this.lodT = 0; } }
      for (const p of this.droppedParked) if (Math.hypot(p.x - c.x, p.z - c.z) > 80 && !this.spotOccupied(p.x, p.z, p.yaw)) { p.taken = false; this.droppedParked.delete(p); this.lodT = 0; }
    }
    // vehicles knock over props
    for (const v of this.vs.list) { const sp = Math.abs(v.speed); if (sp < 5) continue; const f = v.forward(), hw = v.model.profile.width / 2 + 0.25, hl = v.model.profile.length / 2 + 0.25; for (const p of this.w.propsNear(v.curPos.x, v.curPos.z, 2.6)) { const dx = p.x - v.curPos.x, dz = p.z - v.curPos.z; const along = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x); if (Math.abs(along) > hl || side > hw) continue; /* only props the car body actually reaches */ this.breakProp(p, f, sp); v.body.setLinvel({ x: v.body.linvel().x * 0.93, y: v.body.linvel().y, z: v.body.linvel().z * 0.93 }, true); v.health = Math.max(0, v.health - (p.kind === 'lamp' ? 12 : 6)); } }
    // smoke / fire / explosion
    for (const v of this.vs.list) { if (v.exploded) continue; if (v.health <= DAMAGE.fireBelow) { v.fireT += 0; if (v.fireT > DAMAGE.explodeAfterFire) this.explode(v); } }
    // drowning (on foot in deep water) and sinking cars
    if (pl && pl.state === 'foot') { const inWater = this.w.isWater(pl.cur.x, pl.cur.z) && pl.cur.y < -0.4; this.drownT = inWater ? this.drownT + dt : 0; if (this.drownT > 4) { this.drownT = 0; this.g.events.emit('playerDrowned', {}); this.g.events.emit('playerDied', { cause: 'drowned' }); } }
    for (const v of this.vs.list) if (v.curPos.y < -1.0 && this.w.isWater(v.curPos.x, v.curPos.z)) { v.input = { throttle: 0, brake: 0, steer: 0, handbrake: false }; v.health = Math.min(v.health, 300); if (pl?.vehicle === v) { pl.exitVehicleNow(false); pl.teleport(v.curPos.x, 0.2, v.curPos.z); } }
    // debris lifetime
    for (const d of this.debris) d.t += dt; const old = this.debris.filter(d => d.t > 25); for (const d of old) { this.ph.world.removeRigidBody(d.body); this.g.world.remove(d.mesh); } this.debris = this.debris.filter(d => d.t <= 25);
    void f;
  }
  lodT = 0;
  /** Perf: only parked cars within 260 m are drawn (instances are re-packed twice a second). */
  parkedLod() {
    const c = this.g.camera.position; const d = new THREE.Object3D(), col = new THREE.Color();
    for (const id in this.parkedMeshes) { const mm = this.parkedMeshes[id]; let k = 0; for (const p of mm.list) { if (p.taken || Math.abs(p.x - c.x) > 260 || Math.abs(p.z - c.z) > 260) continue; d.position.set(p.x, 0.05, p.z); d.rotation.set(0, p.yaw, 0); d.updateMatrix(); mm.paint.setMatrixAt(k, d.matrix); mm.dark.setMatrixAt(k, d.matrix); mm.paint.setColorAt(k, col.setHex(p.color)); k++; } mm.paint.count = mm.dark.count = k; mm.paint.instanceMatrix.needsUpdate = mm.dark.instanceMatrix.needsUpdate = true; if (mm.paint.instanceColor) mm.paint.instanceColor.needsUpdate = true; }
  }
  update(dt: number) {
    this.lodT -= dt; if (this.lodT <= 0) { this.lodT = 0.5; this.parkedLod(); }
    const cam = this.g.camera;
    for (const d of this.debris) { const t = d.body.translation(), q = d.body.rotation(); d.mesh.position.set(t.x, t.y, t.z); d.mesh.quaternion.set(q.x, q.y, q.z, q.w); }
    for (const v of this.vs.list) {
      if (v.exploded) { if (this.rng() < 0.3) this.smoke.emit(v.curPos.x, v.curPos.y + 1.2, v.curPos.z, (this.rng() - 0.5), 2.5, (this.rng() - 0.5), 3, 1.4); continue; }
      const hood = new THREE.Vector3(0, 1.0, 1.4).applyQuaternion(v.curQuat).add(v.curPos);
      if (v.health < DAMAGE.smokeBelow && this.rng() < 0.5) this.smoke.emit(hood.x, hood.y, hood.z, (this.rng() - 0.5) * 0.6, 1.6, (this.rng() - 0.5) * 0.6, 2.2, 0.8);
      if (v.health <= DAMAGE.fireBelow) { for (let k = 0; k < 2; k++) this.fire.emit(hood.x + (this.rng() - 0.5) * 0.8, hood.y, hood.z + (this.rng() - 0.5) * 0.8, 0, 2 + this.rng() * 2, 0, 0.5, 0.7); v.fireT += dt; }
    }
    for (const p of this.sprays) if (p.sprayT > 0) { p.sprayT -= dt; for (let k = 0; k < 3; k++) this.spray.emit(p.x, 0.6, p.z, (this.rng() - 0.5) * 1.2, 7 + this.rng() * 3, (this.rng() - 0.5) * 1.2, 1.2, 0.35); }
    this.sprays = this.sprays.filter(p => p.sprayT > 0);
    this.smoke.update(dt, cam, 2.5); this.fire.update(dt, cam, -0.6); this.spray.update(dt, cam, 1);
    for (const s of [this.spray]) for (const p of s.list) p.vy -= 9.8 * dt;
    this.flash.intensity *= Math.max(0, 1 - dt * 6);
  }
}
