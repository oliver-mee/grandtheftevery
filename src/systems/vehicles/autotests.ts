import * as THREE from 'three/webgpu';
import type { Ctx } from '../../core/debug';
import type { Game } from '../../core/game';
import type { VehicleSystem } from './vehicles';
import type { PlayerSystem } from '../player/player';
import type { CameraSystem } from '../camera/camera';
import { shortestPath, lanePolyline } from '../../world/roadpath';
import { laneOffsetBetween } from '../../world/world';
import { Autopilot } from './autopilot';
import { mulberry32 } from '../../core/rng';

const island = (g: Game) => { const w: any = g.registry.get('world'); const n = w.city.nodes[w.city.nodes.length - 1]; return { x: n.x, z: 2760 }; };
const sys = (g: Game) => ({ vs: g.registry.get<VehicleSystem>('vehicles')!, pl: g.registry.get<PlayerSystem>('player')!, cam: g.registry.get<CameraSystem>('camera')! });
function hold(g: Game, codes: string[], on: boolean) { for (const c of codes) { if (on) g.input.keys.add(c); else g.input.keys.delete(c); } g.input.lastDevice = 'kbm'; }
const step = (g: Game, s: number) => g.loop.step(s);
function freshCar(g: Game, x: number, z: number, yaw = 0) { const v = sys(g).vs.spawn('coastline', new THREE.Vector3(x, 0.3, z), yaw); v.locked = false; step(g, 1); return v; }
function cleanup(g: Game) { const { vs, pl } = sys(g); if (pl.state !== 'foot') pl.exitVehicleNow(true); for (const v of [...vs.list]) vs.remove(v); hold(g, ['KeyW', 'ShiftLeft', 'KeyF', 'Space', 'KeyV'], false); g.input.poll(); }

async function cornerDrive(g: any, withTraffic: boolean) {
    // corner-to-corner drive by a brisk test driver (up to 110 km/h, slows for corners and traffic); PRD target 4.5-5.5 min
    cleanup(g); const w: any = g.registry.get('world'); const c = w.city;
    const near = (x: number, z: number) => c.nodes.reduce((b: any, n: any) => (Math.hypot(n.x - x, n.z - z) < Math.hypot(b.x - x, b.z - z) ? n : b)).id;
    const pts = lanePolyline(c, shortestPath(c, near(-2000, -2000), near(2000, 2000)), 1.9, (a: number, b: number) => laneOffsetBetween(c, w.parkSide, a, b));
    const yaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    const v = sys(g).vs.spawn('coastline', new THREE.Vector3(pts[0][0], 0.3, pts[0][1]), yaw); v.locked = false;
    const ap = new Autopilot(v, pts, 110); let t = 0;
    // with traffic: the test driver brakes for simulated cars ahead in its lane
    const tr: any = g.registry.get('traffic'); const pl: any = g.registry.get('player');
    // empty roads: clear the simulation and pause traffic + pedestrians for the run (restored below)
    const paused: string[] = []; if (!withTraffic) for (const id of ['traffic', 'peds']) if (!g.registry.disabled.has(id) && g.registry.get(id)) { g.registry.disabled.add(id); paused.push(id); }
    // deterministic run: start from empty traffic with a fixed spawn seed
    if (tr) { tr.sim.cars.fill(0); tr.sim.peds.fill(0); tr.rng = mulberry32(42); tr.spawnT = 0; for (const k of tr.kin || []) { try { k.body.setTranslation({ x: 0, y: -60, z: 0 }, true); k.car = -1; } catch {} } }
    g.state.world.time = 12; g.state.world.weather = 'clear'; const wanted: any = g.registry.get('wanted'); if (wanted) { wanted.heat = 0; wanted.updateStars(); wanted.clearCops(); }
    for (const veh of [...(g.registry.get('vehicles') as any).list]) if (veh !== v) (g.registry.get('vehicles') as any).remove(veh);
    ap.ahead = (veh) => { if (!tr || !withTraffic) return 1e9; const C = tr.sim.cars; const f = veh.forward(); let best = 1e9; for (let i = 0; i < 64; i++) { const o = i * 12; if (!C[o + 8]) continue; const dx = C[o + 5] - veh.curPos.x, dz = C[o + 6] - veh.curPos.z; const a = dx * f.x + dz * f.z, lat = Math.abs(-dx * f.z + dz * f.x); const same = Math.sin(C[o + 7]) * f.x + Math.cos(C[o + 7]) * f.z > 0.3; void same; if (a > 0 && a < 70 && lat < 2.2 && a < best) best = a; } return best; };
    let slow = 0, stopped = 0, stopRun = 0, stopLogged = false; while (!ap.done && t < 600) { if (pl) { g.focus.copy(v.curPos); } ap.step(); step(g, 1 / 60); t += 1 / 60; const sp = Math.hypot(v.body.linvel().x, v.body.linvel().z); if (sp < 1) { stopped += 1 / 60; stopRun += 1 / 60; if (stopRun > 2 && !stopLogged) { stopLogged = true; const ph: any = g.registry.get('physics'); const touch: string[] = []; ph.world.contactPairsWith(v.collider, (c: any) => { const t2 = c.translation(); const pb = c.parent(); touch.push((pb ? (pb.isFixed() ? 'fixed' : pb.isKinematic() ? 'kin' : 'dyn') : 'nobody') + '@' + t2.x.toFixed(1) + ',' + t2.y.toFixed(1) + ',' + t2.z.toFixed(1) + ' shape' + c.shape.type); }); const tg = (ap as any).pts?.[(ap as any).i]; console.log('DRIVE stuck at ' + v.curPos.x.toFixed(1) + ',' + v.curPos.y.toFixed(2) + ',' + v.curPos.z.toFixed(1) + ' t=' + t.toFixed(0) + ' wp=' + (ap as any).i + ' target=' + (tg ? tg.map((n: number) => n.toFixed(0)).join(',') : '?') + ' in=' + JSON.stringify(v.input) + ' touching ' + touch.join(' | ')); } } else { stopRun = 0; stopLogged = false; if (sp < 15) slow += 1 / 60; } }
    console.log('DRIVE stopped ' + stopped.toFixed(0) + ' s, under 54 km/h ' + slow.toFixed(0) + ' s');
    const min = t / 60; (g as any).lastDriveMinutes = min; console.log('DRIVE corner-to-corner ' + min.toFixed(2) + ' min over ' + pts.length + ' points');
    for (const id of paused) g.registry.disabled.delete(id);
    cleanup(g);
    return { done: ap.done, min };
}

export const DRIVE_TESTS: Record<string, (c: Ctx) => Promise<void>> = {
  async player_speeds({ g, near }) {
    const { pl, cam } = sys(g); const I = island(g); cleanup(g);
    pl.teleport(I.x, 0.5, I.z); cam.yaw = Math.PI; step(g, 0.5);
    const measure = () => { step(g, 0.6); const a = pl.cur.clone(); step(g, 0.5); return Math.hypot(pl.cur.x - a.x, pl.cur.z - a.z) / 0.5; };
    hold(g, ['KeyW'], true); g.input.poll(); near(measure(), 5, 0.5, 'run speed');
    hold(g, ['ShiftLeft'], true); g.input.poll(); near(measure(), 7.5, 0.6, 'sprint speed');
    hold(g, ['KeyW', 'ShiftLeft'], false); g.input.poll();
    const nav: any = navigator, orig = nav.getGamepads; const pad: any = { connected: true, axes: [0, -0.45, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    nav.getGamepads = () => [pad]; try { g.input.poll(); near(measure(), 1.8, 0.35, 'walk speed (half stick)'); } finally { nav.getGamepads = orig; pad.axes[1] = 0; g.input.poll(); }
    cleanup(g);
  },
  async jump({ g, near }) {
    const { pl } = sys(g); const I = island(g); cleanup(g); pl.teleport(I.x + 20, 0.5, I.z); step(g, 1);
    const y0 = pl.cur.y; g.input.inject('Space'); g.input.poll(); let top = y0;
    for (let i = 0; i < 80; i++) { step(g, 1 / 60); top = Math.max(top, pl.cur.y); }
    near(top - y0, 1.2, 0.2, 'jump height');
  },
  async fall_damage({ g, assert }) {
    const { pl } = sys(g); const I = island(g); cleanup(g); let got: any = null; const off = g.events.on('playerDamaged', (d: any) => got = d);
    pl.teleport(I.x - 20, 3.5, I.z); step(g, 2); assert(!got, 'damage from a 3 m fall');
    pl.teleport(I.x - 20, 12, I.z); step(g, 3); off(); assert(got && got.amount > 0 && got.cause === 'fall', 'no fall damage from 12 m');
  },
  async enter_exit({ g, assert }) {
    const { pl, vs } = sys(g); const I = island(g); cleanup(g);
    const v = freshCar(g, I.x, I.z + 40, 0); pl.teleport(I.x - 1.6, 0.5, I.z + 40); step(g, 0.3);
    g.input.inject('KeyF'); g.input.poll(); step(g, 0.1); assert(pl.state === 'entering', 'did not start entering (' + pl.state + ')');
    step(g, 1); assert(pl.state === 'driving' && pl.vehicle === v, 'not driving after enter');
    g.input.inject('KeyF'); g.input.poll(); pl.update(0); step(g, 1); assert(pl.state === 'foot', 'did not exit (' + pl.state + ')');
    assert(pl.cur.distanceTo(v.curPos) < 3.5, 'exited too far from car');
    const locked = vs.spawn('coastline', new THREE.Vector3(I.x + 30, 0.3, I.z + 40), 0); locked.locked = true; step(g, 1);
    pl.teleport(I.x + 30 - 1.6, 0.5, I.z + 40); step(g, 0.2); g.input.inject('KeyF'); g.input.poll(); step(g, 0.5);
    assert(pl.state === 'breakin', 'locked car: no break-in (' + pl.state + ')');
    step(g, 1.5); assert(pl.state === 'driving', 'break-in did not finish in time');
    cleanup(g);
  },
  /** Oliver's v0.5 bug: entering launched the car across the map. 10 cars in different states, entered from every side:
   * the car may not move more than 0.5 m and may not take damage. */
  async enter_ten_cars({ g, assert }) {
    const { pl, vs } = sys(g); const I = island(g); cleanup(g);
    const tr: any = g.registry.get('traffic'); const cl: any = g.registry.get('citylife');
    const cases: { name: string; make: () => any; side: [number, number] }[] = [
      { name: 'driver side', make: () => freshCar(g, I.x - 80, I.z + 60), side: [-1.6, 0] },
      { name: 'passenger side', make: () => freshCar(g, I.x - 60, I.z + 60), side: [1.7, 0.2] },
      { name: 'front', make: () => freshCar(g, I.x - 40, I.z + 60), side: [0.3, 3.2] },
      { name: 'behind', make: () => freshCar(g, I.x - 20, I.z + 60), side: [-0.2, -3.2] },
      { name: 'locked, passenger side', make: () => { const v = freshCar(g, I.x, I.z + 60); v.locked = true; return v; }, side: [1.7, -0.3] },
      { name: 'heavy SUV, passenger side', make: () => { const v = vs.spawn('mangrove', new THREE.Vector3(I.x + 20, 0.3, I.z + 60), 0.7); v.locked = false; step(g, 1); return v; }, side: [1.9, 0] },
      { name: 'motorbike', make: () => { const v = vs.spawn('wasp', new THREE.Vector3(I.x + 40, 0.3, I.z + 60), -0.4); v.locked = false; step(g, 1); return v; }, side: [1.0, 0.3] },
      { name: 'damaged, front', make: () => { const v = freshCar(g, I.x + 60, I.z + 60, 2.2); v.health = 420; return v; }, side: [0, 3.4] },
      { name: 'parked filler', make: () => { let best: any = null, bd = 1e9; for (const id in cl.parkedMeshes) for (const p of cl.parkedMeshes[id].list) { if (p.taken) continue; const d = Math.hypot(p.x - 150, p.z + 150); if (d < bd) { bd = d; best = p; } } pl.teleport(best.x + 4, 0.5, best.z + 4); const v = cl.takeParked(best); step(g, 1.5); return v; }, side: [1.7, 0] },
      { name: 'carjacked traffic car', make: () => { pl.teleport(150, 0.5, -150); for (let k = 0; k < 30; k++) tr.spawnCar(true); step(g, 1); const C = tr.sim.cars; let best = -1, bd = 1e9; for (let i = 0; i < 64; i++) { const o = i * 12; if (!C[o + 8]) continue; const d = Math.hypot(C[o + 5] - 150, C[o + 6] + 150); if (d < bd) { bd = d; best = i; } } const v = tr.toPhysical(best, 'carjack'); step(g, 1.5); return v; }, side: [-1.7, 0] },
    ];
    const fails: string[] = [];
    for (const c of cases) {
      const v = c.make(); if (!v) { fails.push(c.name + ': no car'); continue; }
      v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); step(g, 0.5);
      const off = new THREE.Vector3(c.side[0], 0, c.side[1]).applyQuaternion(v.curQuat).add(v.curPos);
      pl.teleport(off.x, v.curPos.y + 0.5, off.z); step(g, 0.2);
      const p0 = v.curPos.clone(), h0 = v.health; let maxD = 0;
      g.input.inject('KeyF'); g.input.poll();
      for (let i = 0; i < 60 * 7 && pl.state !== 'driving'; i++) { step(g, 1 / 60); maxD = Math.max(maxD, v.curPos.distanceTo(p0)); }
      const entered = pl.state === 'driving' && pl.vehicle === v;
      for (let i = 0; i < 60; i++) { step(g, 1 / 60); maxD = Math.max(maxD, v.curPos.distanceTo(p0)); }
      if (!entered) fails.push(c.name + ': did not get in (' + pl.state + ')');
      if (maxD >= 0.5) fails.push(c.name + ': car moved ' + maxD.toFixed(2) + ' m');
      if (v.health < h0) fails.push(c.name + ': car took ' + (h0 - v.health).toFixed(0) + ' damage');
      if (pl.state !== 'foot') pl.exitVehicleNow(true); vs.remove(v); step(g, 0.1);
    }
    cleanup(g);
    assert(!fails.length, fails.join('; '));
  },
  /** Oliver's v0.5 bug: car paint went black up close (WebGL, Mac). Close-up render of a real car at day and night on
   * the Medium post chain: the car body must not be mostly black. */
  async car_closeup_not_black({ g, assert, frames }) {
    const { vs } = sys(g); const I = island(g); cleanup(g); const cam: any = g.registry.get('camera');
    const prevPreset = g.render.presetKey; const prevT = g.state.world.time;
    const v = vs.spawn('coastline', new THREE.Vector3(I.x, 0.3, I.z + 20), 0, 0x3ad6ff); v.locked = false; step(g, 1);
    const fails: string[] = []; const out: string[] = [];
    try {
      for (const [preset, hour] of [['medium', 13], ['medium', 22], ['low', 22]] as [string, number][]) {
        g.render.applyPreset(preset); g.state.world.time = hour;
        const p = v.curPos; cam.pose = { p: new THREE.Vector3(p.x + 3, p.y + 1.3, p.z + 1.6), l: new THREE.Vector3(p.x, p.y + 0.55, p.z) };
        await frames(8);
        g.render.render(0); const src = g.render.renderer.domElement as HTMLCanvasElement;
        const c = document.createElement('canvas'); c.width = 96; c.height = 54; const x = c.getContext('2d')!; x.drawImage(src, 0, 0, 96, 54);
        const d = x.getImageData(24, 22, 48, 20).data; let black = 0, sum = 0; const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += l; if (l < 4) black++; }
        out.push(preset + '@' + hour + 'h: mean ' + (sum / n).toFixed(0) + ', black ' + Math.round(black / n * 100) + '%');
        if (black / n > 0.35 || sum / n < 6) fails.push(preset + ' at ' + hour + 'h: car region ' + Math.round(black / n * 100) + '% black, mean luminance ' + (sum / n).toFixed(1));
      }
    } finally { cam.pose = null; g.render.applyPreset(prevPreset); g.state.world.time = prevT; vs.remove(v); cleanup(g); }
    console.log('[autotest] car close-up ' + out.join(' · '));
    assert(!fails.length, fails.join('; '));
  },
  async car_drive({ g, assert }) {
    const I = island(g); cleanup(g); const v = freshCar(g, I.x - 60, I.z - 150, 0);
    const z0 = v.curPos.z; v.input = { throttle: 1, brake: 0, steer: 0, handbrake: false }; step(g, 4);
    assert(v.speed > 15, 'did not accelerate (' + (v.speed * 3.6).toFixed(0) + ' km/h)'); assert(v.curPos.z > z0 + 20, 'moved the wrong way');
    v.input = { throttle: 0, brake: 1, steer: 0, handbrake: false }; let stopped = false; for (let i = 0; i < 300 && !stopped; i++) { step(g, 1 / 60); if (v.speed < 0.5) stopped = true; }
    assert(stopped, 'did not brake to a stop');
    step(g, 3); assert(v.speed < -1.5, 'did not reverse (' + v.speed.toFixed(2) + ' m/s)');
    v.input = { throttle: 0, brake: 0, steer: 0, handbrake: true }; step(g, 1.5);
    cleanup(g);
  },
  async drift({ g, assert }) {
    const I = island(g); cleanup(g); const v = freshCar(g, I.x - 120, I.z - 200, 0);
    v.input = { throttle: 1, brake: 0, steer: 0, handbrake: false }; for (let i = 0; i < 600 && v.speed < 19; i++) step(g, 1 / 60);
    v.input = { throttle: 0.6, brake: 0, steer: 1, handbrake: true }; let maxSlip = 0;
    for (let i = 0; i < 70; i++) { step(g, 1 / 60); maxSlip = Math.max(maxSlip, Math.abs(v.slip)); }
    assert(maxSlip > 2.5, 'no drift (max slip ' + maxSlip.toFixed(2) + ' m/s)');
    cleanup(g);
  },
  async flip_recovery({ g, assert }) {
    const I = island(g); cleanup(g); const v = freshCar(g, I.x + 80, I.z, 0);
    v.body.setTranslation({ x: I.x + 80, y: 2.5, z: I.z }, true); v.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true); v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    step(g, 5); const up = new THREE.Vector3(0, 1, 0).applyQuaternion(v.curQuat);
    assert(up.y > 0.8, 'car not back on its wheels (up.y=' + up.y.toFixed(2) + ')'); cleanup(g);
  },
  async no_tunnelling({ g, assert }) {
    const I = island(g); cleanup(g); const ph: any = g.registry.get('physics');
    const wallZ = I.z + 60; const wall = ph.addStaticBox(I.x - 150, 3, wallZ, 8, 3, 0.25, 'concrete');
    const v = freshCar(g, I.x - 150, I.z, 0);
    v.body.setLinvel({ x: 0, y: 0, z: 200 / 3.6 }, true); v.input = { throttle: 1, brake: 0, steer: 0, handbrake: false };
    let maxZ = -Infinity; for (let i = 0; i < 120; i++) { step(g, 1 / 60); maxZ = Math.max(maxZ, v.curPos.z); }
    ph.world.removeCollider(wall, false);
    // raycast check: from start to furthest point the car reached, the wall is still in front
    assert(maxZ < wallZ, 'car passed through the wall at 200 km/h (z=' + maxZ.toFixed(2) + ', wall ' + wallZ + ')');
    cleanup(g);
  },
  async car_cameras({ g, assert, frames }) {
    const { pl, cam } = sys(g); const I = island(g); cleanup(g);
    const v = freshCar(g, I.x, I.z - 60, 0); pl.seat(v); pl.vehicle = v; cam.firstPerson = false;
    await frames(2); assert(cam.mode === 'car', 'chase cam not active (' + cam.mode + ')');
    g.input.inject('KeyV'); await frames(2); assert(cam.mode === 'carFP', 'first-person car view did not toggle');
    g.input.inject('KeyV'); await frames(2); assert(cam.mode === 'car', 'did not toggle back');
    cleanup(g);
  },
  async camera_collision({ g, assert, frames }) {
    const { pl, cam } = sys(g); cleanup(g); const w: any = g.registry.get('world');
    const lot = w.city.lots.find((l: any) => l.h > 20 && l.w > 20);
    pl.teleport(lot.x, 0.5, lot.z + lot.d / 2 + 1.2); cam.yaw = 0; cam.pitch = -0.1; await frames(4);
    // yaw 0 puts the camera on the +z side... flip so it is pushed into the building (-z side)
    cam.yaw = Math.PI; await frames(6);
    assert(cam.dist < 2, 'camera went inside the building (dist ' + cam.dist.toFixed(2) + ')');
  },
  /** PRD acceptance: corner-to-corner drive by a brisk test driver (up to 110 km/h, slows for corners), target 4.5-5.5 min.
   * Measured on empty roads so the number is deterministic; traffic makes it chaotic (red lights, crashes), see drive_traffic. */
  async drive_time({ g, assert }) {
    const r = await cornerDrive(g, false);
    assert(r.done, 'test driver did not reach the far corner');
    assert(r.min >= 4 && r.min <= 6, 'corner-to-corner drive ' + r.min.toFixed(2) + ' min (band 4-6, target 4.5-5.5)');
  },
  /** Same drive through live traffic: the driver brakes for cars ahead and must still get across the city. */
  async drive_traffic({ g, assert }) {
    const r = await cornerDrive(g, true);
    assert(r.done, 'test driver did not get across the city through traffic within 10 min (' + r.min.toFixed(2) + ' min)');
  },
  async bench({ g, assert, wait }) {
    cleanup(g); const b: any = g.registry.get('bench'); b.start(3);
    for (let i = 0; i < 900 && !b.result; i++) await wait(100);
    assert(b.result && b.result.avgFps > 0 && b.result.low1Fps > 0, 'bench did not report');
    document.getElementById('bench-result')?.remove(); cleanup(g);
  },
};
