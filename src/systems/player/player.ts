import * as THREE from 'three/webgpu';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { GROUP, groups, Physics } from '../../physics/physics';
import { PLAYER } from '../../data/player';
import { loadGLB } from '../../core/assets';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import type { VehicleSystem } from '../vehicles/vehicles';
import type { Vehicle } from '../../entities/vehicle';

type PState = 'foot' | 'breakin' | 'entering' | 'driving' | 'exiting';
const ANIM = { idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jump: 'Jump_Start', fall: 'Jump_Loop', land: 'Jump_Land', aim: 'Pistol_Aim_Neutral', shoot: 'Pistol_Shoot', reload: 'Pistol_Reload', melee: 'Punch_Cross', bat: 'Sword_Attack', enter: 'Interact', hit: 'Hit_Chest', death: 'Death01', drive: 'Driving_Loop' };
const ONE_SHOT = new Set(['jump', 'land', 'shoot', 'reload', 'melee', 'bat', 'enter', 'hit', 'death']);

/** On-foot controller (Rapier kinematic character), animation state machine, enter/exit vehicles. */
export class PlayerSystem implements System {
  id = 'player'; deps = ['physics', 'world', 'vehicles'];
  g!: Game; phys!: Physics; vs!: VehicleSystem;
  body!: RAPIER.RigidBody; col!: RAPIER.Collider; cc!: RAPIER.KinematicCharacterController;
  position = new THREE.Vector3(); prev = new THREE.Vector3(); cur = new THREE.Vector3();
  walkIntent = false; animSpeed = 0;
  yaw = 0; vy = 0; grounded = true; stamina = PLAYER.stamina; speedNow = 0; moving = false; sprinting = false;
  fallStartY = 0; airborne = false; aiming = false;
  state: PState = 'foot'; stateT = 0; vehicle: Vehicle | null = null; target: Vehicle | null = null;
  model = new THREE.Group(); mixer: THREE.AnimationMixer | null = null; actions: Record<string, THREE.AnimationAction> = {}; cur_: string = '';
  oneShotT = 0;
  init(g: Game) {
    this.g = g; this.phys = g.registry.get<Physics>('physics')!; this.vs = g.registry.get<VehicleSystem>('vehicles')!;
    const R = this.phys.R;
    this.body = this.phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 2, 0));
    this.col = this.phys.world.createCollider(R.ColliderDesc.capsule(PLAYER.capsuleHalf, PLAYER.capsuleR).setTranslation(0, PLAYER.capsuleHalf + PLAYER.capsuleR, 0).setCollisionGroups(groups(GROUP.PLAYER, GROUP.WORLD | GROUP.VEHICLE | GROUP.PED)), this.body);
    const cc = this.cc = this.phys.world.createCharacterController(0.02);
    cc.setMaxSlopeClimbAngle(PLAYER.slopeDeg * Math.PI / 180); cc.setMinSlopeSlideAngle(50 * Math.PI / 180);
    cc.enableAutostep(PLAYER.step, 0.2, false); cc.enableSnapToGround(PLAYER.snap); cc.setApplyImpulsesToDynamicBodies(true); cc.setSlideEnabled(true);
    try { (cc as any).setCharacterMass?.(80); } catch {}
    this.model.name = 'player';
    g.scene.add(this.model);
    g.events.on('teleport', (p: any) => this.teleport(p.x, p.y, p.z));
    g.events.on('stateLoaded', (s: any) => { const p = s.player.pos; this.exitVehicleNow(true); this.teleport(p[0], p[1], p[2]); this.yaw = s.player.yaw || 0; this.applyOutfit(s.player.outfit || 0); });
    g.events.on('gameStarted', (k: string) => { if (k === 'new') this.spawnNewGame(); });
    // interim (phase 3): death puts you back on the nearest street; the WASTED flow replaces this in phase 4
    g.events.on('playerDied', (e: any) => { if (g.registry.get('wanted')) return; const w: any = g.registry.get('world'); const n = w.city.nodes.reduce((b: any, x: any) => (Math.hypot(x.x - this.cur.x, x.z - this.cur.z) < Math.hypot(b.x - this.cur.x, b.z - this.cur.z) ? x : b)); this.teleport(n.x + 6.5, 0.5, n.z + 6.5); g.toast(e?.cause === 'drowned' ? "You can't swim. Back on dry land." : 'Back on your feet.'); });
    g.debug.action('player.enterNearest', () => { const v = this.vs.nearest(this.cur, 30); if (!v) return 'no car'; v.locked = false; this.seat(v); this.vehicle = v; return v.id; });
    g.debug.action('player.exit', () => { this.exitVehicleNow(false); return 'ok'; });
    g.debug.action('player.yaw', (y: number) => { this.yaw = +y; return this.yaw; });
    return this.loadModel();
  }
  async loadModel() {
    const gltf = await loadGLB('char/mannequin.glb');
    // own copy: peds and cops clone gltf.scene as their template, and the held weapon is attached to the player's hand.
    // Sharing the scene meant every cop spawned after boot cloned the player's bat into its hand (0.6.1 "police shoot with bats").
    const scene: THREE.Object3D = skClone(gltf.scene);
    const box = new THREE.Box3().setFromObject(scene); const h = box.max.y - box.min.y || 1.8;
    const s = PLAYER.height / h; scene.scale.setScalar(s); scene.position.y = -box.min.y * s;
    scene.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material?.name === 'M_Main') o.material = o.material.clone(); } });
    this.model.add(scene);
    this.mixer = new THREE.AnimationMixer(scene);
    for (const [k, name] of Object.entries(ANIM)) {
      const clip = gltf.animations.find((a: THREE.AnimationClip) => a.name === name); if (!clip) continue;
      const a = this.mixer.clipAction(clip); if (ONE_SHOT.has(k)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      this.actions[k] = a;
    }
    this.play('idle', 0);
    this.applyOutfit(this.g.state.player.outfit || 0);
  }
  applyOutfit(i: number) { const c = PLAYER.outfits[i % PLAYER.outfits.length]; this.model.traverse((o: any) => { if (o.isMesh && o.material?.name === 'M_Main') o.material.color.setHex(c); }); }
  play(k: string, fade = 0.18) {
    if (this.cur_ === k || !this.actions[k]) return;
    const next = this.actions[k]; const prev = this.actions[this.cur_];
    next.reset().setEffectiveWeight(1).play(); if (prev) next.crossFadeFrom(prev, fade, false);
    this.cur_ = k; if (ONE_SHOT.has(k)) this.oneShotT = next.getClip().duration * 0.9;
  }
  spawnNewGame() {
    // phase 2: start on a downtown sidewalk with a parked Coastline nearby
    const w: any = this.g.registry.get('world'); const city = w.city;
    const n = city.nodes.reduce((b: any, x: any) => (Math.hypot(x.x - 150, x.z + 150) < Math.hypot(b.x - 150, b.z + 150) ? x : b));
    // corner of the block south-east of the junction, facing south down the street with two parked cars
    this.teleport(n.x + 6.5, 0.5, n.z + 9); this.yaw = 0;
    const cam: any = this.g.registry.get('camera'); if (cam) { cam.yaw = Math.PI; cam.pitch = -0.12; }
    if (!this.vs.list.length) { const v = this.vs.spawn('coastline', new THREE.Vector3(n.x + 2.3, 0.3, n.z + 22), 0, 0xff4fa3); v.locked = true; const v2 = this.vs.spawn('coastline', new THREE.Vector3(n.x + 2.3, 0.3, n.z + 32), 0, 0x3ad6ff); v2.locked = false; }
  }
  teleport(x: number, y: number, z: number) {
    if (this.state !== 'foot') this.exitVehicleNow(true);
    this.body.setTranslation({ x, y, z }, true); this.body.setNextKinematicTranslation({ x, y, z });
    this.cur.set(x, y, z); this.prev.copy(this.cur); this.position.copy(this.cur); this.g.focus.set(x, y, z); this.vy = 0; this.fallStartY = y; this.airborne = false;
  }
  camYaw() { const c: any = this.g.registry.get('camera'); return c ? c.yaw : this.yaw; }
  fixedUpdate(dt: number) {
    if (this.ghosted && this.state === 'foot') this.ghost(false); // entering was interrupted (death, teleport, car gone)
    const inp = this.g.input; this.stateT += dt;
    if (this.state === 'driving' && this.vehicle) {
      const v = this.vehicle; v.input.throttle = inp.throttle(); v.input.brake = inp.brakeAmt(); v.input.steer = inp.steer; v.input.handbrake = inp.down('handbrake');
      const t = v.body.translation(); this.prev.copy(this.cur); this.cur.set(t.x, t.y, t.z);
      this.body.setNextKinematicTranslation({ x: t.x, y: -50, z: t.z });
      return;
    }
    if (this.state === 'breakin' || this.state === 'entering' || this.state === 'exiting') { this.prev.copy(this.cur); this.stepStates(dt); return; }
    // on foot
    const cy = this.camYaw();
    const mx = inp.move.x, my = inp.move.y; const mag = Math.min(1, Math.hypot(mx, my));
    this.moving = mag > 0.1;
    const padWalk = inp.lastDevice === 'pad' && mag < 0.55;
    this.sprinting = this.moving && inp.down('sprint') && this.stamina > 0.1 && !this.aiming;
    if (this.sprinting) this.stamina = Math.max(0, this.stamina - dt); else this.stamina = Math.min(PLAYER.stamina, this.stamina + dt * PLAYER.staminaRegen);
    const speed = !this.moving ? 0 : this.sprinting ? PLAYER.sprint : padWalk || this.aiming ? PLAYER.walk : PLAYER.run;
    this.walkIntent = padWalk || this.aiming;
    const fx = -Math.sin(cy), fz = -Math.cos(cy), rx = Math.cos(cy), rz = -Math.sin(cy);
    let dx = (fx * my + rx * mx), dz = (fz * my + rz * mx); const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    if (this.moving && !this.aiming) { const want = Math.atan2(dx, dz); let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 12); }
    if (this.aiming) this.yaw = cy + Math.PI;
    if (this.grounded && inp.consume('jump')) { this.vy = Math.sqrt(2 * 9.81 * PLAYER.jumpHeight); this.grounded = false; this.play('jump', 0.1); }
    // grounded: no downward push. Pushing into the floor (the old -2 m/s) made Rapier's controller report a toi=0 floor hit
    // every few steps and zero the whole move, so the player froze for a frame every 2-4 m (0.6.1 jitter; snap-to-ground
    // keeps the feet down on slopes and kerbs). docs/solutions/runtime-errors/character-controller-floor-push-stalls.md
    this.vy -= 9.81 * dt; if (this.grounded && this.vy < 0) this.vy = 0;
    const des = { x: dx * speed * dt, y: this.vy * dt, z: dz * speed * dt };
    this.cc.computeColliderMovement(this.col, des, this.phys.R.QueryFilterFlags.EXCLUDE_SENSORS, groups(GROUP.PLAYER, GROUP.WORLD | GROUP.VEHICLE));
    const mv = this.cc.computedMovement(); const wasGrounded = this.grounded; this.grounded = this.cc.computedGrounded();
    const t = this.body.translation(); const nx = t.x + mv.x, ny = t.y + mv.y, nz = t.z + mv.z;
    this.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    if (this.g.params.has('cctrace') && this.moving && Math.hypot(mv.x, mv.z) < Math.hypot(des.x, des.z) * 0.3) { const n = this.cc.numComputedCollisions(); const out: string[] = []; for (let i = 0; i < n; i++) { const c: any = this.cc.computedCollision(i); const co = c?.collider; const tr = co?.translation(); out.push('n=' + [c?.normal1?.x, c?.normal1?.y, c?.normal1?.z].map((v: number) => (+v).toFixed(2)).join(',') + ' toi=' + (+c?.toi).toFixed(3) + ' col=' + (co ? co.shape.type + '@' + tr.x.toFixed(1) + ',' + tr.y.toFixed(2) + ',' + tr.z.toFixed(1) + ' parent=' + (co.parent()?.bodyType?.() ?? '-') + ' g' + co.collisionGroups().toString(16) : '?')); } console.log('[physics] cc stall des=' + des.x.toFixed(3) + ',' + des.y.toFixed(3) + ',' + des.z.toFixed(3) + ' mv=' + mv.x.toFixed(3) + ',' + mv.y.toFixed(3) + ',' + mv.z.toFixed(3) + ' grounded=' + this.cc.computedGrounded() + ' ' + out.join(' ; ')); }
    this.speedNow = Math.hypot(mv.x, mv.z) / dt; this.animSpeed += (this.speedNow - this.animSpeed) * Math.min(1, dt * 5);
    // fall tracking + damage
    if (!this.grounded) { if (!this.airborne) { this.airborne = true; this.fallStartY = t.y; } this.fallStartY = Math.max(this.fallStartY, t.y); }
    if (this.grounded && this.airborne) { this.airborne = false; const fall = this.fallStartY - ny; if (fall > 1.4) this.play('land', 0.08); if (fall > PLAYER.fallDamageFrom) { const dmg = Math.round((fall - PLAYER.fallDamageFrom) * PLAYER.fallDamagePerM + 5); this.g.events.emit('playerDamaged', { amount: dmg, cause: 'fall' }); this.g.input.rumble(0.8, 200); (this.g.registry.get('camera') as any)?.shake(0.6); } }
    if (ny < -30) this.teleport(nx, 5, nz);
    this.prev.copy(this.cur); this.cur.set(nx, ny, nz);
    void wasGrounded;
    // interact: enter nearest car
    this.target = this.findEnterable();
    if (inp.pressed('interact')) {
      const tr: any = this.g.registry.get('traffic'); const j = tr ? tr.nearestJackable(this.cur, 3.2) : -1;
      const jd = j >= 0 ? Math.hypot(tr.sim.cars[j * 12 + 5] - this.cur.x, tr.sim.cars[j * 12 + 6] - this.cur.z) : Infinity;
      const td = this.target ? this.target.curPos.distanceTo(this.cur) : Infinity;
      if (this.target && td <= jd) { inp.consume('interact'); this.beginEnter(this.target); }
      else { if (j >= 0) { inp.consume('interact'); const v = tr.toPhysical(j, 'carjack'); if (v) { v.locked = false; this.g.events.emit('crime', { type: 'carjack', pos: v.curPos.clone() }); this.g.events.emit('vehicleStolen', { vehicle: v.id, seen: true }); this.beginEnter(v); } } }
    }
  }
  postPhysics() { if (this.state === 'foot') { const t = this.body.translation(); this.cur.set(t.x, t.y, t.z); } }
  /** Any car whose body is within reach (any side): the player then walks round to the driver door. */
  findEnterable() {
    let best: Vehicle | null = null, bd = 1.9;
    for (const v of this.vs.list) {
      if (v.exploded || Math.abs(v.curPos.x - this.cur.x) > 8 || Math.abs(v.curPos.z - this.cur.z) > 8) continue;
      const lp = this.cur.clone().sub(v.curPos).applyQuaternion(v.curQuat.clone().invert()); const pr = v.model.profile;
      const dx = Math.max(0, Math.abs(lp.x) - pr.width / 2), dz = Math.max(0, Math.abs(lp.z) - pr.length / 2); const d = Math.hypot(dx, dz) - (lp.x < 0 ? 0.4 : 0);
      if (d < bd && Math.abs(lp.y) < 2.5) { bd = d; best = v; }
    }
    return best;
  }
  doorPos(v: Vehicle) { return new THREE.Vector3(-(v.model.profile.width / 2 + 0.6), 0, 0.1).applyQuaternion(v.curQuat).add(v.curPos).setY(v.curPos.y); }
  /** Walk-around path to the driver door in the car's local frame (never through the car). */
  approach: THREE.Vector3[] = []; arrived = false;
  planApproach(v: Vehicle) {
    const w = v.model.profile.width / 2 + 0.6, l = v.model.profile.length / 2 + 0.7;
    const inv = v.curQuat.clone().invert(); const lp = this.cur.clone().sub(v.curPos).applyQuaternion(inv);
    const pts: THREE.Vector3[] = []; const endZ = lp.z >= 0 ? l : -l;
    if (lp.x > -w + 0.2) {
      // not on the driver side: go round the nearest end (front or back), via the far corner if we start on the passenger side
      if (lp.x > w - 0.4 && Math.abs(lp.z) < l) pts.push(new THREE.Vector3(w, 0, endZ));
      if (Math.abs(lp.z) < l || lp.x > -w + 0.2) pts.push(new THREE.Vector3(-w, 0, endZ));
    }
    pts.push(new THREE.Vector3(-w, 0, 0.1));
    this.approach = pts; this.arrived = false;
  }
  /** Step along the approach path at jog speed; returns true at the door. Pure kinematic walk: the capsule ignores cars meanwhile. */
  walkApproach(v: Vehicle, dt: number) {
    if (this.arrived) return true;
    const tgt = this.approach[0]; if (!tgt) { this.arrived = true; return true; }
    const wp = tgt.clone().applyQuaternion(v.curQuat).add(v.curPos); const dx = wp.x - this.cur.x, dz = wp.z - this.cur.z; const d = Math.hypot(dx, dz);
    const stepLen = 4.2 * dt;
    if (d <= stepLen || this.stateT > 4) { this.cur.x = wp.x; this.cur.z = wp.z; this.approach.shift(); if (!this.approach.length || this.stateT > 4) { this.arrived = true; this.stateT = 0; return true; } }
    else { this.cur.x += dx / d * stepLen; this.cur.z += dz / d * stepLen; this.yaw = Math.atan2(dx, dz); }
    this.play('run', 0.1); return false;
  }
  ghosted = false;
  ghost(on: boolean) { this.ghosted = on; this.col.setCollisionGroups(on ? groups(GROUP.PLAYER, GROUP.WORLD) : groups(GROUP.PLAYER, GROUP.WORLD | GROUP.VEHICLE | GROUP.PED)); }
  beginEnter(v: Vehicle) {
    if (v.driver) return;
    this.vehicle = v; this.stateT = 0; this.ghost(true); this.planApproach(v);
    if (v.locked) { this.state = 'breakin'; v.alarm = 20; this.g.events.emit('crime', { type: 'carBreakIn', pos: v.curPos.clone() }); }
    else { this.state = 'entering'; this.play('enter', 0.12); }
  }
  stepStates(dt: number) {
    const v = this.vehicle!;
    if ((this.state === 'breakin' || this.state === 'entering') && !this.walkApproach(v, dt)) { this.body.setNextKinematicTranslation({ x: this.cur.x, y: this.cur.y, z: this.cur.z }); return; }
    if (this.state === 'breakin') {
      const d = this.doorPos(v); this.cur.lerp(d.setY(this.cur.y), Math.min(1, dt * 6)); this.yaw = Math.atan2(v.curPos.x - this.cur.x, v.curPos.z - this.cur.z);
      this.play('melee', 0.1);
      if (this.stateT >= PLAYER.breakIn) { v.locked = false; this.state = 'entering'; this.stateT = 0; this.arrived = true; this.play('enter', 0.1); this.g.events.emit('vehicleStolen', { vehicle: v.id, seen: false }); }
    } else if (this.state === 'entering') {
      if (this.cur_ !== 'enter') this.play('enter', 0.1);
      const d = this.doorPos(v); this.cur.lerp(d.setY(this.cur.y), Math.min(1, dt * 8)); this.yaw = Math.atan2(v.curPos.x - this.cur.x, v.curPos.z - this.cur.z);
      if (this.stateT >= PLAYER.enterTime) this.seat(v);
    } else if (this.state === 'exiting') {
      if (this.stateT >= PLAYER.exitTime) this.exitVehicleNow(false);
    }
    this.body.setNextKinematicTranslation({ x: this.cur.x, y: this.cur.y, z: this.cur.z });
  }
  seat(v: Vehicle) {
    this.state = 'driving'; this.stateT = 0; v.driver = this; v.locked = false;
    this.col.setEnabled(false);
    v.vis.root.add(this.model); this.model.position.copy(v.vis.driverSeat); this.model.rotation.set(0, 0, 0);
    this.play('drive', 0.1);
    this.g.events.emit('enteredVehicle', v);
  }
  requestExit() {
    const v = this.vehicle; if (!v || this.state !== 'driving') return;
    if (Math.abs(v.speed) * 3.6 > PLAYER.maxExitKmh) return;
    this.state = 'exiting'; this.stateT = 0; this.play('enter', 0.1);
    v.input = { throttle: 0, brake: 0, steer: 0, handbrake: true };
  }
  exitVehicleNow(instant: boolean) {
    const v = this.vehicle; if (!v) { this.state = 'foot'; return; }
    v.driver = null; v.input = { throttle: 0, brake: 0, steer: 0, handbrake: true };
    const d = this.doorPos(v);
    this.g.scene.add(this.model); this.model.position.set(0, 0, 0);
    this.vehicle = null; this.state = 'foot'; this.col.setEnabled(true); this.ghost(false);
    if (!instant) { this.body.setTranslation({ x: d.x, y: v.curPos.y + 0.2, z: d.z }, true); this.cur.set(d.x, v.curPos.y + 0.2, d.z); this.prev.copy(this.cur); }
    this.yaw = Math.atan2(this.cur.x - v.curPos.x, this.cur.z - v.curPos.z);
    this.g.events.emit('exitedVehicle', v);
  }
  update(dt: number) {
    const g = this.g; const a = g.loop?.alpha ?? 1;
    if (this.state === 'driving' && this.g.input.pressed('interact')) { this.g.input.consume('interact'); this.requestExit(); }
    this.position.lerpVectors(this.prev, this.cur, a);
    if (this.state !== 'driving' && this.state !== 'exiting') { this.model.position.copy(this.position); this.model.rotation.y = this.yaw; }
    else if (this.state === 'exiting' && this.vehicle) { /* stays seated until the door opens */ }
    // animation state
    if (this.oneShotT > 0) this.oneShotT -= dt;
    if (this.state === 'foot' && this.oneShotT <= 0) {
      if (!this.grounded && this.vy < -1.5) this.play('fall');
      // the clip follows what the player asked for, not the per-step measured speed (a one-step kerb or seam hitch used to
      // flip run/walk every few frames, which read as jitter); only a sustained block (walking into a wall) idles
      else if (this.grounded) this.play(!this.moving || this.animSpeed < 0.6 ? (this.aiming ? 'aim' : 'idle') : this.sprinting ? 'sprint' : this.walkIntent ? 'walk' : 'run');
    }
    this.mixer?.update(dt);
    g.focus.copy(this.position);
    g.state.player.pos = [this.position.x, this.position.y, this.position.z]; g.state.player.yaw = this.yaw;
    if (g.mode === 'play') this.prompts();
  }
  prompts() {
    const u = this.g.ui;
    if (this.state === 'breakin') u.hint('Breaking in… ' + Math.min(100, Math.round(this.stateT / PLAYER.breakIn * 100)) + '%');
    else if (this.state === 'driving') { const v = this.vehicle!; u.hint('Exit ' + u.key('interact') + ' · Camera ' + u.key('camera') + ' · Handbrake ' + u.key('handbrake')); }
    else if (this.state === 'foot' && this.target) u.hint((this.target.locked ? 'Break in ' : 'Enter ') + this.target.model.name + ' ' + u.key('interact'));
    else u.hint(null);
  }
  save() { return { outfit: this.g.state.player.outfit }; }
}
