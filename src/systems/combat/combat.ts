import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { WEAPONS, WEAPON_ORDER, HEADSHOT_MULT, HEAD_HEIGHT, GRENADE_FUSE, WHEEL_TIMESCALE, SLOWMO, LOCK_ON_DEG, WeaponDef } from '../../data/weapons';
import { HEALTH } from '../../data/heat';
import { GROUP, groups, Physics } from '../../physics/physics';
import { PF, PED } from '../traffic/sim';
import { h } from '../../ui/ui';

/** Anything that can be shot: peds, cops, test dummies. Position is the feet; height 1.8 m. */
export interface Target { kind: 'ped' | 'cop' | 'dummy'; id: number; x: number; y: number; z: number; hit(dmg: number, head: boolean, dir: THREE.Vector3): boolean }
export interface Dummy { id: number; x: number; y: number; z: number; hp: number; log: { dmg: number; head: boolean }[]; mesh: THREE.Mesh }

const _v = new THREE.Vector3(), _d = new THREE.Vector3();
/** Health/armour + weapons/combat (PRD §5.6, §5.7): hitscan over the static BVH and targets, headshots, reload, grenades,
 * bat melee, weapon wheel, slow-motion aim, gamepad soft lock-on, tracers, muzzle flash, impact decals, light blood. */
export class CombatSystem implements System {
  id = 'combat'; deps = ['player', 'camera', 'world', 'physics'];
  /** shooting range: no ammo used */
  infiniteAmmo = false;
  g!: Game; current = 'bat'; cooldown = 0; reloading = 0; lastDamageT = 99; slowmoMeter = 0; slowmoT = 0; wheelOpen = false; wheelEl: HTMLElement | null = null; wheelPick = 'bat';
  dummies: Dummy[] = []; grenades: { body: any; mesh: THREE.Mesh; t: number }[] = []; shootCrimeT = 0;
  tracers: { mesh: THREE.Mesh; t: number }[] = []; decals!: THREE.InstancedMesh; decalN = 0; flash!: THREE.PointLight; blood: { m: THREE.Mesh; v: THREE.Vector3; t: number }[] = [];
  gun!: THREE.Group; gunMeshes: Record<string, THREE.Object3D> = {};
  init(g: Game) {
    this.g = g; const s = g.scene;
    this.decals = new THREE.InstancedMesh(new THREE.CircleGeometry(0.07, 8), new THREE.MeshBasicNodeMaterial({ color: 0x111111, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 } as any), 200); this.decals.count = 0; this.decals.frustumCulled = false; s.add(this.decals);
    this.flash = new THREE.PointLight(0xffc070, 0, 12, 2); s.add(this.flash);
    // held weapon meshes (attached to the right hand when the rig is ready)
    this.gun = new THREE.Group(); const dark = new THREE.MeshStandardNodeMaterial({ color: 0x1a1a1e, roughness: 0.4, metalness: 0.7 }); const wood = new THREE.MeshStandardNodeMaterial({ color: 0x8a5a2b, roughness: 0.7 });
    const mk = (geo: THREE.BufferGeometry, m: THREE.Material, rot = true) => { const o = new THREE.Mesh(geo, m); if (rot) o.rotation.x = Math.PI / 2; o.visible = false; this.gun.add(o); return o; };
    this.gunMeshes = { bat: mk(new THREE.CylinderGeometry(0.035, 0.02, 0.8, 8).translate(0, 0.35, 0), wood, false), pistol: mk(new THREE.BoxGeometry(0.04, 0.22, 0.12).translate(0, 0.05, 0), dark), smg: mk(new THREE.BoxGeometry(0.05, 0.38, 0.14).translate(0, 0.1, 0), dark), shotgun: mk(new THREE.BoxGeometry(0.05, 0.75, 0.1).translate(0, 0.25, 0), wood), rifle: mk(new THREE.BoxGeometry(0.05, 0.85, 0.12).translate(0, 0.3, 0), dark), grenade: mk(new THREE.SphereGeometry(0.05, 8, 6), dark) };
    g.events.on('playerDamaged', (e: any) => this.damagePlayer(e.amount, e.cause));
    g.events.on('stateLoaded', () => { this.current = 'bat'; });
    const A = g.debug.action.bind(g.debug);
    A('combat.give', (id: string, ammo = 120) => { this.give(String(id), Number(ammo)); return Object.keys(g.state.weapons); });
    A('combat.equip', (id: string) => { this.equip(String(id)); return this.current; });
    A('combat.dummy', (x?: number, z?: number) => this.spawnDummy(x != null ? +x : undefined, z != null ? +z : undefined).id);
    A('combat.fireAt', (x: number, y: number, z: number) => this.fireAt(new THREE.Vector3(+x, +y, +z)));
    A('player.health', (hp?: number, armour?: number) => { if (hp != null) g.state.player.health = +hp; if (armour != null) g.state.player.armour = +armour; return [g.state.player.health, g.state.player.armour]; });
  }
  // ---------- health ----------
  damagePlayer(amount: number, cause = 'hit') {
    const p = this.g.state.player; if (p.health <= 0) return;
    let a = amount; if (p.armour > 0) { const ab = Math.min(p.armour, a); p.armour -= ab; a -= ab; }
    p.health = Math.max(0, p.health - a); this.lastDamageT = 0;
    this.g.events.emit('healthChanged', { health: p.health, armour: p.armour });
    const cam: any = this.g.registry.get('camera'); cam?.shake(Math.min(0.5, amount / 60)); this.g.input.rumble(Math.min(1, amount / 40), 150);
    if (p.health <= 0) this.g.events.emit('playerDied', { cause });
  }
  // ---------- inventory ----------
  give(id: string, ammo = 0) { const w = WEAPONS[id]; if (!w) return; const inv = this.g.state.weapons; const cur = inv[id] || { ammo: 0, mag: 0 }; cur.ammo += ammo; if (!inv[id] && w.mag) { const take = Math.min(w.mag, cur.ammo); cur.mag = take; cur.ammo -= take; } inv[id] = cur; }
  equip(id: string) { if (!this.g.state.weapons[id]) return; this.current = id; this.reloading = 0; this.g.events.emit('weaponChanged', id); }
  cycle(dir: number) { const owned = WEAPON_ORDER.filter(w => this.g.state.weapons[w]); const i = owned.indexOf(this.current); this.equip(owned[(i + dir + owned.length) % owned.length]); }
  reload() { const w = WEAPONS[this.current]; const inv = this.g.state.weapons[this.current]; if (!w.mag || w.thrown || !inv || inv.mag >= w.mag || inv.ammo <= 0) return; this.reloading = w.reload; this.g.events.emit('reload', this.current); }
  finishReload() { const w = WEAPONS[this.current]; const inv = this.g.state.weapons[this.current]; const need = w.mag - inv.mag; const take = Math.min(need, inv.ammo); inv.mag += take; inv.ammo -= take; }
  // ---------- targets ----------
  spawnDummy(x?: number, z?: number) {
    const pl: any = this.g.registry.get('player'); const px = x ?? pl.cur.x + 6, pz = z ?? pl.cur.z;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.8, 10).translate(0, 0.9, 0), new THREE.MeshStandardNodeMaterial({ color: 0xffd23f })); mesh.position.set(px, 0.18, pz); this.g.scene.add(mesh);
    const d: Dummy = { id: this.dummies.length, x: px, y: 0.18, z: pz, hp: 1e9, log: [], mesh }; this.dummies.push(d); return d;
  }
  targets(): Target[] {
    const out: Target[] = []; const g = this.g; const peds: any = g.registry.get('peds'); const pol: any = g.registry.get('wanted');
    for (const d of this.dummies) out.push({ kind: 'dummy', id: d.id, x: d.x, y: d.y, z: d.z, hit: (dmg, head) => { d.log.push({ dmg, head }); return false; } });
    if (peds) { const P = peds.sim().peds; for (let i = 0; i < 96; i++) { const o = i * PF; if (!P[o + 12] || (P[o + 4] | 0) === PED.RAGDOLL) continue; if (Math.abs(P[o] - g.focus.x) > 130 || Math.abs(P[o + 1] - g.focus.z) > 130) continue; out.push({ kind: 'ped', id: i, x: P[o], y: 0.18, z: P[o + 1], hit: (dmg, head, dir) => this.hitPed(i, dmg, head, dir) }); } }
    const jobs: any = g.registry.get('jobs'); if (jobs) out.push(...jobs.targets());
    if (pol) for (const c of pol.cops) if (c.hp > 0 && !c.inCar) out.push({ kind: 'cop', id: c.id, x: c.pos.x, y: c.pos.y, z: c.pos.z, hit: (dmg, head) => pol.hitCop(c, dmg, head) });
    return out;
  }
  hitPed(i: number, dmg: number, head: boolean, dir: THREE.Vector3) {
    const peds: any = this.g.registry.get('peds'); peds.hp[i] -= dmg; const P = peds.sim().peds;
    this.bloodAt(new THREE.Vector3(P[i * PF], head ? 1.6 : 1.1, P[i * PF + 1]));
    if (peds.hp[i] <= 0) { peds.hp[i] = 1; peds.knock(i, dir.x * 3, 1.5, dir.z * 3, 999); this.g.events.emit('crime', { type: 'killPed', x: P[i * PF], z: P[i * PF + 1] }); this.onKill(); return true; }
    peds.sim().threat(P[i * PF], P[i * PF + 1], 12); this.g.events.emit('crime', { type: 'assault', x: P[i * PF], z: P[i * PF + 1] }); return false;
  }
  onKill() { this.slowmoMeter = Math.min(1, this.slowmoMeter + SLOWMO.perKill); }
  /** Cast one ray against world + targets + vehicles; apply damage. Returns what was hit. */
  ray(o: THREE.Vector3, dir: THREE.Vector3, range: number, dmg: number, applyDamage = true) {
    const w: any = this.g.registry.get('world'); const wh = w.bvh.hit(o, dir, range); let best = wh ? wh.distance : range; let tgt: Target | null = null; let headHit = false;
    for (const t of this.targets()) {
      // vertical cylinder r=0.35, h=1.8
      const ox = o.x - t.x, oz = o.z - t.z; const a = dir.x * dir.x + dir.z * dir.z; const b = 2 * (ox * dir.x + oz * dir.z); const c = ox * ox + oz * oz - 0.35 * 0.35; const disc = b * b - 4 * a * c; if (disc < 0 || a < 1e-9) continue;
      const s = (-b - Math.sqrt(disc)) / (2 * a); if (s < 0.2 || s >= best) continue; const y = o.y + dir.y * s - t.y; if (y < 0 || y > 1.85) continue;
      best = s; tgt = t; headHit = y > HEAD_HEIGHT;
    }
    const vs: any = this.g.registry.get('vehicles'); let veh: any = null;
    for (const v of vs.list) { const pl: any = this.g.registry.get('player'); if (pl?.vehicle === v) continue; _v.copy(v.curPos).setY(v.curPos.y + 0.8).sub(o); const s = _v.dot(dir); if (s < 0 || s >= best) continue; const d2 = _v.lengthSq() - s * s; if (d2 < 1.3 * 1.3) { best = s; veh = v; tgt = null; } }
    const point = o.clone().addScaledVector(dir, best);
    if (applyDamage) {
      if (tgt) { const d = dmg * (headHit ? HEADSHOT_MULT : 1); tgt.hit(d, headHit, dir); this.g.events.emit('targetHit', { kind: tgt.kind, dmg: d, head: headHit }); }
      else if (veh) { veh.health = Math.max(0, veh.health - dmg * 1.2); this.sparks(point); }
      else if (wh && best === wh.distance) this.decal(wh.point, wh.normal);
    }
    return { tgt, headHit, veh, point, distance: best };
  }
  /** Fire the current weapon from the camera through the crosshair (or at a world point for tests). */
  fire(at?: THREE.Vector3) {
    const g = this.g; const w = WEAPONS[this.current]; const inv = g.state.weapons[this.current]; const pl: any = g.registry.get('player');
    if (!w || !inv || this.cooldown > 0 || this.reloading > 0) return false;
    if (w.melee) return this.melee(w);
    if (w.thrown) { if (inv.mag + inv.ammo <= 0) return false; if (!this.infiniteAmmo) { if (inv.mag > 0) inv.mag--; else inv.ammo--; } this.throwGrenade(at); this.cooldown = 1 / w.rate; return true; }
    if (inv.mag <= 0) { this.reload(); return false; }
    if (!this.infiniteAmmo) inv.mag--; this.cooldown = 1 / w.rate;
    const cam = g.camera; const o = at ? pl.cur.clone().setY(pl.cur.y + 1.45) : cam.position.clone(); const base = at ? at.clone().sub(o).normalize() : cam.getWorldDirection(new THREE.Vector3());
    if (!at) o.addScaledVector(base, 1.0);
    const muzzle = pl.cur.clone().setY(pl.cur.y + 1.4).addScaledVector(base, 0.6);
    for (let k = 0; k < (w.pellets || 1); k++) {
      const dir = base.clone(); if (w.spread) { dir.x += (Math.random() - 0.5) * w.spread * 2; dir.y += (Math.random() - 0.5) * w.spread * 2; dir.z += (Math.random() - 0.5) * w.spread * 2; dir.normalize(); }
      const r = this.ray(o, dir, w.range, w.damage); this.tracer(muzzle, r.point);
    }
    this.flash.position.copy(muzzle); this.flash.intensity = 60; pl.play?.('shoot', 0.04);
    const cam2: any = g.registry.get('camera'); cam2?.shake(w.id === 'shotgun' ? 0.25 : 0.06);
    // shooting near people is a crime + scares them
    const peds: any = g.registry.get('peds'); if (peds) { peds.sim().threat(pl.cur.x, pl.cur.z, 30); if (this.shootCrimeT <= 0 && peds.pedsNear(pl.cur.x, pl.cur.z, 30).length) { g.events.emit('crime', { type: 'shooting', x: pl.cur.x, z: pl.cur.z }); this.shootCrimeT = 3; } }
    g.events.emit('shotFired', { weapon: w.id });
    return true;
  }
  melee(w: WeaponDef) {
    const pl: any = this.g.registry.get('player'); this.cooldown = 1 / w.rate; pl.play?.('bat', 0.06);
    const f = new THREE.Vector3(Math.sin(pl.yaw), 0, Math.cos(pl.yaw)); let hit = false;
    for (const t of this.targets()) { _d.set(t.x - pl.cur.x, 0, t.z - pl.cur.z); const d = _d.length(); if (d > w.range + 0.4 || d < 0.01) continue; if (_d.normalize().dot(f) < 0.5) continue; t.hit(w.damage, false, f); this.g.events.emit('targetHit', { kind: t.kind, dmg: w.damage, head: false }); hit = true; }
    return hit;
  }
  throwGrenade(at?: THREE.Vector3) {
    const pl: any = this.g.registry.get('player'); const ph = this.g.registry.get<Physics>('physics')!; const R = ph.R;
    const dir = at ? at.clone().sub(pl.cur).setY(0).normalize() : this.g.camera.getWorldDirection(new THREE.Vector3());
    const body = ph.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pl.cur.x + dir.x * 0.6, pl.cur.y + 1.6, pl.cur.z + dir.z * 0.6).setCcdEnabled(true));
    ph.world.createCollider(R.ColliderDesc.ball(0.06).setDensity(2000).setRestitution(0.35).setCollisionGroups(groups(GROUP.DEBRIS, GROUP.WORLD | GROUP.VEHICLE)), body);
    const sp = at ? Math.min(18, Math.sqrt(at.distanceTo(pl.cur) * 9.81)) : 16; body.setLinvel({ x: dir.x * sp * 0.75, y: sp * 0.55 + (at ? 0 : dir.y * sp), z: dir.z * sp * 0.75 }, true);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshStandardNodeMaterial({ color: 0x2f3a2f })); this.g.scene.add(mesh);
    this.grenades.push({ body, mesh, t: GRENADE_FUSE }); pl.play?.('melee', 0.06);
  }
  /** 150 damage with linear falloff to 0 at 5 m. */
  explodeAt(p: THREE.Vector3, dmg = WEAPONS.grenade.damage, radius = WEAPONS.grenade.radius!) {
    const falloff = (d: number) => Math.max(0, 1 - d / radius);
    for (const t of this.targets()) { const d = Math.hypot(t.x - p.x, t.z - p.z, (t.y + 0.9) - p.y); const k = falloff(d); if (k > 0) { t.hit(dmg * k, false, new THREE.Vector3(t.x - p.x, 0, t.z - p.z).normalize()); this.g.events.emit('targetHit', { kind: t.kind, dmg: dmg * k, head: false, splash: true }); } }
    const vs: any = this.g.registry.get('vehicles'); for (const v of vs.list) { const d = v.curPos.distanceTo(p); const k = falloff(d * 0.6); if (k > 0) { v.health = Math.max(0, v.health - 900 * k); const dir = v.curPos.clone().sub(p).normalize(); v.body.applyImpulse({ x: dir.x * v.model.handling.mass * 6 * k, y: v.model.handling.mass * 4 * k, z: dir.z * v.model.handling.mass * 6 * k }, true); } }
    const pl: any = this.g.registry.get('player'); const dp = pl.cur.distanceTo(p); if (falloff(dp) > 0) this.damagePlayer(dmg * falloff(dp), 'explosion');
    const life: any = this.g.registry.get('citylife'); if (life) { for (let i = 0; i < 30; i++) life.fire.emit(p.x, p.y + 0.5, p.z, (Math.random() - 0.5) * 10, Math.random() * 9, (Math.random() - 0.5) * 10, 0.7, 1.8); life.flash.position.copy(p); life.flash.intensity = 3000; }
    const peds: any = this.g.registry.get('peds'); peds?.sim().threat(p.x, p.z, 40);
    this.g.events.emit('crime', { type: 'shooting', x: p.x, z: p.z }); this.g.events.emit('explosion', { x: p.x, y: p.y, z: p.z });
    const cam: any = this.g.registry.get('camera'); cam?.shake(Math.max(0, 1 - dp / 40));
  }
  fireAt(p: THREE.Vector3) { this.cooldown = 0; this.reloading = 0; return this.fire(p); }
  // ---------- effects ----------
  tracer(a: THREE.Vector3, b: THREE.Vector3) { const L = a.distanceTo(b); if (L < 0.5) return; const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, L), new THREE.MeshBasicNodeMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.8 } as any)); m.position.copy(a).lerp(b, 0.5); m.lookAt(b); this.g.scene.add(m); this.tracers.push({ mesh: m, t: 0.06 }); }
  decal(p: THREE.Vector3, n: THREE.Vector3) { const d = new THREE.Object3D(); d.position.copy(p).addScaledVector(n, 0.01); d.lookAt(p.clone().add(n)); d.updateMatrix(); this.decals.setMatrixAt(this.decalN % 200, d.matrix); this.decalN++; this.decals.count = Math.min(200, this.decalN); this.decals.instanceMatrix.needsUpdate = true; this.sparks(p); }
  sparks(p: THREE.Vector3) { const life: any = this.g.registry.get('citylife'); if (life) for (let i = 0; i < 4; i++) life.spray.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3, 0.25, 0.08); }
  bloodAt(p: THREE.Vector3) { for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicNodeMaterial({ color: 0x8a0f14 } as any)); m.position.copy(p); this.g.scene.add(m); this.blood.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2), t: 0.5 }); } }
  // ---------- update ----------
  fixedUpdate(dt: number) {
    const g = this.g; if (g.mode !== 'play') return;
    const p = g.state.player; this.lastDamageT += dt; if (this.lastDamageT > HEALTH.regenDelay && p.health > 0 && p.health < HEALTH.regenTo) p.health = Math.min(HEALTH.regenTo, p.health + HEALTH.regenRate * dt);
    for (const gr of this.grenades) { gr.t -= dt; if (gr.t <= 0) { const t = gr.body.translation(); this.explodeAt(new THREE.Vector3(t.x, t.y, t.z)); } }
    const done = this.grenades.filter(x => x.t <= 0); for (const gr of done) { this.g.registry.get<Physics>('physics')!.world.removeRigidBody(gr.body); this.g.scene.remove(gr.mesh); } this.grenades = this.grenades.filter(x => x.t > 0);
  }
  update(dt: number) {
    const g = this.g; const inp = g.input; const pl: any = g.registry.get('player'); const real = dt / Math.max(0.05, g.loop?.timeScale || 1);
    this.cooldown = Math.max(0, this.cooldown - dt); this.shootCrimeT -= dt;
    if (this.reloading > 0) { this.reloading -= dt; if (this.reloading <= 0) { this.reloading = 0; this.finishReload(); } }
    for (const t of this.tracers) { t.t -= real; if (t.t <= 0) g.scene.remove(t.mesh); } this.tracers = this.tracers.filter(t => t.t > 0);
    for (const b of this.blood) { b.t -= dt; b.v.y -= 9.8 * dt; b.m.position.addScaledVector(b.v, dt); if (b.t <= 0) g.scene.remove(b.m); } this.blood = this.blood.filter(b => b.t > 0);
    this.flash.intensity *= Math.max(0, 1 - real * 30);
    for (const gr of this.grenades) { const t = gr.body.translation(); gr.mesh.position.set(t.x, t.y, t.z); }
    // held weapon follows the right hand
    this.attachGun(pl);
    if (g.mode !== 'play' || !pl || pl.state !== 'foot') { this.closeWheel(); this.timeScaleUpdate(real); return; }
    // weapon wheel (hold), next/prev, number keys
    if (inp.down('weaponWheel')) this.openWheel(); else if (this.wheelOpen) { this.closeWheel(); this.equip(this.wheelPick); }
    if (this.wheelOpen) this.updateWheel();
    else {
      if (inp.pressed('weaponNext')) this.cycle(1); if (inp.pressed('weaponPrev')) this.cycle(-1);
      WEAPON_ORDER.forEach((id, i) => { if (inp.pressed('weapon' + (i + 1))) this.equip(id); });
      if (inp.pressed('reload')) this.reload();
      const w = WEAPONS[this.current];
      if (w && (w.auto ? inp.down('fire') : inp.pressed('fire')) && (pl.aiming || w.melee || w.thrown)) this.fire();
      else if (w && inp.pressed('fire') && !pl.aiming && !w.melee && !w.thrown) this.fire();
      // slow-motion aim
      if (inp.pressed('slowmo') && this.slowmoMeter >= 0.999 && this.slowmoT <= 0) { this.slowmoT = SLOWMO.duration; this.slowmoMeter = 0; g.events.emit('slowmo', true); }
      // gamepad soft lock-on
      if (pl.aiming && inp.lastDevice === 'pad') this.softLock();
    }
    this.timeScaleUpdate(real);
  }
  timeScaleUpdate(real: number) { const g = this.g; if (this.slowmoT > 0) { this.slowmoT -= real; if (this.slowmoT <= 0) g.events.emit('slowmo', false); } const dead = (g.registry.get('wanted') as any)?.deathT > 0; if (!g.loop) return; g.loop.timeScale = dead ? 0.3 : this.wheelOpen ? WHEEL_TIMESCALE : this.slowmoT > 0 ? SLOWMO.timeScale : 1; }
  softLock() {
    const cam: any = this.g.registry.get('camera'); const fwd = this.g.camera.getWorldDirection(new THREE.Vector3()); let best: Target | null = null, ba = LOCK_ON_DEG * Math.PI / 180;
    for (const t of this.targets()) { _d.set(t.x, t.y + 1.3, t.z).sub(this.g.camera.position); const d = _d.length(); if (d > 50) continue; const a = _d.normalize().angleTo(fwd); if (a < ba) { ba = a; best = t; } }
    if (!best) return; _d.set(best.x, best.y + 1.3, best.z).sub(this.g.camera.position).normalize();
    const wantYaw = Math.atan2(-_d.x, -_d.z), wantPitch = Math.asin(_d.y); let dy = wantYaw - cam.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); cam.yaw += dy * 0.25; cam.pitch += (wantPitch - cam.pitch) * 0.25;
  }
  openWheel() {
    if (this.wheelOpen) return; this.wheelOpen = true; this.wheelPick = this.current;
    const el = h('div', { id: 'wheel', style: 'position:absolute;left:50%;top:50%;width:360px;height:360px;margin:-180px 0 0 -180px;border-radius:50%;background:rgba(7,8,26,.6);border:1px solid rgba(255,255,255,.15);pointer-events:none' });
    WEAPON_ORDER.forEach((id, i) => { const a = (i / 6) * Math.PI * 2 - Math.PI / 2; const owned = !!this.g.state.weapons[id]; const it = h('div', { 'data-w': id, style: 'position:absolute;left:' + (180 + Math.cos(a) * 120 - 50) + 'px;top:' + (180 + Math.sin(a) * 120 - 22) + 'px;width:100px;height:44px;border-radius:10px;text-align:center;font-weight:800;line-height:44px;opacity:' + (owned ? 1 : 0.3) }, WEAPONS[id].name); el.append(it); });
    document.getElementById('ui')!.append(el); this.wheelEl = el; this.wheelVec = new THREE.Vector2();
  }
  wheelVec = new THREE.Vector2();
  updateWheel() {
    const inp = this.g.input; this.wheelVec.x += inp.look.x * 40; this.wheelVec.y += inp.look.y * 40; const p: any = inp.pad(); if (p) { const ax = p.axes[2] || 0, ay = p.axes[3] || 0; if (Math.hypot(ax, ay) > 0.4) this.wheelVec.set(ax, ay); }
    if (this.wheelVec.length() > 0.3) { const a = Math.atan2(this.wheelVec.y, this.wheelVec.x) + Math.PI / 2; const i = ((Math.round(a / (Math.PI * 2 / 6)) % 6) + 6) % 6; const id = WEAPON_ORDER[i]; if (this.g.state.weapons[id]) this.wheelPick = id; if (this.wheelVec.length() > 3) this.wheelVec.setLength(3); }
    this.wheelEl?.querySelectorAll('[data-w]').forEach((e: any) => { e.style.background = e.dataset.w === this.wheelPick ? 'rgba(255,62,165,.5)' : 'transparent'; });
  }
  closeWheel() { if (!this.wheelOpen) return; this.wheelOpen = false; this.wheelEl?.remove(); this.wheelEl = null; }
  attachGun(pl: any) {
    if (!pl?.model) return;
    if (!this.gun.parent) { let hand: THREE.Object3D | null = null; pl.model.traverse((o: any) => { if (!hand && o.isBone && /hand/i.test(o.name) && /(r$|_r|right)/i.test(o.name)) hand = o; }); if (hand) { (hand as THREE.Object3D).add(this.gun); this.gun.scale.setScalar(1 / Math.max(0.001, pl.model.children[0]?.scale.x || 1)); } }
    for (const k in this.gunMeshes) this.gunMeshes[k].visible = k === this.current && pl.state === 'foot';
  }
  save() { return { current: this.current, slowmo: this.slowmoMeter }; }
  load(d: any) { if (d?.current) this.current = d.current; if (d?.slowmo) this.slowmoMeter = d.slowmo; }
}
