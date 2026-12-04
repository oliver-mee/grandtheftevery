import RAPIER from '@dimforge/rapier3d-compat';
import type { Game } from '../core/game';
import type { System } from '../core/registry';

/** Collision groups: membership << 16 | filter. */
export const GROUP = { WORLD: 1, PLAYER: 2, VEHICLE: 4, PED: 8, DEBRIS: 16, TRIGGER: 32 };
export const groups = (member: number, filter: number) => (member << 16) | filter;
export type Surface = 'asphalt' | 'concrete' | 'sand' | 'grass' | 'metal' | 'glass' | 'wood' | 'water';

/** Rapier wrapper: single-threaded WASM (no SharedArrayBuffer on Commons). */
export class Physics implements System {
  id = 'physics';
  R = RAPIER;
  world!: RAPIER.World;
  ms = 0;
  surfaces = new Map<number, Surface>(); // collider handle -> surface category
  events!: RAPIER.EventQueue;
  /** contact force listeners: (h1, h2, totalForceMagnitude) */
  forceListeners: ((h1: number, h2: number, f: number, dir: { x: number; y: number; z: number }) => void)[] = [];
  async init(g: Game) {
    await (RAPIER as any).init({});
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.events = new RAPIER.EventQueue(true);
  }
  physicsStep() {
    const t = performance.now();
    this.world.step(this.events);
    this.events.drainContactForceEvents((e: any) => { const f = e.totalForceMagnitude(); const d = e.maxForceDirection(); for (const l of this.forceListeners) l(e.collider1(), e.collider2(), f, d); });
    this.events.drainCollisionEvents(() => {});
    this.ms = this.ms * 0.9 + (performance.now() - t) * 0.1;
  }
  addStaticBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, surface: Surface = 'concrete', yaw = 0) {
    const d = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setCollisionGroups(groups(GROUP.WORLD, 0xffff));
    if (yaw) d.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    const c = this.world.createCollider(d); this.surfaces.set(c.handle, surface); return c;
  }
  surfaceOf(handle: number): Surface { return this.surfaces.get(handle) || 'concrete'; }
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, filterGroups = groups(0xffff, GROUP.WORLD), exclude?: any) {
    const ray = new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz });
    const hit = this.world.castRay(ray, max, true, undefined, filterGroups, exclude);
    if (!hit) return null;
    return { toi: (hit as any).timeOfImpact ?? (hit as any).toi, collider: hit.collider };
  }
}
