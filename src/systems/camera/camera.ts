import * as THREE from 'three/webgpu';
import { WEAPONS } from '../../data/weapons';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { CAM } from '../../data/camera';
import type { PlayerSystem } from '../player/player';

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3();
/** Third-person over-the-shoulder camera with BVH collision, aim mode, car chase cam, first-person car view, shake. */
export class CameraSystem implements System {
  id = 'camera'; deps = ['player', 'world'];
  g!: Game; player!: PlayerSystem;
  yaw = Math.PI; pitch = -0.15; mode: 'title' | 'foot' | 'aim' | 'car' | 'carFP' = 'title';
  firstPerson = false; trauma = 0; t = 0; lookIdle = 0; carYawOff = 0; carPitch = -0.12;
  pos = new THREE.Vector3(); dist = CAM.foot.dist; fov = CAM.fov; fpCar: any = null; pose: { p: THREE.Vector3; l: THREE.Vector3 } | null = null;
  init(g: Game) {
    this.g = g; this.player = g.registry.get<PlayerSystem>('player')!;
    g.events.on('enteredVehicle', () => { this.carYawOff = 0; });
    // debug/screenshot pose: fixed camera position + look target (cleared with camera.pose:off)
    g.debug.action('camera.pose', (x: any, y?: number, z?: number, lx?: number, ly?: number, lz?: number) => { if (x === 'off') { this.pose = null; return 'off'; } this.pose = { p: new THREE.Vector3(+x, +y!, +z!), l: new THREE.Vector3(+lx!, +ly!, +lz!) }; return 'ok'; });
    g.debug.action('camera.overRoad', (h = 14) => { const w: any = g.registry.get('world'); const c = w.city; const f = g.focus; let best: any = null, bd = 1e9; for (const l of c.links) { if (l.speed > 2) continue; const a = c.nodes[l.a], b = c.nodes[l.b]; const d = Math.hypot((a.x + b.x) / 2 - f.x, (a.z + b.z) / 2 - f.z); if (d < bd) { bd = d; best = [a, b]; } } const [a, b] = best; this.pose = { p: new THREE.Vector3(a.x, +h, a.z), l: new THREE.Vector3(b.x, 2, b.z) }; g.events.emit('teleport', { x: (a.x + b.x) / 2, y: 0.5, z: (a.z + b.z) / 2 + 30 }); return 'ok'; });
    g.debug.action('camera.set', (yaw: number, pitch: number, fp?: string) => { this.yaw = +yaw; this.pitch = +pitch; this.firstPerson = fp === 'fp'; return 'ok'; });
    g.debug.action('camera.carOffset', (yawOff: number, pitch: number) => { this.carYawOff = +yawOff; this.carPitch = +pitch; this.lookIdle = -999; return 'ok'; });
    g.events.on('exitedVehicle', () => { this.yaw = this.player.yaw + Math.PI; });
    g.events.on('viewBookmark', (v: any) => { const q = v.q || [v.p[0], Math.max(0.3, v.p[1] - 1.6), v.p[2]]; this.g.events.emit('teleport', { x: q[0], y: q[1], z: q[2] }); this.yaw = v.yaw; this.pitch = v.pitch; this.dist = 0.5; });
  }
  shake(a: number) { this.trauma = Math.min(1, this.trauma + a * (this.g.settings.reducedMotion ? 0.2 : 1)); }
  update(dt: number) {
    const g = this.g, cam = g.camera, inp = g.input, p = this.player;
    this.t += dt;
    if (g.mode === 'title' || g.mode === 'boot') {
      const a = this.t * 0.04; cam.position.set(Math.cos(a) * 700, 170, Math.sin(a) * 700 - 300); cam.lookAt(0, 40, -300); g.focus.set(cam.position.x * 0.5, 0, cam.position.z * 0.5);
      this.mode = 'title'; return;
    }
    if (g.mode !== 'play') return;
    if (this.pose) { cam.position.copy(this.pose.p); cam.lookAt(this.pose.l); g.focus.copy(this.pose.l); return; }
    const driving = p.state === 'driving' && p.vehicle;
    if (driving && inp.pressed('camera')) this.firstPerson = !this.firstPerson;
    // melee weapons have no aim mode (0.6.1): no aim camera, crosshair or aim pose with the bat
    const held = WEAPONS[(g.registry.get('combat') as any)?.current]; p.aiming = !driving && inp.down('aim') && !held?.melee;
    this.mode = driving ? (this.firstPerson ? 'carFP' : 'car') : p.aiming ? 'aim' : 'foot';
    let targetFov = CAM.fov;
    if (this.mode === 'foot' || this.mode === 'aim') {
      this.yaw -= inp.look.x; this.pitch = THREE.MathUtils.clamp(this.pitch - inp.look.y, CAM.pitchMin, CAM.pitchMax);
      const c = this.mode === 'aim' ? CAM.aim : CAM.foot;
      targetFov = this.mode === 'aim' ? CAM.aimFov : p.sprinting ? CAM.sprintFov : CAM.fov;
      const pivot = _t.copy(p.position).setY(p.position.y + c.height);
      const back = _d.set(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const origin = pivot.clone().addScaledVector(right, c.shoulder);
      const hit = this.collide(origin, back, c.dist);
      this.dist += (Math.min(c.dist, hit) - this.dist) * Math.min(1, dt * (hit < this.dist ? 30 : 6));
      _v.copy(origin).addScaledVector(back, this.dist);
      cam.position.copy(_v);
      cam.lookAt(origin.x - back.x * 10, origin.y - back.y * 10, origin.z - back.z * 10);
    } else {
      const v = p.vehicle!; const root = v.vis.root;
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion); fwd.y = 0; fwd.normalize();
      const heading = Math.atan2(fwd.x, fwd.z);
      const kmh = Math.abs(v.speed) * 3.6;
      if (Math.abs(inp.look.x) + Math.abs(inp.look.y) > 0.0005) { this.lookIdle = 0; this.carYawOff -= inp.look.x; this.carPitch = THREE.MathUtils.clamp(this.carPitch - inp.look.y, -0.8, 0.5); }
      else { this.lookIdle += dt; if (this.lookIdle > CAM.car.recenter) { this.carYawOff *= Math.max(0, 1 - dt * 3); this.carPitch += (-0.12 - this.carPitch) * Math.min(1, dt * 2); } }
      if (this.mode === 'car') {
        targetFov = CAM.fov + Math.min(CAM.car.fovMax - CAM.fov, kmh / 12);
        const ang = heading + Math.PI + this.carYawOff + (v.speed < -1 ? Math.PI : 0) * 0;
        const pivot = root.position.clone().setY(root.position.y + CAM.car.lookH);
        const back = _d.set(Math.sin(ang) * Math.cos(this.carPitch), -Math.sin(this.carPitch) + 0.18, Math.cos(ang) * Math.cos(this.carPitch)).normalize();
        const hit = this.collide(pivot, back, CAM.car.dist);
        const want = pivot.clone().addScaledVector(back, Math.min(CAM.car.dist, hit));
        if (this.pos.distanceTo(want) > 25) this.pos.copy(want);
        this.pos.lerp(want, Math.min(1, dt * 10)); cam.position.copy(this.pos);
        cam.lookAt(pivot.x + fwd.x * 2, pivot.y + 0.3, pivot.z + fwd.z * 2);
        this.yaw = ang;
      } else {
        targetFov = CAM.fp.fov;
        const eye = new THREE.Vector3(...CAM.fp.eye).add(v.vis.driverSeat);
        root.localToWorld(eye); cam.position.copy(eye);
        // camera looks down -Z; the car faces +Z, so turn PI, then apply look offsets
        cam.quaternion.copy(root.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.carPitch + 0.06, Math.PI + this.carYawOff, 0, 'YXZ')));
      }
      this.pos.copy(cam.position);
      p.model.visible = this.mode !== 'carFP';
      const fp = this.mode === 'carFP'; for (const o of v.vis.exterior) o.visible = !fp; for (const o of v.vis.fpOnly) o.visible = fp; this.fpCar = fp ? v : null;
    }
    if (this.mode !== 'carFP') { p.model.visible = true; if (this.fpCar) { for (const o of this.fpCar.vis.exterior) o.visible = true; for (const o of this.fpCar.vis.fpOnly) o.visible = false; this.fpCar = null; } }
    // shake (trauma^2)
    if (this.trauma > 0) { const s = this.trauma * this.trauma * 0.6; cam.rotateX((Math.random() - 0.5) * s * 0.1); cam.rotateY((Math.random() - 0.5) * s * 0.1); this.trauma = Math.max(0, this.trauma - dt * 1.6); }
    this.fov += (targetFov - this.fov) * Math.min(1, dt * 6);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }
  collide(origin: THREE.Vector3, dir: THREE.Vector3, max: number) {
    const w: any = this.g.registry.get('world'); const bvh = (this.g as any).activeBVH || w?.bvh; const d = bvh?.raycast(origin, dir, max + CAM.collideMargin) ?? Infinity;
    // also keep above ground
    let m = Math.min(max, d - CAM.collideMargin);
    if (dir.y < 0) { const gd = (origin.y - 0.4) / -dir.y; m = Math.min(m, gd); }
    return Math.max(0.4, m);
  }
}
