import type { Game } from './game';
import { AUTOTESTS } from './autotests';

type Action = (...args: any[]) => any;
export interface View { p: [number, number, number]; q?: [number, number, number]; yaw: number; pitch: number; t: number; w: string }

/** window.__game debug API, URL params, F3 overlay, autotest runner. */
export class Debug {
  actions = new Map<string, Action>();
  errors: string[] = [];
  overlay: HTMLElement | null = null;
  testing = false;
  results: { name: string; pass: boolean; msg?: string; ms: number }[] = [];
  private fpsAcc = 0; private fpsN = 0; fps = 0; frameMs = 0; private ovT = 0;
  constructor(private g: Game) {
    const api: any = {
      ready: false, game: g,
      debug: { list: () => [...this.actions.keys()].sort(), run: (a: string, ...args: any[]) => this.run(a, ...args) },
      autotest: { results: this.results, done: false },
    };
    (window as any).__game = api;
    window.addEventListener('error', e => this.errors.push(String(e.message || e)));
    window.addEventListener('unhandledrejection', e => this.errors.push('unhandled: ' + String((e as any).reason?.message || (e as any).reason)));
    window.addEventListener('keydown', e => { if (e.code === 'F3') { e.preventDefault(); this.toggleOverlay(); } });
    const A = this.action.bind(this);
    A('time.set', (h: number) => { g.state.world.time = ((Number(h) % 24) + 24) % 24; return g.state.world.time; });
    A('player.teleport', (x: number, y: number, z: number) => { g.events.emit('teleport', { x: +x, y: +y, z: +z }); return [x, y, z]; });
    A('money.add', (n: number) => { g.state.cash += Number(n) || 0; g.events.emit('cashChanged', g.state.cash); return g.state.cash; });
    A('vehicles.spawn', () => 'vehicles arrive in phase 2');
    A('heat.set', () => 'heat arrives in phase 4');
    A('core.errors', () => ({ console: [...this.errors], systems: g.registry.errors }));
    A('core.systems', () => ({ active: g.registry.active(), disabled: [...g.registry.disabled] }));
    A('core.perf', () => this.perf());
    A('save.dump', () => JSON.parse(JSON.stringify(g.collectState())));
    A('render.backend', async (b: string) => { await g.render.switchBackend(b === 'webgpu' ? 'webgpu' : 'webgl'); return g.render.backend; });
    A('render.preset', (p: string) => { g.render.applyPreset(p); return g.render.presetKey; });
    A('render.deviceLost', () => { (g.render.renderer as any).onDeviceLost({ api: g.render.backend, message: 'simulated', reason: null }); return 'ok'; });
    A('view.get', () => this.viewString());
    A('view.set', (s: string) => { this.applyView(s); return 'ok'; });
    A('game.start', (k = 'new') => g.startGame(k as any));
  }
  action(name: string, fn: Action) { this.actions.set(name, fn); }
  async run(name: string, ...args: any[]) { const a = this.actions.get(name); if (!a) throw new Error('unknown action ' + name); return await a(...args); }
  perf() {
    const ph: any = this.g.registry.get('physics'); const ai: any = this.g.registry.get('traffic');
    return { fps: +this.fps.toFixed(1), frameMs: +this.frameMs.toFixed(2), ...this.g.render.info(), physicsMs: +(ph?.ms || 0).toFixed(2), aiMs: +(ai?.ms || 0).toFixed(2), backend: this.g.render.backend, preset: this.g.render.presetKey, dynScale: this.g.render.dynScale };
  }
  viewString() {
    const c = this.g.camera; const cs: any = this.g.registry.get('camera'); const pp = this.g.state.player.pos;
    const v: View = { p: [+c.position.x.toFixed(2), +c.position.y.toFixed(2), +c.position.z.toFixed(2)], q: [+pp[0].toFixed(2), +pp[1].toFixed(2), +pp[2].toFixed(2)], yaw: +(cs?.yaw ?? c.rotation.y).toFixed(3), pitch: +(cs?.pitch ?? c.rotation.x).toFixed(3), t: +this.g.state.world.time.toFixed(2), w: this.g.state.world.weather };
    return btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  applyView(s: string) {
    const v: View = JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
    this.g.state.world.time = v.t; this.g.state.world.weather = v.w;
    this.g.events.emit('viewBookmark', v);
  }
  toggleOverlay() {
    if (this.overlay) { this.overlay.remove(); this.overlay = null; return; }
    this.overlay = document.createElement('div'); this.overlay.id = 'debug';
    document.getElementById('ui')!.append(this.overlay);
  }
  frame(dt: number) {
    this.fpsAcc += dt; this.fpsN++; this.frameMs = this.frameMs * 0.9 + dt * 1000 * 0.1;
    if (this.fpsAcc >= 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    if (this.overlay && (this.ovT += dt) > 0.25) {
      this.ovT = 0; const p = this.perf();
      this.overlay.textContent = 'FPS ' + p.fps + '  (' + p.frameMs + ' ms)\nDraw calls ' + p.drawCalls + '  Tris ' + p.triangles + '\nPhysics ' + p.physicsMs + ' ms  AI ' + p.aiMs + ' ms\n' + p.backend.toUpperCase() + ' · ' + p.preset + ' · res x' + p.dynScale.toFixed(2) + '\nSystems: ' + this.g.registry.active().join(', ') + '\nErrors: ' + (this.errors.length + this.g.registry.errors.length) + (this.g.registry.errors.length ? '\n' + this.g.registry.errors.map(e => '[system:' + e.id + '] ' + e.message).join('\n') : '');
      const b = document.createElement('button'); b.textContent = 'Copy view'; b.onclick = () => { const url = location.origin + location.pathname + '?' + new URLSearchParams({ ...Object.fromEntries(this.g.params), view: this.viewString() }); navigator.clipboard?.writeText(url).catch(() => {}); this.g.toast('View link copied'); };
      this.overlay.append(document.createElement('br'), b);
    }
  }
  async afterBoot() {
    const P = this.g.params;
    (window as any).__game.ready = true;
    if (P.has('perf')) this.toggleOverlay();
    if (P.has('notitle') || P.has('autotest') || P.has('bench')) await this.g.startGame(P.has('newgame') ? 'new' : 'continue');
    if (P.get('view')) { try { this.applyView(P.get('view')!); } catch (e) { console.warn('bad view param'); } }
    const acts = P.get('actions');
    if (acts) for (const part of acts.split(';')) { const [name, ...args] = part.split(':'); try { console.log('[debug] ' + name + ' ->', await this.run(name, ...(args.join(':').split(',').filter(Boolean)))); } catch (e: any) { console.warn('[debug] action failed ' + name + ': ' + e.message); } }
    const at = P.get('autotest'); if (at) await this.runAutotests(at);
  }
  async runAutotests(which: string) {
    this.testing = true;
    const names = which === 'all' ? Object.keys(AUTOTESTS) : which.split(',');
    const ctx = mkCtx(this.g);
    for (const n of names) {
      const t0 = performance.now(); const fn = AUTOTESTS[n];
      if (!fn) { this.results.push({ name: n, pass: false, msg: 'unknown test', ms: 0 }); console.log('AUTOTEST FAIL ' + n + ': unknown test'); continue; }
      try { await fn(ctx); const ms = Math.round(performance.now() - t0); this.results.push({ name: n, pass: true, ms }); console.log('AUTOTEST PASS ' + n + ' (' + ms + ' ms)'); }
      catch (e: any) { const ms = Math.round(performance.now() - t0); this.results.push({ name: n, pass: false, msg: e?.message || String(e), ms }); console.log('AUTOTEST FAIL ' + n + ': ' + (e?.message || e)); }
    }
    const fail = this.results.filter(r => !r.pass).length;
    console.log('AUTOTEST DONE pass=' + (this.results.length - fail) + ' fail=' + fail);
    (window as any).__game.autotest.done = true; this.testing = false;
  }
}
export interface Ctx { g: Game; assert(c: any, msg: string): void; wait(ms: number): Promise<void>; frames(n: number): Promise<void>; near(a: number, b: number, eps: number, msg: string): void }
function mkCtx(g: Game): Ctx {
  return {
    g,
    assert(c, msg) { if (!c) throw new Error(msg); },
    near(a, b, eps, msg) { if (!(Math.abs(a - b) <= eps)) throw new Error(msg + ' (got ' + a + ', want ' + b + ' ±' + eps + ')'); },
    wait: (ms) => new Promise(r => setTimeout(r, ms)),
    frames: (n) => new Promise(r => { let k = 0; const off = g.events.on('frame', () => { if (++k >= n) { off(); r(); } }); }),
  };
}
