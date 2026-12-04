export const median = (a: number[]) => { if (!a.length) return 16.7; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
/** True when frame times sit flat on a slow cap (30 fps or less) with almost no jitter: the browser or OS is throttling
 * the tab, not the GPU. GPU-bound frames jitter by several ms. */
export function isSteadyCap(dtMs: number[]) {
  if (dtMs.length < 60) return false; const m = median(dtMs); if (m < 30) return false;
  const near = dtMs.filter(d => Math.abs(d - m) < 1.5).length; return near / dtMs.length >= 0.9;
}
