import type { Game } from './game';
/** Developer logs, on by default (Oliver's playtest builds): [boot] [perf] [shader] [fx] [gpu] [physics] [asset] [error].
 * Every category is throttled per key so a repeating problem logs once per window with a suppressed count.
 * `?quiet` turns the periodic [perf] line off. */
const last = new Map<string, { t: number; n: number }>();
/** 0.6.1: every channel is on by default in every build, the published Commons build included (no URL flag needed).
 * The Settings toggle (0.8.0) will flip `on`. `?quiet` still mutes the periodic [perf] line. */
export const DEVLOG = { on: true, channels: ['boot', 'perf', 'shader', 'fx', 'gpu', 'physics', 'asset', 'render', 'input', 'error'] };
export function dlog(cat: string, msg: string, opts: { key?: string; every?: number; level?: 'log' | 'warn' } = {}) {
  if (!DEVLOG.on && cat !== 'error') return;
  const key = cat + ':' + (opts.key ?? msg); const now = performance.now(); const every = opts.every ?? 5000;
  const e = last.get(key);
  if (e && now - e.t < every) { e.n++; return; }
  const extra = e && e.n ? ' (+' + e.n + ' similar suppressed)' : '';
  last.set(key, { t: now, n: 0 });
  (opts.level === 'warn' ? console.warn : console.log)('[' + cat + '] ' + msg + extra);
}
export const dwarn = (cat: string, msg: string, key?: string, every?: number) => dlog(cat, msg, { key, every, level: 'warn' });

/** Frame-time stats for [perf]: average, 1% low, long frames (>50 ms) with their dominant cause. */
export class PerfLog {
  frames: number[] = []; long: { ms: number; cause: string }[] = []; t = 0;
  parts = { sim: 0, update: 0, render: 0 };
  constructor(private g: Game, public interval = 10) {}
  sample(dtMs: number) {
    if (this.g.mode !== 'play') { this.frames.length = 0; this.long.length = 0; this.t = 0; return; }
    this.frames.push(dtMs);
    if (dtMs > 50) {
      const p = this.parts; const top = Object.entries(p).sort((a, b) => b[1] - a[1])[0];
      const known = p.sim + p.update + p.render;
      const cause = known < dtMs * 0.4 ? 'outside the game loop (browser/GC/compositor, ' + Math.round(dtMs - known) + ' ms)' : top[0] === 'render' ? 'render ' + top[1].toFixed(0) + ' ms (new shaders or heavy pass)' : top[0] + ' ' + top[1].toFixed(0) + ' ms';
      this.long.push({ ms: dtMs, cause });
    }
    this.t += dtMs / 1000;
    if (this.t >= this.interval && !this.g.params.has('quiet')) {
      const s = [...this.frames].sort((a, b) => a - b); const avg = s.reduce((a, b) => a + b, 0) / s.length;
      const p99 = s[Math.min(s.length - 1, Math.floor(s.length * 0.99))];
      const r: any = this.g.render; const info = r.info();
      const causes: Record<string, number> = {}; for (const l of this.long) { const k = l.cause.replace(/[\d.]+ ms/g, '').trim(); causes[k] = (causes[k] || 0) + 1; }
      dlog('perf', 'fps ' + (1000 / avg).toFixed(1) + ' avg · 1% low ' + (1000 / p99).toFixed(1) + ' · frame ' + avg.toFixed(1) + ' ms · long frames ' + this.long.length + (this.long.length ? ' (' + Object.entries(causes).map(([k, n]) => n + 'x ' + k).join('; ') + ')' : '') + ' · draws ' + info.drawCalls + ' · ' + r.backend + '/' + r.presetKey + ' x' + r.dynScale.toFixed(2), { key: 'periodic', every: 0 });
      this.frames.length = 0; this.long.length = 0; this.t = 0;
    }
  }
}

/** Global hooks: uncaught errors/rejections with context, three.js shader/pipeline errors, WebGPU device errors. */
export function installDevHooks(g: Game) {
  const ctx = () => { const pl: any = g.registry?.get('player'); const p = pl?.cur; return 'mode=' + g.mode + ' backend=' + (g.render?.backend || '?') + ' preset=' + (g.render?.presetKey || '?') + (p ? ' pos=' + p.x.toFixed(0) + ',' + p.z.toFixed(0) : '') + ' v' + g.version; };
  window.addEventListener('error', e => dwarn('error', 'uncaught: ' + (e.message || e) + ' at ' + (e.filename || '').split('/').pop() + ':' + e.lineno + ' · ' + ctx(), String(e.message)));
  window.addEventListener('unhandledrejection', e => { const r: any = (e as any).reason; dwarn('error', 'unhandled rejection: ' + (r?.message || r) + ' · ' + ctx(), String(r?.message || r)); });
  const orig = console.error.bind(console);
  console.error = (...a: any[]) => {
    try { const s = a.map(x => typeof x === 'string' ? x : x?.message || '').join(' '); if (/THREE\./.test(s) && /shader|Shader|pipeline|Pipeline|TSL|program|compile/.test(s)) dlog('shader', 'compile/pipeline failure: ' + s.slice(0, 220) + ' · ' + ctx(), { key: s.slice(0, 80), every: 10000, level: 'warn' }); } catch {}
    orig(...a);
  };
}
/** Hook the active WebGPU device (call after every renderer (re)create). */
export function hookDevice(g: Game) {
  const be: any = (g.render.renderer as any)?.backend; const dev: GPUDevice | undefined = be?.device;
  if (!dev || (dev as any).__gteHooked) return; (dev as any).__gteHooked = true;
  dev.addEventListener?.('uncapturederror', (e: any) => dwarn('gpu', 'uncaptured ' + (e.error?.constructor?.name || 'error') + ': ' + String(e.error?.message || e).slice(0, 240), String(e.error?.message).slice(0, 60), 10000));
  dev.lost?.then((info: any) => dwarn('gpu', 'device lost (' + (info?.reason ?? '?') + '): ' + (info?.message || '')));
}
