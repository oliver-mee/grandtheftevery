import * as THREE from 'three/webgpu';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { PED_CAP, PF, PED } from '../traffic/sim';
import { loadGLB } from '../../core/assets';
import { mulberry32 } from '../../core/rng';
import type { Physics } from '../../physics/physics';
import { GROUP, groups } from '../../physics/physics';

const CAPS: Record<string, number> = { low: 30, medium: 60, high: 72, ultra: 90 };
const SHIRTS = [0xff4fa3, 0x3ad6ff, 0xffa53a, 0x5fe08a, 0xf4f1ea, 0x2b2b33, 0xe76f51, 0x9d4edd, 0xffd23f, 0x8aa4bc, 0x52796f, 0xc9ada7];
interface PedView { root: THREE.Object3D; mixer: THREE.AnimationMixer; actions: Record<string, THREE.AnimationAction>; cur: string; mat: any; slot: number }

/** Pedestrians: simulated in the batch sim (traffic/sim.ts) (wander sidewalks, cross streets, flee/cower), rendered as animated mannequin clones.
 * Hit by a car: a tumbling physics body + fall animation (simplified ragdoll), then they get up. */
export class PedSystem implements System {
  id = 'peds'; deps = ['traffic', 'world', 'physics'];
  g!: Game; views: PedView[] = []; rng = mulberry32(77); spawnT = 0; template: any = null; scale = 1; clips: THREE.AnimationClip[] = [];
  ragdolls = new Map<number, { body: any; t: number; dead: boolean }>(); tints: number[] = new Array(PED_CAP).fill(0);
  hp: number[] = new Array(PED_CAP).fill(100);
  async init(g: Game) {
    this.g = g;
    const gltf = await loadGLB('char/mannequin.glb'); this.template = gltf.scene; this.clips = gltf.animations;
    const box = new THREE.Box3().setFromObject(this.template); this.scale = 1.75 / (box.max.y - box.min.y || 1.8);
    g.events.on('driverFled', (e: any) => { const i = this.spawnAt(e.x, e.z); if (i >= 0) { const P = this.sim().peds; P[i * PF + 4] = PED.FLEE; P[i * PF + 7] = 8; } this.sim().threat(e.from.x, e.from.z, 6); });
    g.debug.action('peds.info', () => ({ active: this.active(), ragdolls: this.ragdolls.size }));
    g.debug.action('peds.threat', (x: number, z: number, r = 20) => { this.sim().threat(+x, +z, +r); return 'ok'; });
    g.debug.action('peds.fill', () => { for (let i = 0; i < 40; i++) this.spawn(true); return this.active(); });
  }
  sim() { return (this.g as any).sim as import('../traffic/sim').ISim; }
  active() { let n = 0; const P = this.sim().peds; for (let i = 0; i < PED_CAP; i++) if (P[i * PF + 12]) n++; return n; }
  view(i: number): PedView {
    let v = this.views[i]; if (v) return v;
    const root = skClone(this.template); root.scale.setScalar(this.scale); let mat: any = null;
    root.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material?.name === 'M_Main') { o.material = o.material.clone(); mat = o.material; } } });
    const mixer = new THREE.AnimationMixer(root); const actions: Record<string, THREE.AnimationAction> = {};
    for (const [k, name] of [['idle', 'Idle_Loop'], ['walk', 'Walk_Loop'], ['run', 'Sprint_Loop'], ['cower', 'Crouch_Idle_Loop'], ['fall', 'Death01'], ['up', 'Jump_Land'], ['talk', 'Interact']]) { const c = this.clips.find(a => a.name === name); if (c) { const a = mixer.clipAction(c); if (k === 'fall' || k === 'up') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } actions[k] = a; } }
    v = { root, mixer, actions, cur: '', mat, slot: i }; this.views[i] = v; this.g.world.add(root); root.visible = false; return v;
  }
  play(v: PedView, k: string) { if (v.cur === k || !v.actions[k]) return; const n = v.actions[k], p = v.actions[v.cur]; n.reset().play(); if (p) n.crossFadeFrom(p, 0.2, false); v.cur = k; }
  spawnAt(x: number, z: number) {
    const P = this.sim().peds; let slot = -1; for (let i = 0; i < PED_CAP; i++) if (!P[i * PF + 12]) { slot = i; break; } if (slot < 0) return -1;
    const w: any = this.g.registry.get('world'); const b = w.city.blocks.find((b: any) => x > b.x0 - 6 && x < b.x1 + 6 && z > b.z0 - 6 && z < b.z1 + 6) || { x0: x - 20, z0: z - 20, x1: x + 20, z1: z + 20 };
    const o = slot * PF; P.fill(0, o, o + PF); P[o] = x; P[o + 1] = z; P[o + 4] = PED.WALK; P[o + 5] = x; P[o + 6] = z; P[o + 8] = b.x0; P[o + 9] = b.z0; P[o + 10] = b.x1; P[o + 11] = b.z1; P[o + 12] = 1; P[o + 13] = Math.floor(this.rng() * 900);
    this.tints[slot] = SHIRTS[Math.floor(this.rng() * SHIRTS.length)]; this.hp[slot] = 100; return slot;
  }
  spawn(anywhere = false) {
    const w: any = this.g.registry.get('world'); const f = this.g.focus;
    for (let t = 0; t < 10; t++) {
      const b = w.city.blocks[Math.floor(this.rng() * w.city.blocks.length)]; if (b.x1 - b.x0 < 8 || b.z1 - b.z0 < 8) continue;
      const side = Math.floor(this.rng() * 4); const u = this.rng();
      const x = side === 0 ? b.x0 + 1.6 + u * (b.x1 - b.x0 - 3.2) : side === 1 ? b.x1 - 1.6 : side === 2 ? b.x0 + 1.6 + u * (b.x1 - b.x0 - 3.2) : b.x0 + 1.6;
      const z = side === 0 ? b.z0 + 1.6 : side === 1 ? b.z0 + 1.6 + u * (b.z1 - b.z0 - 3.2) : side === 2 ? b.z1 - 1.6 : b.z0 + 1.6 + u * (b.z1 - b.z0 - 3.2);
      const d = Math.hypot(x - f.x, z - f.z); if (!anywhere && (d < 40 || d > 150)) continue; if (anywhere && d > 150) continue;
      const i = this.spawnAt(x, z); if (i >= 0) { const P = this.sim().peds; P[i * PF + 8] = b.x0; P[i * PF + 9] = b.z0; P[i * PF + 10] = b.x1; P[i * PF + 11] = b.z1; } return i;
    }
    return -1;
  }
  /** Peds standing in the carriageway become obstacles for traffic. */
  roadObstacles(O: Float32Array, n: number, max: number) {
    const P = this.sim().peds;
    for (let i = 0; i < PED_CAP && n < max; i++) { const o = i * PF; if (!P[o + 12]) continue; const x = P[o], z = P[o + 1]; if (x > P[o + 8] && x < P[o + 10] && z > P[o + 9] && z < P[o + 11]) continue; if (Math.abs(x - this.g.focus.x) > 150 || Math.abs(z - this.g.focus.z) > 150) continue; O[n * 3] = x; O[n * 3 + 1] = z; O[n * 3 + 2] = 0.3; n++; }
    return n;
  }
  /** Knock a ped down (car hit / explosion). Returns true if this killed them. */
  knock(i: number, vx: number, vy: number, vz: number, dmg: number) {
    const P = this.sim().peds; const o = i * PF; if (!P[o + 12] || P[o + 4] === PED.RAGDOLL) return false;
    const ph = this.g.registry.get<Physics>('physics')!; const R = ph.R;
    const body = ph.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(P[o], 1, P[o + 1]).setLinearDamping(0.4).setAngularDamping(0.8));
    ph.world.createCollider(R.ColliderDesc.capsule(0.5, 0.25).setDensity(80).setCollisionGroups(groups(GROUP.DEBRIS, GROUP.WORLD)), body);
    body.setLinvel({ x: vx, y: vy, z: vz }, true); body.setAngvel({ x: (this.rng() - 0.5) * 6, y: (this.rng() - 0.5) * 4, z: (this.rng() - 0.5) * 6 }, true);
    this.hp[i] -= dmg; const dead = this.hp[i] <= 0;
    this.ragdolls.set(i, { body, t: 0, dead }); P[o + 4] = PED.RAGDOLL;
    this.sim().threat(P[o], P[o + 1], 15);
    this.g.events.emit('pedHit', { i, dead, x: P[o], z: P[o + 1] });
    return dead;
  }
  pedsNear(x: number, z: number, r: number) { const P = this.sim().peds; const out: number[] = []; for (let i = 0; i < PED_CAP; i++) { const o = i * PF; if (P[o + 12] && Math.hypot(P[o] - x, P[o + 1] - z) < r) out.push(i); } return out; }
  fixedUpdate(dt: number) {
    if (this.g.mode !== 'play') return;
    const P = this.sim().peds; const f = this.g.focus; const ph = this.g.registry.get<Physics>('physics')!;
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 0.5; const cap = Math.round((CAPS[this.g.render.presetKey] || 60) * (this.g.state.world.time < 6 || this.g.state.world.time > 23 ? 0.5 : 1)); let a = 0;
      for (let i = 0; i < PED_CAP; i++) { const o = i * PF; if (!P[o + 12]) continue; if (Math.hypot(P[o] - f.x, P[o + 1] - f.z) > 200 && !this.ragdolls.has(i)) { P[o + 12] = 0; } else a++; }
      for (let k = 0; k < 3 && a < cap; k++) if (this.spawn() >= 0) a++; }
    // vehicles moving fast hit peds
    const vs: any = this.g.registry.get('vehicles');
    for (const v of vs.list) { const sp = Math.abs(v.speed); if (sp < 4) continue; for (const i of this.pedsNear(v.curPos.x, v.curPos.z, 2.4)) { const fw = v.forward(); this.knock(i, fw.x * sp * 0.8, 3 + sp * 0.15, fw.z * sp * 0.8, sp * 6); } }
    // ragdoll bodies drive the ped position; get up after 3 s unless dead
    for (const [i, r] of this.ragdolls) {
      r.t += dt; const t = r.body.translation(); const o = i * PF; P[o] = t.x; P[o + 1] = t.z;
      if (r.t > (r.dead ? 25 : 3.2)) { ph.world.removeRigidBody(r.body); this.ragdolls.delete(i); if (r.dead) P[o + 12] = 0; else { P[o + 4] = PED.FLEE; P[o + 7] = 6; P[o + 5] = t.x; P[o + 6] = t.z; } }
    }
  }
  private _pose = [0, 0, 0];
  update(dt: number) {
    if (!this.template) return; const P = this.sim().peds; const f = this.g.camera.position;
    for (let i = 0; i < PED_CAP; i++) {
      const o = i * PF; const on = P[o + 12] > 0; const v = this.views[i];
      if (!on) { if (v) v.root.visible = false; continue; }
      const d = Math.hypot(P[o] - f.x, P[o + 1] - f.z); if (d > 170) { if (v) v.root.visible = false; continue; }
      const pv = this.view(i); pv.root.visible = true; if (pv.mat) pv.mat.color.setHex(this.tints[i]);
      const rg = this.ragdolls.get(i);
      if (rg) { const t = rg.body.translation(), q = rg.body.rotation(); pv.root.position.set(t.x, Math.max(0.05, t.y - 0.8), t.z); if (rg.t < 0.6) pv.root.quaternion.set(q.x, q.y, q.z, q.w); else pv.root.quaternion.slerp(new THREE.Quaternion(), Math.min(1, dt * 6)); this.play(pv, 'fall'); }
      else {
        const tr: any = this.g.registry.get('traffic'); const ps = tr?.prevPeds?.length === P.length ? tr.lerpPose(P, tr.prevPeds, o, this._pose) : [P[o], P[o + 1], P[o + 2]];
        pv.root.position.set(ps[0], 0.18, ps[1]); pv.root.rotation.set(0, ps[2], 0);
        const st = P[o + 4] | 0; this.play(pv, st === PED.COWER ? 'cower' : st === PED.FLEE ? 'run' : P[o + 3] > 0.2 ? 'walk' : 'idle');
      }
      if (d < 90) pv.mixer.update(dt);
    }
  }
}
