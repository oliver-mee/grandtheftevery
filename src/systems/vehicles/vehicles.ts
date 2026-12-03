import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { Vehicle } from '../../entities/vehicle';
import { MODELS } from '../../data/vehicles';
import type { Physics } from '../../physics/physics';

export class VehicleSystem implements System {
  id = 'vehicles'; deps = ['physics', 'world'];
  list: Vehicle[] = [];
  g!: Game; phys!: Physics;
  init(g: Game) {
    this.g = g; this.phys = g.registry.get<Physics>('physics')!;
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
  postPhysics() { for (const v of this.list) v.readBack(); }
  update(dt: number) { const a = this.g.loop?.alpha ?? 1; for (const v of this.list) v.render(a, dt); }
  nearest(p: THREE.Vector3, max = 4) { let best: Vehicle | null = null, bd = max; for (const v of this.list) { const d = v.position.distanceTo(p); if (d < bd) { bd = d; best = v; } } return best; }
}
