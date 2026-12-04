import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { shortestPath, lanePolyline } from '../../world/roadpath';
import { laneOffsetBetween } from '../../world/world';
import { Autopilot } from '../vehicles/autopilot';
import type { VehicleSystem } from '../vehicles/vehicles';
import type { PlayerSystem } from '../player/player';
import { h } from '../../ui/ui';

/** &bench: fixed 60-second drive at a fixed time of day; reports average + 1% low FPS and per-pass CPU frame time. */
export class BenchSystem implements System {
  id = 'bench'; deps = ['vehicles', 'player', 'camera'];
  g!: Game; running = false; t = 0; dur = 60; frames: number[] = []; passes = { update: 0, physics: 0, render: 0 }; ap: Autopilot | null = null;
  result: any = null;
  init(g: Game) {
    this.g = g;
    g.debug.action('bench.start', (secs = 60) => { this.start(Number(secs)); return 'started'; });
    g.debug.action('bench.result', () => this.result);
    g.debug.action('drive.probe', (secs = 300) => { const w: any = g.registry.get('world'); const c = w.city; const near = (x: number, z: number) => c.nodes.reduce((b: any, n: any) => (Math.hypot(n.x - x, n.z - z) < Math.hypot(b.x - x, b.z - z) ? n : b)).id; const pts = lanePolyline(c, shortestPath(c, near(-1500, -1500), near(1500, 1500))); const vs = g.registry.get<VehicleSystem>('vehicles')!; const v = vs.spawn('coastline', new THREE.Vector3(pts[0][0], 0.3, pts[0][1]), Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])); const ap = new Autopilot(v, pts, 90); const log: any[] = []; const tr: any = g.registry.get('traffic');
      ap.ahead = (veh) => { const C = tr.sim.cars; const f = veh.forward(); let best = 1e9; for (let i = 0; i < 64; i++) { const o = i * 12; if (!C[o + 8]) continue; const dx = C[o + 5] - veh.curPos.x, dz = C[o + 6] - veh.curPos.z; const a = dx * f.x + dz * f.z, lat = Math.abs(-dx * f.z + dz * f.x); const same = Math.sin(C[o + 7]) * f.x + Math.cos(C[o + 7]) * f.z > 0.3; void same; if (a > 0 && a < 70 && lat < 2.2 && a < best) best = a; } return best; }; for (let t = 0; t < +secs; t += 1 / 60) { g.focus.copy(v.curPos); ap.step(); g.loop.step(1 / 60); if (Math.abs(t % 10) < 1 / 60) log.push([Math.round(t), +v.curPos.x.toFixed(0), +v.curPos.y.toFixed(1), +v.curPos.z.toFixed(0), +(v.speed * 3.6).toFixed(0), ap.i, v.health]); if (ap.done) { log.push(['done', t]); break; } } return log; });
    g.events.on('gameStarted', () => { if (g.params.has('bench')) this.start(Number(g.params.get('bench')) || 60); });
  }
  start(secs: number) {
    const g = this.g; const w: any = g.registry.get('world'); const c = w.city;
    const near = (x: number, z: number) => c.nodes.reduce((b: any, n: any) => (Math.hypot(n.x - x, n.z - z) < Math.hypot(b.x - x, b.z - z) ? n : b)).id;
    const path = shortestPath(c, near(-900, 900), near(1100, -1100));
    const pts = lanePolyline(c, path, 1.9, (a: number, b: number) => laneOffsetBetween(c, (g.registry.get('world') as any).parkSide, a, b));
    g.state.world.time = 21; g.state.world.weather = 'clear';
    const vs = g.registry.get<VehicleSystem>('vehicles')!; const pl = g.registry.get<PlayerSystem>('player')!;
    const yaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    const v = vs.spawn('coastline', new THREE.Vector3(pts[0][0], 0.3, pts[0][1]), yaw, 0xff4fa3); v.locked = false;
    pl.seat(v); pl.vehicle = v;
    this.ap = new Autopilot(v, pts, 75);
    this.dur = secs; this.t = 0; this.frames = []; this.passes = { update: 0, physics: 0, render: 0 }; this.running = true; this.result = null;
  }
  fixedUpdate() { if (this.running && this.ap) this.ap.step(); }
  update(dt: number) {
    if (!this.running) return;
    const g = this.g; this.t += dt; this.frames.push(dt * 1000);
    const ph: any = g.registry.get('physics'); this.passes.physics += ph?.ms || 0;
    if (this.t >= this.dur) this.finish();
  }
  finish() {
    this.running = false;
    const ft = [...this.frames].sort((a, b) => a - b); const n = ft.length || 1;
    const avgMs = ft.reduce((a, b) => a + b, 0) / n; const p99 = ft[Math.min(n - 1, Math.floor(n * 0.99))];
    const g = this.g;
    this.result = { version: g.version, backend: g.render.backend, preset: g.render.presetKey, seconds: this.dur, frames: n, avgFps: +(1000 / avgMs).toFixed(1), low1Fps: +(1000 / p99).toFixed(1), frameMs: +avgMs.toFixed(2), physicsMs: +(this.passes.physics / n).toFixed(2), ...g.render.info(), ua: navigator.userAgent.replace(/\s+/g, ' ').slice(0, 120) };
    console.log('BENCH ' + JSON.stringify(this.result));
    const text = JSON.stringify(this.result, null, 1);
    const panel = h('div', { class: 'panel card', id: 'bench-result', style: 'left:24px;right:auto;bottom:24px' }, h('h2', {}, 'Benchmark'), h('pre', { class: 'credits' }, text),
      h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(text).catch(() => {}); g.toast('Results copied'); } }, 'Copy results'),
      h('button', { class: 'btn', style: 'margin-left:8px', onclick: () => panel.remove() }, 'Close'));
    document.getElementById('ui')!.append(panel);
  }
}
