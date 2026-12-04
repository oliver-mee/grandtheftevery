import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { makeBoard, utcDate, JobSpec } from '../../world/jobgen';
import { JOB_TYPES, BRIEFS, TIPS, RACE_PAY_BY_POS, THEFT_MAX_DAMAGE, BRIEF_FROM, BRIEF_TITLE } from '../../data/jobs';
import { DAY_MINUTES } from '../../data/timecycle';
import { MODELS } from '../../data/vehicles';
import { CHOP, chopPayout } from '../../data/economy';
import { Autopilot } from '../vehicles/autopilot';
import type { Vehicle } from '../../entities/vehicle';
import { mulberry32 } from '../../core/rng';
import { h } from '../../ui/ui';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';

interface Guard { pos: THREE.Vector3; hp: number; target: boolean; view: THREE.Object3D | null; shootT: number; yaw: number }
interface Active { spec: JobSpec; stage: number; t: number; car?: Vehicle | null; racers?: { v: Vehicle; ap: Autopilot; cp: number; done: number }[]; cp?: number; finish?: number[]; outT?: number; store?: any; guards?: Guard[]; objective?: [number, number] | null; rings?: THREE.Object3D[] }

/** Side jobs (PRD §5.10): markers seeded by the UTC date, Cora brief cards, five job types, pay; plus the chop shop (§5.9). */
export class JobsSystem implements System {
  id = 'jobs'; deps = ['world', 'vehicles', 'wanted', 'combat', 'player', 'traffic'];
  g!: Game; board: JobSpec[] = []; markers = new Map<string, THREE.Object3D>(); active: Active | null = null; done = new Set<string>(); gameDay = -1;
  brief: HTMLElement | null = null; briefT = 0; chop: [number, number] = [0, 0]; chopMarker!: THREE.Mesh; rng = mulberry32(31337); scene!: THREE.Scene;
  init(g: Game) {
    this.g = g; this.scene = g.scene; const w: any = g.registry.get('world');
    // chop shop on the port quay
    let best: any = null, bd = 1e9; for (const n of w.city.nodes) { const d = Math.hypot(n.x - CHOP.near[0], n.z - CHOP.near[1]); if (d < bd) { bd = d; best = n; } } this.chop = [best.x + 6, best.z - 6];
    this.chopMarker = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 0.25, 24, 1, true), w.mats.marker(0xb26bff, 3)); this.chopMarker.position.set(this.chop[0], 0.3, this.chop[1]); this.chopMarker.name = 'marker-chop'; g.scene.add(this.chopMarker);
    g.pauseGuards.push(() => { if (this.brief) { this.cancel('Job cancelled'); return true; } return false; });
    g.events.on('wasted', () => this.active && this.fail('Job failed: you were wasted'));
    g.events.on('busted', () => this.active && this.fail('Job failed: you were busted'));
    g.events.on('robbery', (e: any) => { if (this.active?.spec.type === 'robbery' && this.active.stage === 0) { this.active.stage = 1; this.g.toast('Now lose the heat'); } });
    g.events.on('stateLoaded', (s: any) => { this.done = new Set(s.stats?.jobsDone ? [] : []); this.refresh(true); });
    const A = g.debug.action.bind(g.debug);
    A('jobs.board', () => this.board.map(j => ({ id: j.id, type: j.type, pay: j.pay, at: [Math.round(j.x), Math.round(j.z)], daily: j.daily })));
    A('jobs.start', (i = 0) => { const j = this.board[+i]; if (!j) return 'no job'; this.start(j); return j.type; });
    A('jobs.info', () => this.active ? { type: this.active.spec.type, stage: this.active.stage, t: +this.active.t.toFixed(1) } : null);
    this.refresh(true);
  }
  refresh(force = false) {
    const day = Math.floor(this.g.state.playTime / (DAY_MINUTES * 60)); if (!force && day === this.gameDay) return; const newDay = day !== this.gameDay; this.gameDay = day;
    if (newDay) this.done.clear();
    const w: any = this.g.registry.get('world'); this.board = makeBoard(w.city, utcDate(), 0).concat(day > 0 ? makeBoard(w.city, utcDate(), day).slice(0, 2) : []);
    for (const m of this.markers.values()) this.scene.remove(m); this.markers.clear();
    for (const j of this.board) { if (this.done.has(j.id)) continue; const m = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.3, 24, 1, true), w.mats.marker(JOB_TYPES[j.type].color, 3)); m.position.set(j.x, 0.3, j.z); m.name = 'job-' + j.type; this.scene.add(m); this.markers.set(j.id, m); }
  }
  showBrief(j: JobSpec, vars: Record<string, string>) {
    this.brief?.remove(); const b = BRIEFS[j.type]; const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? k);
    const el = h('div', { class: 'panel', id: 'brief', style: 'position:absolute;left:24px;top:24px;width:360px;padding:16px 18px;border-color:rgba(255,122,89,.6)' },
      h('div', { style: 'font-size:11px;letter-spacing:.2em;text-transform:uppercase;opacity:.7' }, BRIEF_TITLE + (j.daily ? ' · Daily' : '')),
      h('div', { style: 'margin:6px 0 2px;font-size:12px;opacity:.75' }, 'From: ' + BRIEF_FROM), h('div', { style: 'font-weight:800;font-size:17px;margin-bottom:8px' }, fill(b.subject)),
      h('ul', { style: 'margin:0 0 8px;padding-left:18px;font-size:14px;line-height:1.45' }, b.summary.map(s => h('li', {}, fill(s)))),
      h('div', { style: 'font-size:12px;opacity:.75' }, TIPS[j.type]), h('div', { style: 'font-size:11px;opacity:.6;margin-top:8px' }, 'Esc / B to cancel'));
    document.getElementById('ui')!.append(el); this.brief = el; this.briefT = 7;
  }
  near(x: number, z: number, r: number) { const pl: any = this.g.registry.get('player'); const p = pl.vehicle ? pl.vehicle.curPos : pl.cur; return Math.hypot(p.x - x, p.z - z) < r; }
  start(j: JobSpec) {
    if (this.active) return; const g = this.g; const pl: any = g.registry.get('player'); const vs: any = g.registry.get('vehicles'); const wanted: any = g.registry.get('wanted'); const w: any = g.registry.get('world');
    const a: Active = { spec: j, stage: 0, t: 0, objective: null }; this.active = a; const money = '$' + j.pay.toLocaleString();
    const district = (x: number, z: number) => { const d = w.city.blocks.find((b: any) => x > b.x0 - 10 && x < b.x1 + 10 && z > b.z0 - 10 && z < b.z1 + 10); return d ? ({ strip: 'the Strip', downtown: 'Downtown', palmitas: 'Las Palmitas', port: 'the Port', canals: 'Canal Isles', keys: 'the Keys' } as any)[d.district] : 'town'; };
    if (j.type === 'theft') {
      const m = MODELS[j.target!]; let spot: any = null; for (const n of w.city.nodes) { const d = Math.hypot(n.x - j.x, n.z - j.z); if (d > 150 && d < 300) { spot = n; break; } }
      spot = spot || w.city.nodes[0]; a.car = vs.spawn(j.target!, new THREE.Vector3(spot.x + 6.5, 0.3, spot.z + 14), 0); a.car!.locked = true; a.objective = [spot.x + 6.5, spot.z + 14];
      this.showBrief(j, { model: m.name, cls: m.cls, drop: district(j.drop![0], j.drop![1]), pay: money });
    } else if (j.type === 'race') {
      if (!pl.vehicle) { this.active = null; g.toast('Street races need a car. Come back driving.'); return; }
      const cps = j.checkpoints!.slice(); a.cp = 0; a.finish = []; a.racers = []; a.rings = [];
      for (const [x, z] of cps) { const r = new THREE.Mesh(new THREE.TorusGeometry(6, 0.35, 8, 32), w.mats.neon(0xff3ea5, 4)); r.position.set(x, 5, z); this.scene.add(r); a.rings.push(r); }
      const v0 = pl.vehicle; const f = v0.forward(); const right = new THREE.Vector3(f.z, 0, -f.x);
      ['riptide', 'brawler', 'coastline'].forEach((id, k) => { const p = v0.curPos.clone().addScaledVector(f, -7 * (k + 1)).addScaledVector(right, k % 2 ? 2.5 : -2.5); const v = vs.spawn(id, p, Math.atan2(f.x, f.z)); v.locked = true; const ap = new Autopilot(v, [[p.x, p.z], ...cps], 125 - k * 8); a.racers!.push({ v, ap, cp: 0, done: 0 }); });
      a.objective = cps[0]; this.showBrief(j, { place: district(j.x, j.z), checkpoints: String(cps.length), district: district(cps[cps.length >> 1][0], cps[cps.length >> 1][1]), pay: '$' + RACE_PAY_BY_POS[0].toLocaleString() });
    } else if (j.type === 'robbery') {
      const stores = wanted.places.filter((p: any) => p.kind === 'store'); let st = stores[0]; for (const s of stores) if (Math.hypot(s.door[0] - j.x, s.door[1] - j.z) < Math.hypot(st.door[0] - j.x, st.door[1] - j.z)) st = s;
      a.store = st; a.objective = st.door; wanted.robbed.delete(st.id); this.showBrief(j, { store: st.name, pay: money });
    } else if (j.type === 'getaway') {
      wanted.heat = Math.max(wanted.heat, 90); wanted.updateStars(); wanted.lastSeen.copy(pl.cur); wanted.unseenT = 0;
      if (!pl.vehicle) { const v = vs.spawn('brawler', pl.cur.clone().add(new THREE.Vector3(3, 0.3, 0)), pl.yaw); v.locked = false; a.car = v; }
      a.objective = j.drop!; this.showBrief(j, { drop: district(j.drop![0], j.drop![1]), pay: money });
    } else if (j.type === 'hit') {
      let spot: any = null; for (const n of w.city.nodes) { const d = Math.hypot(n.x - j.x, n.z - j.z); if (d > 140 && d < 260) { spot = n; break; } } spot = spot || w.city.nodes[1];
      a.guards = []; for (let k = 0; k < 4; k++) a.guards.push(this.guard(spot.x + 6.5 + (k ? Math.cos(k * 2) * 4 : 0), spot.z + 6.5 + (k ? Math.sin(k * 2) * 4 : 0), k === 0));
      a.objective = [spot.x + 6.5, spot.z + 6.5]; this.showBrief(j, { place: district(spot.x, spot.z), pay: money });
    }
    const m = this.markers.get(j.id); if (m) m.visible = false; g.events.emit('jobStarted', { id: j.id, type: j.type });
  }
  guard(x: number, z: number, target: boolean): Guard {
    const peds: any = this.g.registry.get('peds'); let view: THREE.Object3D | null = null;
    if (peds?.template) { view = skClone(peds.template); view.scale.setScalar(peds.scale); view.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material?.name === 'M_Main') { o.material = o.material.clone(); o.material.color.setHex(target ? 0xffd23f : 0x8b1d2c); } } }); this.scene.add(view); }
    return { pos: new THREE.Vector3(x, 0.18, z), hp: target ? 150 : 100, target, view, shootT: 2, yaw: 0 };
  }
  /** Targets for the combat system (guards + hit target). */
  targets() { const a = this.active; if (!a?.guards) return []; return a.guards.filter(gd => gd.hp > 0).map((gd, i) => ({ kind: 'ped' as const, id: 1000 + i, x: gd.pos.x, y: gd.pos.y, z: gd.pos.z, hit: (dmg: number) => { gd.hp -= dmg; if (gd.hp <= 0) { if (gd.view) gd.view.rotation.x = -Math.PI / 2; (this.g.registry.get('combat') as any).onKill(); } return gd.hp <= 0; } })); }
  pay(amount: number, msg: string) {
    const g = this.g; g.state.cash += amount; g.events.emit('cashChanged', g.state.cash); g.toast(msg + ' +$' + amount.toLocaleString(), 4500);
    const j = this.active!.spec; this.done.add(j.id); const s = g.state.stats; s.jobsDone = (s.jobsDone || 0) + 1; s.jobEarnings = (s.jobEarnings || 0) + amount;
    if (j.daily) { const k = 'daily:' + j.id; const t = Math.round(this.active!.t); if (!s[k] || t < s[k]) s[k] = t; }
    g.events.emit('jobComplete', { id: j.id, type: j.type, pay: amount }); this.end();
  }
  fail(msg: string) { this.g.toast(msg, 4000); this.g.events.emit('jobFailed', { id: this.active?.spec.id, type: this.active?.spec.type }); const m = this.active && this.markers.get(this.active.spec.id); if (m) m.visible = true; this.end(); }
  cancel(msg: string) { this.fail(msg); }
  end() {
    const a = this.active; if (!a) return; const vs: any = this.g.registry.get('vehicles');
    for (const r of a.racers || []) if (vs.list.includes(r.v)) vs.remove(r.v); for (const r of a.rings || []) this.scene.remove(r); for (const gd of a.guards || []) if (gd.view) this.scene.remove(gd.view);
    this.brief?.remove(); this.brief = null; this.active = null; const mm = [...this.markers.entries()]; for (const [id, m] of mm) if (this.done.has(id)) { this.scene.remove(m); this.markers.delete(id); }
  }
  fixedUpdate(dt: number) {
    const g = this.g; if (g.mode !== 'play') return; const pl: any = g.registry.get('player'); const wanted: any = g.registry.get('wanted'); if (wanted?.deathT > 0) return;
    this.refresh();
    // chop shop: sell a stolen (not owned, not a job car) vehicle
    if (pl.vehicle && this.near(this.chop[0], this.chop[1], 4.5) && Math.abs(pl.vehicle.speed) < 3 && !pl.vehicle.owned && pl.vehicle !== this.active?.car) {
      const v = pl.vehicle; const pay = chopPayout(v.model.value, v.health, this.rng()); pl.exitVehicleNow(false); (g.registry.get('vehicles') as any).remove(v); g.state.cash += pay; g.events.emit('cashChanged', g.state.cash); g.toast('Chop shop paid $' + pay + ' for the ' + v.model.name, 4000); g.events.emit('carSold', { pay });
    }
    if (!this.active) { for (const j of this.board) { if (this.done.has(j.id)) continue; if (this.near(j.x, j.z, 3.2)) { this.start(j); break; } } return; }
    const a = this.active; a.t += dt; const j = a.spec;
    if (j.type === 'theft') {
      const car = a.car!; if (!car || car.exploded || car.health <= 0) return this.fail('Job failed: the car was wrecked');
      if (a.stage === 0 && pl.vehicle === car) { a.stage = 1; a.objective = j.drop!; g.toast('Deliver it in one piece'); }
      if (a.stage === 1 && pl.vehicle === car && this.near(j.drop![0], j.drop![1], 6) && Math.abs(car.speed) < 5) { if (car.health >= 1000 * (1 - THEFT_MAX_DAMAGE)) { pl.exitVehicleNow(false); (g.registry.get('vehicles') as any).remove(car); this.pay(j.pay, 'Delivered.'); } else this.fail('Job failed: the buyer wants it under 25% damage'); }
    } else if (j.type === 'race') {
      const cps = j.checkpoints!; const pv = pl.vehicle;
      if (!pv) { a.outT = (a.outT || 0) + dt; if (a.outT > 20) return this.fail('Job failed: you left your car'); } else a.outT = 0;
      if (a.t < 3) { if (pv) pv.input.handbrake = true; for (const r of a.racers!) r.v.input = { throttle: 0, brake: 1, steer: 0, handbrake: true }; return; }
      for (const r of a.racers!) { if (r.done) continue; r.ap.step(); const c = cps[Math.min(r.cp, cps.length - 1)]; if (Math.hypot(r.v.curPos.x - c[0], r.v.curPos.z - c[1]) < 12) { r.cp++; if (r.cp >= cps.length) { r.done = a.t; a.finish!.push(-1); } } }
      if (pv && a.cp! < cps.length) { const c = cps[a.cp!]; if (Math.hypot(pv.curPos.x - c[0], pv.curPos.z - c[1]) < 9) { a.rings![a.cp!].visible = false; a.cp!++; a.objective = cps[Math.min(a.cp!, cps.length - 1)]; if (a.cp! >= cps.length) { const pos = a.finish!.length; this.lastRace = { id: j.id, seed: j.seed, time: a.t, pos }; return this.pay(RACE_PAY_BY_POS[pos], 'Finished P' + (pos + 1) + '.'); } } }
      if (a.t > 360) return this.fail('Job failed: out of time');
    } else if (j.type === 'robbery') {
      if (a.stage === 1 && wanted.stars === 0) this.pay(j.pay, 'Clean getaway.');
    } else if (j.type === 'getaway') {
      if (this.near(j.drop![0], j.drop![1], 6)) this.pay(j.pay, 'Made the drop.');
    } else if (j.type === 'hit') {
      const target = a.guards!.find(gd => gd.target)!; if (target.hp <= 0) { g.events.emit('crime', { type: 'killPed' }); return this.pay(j.pay, 'Target down.'); }
      const w: any = g.registry.get('world'); const p = pl.cur;
      for (const gd of a.guards!) { if (gd.hp <= 0) continue; const d = gd.pos.distanceTo(p); gd.yaw = Math.atan2(p.x - gd.pos.x, p.z - gd.pos.z); gd.shootT -= dt;
        if (d < 30 && gd.shootT <= 0) { gd.shootT = 1.2 + this.rng() * 0.6; const eye = gd.pos.clone().setY(gd.pos.y + 1.5); const dir = p.clone().setY(p.y + 1.2).sub(eye); const dist = dir.length(); dir.normalize(); if (w.bvh.raycast(eye, dir, dist) >= dist - 0.5) { (g.registry.get('combat') as any).tracer(eye, p.clone().setY(p.y + 1.2)); if (this.rng() < 0.3) g.events.emit('playerDamaged', { amount: 6, cause: 'shot' }); } } }
    }
  }
  lastRace: { id: string; seed: number; time: number; pos: number } | null = null;
  update(dt: number) {
    const real = dt / Math.max(0.05, this.g.loop?.timeScale || 1);
    if (this.brief) { this.briefT -= real; if (this.briefT <= 0) { this.brief.remove(); this.brief = null; } }
    for (const m of this.markers.values()) m.rotation.y += dt; this.chopMarker.rotation.y += dt;
    for (const gd of this.active?.guards || []) if (gd.view) { gd.view.position.copy(gd.pos); if (gd.hp > 0) gd.view.rotation.y = gd.yaw; }
    for (const r of this.active?.rings || []) r.rotation.y += dt;
    if (this.active?.objective && this.g.mode === 'play') { const map: any = this.g.registry.get('map'); map?.setTarget(this.active.objective); }
  }
  drawMinimap(ctx: CanvasRenderingContext2D, S: number) {
    for (const j of this.board) { if (this.done.has(j.id) || this.active?.spec.id === j.id) continue; ctx.fillStyle = '#' + JOB_TYPES[j.type].color.toString(16).padStart(6, '0'); ctx.beginPath(); ctx.arc(j.x, j.z, 6 / S, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#b26bff'; ctx.fillRect(this.chop[0] - 5 / S, this.chop[1] - 5 / S, 10 / S, 10 / S);
    if (this.active?.objective) { const [x, z] = this.active.objective; ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3 / S; ctx.beginPath(); ctx.arc(x, z, 9 / S, 0, Math.PI * 2); ctx.stroke(); }
  }
  save() { return { done: [...this.done], day: this.gameDay }; }
  load(d: any) { if (d) { this.done = new Set(d.done || []); this.gameDay = -1; this.refresh(true); } }
}
