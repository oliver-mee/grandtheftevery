import type { Ctx } from './debug';
import type { Game } from './game';
import * as THREE from 'three/webgpu';
import { PresetSearch, summarise } from './autopreset';
import { WEAPONS } from '../data/weapons';
import { STAR_THRESHOLDS } from '../data/heat';
import { laneLayout, PARK_HALF_W } from '../world/world';
import { CF } from '../systems/traffic/sim';

/** Drive the game loop by hand at a fake display rate (the headless browser only gives ~60 Hz). */
export async function runAtHz(g: Game, hz: number, n: number, each: (i: number) => void) {
  const L: any = g.loop; const raf = window.requestAnimationFrame;
  L.running = false; (window as any).requestAnimationFrame = () => 0; L.running = true;
  let now = performance.now(); L.last = now;
  try { for (let i = 0; i < n; i++) { now += 1000 / hz; L.tick(now); each(i); } }
  finally { L.running = false; (window as any).requestAnimationFrame = raf; L.start(); }
}
/** Coefficient of variation of per-frame step lengths (0 = perfectly even motion). */
export const stepCV = (pts: [number, number][]) => {
  const d: number[] = []; for (let i = 1; i < pts.length; i++) d.push(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const m = d.reduce((a, b) => a + b, 0) / (d.length || 1); if (m < 1e-4) return { cv: 0, mean: 0, zeros: 0 };
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length); return { cv: sd / m, mean: m, zeros: d.filter(x => x < m * 0.2).length };
};
async function onFoot(g: Game, frames: (n: number) => Promise<void>) {
  if (g.mode !== 'play') await g.startGame('new');
  g.ui.clear(); g.mode = 'play'; const pl: any = g.registry.get('player');
  if (pl.state !== 'foot') { pl.requestExit?.(); await frames(90); }
  return pl;
}

/** 0.6.1 playtest fixes B (docs/plans/2026-12-04-002-fix-playtest-b-0-6-1-plan.md). */
export const PATCH061_TESTS: Record<string, (c: Ctx) => Promise<void>> = {
  /** Oliver: characters jitter walking/running. Rendered positions must advance evenly at a 120 Hz display rate. */
  async char_smooth_120hz({ g, assert, frames }) {
    const pl = await onFoot(g, frames);
    const tp = (g.params.get('tp') || '257,-150').split(',').map(Number); g.events.emit('teleport', { x: tp[0], y: 0.5, z: tp[1] }); await frames(30);
    const pts: [number, number][] = []; const anims = new Set<string>(); let switches = 0, lastAnim = ''; const ped: Record<number, [number, number][]> = {};
    const peds: any = g.registry.get('peds');
    g.input.inject('KeyW', true);
    try {
      await runAtHz(g, 120, 50, () => {});
      await runAtHz(g, 120, 180, () => {
        pts.push([pl.model.position.x, pl.model.position.z]); anims.add(pl.cur_); if (lastAnim && pl.cur_ !== lastAnim) switches++; lastAnim = pl.cur_;
        peds?.views?.forEach((v: any, i: number) => { if (v?.root?.visible) (ped[i] ||= []).push([v.root.position.x, v.root.position.z]); });
      });
    } finally { (g.input as any).keys.delete('KeyW'); }
    const p = stepCV(pts);
    const cvs = Object.values(ped).filter(a => a.length > 100).map(stepCV).filter(s => s.mean > 0.005).map(s => s.cv).sort((a, b) => a - b);
    console.log('[test] char_smooth_120hz player cv ' + p.cv.toFixed(3) + ' zeros ' + p.zeros + ' anim switches ' + switches + '' + ' · peds ' + cvs.length + ' median cv ' + (cvs.length ? cvs[cvs.length >> 1].toFixed(3) : '-'));
    assert(p.mean > 0.01, 'player did not walk (mean step ' + p.mean.toFixed(4) + ')');
    assert(p.cv < 0.15 && p.zeros === 0, 'player motion uneven at 120 Hz: cv ' + p.cv.toFixed(2) + ', frozen frames ' + p.zeros + ', anims ' + [...anims].join('/'));
    assert(switches <= 1, 'player animation flips while walking: ' + switches + ' switches (' + [...anims].join('/') + ')');
    if (cvs.length) { const med = cvs[cvs.length >> 1]; assert(med < 0.35, 'pedestrian motion uneven at 120 Hz: median cv ' + med.toFixed(2) + ' over ' + cvs.length + ' peds'); }
  },
  /** Auto preset: with a fast frame clock (GPU at ~10 ms on Ultra, 60 Hz display) the step-up search must pick Ultra, never Low. */
  async auto_preset_fast_clock({ g, assert }) {
    const fake = (ms: number, hz: number) => Array.from({ length: 150 }, (_, i) => Math.ceil(ms / (1000 / hz) - 1e-6) * (1000 / hz) + ((i % 5) - 2) * 0.1);
    for (const hz of [60, 120]) {
      const ps = new PresetSearch(hz); const cost: Record<string, number> = { low: 3, medium: 5, high: 7.5, ultra: 10.8 }; let n: string | null = ps.current;
      while (n) n = ps.feed(summarise(fake(cost[n], hz)));
      assert(ps.best === 'ultra', hz + ' Hz fast clock picked ' + ps.best + ' (' + ps.log.join('; ') + ')');
    }
    assert(typeof (g as any).autoBenchmark === 'function' && typeof (g as any).autoKey === 'function', 'auto benchmark not wired');
  },
  /** Minimap is heading-up: turning the car 90 degrees rotates the map 90 degrees; the arrow stays up while driving straight. */
  async minimap_heading_up({ g, assert, frames }) {
    const pl = await onFoot(g, frames); const vs: any = g.registry.get('vehicles'); const hud: any = g.registry.get('hud');
    const v = vs.spawn('coastline', new THREE.Vector3(257, 0.3, -170), 0); v.locked = false; g.loop.step(0.5);
    pl.seat(v); pl.vehicle = v; pl.state = 'driving'; await frames(3);
    const read = async (yaw: number) => { v.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true); v.body.setAngvel({ x: 0, y: 0, z: 0 }, true); g.loop.step(0.1); await frames(4); const cam: any = g.registry.get('camera'); cam.carYawOff = 0; hud.drawMap(); return hud.lastRot as number; };
    const a = await read(0), b = await read(Math.PI / 2);
    let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d));
    assert(Math.abs(Math.abs(d) - Math.PI / 2) < 0.15, 'map rotated ' + (d * 180 / Math.PI).toFixed(0) + ' deg for a 90 deg turn');
    assert(Math.abs(hud.lastArrow) < 0.1, 'arrow not up while driving (' + hud.lastArrow.toFixed(2) + ' rad)');
    pl.exitVehicleNow(true); vs.remove(v);
  },
  /** The bat has no aim mode: holding aim with the bat gives no aim camera or pose. */
  async bat_no_aim({ g, assert, frames }) {
    const pl = await onFoot(g, frames); const c: any = g.registry.get('combat'); const cam: any = g.registry.get('camera');
    c.equip('bat'); const key = (g.input.bindings.aim || [])[0];
    const hold = (on: boolean) => { if (!key) return; if (on) g.input.inject(key, true); else (g.input as any).keys.delete(key); };
    hold(true); await frames(4);
    const bat = { aiming: pl.aiming, mode: cam.mode };
    c.give('pistol', 50); c.equip('pistol'); hold(true); await frames(4); const gun = { aiming: pl.aiming, mode: cam.mode };
    hold(false); c.equip('bat'); await frames(2);
    assert(!bat.aiming && bat.mode !== 'aim', 'bat can still aim (' + JSON.stringify(bat) + ')');
    assert(!key || (gun.aiming && gun.mode === 'aim'), 'pistol lost its aim mode (' + JSON.stringify(gun) + ')');
  },
  /** At 1-5 stars every cop carries a firearm in its hand, never a bat, and only firearms shoot. */
  async police_no_bats({ g, assert, frames }) {
    await onFoot(g, frames); const w: any = g.registry.get('wanted'); const c: any = g.registry.get('combat'); c.equip('bat'); await frames(10); // held weapon attached to the player's hand first
    const bad: string[] = [];
    for (let s = 1; s <= 5; s++) {
      w.heat = STAR_THRESHOLDS[s - 1] + 1; w.updateStars(); const cop = w.spawnCop(260, -160, s === 5);
      if (WEAPONS[cop.weapon]?.melee || !WEAPONS[cop.weapon]) bad.push(s + ' stars: ' + cop.weapon);
      let held: string[] = []; cop.view?.traverse((o: any) => { if (o.isMesh && o.visible && o.geometry?.type === 'CylinderGeometry' && o.geometry.parameters?.radiusTop === 0.035) held.push('bat-like'); if (o.name?.startsWith('copweapon_')) held.push(o.name); });
      if (!held.some(n => n.startsWith('copweapon_')) && cop.view) bad.push(s + ' stars: no gun in hand');
      if (held.includes('copweapon_bat') || held.includes('bat-like')) bad.push(s + ' stars: holds a bat');
    }
    w.heat = 0; w.updateStars(); w.clearCops();
    assert(!bad.length, bad.join('; '));
  },
  /** Map overlay: fills its window, no scrollbar, and wheel/pinch over it never reaches the page. */
  async map_window({ g, assert, frames }) {
    await onFoot(g, frames); const map: any = g.registry.get('map'); if (!map) return;
    map.open('map'); await frames(3);
    const panel = document.querySelector('#mapscreen .panel') as HTMLElement; const cv = document.querySelector('#mapscreen canvas') as HTMLCanvasElement;
    assert(panel && cv, 'map overlay missing');
    const pr = panel.getBoundingClientRect(), cr = cv.getBoundingClientRect();
    const scroll = panel.scrollHeight > panel.clientHeight + 1 || document.documentElement.scrollHeight > innerHeight + 1;
    const ev = new WheelEvent('wheel', { deltaY: 4, ctrlKey: true, cancelable: true, bubbles: true }); cv.dispatchEvent(ev);
    const s0 = map.view.s; cv.dispatchEvent(new WheelEvent('wheel', { deltaY: 4, cancelable: true, bubbles: true })); const s1 = map.view.s;
    map.close();
    assert(!scroll, 'map overlay scrolls (panel ' + panel.scrollHeight + '/' + panel.clientHeight + ')');
    assert(cr.height > pr.height * 0.6 && cr.width > pr.width * 0.85, 'map canvas does not fill the overlay (' + Math.round(cr.width) + 'x' + Math.round(cr.height) + ' in ' + Math.round(pr.width) + 'x' + Math.round(pr.height) + ')');
    assert(ev.defaultPrevented, 'pinch over the map is not blocked from zooming the page');
    assert(Math.abs(s1 / s0 - 1) < 0.02, 'a small touchpad delta zoomed ' + ((s1 / s0 - 1) * 100).toFixed(1) + '%');
  },
  /** Crashing into a car, and carjacking a stopped traffic car, never add cars on top: the car count near the player
   * rises by at most the converted car, and no two physical cars overlap. */
  async no_cars_on_top({ g, assert, frames }) {
    const pl = await onFoot(g, frames); const vs: any = g.registry.get('vehicles'), tr: any = g.registry.get('traffic'), cl: any = g.registry.get('citylife'), w: any = g.registry.get('wanted');
    const overl = () => { const out: string[] = []; for (let a = 0; a < vs.list.length; a++) for (let b = a + 1; b < vs.list.length; b++) { const A = vs.list[a], B = vs.list[b]; if (A.exploded || B.exploded) continue; const d = Math.hypot(A.curPos.x - B.curPos.x, A.curPos.z - B.curPos.z); if (d < 1.6 && Math.abs(A.curPos.y - B.curPos.y) < 2.5) out.push(A.model.id + '/' + B.model.id + ' ' + d.toFixed(2) + ' m'); } return out; };
    // 1) a crashed car sitting in a parked filler's spot: walking up must not spawn the parked car into it
    const p = cl.parkedMeshes && Object.values(cl.parkedMeshes).flatMap((m: any) => m.list).find((q: any) => !q.taken);
    if (p) {
      const v = vs.spawn('coastline', new THREE.Vector3(p.x, 0.3, p.z), p.yaw + 0.3); v.locked = false; g.loop.step(0.5);
      pl.teleport(p.x + Math.cos(p.yaw) * 3.5, 0.5, p.z - Math.sin(p.yaw) * 3.5); g.loop.step(0.6);
      const o = overl(); assert(!o.length, 'parked car spawned on top of a crashed car: ' + o.join(', ')); vs.remove(v);
    }
    // 2) carjack a stopped traffic car: one real car replaces it, nothing on top
    w.spawnT = 999; pl.teleport(150, 0.5, -150); for (let k = 0; k < 40; k++) tr.spawnCar(true); g.loop.step(1);
    const C = tr.sim.cars; let best = -1, bd = 1e9; for (let i = 0; i < 64; i++) { const o = i * CF; if (!C[o + 8]) continue; const d = Math.hypot(C[o + 5] - 150, C[o + 6] + 150); if (d < bd) { bd = d; best = i; } }
    if (best >= 0) {
      const o = best * CF; for (let s = 0; s < 90; s++) { C[o + 4] = 0; C[o + 11] = 0; g.loop.step(1 / 60); }
      const x = C[o + 5], z = C[o + 6], yaw = C[o + 7];
      const nearIds = () => vs.list.filter((v: any) => !v.fromParked && !v.siren && Math.hypot(v.curPos.x - x, v.curPos.z - z) < 4); // on top = within 4 m of the jacked car's spot // parked cars turned real at their own spots and police are not cars spawned on top
      const beforeIds = new Set(nearIds().map((v: any) => v.id)); pl.teleport(x - Math.cos(yaw) * 1.6, 0.5, z + Math.sin(yaw) * 1.6); for (let s = 0; s < 20; s++) { C[o + 4] = 0; C[o + 11] = 0; g.loop.step(1 / 60); }
      const key = (g.input.bindings.interact || [])[0]; g.input.inject(key); g.input.poll(); g.loop.step(2);
      const added = nearIds().filter((v: any) => !beforeIds.has(v.id)); const o2 = overl();
      assert(added.length <= 1, 'carjack put ' + added.length + ' cars on the spot: ' + added.map((v: any) => v.model.id + ' @' + Math.hypot(v.curPos.x - x, v.curPos.z - z).toFixed(1) + ' m').join(', '));
      assert(!o2.length, 'cars overlapping after a carjack: ' + o2.join(', '));
    }
    if (pl.state !== 'foot') pl.exitVehicleNow(true); w.heat = 0; w.updateStars(); w.clearCops(); w.spawnT = 3;
  },
  /** Narrow streets: parked cars sit on one side, and traffic lanes keep clear of them (layout maths + a 60 s downtown run). */
  async narrow_street_parking({ g, assert, frames }) {
    await onFoot(g, frames); const wl: any = g.registry.get('world'); const tr: any = g.registry.get('traffic');
    const L = laneLayout(8, 1, 1); const laneEdge = Math.max(Math.abs(L.shift + 0.5 * L.laneW), Math.abs(L.shift - 0.5 * L.laneW)) + 1.0;
    assert(L.shift + 0.5 * L.laneW + 1.0 <= 4 - 2 * PARK_HALF_W + 0.01, 'lane overlaps the parked row (' + JSON.stringify(L) + ', edge ' + laneEdge.toFixed(2) + ')');
    // traffic vs parked fillers for 60 simulated seconds around downtown
    const pl: any = g.registry.get('player'); pl.teleport(0, 0.5, -300); for (let k = 0; k < 40; k++) tr.spawnCar(true);
    const parked = wl.parked.filter((p: any) => !p.taken && Math.abs(p.x) < 400 && Math.abs(p.z + 300) < 400);
    let worst = 9, hits = 0; const C = tr.sim.cars;
    for (let s = 0; s < 60 * 4; s++) {
      g.loop.step(0.25);
      for (let i = 0; i < 64; i++) { const o = i * CF; if (!C[o + 8]) continue; const x = C[o + 5], z = C[o + 6], yaw = C[o + 7]; const fx = Math.sin(yaw), fz = Math.cos(yaw);
        for (const p of parked) { const dx = p.x - x, dz = p.z - z; if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue; const along = Math.abs(dx * fx + dz * fz), side = Math.abs(dx * fz - dz * fx); if (along < 4.5) { worst = Math.min(worst, side); if (side < 1.9) hits++; } } }
    }
    assert(hits === 0, 'traffic overlapped parked cars ' + hits + ' times (closest centre gap ' + worst.toFixed(2) + ' m)');
  },
  /** Marker rings render both faces, so they stay visible from inside. */
  async markers_double_sided({ g, assert }) {
    const bad: string[] = []; let n = 0;
    g.world.traverse((o: any) => { if (o.isMesh && /^marker/.test(o.name || '')) { n++; if (o.material.side !== THREE.DoubleSide) bad.push(o.name); } });
    assert(n > 0, 'no markers found'); assert(!bad.length, 'one-sided markers: ' + bad.slice(0, 5).join(', '));
  },
  /** Ultra builds every post effect (SSGI uses the GI output), and no THREE.TSL rename warnings are logged. */
  async ultra_fx_all_on({ g, assert, frames }) {
    const warns: string[] = []; const ow = console.warn; console.warn = (...a: any[]) => { const s = a.join(' '); if (/THREE\.TSL/.test(s)) warns.push(s); ow(...a); };
    const prev = g.render.presetKey;
    try { g.render.applyPreset('ultra'); await frames(3); const fx = g.render.effects; const want = ['ssgi', 'ao', 'ssr', 'bloom', 'taa'];
      const off = want.filter(k => !fx.includes(k)); assert(!off.length, 'ultra effects off: ' + off.join(', ') + ' (on: ' + fx.join(', ') + ')');
    } finally { g.render.applyPreset(prev); console.warn = ow; }
    assert(!warns.length, 'TSL warnings: ' + warns[0]);
  },
};
/** Runs after every other autotest: no system may have thrown at any point of the run (a thrown system is disabled, so
 * later tests could pass without it). Registered last in main.ts. */
export async function noSystemErrors({ g, assert }: Ctx) { assert(g.registry.errors.length === 0, 'system errors during the run: ' + JSON.stringify(g.registry.errors).slice(0, 600)); }
