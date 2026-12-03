/** Fixed 60 Hz simulation with interpolated rendering. Frame delta clamped to 100 ms. */
export const FIXED_DT = 1 / 60;
export class Loop {
  acc = 0; last = 0; lastDt = 1 / 60; running = false; alpha = 0; timeScale = 1; frame = 0;
  simTime = 0; realTime = 0;
  constructor(private fixed: (dt: number) => void, private render: (dt: number, alpha: number) => void) {}
  start() { if (this.running) return; this.running = true; this.last = performance.now(); requestAnimationFrame(this.tick); }
  stop() { this.running = false; }
  /** manual stepping for tests */
  step(seconds: number) { const n = Math.round(seconds / FIXED_DT); for (let i = 0; i < n; i++) { this.fixed(FIXED_DT); this.simTime += FIXED_DT; } }
  private tick = (now: number) => {
    if (!this.running) return;
    let dt = (now - this.last) / 1000; this.last = now;
    if (dt > 0.1) dt = 0.1; if (dt < 0) dt = 0;
    this.realTime += dt; this.lastDt = dt;
    this.acc += dt * this.timeScale;
    let steps = 0;
    while (this.acc >= FIXED_DT && steps < 8) { this.fixed(FIXED_DT); this.simTime += FIXED_DT; this.acc -= FIXED_DT; steps++; }
    if (steps >= 8) this.acc = 0;
    this.alpha = this.acc / FIXED_DT;
    this.frame++;
    this.render(dt, this.alpha);
    requestAnimationFrame(this.tick);
  };
}
