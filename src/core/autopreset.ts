/** Auto graphics preset (0.6.1). Measures at each candidate preset after boot settles, stepping up from Medium, and keeps
 * the highest preset that holds the target frame rate. The target respects the display refresh: a 60 Hz screen can never
 * show more than 60 fps, so the old "fps at Medium / cost ratio" guess could never pick High or Ultra.
 * See docs/solutions/performance-issues/auto-preset-picks-low-on-fast-macs.md. */
export const REFRESH_RATES = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];
export const ORDER = ['low', 'medium', 'high', 'ultra'];

export interface Sample { avgFps: number; lowFps: number; frames: number }
/** Frame times in ms (compile stalls over 250 ms are dropped: they are one-off shader work, not steady load). */
export function summarise(dtMs: number[]): Sample {
  const d = dtMs.filter(x => x > 0 && x < 250); if (!d.length) return { avgFps: 0, lowFps: 0, frames: 0 };
  const s = [...d].sort((a, b) => a - b); const avg = s.reduce((a, b) => a + b, 0) / s.length;
  const p95 = s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
  return { avgFps: 1000 / avg, lowFps: 1000 / p95, frames: s.length };
}
/** Display refresh from the fastest steady frames (10th percentile), snapped to a common rate. */
export function estimateRefresh(dtMs: number[]): number {
  const d = dtMs.filter(x => x > 0 && x < 250).sort((a, b) => a - b); if (!d.length) return 60;
  const hz = 1000 / d[Math.floor(d.length * 0.1)];
  let best = 60; for (const r of REFRESH_RATES) if (Math.abs(r - hz) < Math.abs(best - hz)) best = r; return best;
}
/** Frame rate a preset must hold: 58 fps, or just under the refresh rate on a slower display. */
export const targetFps = (refreshHz: number) => Math.min(58, refreshHz - 2);
export function passes(s: Sample, refreshHz: number) { const t = targetFps(refreshHz); return s.frames >= 20 && s.avgFps >= t && s.lowFps >= t * 0.8; }

/** Step-up search: start at Medium; if Medium fails, drop to Low; otherwise climb while the next preset passes. */
export class PresetSearch {
  current = 'medium'; best: string | null = null; done = false; log: string[] = [];
  constructor(public refreshHz = 60) {}
  /** feed the measurement for `current`; returns the next preset to measure or null when finished (pick in `best`) */
  feed(s: Sample): string | null {
    const ok = passes(s, this.refreshHz);
    this.log.push(this.current + ' ' + s.avgFps.toFixed(1) + ' avg / ' + s.lowFps.toFixed(1) + ' low ' + (ok ? 'pass' : 'fail'));
    const i = ORDER.indexOf(this.current);
    if (ok) { this.best = this.current; if (i < ORDER.length - 1) { this.current = ORDER[i + 1]; return this.current; } }
    else if (this.current === 'medium') { this.best = 'low'; }
    else if (!this.best) this.best = ORDER[Math.max(0, i - 1)];
    this.done = true; return null;
  }
}
/** Pure end-to-end pick from per-preset frame-time runs (used by unit tests and the autotest). */
export function pickPreset(runs: Record<string, number[]>, refreshHz: number) {
  const ps = new PresetSearch(refreshHz); let next: string | null = ps.current;
  while (next) next = ps.feed(summarise(runs[next] || []));
  return ps.best || 'medium';
}
