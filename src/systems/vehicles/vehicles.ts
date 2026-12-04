import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { Vehicle } from '../../entities/vehicle';
import { MODELS } from '../../data/vehicles';
import type { Physics } from '../../physics/physics';
import { dwarn } from '../../core/devlog';

export class VehicleSystem implements System {
  id = 'vehicles'; deps = ['physics', 'world'];
  list: Vehicle[] = [];
  g!: Game; phys!: Physics;
  blastUntil = 0;
  init(g: Game) {
    this.g = g; this.phys = g.registry.get<Physics>('physics')!;
    g.events.on('explosion', () => { this.blastUntil = performance.now() + 400; });
    g.debug.action('vehicles.spawn', (model = 'coastline', x?: number, z?: number, yaw = 0) => {
      const p = g.registry.get<any>('player'); const at = x != null ? new THREE.Vector3(+x, 0.3, +z!) : p ? p.position.clone().add(new THREE.Vector3(Math.sin(p.yaw) * 6, 0.3, Math.cos(p.yaw) * 6)) : new THREE.Vector3();
      const v = this.spawn(String(model), at, Number(yaw) || (p ? p.yaw : 0)); v.locked = false; return v.id;
    });
    g.debug.action('vehicles.list', () => this.list.map(v => ({ id: v.id, model: v.model.id, pos: v.position.toArray().map(n => +n.toFixed(1)), speed: +(v.speed * 3.6).toFixed(1) })));
  }
  spawn(model: string, pos: THREE.Vector3, yaw: number, paint?: number) {
    const m = MODELS[model] || MODELS.coastline;
    const v = new Vehicle(this.phys, m, pos, yaw, paint ?? m.paints[Math.floor(Math.random() * m.paints.length)]);
    this.g.world.add(v.vis.root); this.list.push(v); return v;
  }
  remove(v: Vehicle) { v.dispose(this.g.world); this.list = this.list.filter(x => x !== v); }
  byCollider(handle: number) { return this.list.find(v => v.collider.handle === handle); }
  fixedUpdate(dt: number) { for (const v of this.list) v.fixedUpdate(dt); }
  /** Physics anomaly guard: NaN, sudden huge velocity changes (a launch) and teleports are logged and contained. */
  /** Baseline velocity right before the step, so speed set on purpose (tests, jobs, scripted launches) is not flagged. */
  prePhysics() { for (const v of this.list) { const l = v.body.linvel(); v.lastVel = { x: l.x, y: l.y, z: l.z }; } }
  postPhysics() {
    for (const v of this.list) {
      const before = v.lastVel; v.readBack(); const lv = v.body.linvel(); const t = v.body.translation();
      if (!isFinite(t.x + t.y + t.z + lv.x + lv.y + lv.z)) { dwarn('physics', 'NaN on ' + v.model.id + ' #' + v.id + ', reset to last good position'); v.body.setTranslation({ x: v.prevPos.x, y: v.prevPos.y + 0.5, z: v.prevPos.z }, true); v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); v.body.setAngvel({ x: 0, y: 0, z: 0 }, true); continue; }
      // only a sudden speed GAIN is a launch; crashes legitimately lose a lot of speed in one step
      const sb = Math.hypot(before.x, before.y, before.z), sa = Math.hypot(lv.x, lv.y, lv.z);
      if (sa - sb > 18 && !v.exploded && v.simT > 0.1 && performance.now() > this.blastUntil) { dwarn('physics', 'huge impulse on ' + v.model.id + ' #' + v.id + ': speed jumped ' + Math.hypot(before.x, before.y, before.z).toFixed(1) + ' -> ' + Math.hypot(lv.x, lv.y, lv.z).toFixed(1) + ' m/s in one step at ' + t.x.toFixed(0) + ',' + t.y.toFixed(1) + ',' + t.z.toFixed(0) + (v.driver ? ' (player inside)' : '') + ', clamped', 'imp' + v.id); v.body.setLinvel(before, true); v.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
      else if (v.curPos.distanceTo(v.prevPos) > 15 && !v.teleported) dwarn('physics', 'teleport of ' + v.model.id + ' #' + v.id + ': ' + v.curPos.distanceTo(v.prevPos).toFixed(1) + ' m in one step');
      v.teleported = false;
    }
  }
  update(dt: number) { const a = this.g.loop?.alpha ?? 1; for (const v of this.list) v.render(a, dt); }
  nearest(p: THREE.Vector3, max = 4) { let best: Vehicle | null = null, bd = max; for (const v of this.list) { const d = v.position.distanceTo(p); if (d < bd) { bd = d; best = v; } } return best; }
}
