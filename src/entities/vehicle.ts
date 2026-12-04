import * as THREE from 'three/webgpu';
import type RAPIER from '@dimforge/rapier3d-compat';
import { buildCar, CarVisual } from '../render/carmesh';
import { ModelInfo, DAMAGE } from '../data/vehicles';
import { GROUP, groups, Physics } from '../physics/physics';

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean }
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

/** A drivable car: Rapier ray-cast vehicle with arcade assists + procedural visual. */
export class Vehicle {
  static nextId = 1;
  id = Vehicle.nextId++;
  vis: CarVisual;
  body: RAPIER.RigidBody; collider: RAPIER.Collider; ctrl: RAPIER.DynamicRayCastVehicleController;
  input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  driver: any = null; locked = true; alarm = 0;
  health = 1000; paint: number;
  steerAngle = 0; speed = 0; /** signed forward speed m/s */
  prevPos = new THREE.Vector3(); curPos = new THREE.Vector3(); prevQuat = new THREE.Quaternion(); curQuat = new THREE.Quaternion();
  flippedT = 0; reversing = false; wheelSpin = [0, 0, 0, 0];
  slip = 0; /** lateral slip m/s (drift indicator) */
  fireT = 0; exploded = false; siren = false; detached = new Set<string>(); lean = 0; lastHit = 0;
  get isBike() { return !!this.model.profile.bike; }
  /** per-vehicle copy so garage upgrades can change it */
  handling: any; owned = false; mods: any = null; spawnT = 0; simT = 0; lastVel = { x: 0, y: 0, z: 0 }; teleported = false;
  constructor(public phys: Physics, public model: ModelInfo, pos: THREE.Vector3, yaw: number, paint?: number) {
    const R = phys.R, h = model.handling, p = model.profile;
    this.handling = { ...model.handling };
    this.paint = paint ?? model.paints[0];
    this.vis = buildCar(p, this.paint, model.extras || []);
    // spawn with the wheels just touching the ground (callers pass ground level 0..0.3): no drop, no landing damage
    const ground = pos.y <= 0.35 ? 0 : pos.y - 0.3; this.spawnT = performance.now();
    const rb = R.RigidBodyDesc.dynamic().setTranslation(pos.x, ground + 0.27 - p.rideH, pos.z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.6).setCanSleep(true);
    this.body = phys.world.createRigidBody(rb);
    const cd = R.ColliderDesc.cuboid(p.width / 2 - 0.04, 0.38, p.length / 2 - 0.02).setTranslation(0, 0.72, 0)
      .setMassProperties(h.mass, { x: 0, y: 0.35, z: 0.05 }, { x: h.mass * 0.9, y: h.mass * 1.1, z: h.mass * 0.35 }, { x: 0, y: 0, z: 0, w: 1 })
      .setFriction(0.4).setRestitution(0.05).setCollisionGroups(groups(GROUP.VEHICLE, 0xffff)).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS | R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(h.mass * 6);
    this.collider = phys.world.createCollider(cd, this.body);
    phys.surfaces.set(this.collider.handle, 'metal');
    (this.collider as any).userData = { vehicle: this };
    const c = this.ctrl = phys.world.createVehicleController(this.body);
    (c as any).setIndexForwardAxis = 2;
    const conn = p.rideH + p.wheelR + 0.08;
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      c.addWheel({ x: sx * p.track / 2, y: conn, z: sz * p.wheelBase / 2 }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.32, p.wheelR);
    }
    for (let i = 0; i < 4; i++) {
      c.setWheelSuspensionStiffness(i, h.suspension); c.setWheelSuspensionCompression(i, 2.6); c.setWheelSuspensionRelaxation(i, 3.2);
      c.setWheelMaxSuspensionTravel(i, 0.3); c.setWheelMaxSuspensionForce(i, h.mass * 40); c.setWheelFrictionSlip(i, h.grip); c.setWheelSideFrictionStiffness(i, 1);
    }
    this.readBack(); this.prevPos.copy(this.curPos); this.prevQuat.copy(this.curQuat);
  }
  get position() { return this.curPos; }
  forward(out = new THREE.Vector3()) { return out.set(0, 0, 1).applyQuaternion(this.curQuat); }
  /** Apply driver input + arcade assists, then let Rapier integrate. */
  fixedUpdate(dt: number) {
    this.simT += dt;
    const h = this.handling, c = this.ctrl, inp = this.input;
    const lv = this.body.linvel(); const rot = this.body.rotation();
    _q.set(rot.x, rot.y, rot.z, rot.w);
    const fwd = _v.set(0, 0, 1).applyQuaternion(_q);
    const fwdSpeed = lv.x * fwd.x + lv.y * fwd.y + lv.z * fwd.z;
    this.speed = fwdSpeed;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(_q);
    this.slip = lv.x * right.x + lv.z * right.z;
    const kmh = Math.abs(fwdSpeed) * 3.6;
    // steering: less lock at speed, plus auto-countersteer when the rear steps out
    const lock = h.steer * (1 - Math.min(0.65, kmh / 260));
    let target = -inp.steer * lock;
    if (Math.abs(fwdSpeed) > 4) target += THREE.MathUtils.clamp(-this.slip / Math.max(6, Math.abs(fwdSpeed)) * 0.9, -0.25, 0.25) * Math.sign(fwdSpeed);
    this.steerAngle += (target - this.steerAngle) * Math.min(1, dt * 8);
    c.setWheelSteering(0, this.steerAngle); c.setWheelSteering(1, this.steerAngle);
    // throttle / brake / reverse
    let engine = 0, brake = 0;
    if (inp.throttle > 0.05) { engine = inp.throttle; this.reversing = false; }
    if (inp.brake > 0.05) {
      if (fwdSpeed > 1 && !this.reversing) brake = inp.brake;
      else { this.reversing = true; engine = -inp.brake * 0.55; }
    }
    if (inp.throttle > 0.05 && fwdSpeed < -1) { brake = inp.throttle; engine = 0; }
    const top = h.topSpeed / 3.6;
    const limiter = engine > 0 ? Math.max(0, 1 - Math.pow(Math.max(0, fwdSpeed) / top, 3)) : engine < 0 ? Math.max(0, 1 - Math.max(0, -fwdSpeed) / 9) : 1;
    const force = engine * h.power * limiter;
    // all-wheel feel: 70% rear, 30% front for an arcade-friendly launch
    c.setWheelEngineForce(0, force * 0.3 / 2); c.setWheelEngineForce(1, force * 0.3 / 2);
    c.setWheelEngineForce(2, force * 0.7 / 2); c.setWheelEngineForce(3, force * 0.7 / 2);
    const coast = engine === 0 && brake === 0 ? 0.6 : 0;
    for (let i = 0; i < 4; i++) c.setWheelBrake(i, brake * h.brake * 0.6 + coast);
    // handbrake: rear brakes + low rear grip = drift
    const hb = inp.handbrake;
    c.setWheelFrictionSlip(2, hb ? h.grip * 0.32 : h.grip); c.setWheelFrictionSlip(3, hb ? h.grip * 0.32 : h.grip);
    if (hb) { c.setWheelBrake(2, h.brake * 0.35); c.setWheelBrake(3, h.brake * 0.35); }
    c.setWheelFrictionSlip(0, h.grip * 1.05); c.setWheelFrictionSlip(1, h.grip * 1.05);
    // aerodynamic drag + downforce
    const v2 = lv.x * lv.x + lv.z * lv.z;
    if (v2 > 1) { const k = h.drag * Math.sqrt(v2) * dt; this.body.applyImpulse({ x: -lv.x * k, y: -Math.sqrt(v2) * h.mass * 0.0025 * dt * 60 * 0.1, z: -lv.z * k }, true); }
    c.updateVehicle(dt, undefined, groups(GROUP.VEHICLE, GROUP.WORLD | GROUP.VEHICLE | GROUP.DEBRIS), (col) => col.handle !== this.collider.handle);
    // anti-flip: torque the chassis back upright, stronger when airborne-tilted
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(_q);
    const tilt = Math.acos(THREE.MathUtils.clamp(up.y, -1, 1));
    if (tilt > 0.35) {
      const axis = new THREE.Vector3().crossVectors(up, _up); if (axis.lengthSq() > 1e-6) axis.normalize();
      const k = h.mass * 0.9 * Math.min(1.5, tilt) * dt * 6;
      this.body.applyTorqueImpulse({ x: axis.x * k, y: 0, z: axis.z * k }, true);
    }
    // upright recovery when stuck on the roof/side and slow
    if (up.y < 0.3 && v2 < 4) this.flippedT += dt; else this.flippedT = 0;
    if (this.flippedT > 1.5 && !this.exploded) this.reset();
    if (this.exploded) { for (let i = 0; i < 4; i++) { c.setWheelEngineForce(i, 0); c.setWheelBrake(i, 2); } }
    // bikes: strong upright assist (lean is visual only)
    if (this.isBike && tilt > 0.05) { const axis = new THREE.Vector3().crossVectors(up, _up); if (axis.lengthSq() > 1e-6) { axis.normalize(); const k = h.mass * 2.5 * tilt * dt * 20; this.body.applyTorqueImpulse({ x: axis.x * k, y: 0, z: axis.z * k }, true); } }
    if (this.health <= DAMAGE.fireBelow && !this.exploded) { this.fireT += dt; }
  }
  /** Flip/stuck reset: put the car back on its wheels where it is. */
  reset() {
    const t = this.body.translation(); const yaw = Math.atan2(this.forward().x, this.forward().z);
    this.body.setTranslation({ x: t.x, y: t.y + 1.2, z: t.z }, true); this.teleported = true;
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.flippedT = 0;
  }
  readBack() {
    this.prevPos.copy(this.curPos); this.prevQuat.copy(this.curQuat);
    const t = this.body.translation(), r = this.body.rotation();
    this.curPos.set(t.x, t.y, t.z); this.curQuat.set(r.x, r.y, r.z, r.w);
  }
  /** Interpolated visual update at render rate. */
  render(alpha: number, dt: number) {
    const v = this.vis;
    v.root.position.lerpVectors(this.prevPos, this.curPos, alpha);
    v.root.quaternion.slerpQuaternions(this.prevQuat, this.curQuat, alpha);
    const c = this.ctrl; const p = this.model.profile;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i]; const conn = c.wheelChassisConnectionPointCs(i); const susp = c.wheelSuspensionLength(i) ?? 0.3;
      if (conn) w.position.set(conn.x, conn.y - susp, conn.z);
      w.rotation.y = i < 2 ? this.steerAngle : 0; if (this.isBike) w.position.x = 0;
      this.wheelSpin[i] += (this.speed / p.wheelR) * dt; (w as any).spin.rotation.x = this.wheelSpin[i];
    }
    if (this.isBike) { this.lean += ((-this.steerAngle * Math.min(1, Math.abs(this.speed) / 12)) * 1.1 - this.lean) * Math.min(1, dt * 6); v.body.rotation.z = this.lean; }
    if (this.siren) v.siren.value = Math.sin(performance.now() / 90) > 0 ? 1 : 0; else v.siren.value = 0;
    v.brake.value = this.input.brake > 0.05 && this.speed > 0.5 ? 1 : this.reversing && this.input.brake > 0.05 ? 0.6 : 0;
  }
  /** Apply crash damage from a contact force. Returns the damage dealt. */
  damage(force: number) {
    if (this.exploded) return 0;
    if (this.simT < 1.2) { const lv = this.body.linvel(); if (Math.hypot(lv.x, lv.y, lv.z) < 4) return 0; } // settling bumps right after spawn
    // contact force -> damage, capped per impact so one crash never wrecks a healthy car outright
    const dmg = Math.min(320, Math.max(0, force - this.handling.mass * 12) * DAMAGE.impactScale * 0.15 / Math.max(0.6, this.handling.mass / 1500));
    if (dmg < 1) return 0;
    this.health = Math.max(0, this.health - dmg); this.lastHit = performance.now();
    // scratches: paint loses its gloss as it takes damage
    (this.vis.paint as any).roughness = 0.32 + 0.5 * (1 - this.health / 1000); (this.vis.paint as any).clearcoat = Math.max(0, this.health / 1000);
    return dmg;
  }
  detach(part: string) { const o = this.vis.parts[part]; if (!o || this.detached.has(part) || !o.parent) return null; this.detached.add(part); const wp = new THREE.Vector3(); o.getWorldPosition(wp); o.parent.remove(o); return { obj: o, pos: wp }; }
  dispose(scene: THREE.Object3D) { scene.remove(this.vis.root); try { this.phys.world.removeVehicleController(this.ctrl); } catch {} this.phys.world.removeRigidBody(this.body); }
}
