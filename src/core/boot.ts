/** Boot progress, ETA and per-step watchdog (pure logic; the UI and Game drive it).
 * Steps carry an expected duration (ms). The bar moves by expected weight, the current step fills with time
 * (capped at 90% of its share), and the ETA scales the remaining expected time by how fast this machine has been so far. */
export interface BootStep { id: string; label: string; est: number }
export interface StepRecord { id: string; ms: number }

export class BootTracker {
  steps: BootStep[]; done: StepRecord[] = []; cur = -1; curStart = 0; t0: number;
  constructor(steps: BootStep[], public now: () => number = () => performance.now(), profile?: Record<string, number>) {
    // a stored profile from the last boot on this device replaces the defaults (smoothed)
    this.steps = steps.map(s => ({ ...s, est: profile?.[s.id] != null ? Math.max(5, profile[s.id] * 0.7 + s.est * 0.3) : s.est }));
    this.t0 = now();
  }
  get total() { return this.steps.reduce((a, s) => a + s.est, 0); }
  index(id: string) { return this.steps.findIndex(s => s.id === id); }
  start(id: string) { let i = this.index(id); if (i < 0) { this.steps.push({ id, label: id, est: 50 }); i = this.steps.length - 1; } this.cur = i; this.curStart = this.now(); return this.steps[i]; }
  end(id: string) { const ms = this.now() - this.curStart; this.done.push({ id, ms }); return ms; }
  current() { return this.cur >= 0 ? this.steps[this.cur] : null; }
  elapsed() { return this.now() - this.t0; }
  stepElapsed() { return this.now() - this.curStart; }
  /** 0..1 progress: finished steps by weight + time-based fill of the current step, never past 90% of its share. */
  progress() {
    const tot = this.total || 1; let p = 0;
    for (const r of this.done) { const s = this.steps[this.index(r.id)]; if (s) p += s.est; }
    const c = this.current(); if (c && !this.done.some(r => r.id === c.id)) p += c.est * Math.min(0.9, this.stepElapsed() / Math.max(1, c.est));
    return Math.max(0, Math.min(1, p / tot));
  }
  /** Seconds left: remaining expected time x speed factor (actual/expected so far, clamped 0.5..3). */
  eta() {
    let exp = 0, act = 0; for (const r of this.done) { const s = this.steps[this.index(r.id)]; if (s) { exp += s.est; act += r.ms; } }
    const k = exp > 200 ? Math.max(0.5, Math.min(3, act / exp)) : 1;
    let rem = 0; for (let i = 0; i < this.steps.length; i++) { const s = this.steps[i]; if (this.done.some(r => r.id === s.id)) continue; rem += i === this.cur ? Math.max(s.est * 0.1, s.est - this.stepElapsed() / k) : s.est; }
    return Math.max(0, (rem * k) / 1000);
  }
  /** Last-boot durations to store for the next ETA. */
  profile() { const o: Record<string, number> = {}; for (const r of this.done) o[r.id] = Math.round(r.ms); return o; }
}

export const fmtClock = (s: number) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
/** "0:12 elapsed · ~0:08 left" */
export function etaText(elapsedS: number, leftS: number) { return fmtClock(elapsedS) + ' elapsed · ~' + fmtClock(leftS) + ' left'; }

/** Watchdog timeouts per step (ms). Shader compile never blocks boot: it is raced and skipped instead. */
export const WATCHDOG = { default: 20000, city: 40000, shaders: 12000, renderer: 20000, warnAt: 3000 };

/** Race a step against its watchdog. Resolves 'ok' or 'stuck' (the step's promise keeps running). */
export async function guard<T>(p: Promise<T> | T, ms: number, onStuck: () => void): Promise<'ok' | 'stuck'> {
  let timer: any; const stuck = new Promise<'stuck'>(res => { timer = setTimeout(() => { onStuck(); res('stuck'); }, ms); });
  try { const r = await Promise.race([Promise.resolve(p).then(() => 'ok' as const), stuck]); return r; } finally { clearTimeout(timer); }
}
