import type { Game } from './game';
export interface System {
  id: string;
  deps?: string[];
  init?(g: Game): void | Promise<void>;
  update?(dt: number): void;
  fixedUpdate?(dt: number): void;
  /** physics system only: steps the world after every fixedUpdate */
  physicsStep?(dt: number): void;
  /** runs after the physics step (read back transforms, contacts) */
  postPhysics?(dt: number): void;
  /** after every fixedUpdate, right before the physics step (sees velocities set by any system or test) */
  prePhysics?(dt: number): void;
  dispose?(): void;
  save?(): any;
  load?(data: any): void;
}
export interface SystemError { id: string; phase: string; message: string; time: number }

/** Boots systems in dependency order; a system that throws is logged, disabled for the session and reported. */
export class Registry {
  systems: System[] = [];
  byId = new Map<string, System>();
  disabled = new Set<string>();
  errors: SystemError[] = [];
  constructor(private game: Game) {}
  register(s: System) { if (this.byId.has(s.id)) throw new Error('dup system ' + s.id); this.byId.set(s.id, s); this.systems.push(s); return s; }
  get<T extends System = System>(id: string): T | undefined { return this.byId.get(id) as T; }
  isActive(id: string) { return this.byId.has(id) && !this.disabled.has(id); }
  /** Topological order; throws on cycles or missing deps. */
  order(filter?: Set<string>): System[] {
    const out: System[] = [], state = new Map<string, number>();
    const visit = (id: string, from?: string) => {
      const s = this.byId.get(id); if (!s) throw new Error('missing system ' + id + (from ? ' (needed by ' + from + ')' : ''));
      const st = state.get(id); if (st === 2) return; if (st === 1) throw new Error('cycle at ' + id);
      state.set(id, 1); for (const d of s.deps || []) visit(d, id); state.set(id, 2); out.push(s);
    };
    for (const s of this.systems) if (!filter || filter.has(s.id)) visit(s.id);
    return out;
  }
  fail(s: System, phase: string, e: any) {
    const message = (e && e.message) || String(e);
    this.errors.push({ id: s.id, phase, message, time: performance.now() });
    this.disabled.add(s.id);
    console.warn('[system:' + s.id + '] disabled after error in ' + phase + ': ' + message);
    this.game.events.emit('systemFailed', { id: s.id, phase, message });
  }
  /** Boot systems in dependency order. `run` wraps each init (progress, timing, watchdog); default just awaits it. */
  async initAll(filter?: Set<string>, run?: (s: System, init: () => Promise<void>) => Promise<void>) {
    const ordered = this.order(filter);
    // systems not in the subset are disabled
    for (const s of this.systems) if (!ordered.includes(s)) this.disabled.add(s.id);
    for (const s of ordered) {
      if (s.deps?.some(d => this.disabled.has(d))) { this.disabled.add(s.id); continue; }
      const init = async () => { try { await s.init?.(this.game); } catch (e) { this.fail(s, 'init', e); } };
      if (run) await run(s, init); else await init();
    }
  }
  fixedUpdate(dt: number) {
    for (const s of this.systems) if (s.fixedUpdate && !this.disabled.has(s.id)) { try { s.fixedUpdate(dt); } catch (e) { this.fail(s, 'fixedUpdate', e); } }
    for (const s of this.systems) if (s.prePhysics && !this.disabled.has(s.id)) { try { s.prePhysics(dt); } catch (e) { this.fail(s, 'prePhysics', e); } }
    for (const s of this.systems) if (s.physicsStep && !this.disabled.has(s.id)) { try { s.physicsStep(dt); } catch (e) { this.fail(s, 'physicsStep', e); } }
    for (const s of this.systems) if (s.postPhysics && !this.disabled.has(s.id)) { try { s.postPhysics(dt); } catch (e) { this.fail(s, 'postPhysics', e); } }
  }
  update(dt: number) { for (const s of this.systems) if (s.update && !this.disabled.has(s.id)) { try { s.update(dt); } catch (e) { this.fail(s, 'update', e); } } }
  active() { return this.systems.filter(s => !this.disabled.has(s.id)).map(s => s.id); }
}
