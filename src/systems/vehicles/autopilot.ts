import type { Vehicle } from '../../entities/vehicle';
/** Simple path-following driver used by the bench drive and the drive-time test (traffic AI arrives in phase 3). */
export class Autopilot {
  i = 1; done = false; maxKmh: number; stuckT = 0; reverseT = 0; blockedT = 0; overtakeT = 0;
  /** optional: distance to the nearest obstacle ahead (traffic), for braking */
  ahead: ((v: Vehicle) => number) | null = null;
  constructor(public v: Vehicle, public pts: [number, number][], maxKmh = 60) { this.maxKmh = maxKmh; }
  step() {
    const v = this.v; if (this.done || this.pts.length < 2) { v.input = { throttle: 0, brake: 1, steer: 0, handbrake: false }; return; }
    const p = v.curPos; let tgt = this.pts[this.i];
    // overtaking: steer into the left lane while passing a blocked car
    if (this.overtakeT > 0) { this.overtakeT -= 1 / 60; const prev = this.pts[this.i - 1] || tgt; const ux = tgt[0] - prev[0], uz = tgt[1] - prev[1], L = Math.hypot(ux, uz) || 1; tgt = [tgt[0] + uz / L * 3.6, tgt[1] - ux / L * 3.6]; }
    if (Math.hypot(tgt[0] - p.x, tgt[1] - p.z) < 9) { this.i++; if (this.i >= this.pts.length) { this.done = true; return; } tgt = this.pts[this.i]; }
    // knocked off the road (traffic, a spin): rejoin the route 10 m ahead of the nearest point instead of cutting
    // straight across a block towards the next corner
    { const prev = this.pts[this.i - 1]; if (prev && this.overtakeT <= 0) { const sx = tgt[0] - prev[0], sz = tgt[1] - prev[1], L2 = sx * sx + sz * sz || 1; const u = Math.max(0, Math.min(1, ((p.x - prev[0]) * sx + (p.z - prev[1]) * sz) / L2)); const qx = prev[0] + sx * u, qz = prev[1] + sz * u; if (Math.hypot(p.x - qx, p.z - qz) > 5) { const L = Math.sqrt(L2); const k = u <= 0.001 ? 0 : Math.min(1, u + 10 / L); tgt = [prev[0] + sx * k, prev[1] + sz * k]; /* behind the segment start: go back to that corner first */ } } }
    const f = v.forward(); const yaw = Math.atan2(f.x, f.z); const want = Math.atan2(tgt[0] - p.x, tgt[1] - p.z);
    let d = want - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    // slow for the upcoming corner
    const nxt = this.pts[Math.min(this.pts.length - 1, this.i + 1)];
    const a1 = Math.atan2(tgt[0] - p.x, tgt[1] - p.z), a2 = Math.atan2(nxt[0] - tgt[0], nxt[1] - tgt[1]);
    let turn = Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
    const distToCorner = Math.hypot(tgt[0] - p.x, tgt[1] - p.z);
    const cornerKmh = turn > 0.5 ? 24 : this.maxKmh;
    const brakeDist = Math.max(0, (v.speed * v.speed - (cornerKmh / 3.6) ** 2) / (2 * 6));
    let targetKmh = distToCorner < brakeDist + 8 ? cornerKmh : this.maxKmh;
    if (this.ahead) { const d = this.ahead(v); if (d < 60) targetKmh = Math.min(targetKmh, Math.max(0, (d - 8) * 1.9)); }
    const kmh = v.speed * 3.6;
    // unstick like a player would: back up for 2 s after 6 s without progress
    if (Math.abs(kmh) < 3) this.stuckT += 1 / 60; else this.stuckT = 0;
    if (this.stuckT > 6) { this.reverseT = 2; this.stuckT = 0; }
    if (this.reverseT > 0) { this.reverseT -= 1 / 60; v.input = { throttle: 0, brake: 1, steer: Math.max(-1, Math.min(1, d * 2.2)), handbrake: false }; return; }
    const err = targetKmh - kmh;
    v.input = { throttle: err > 2 ? Math.min(1, err / 15) : 0, brake: err < -4 ? Math.min(1, -err / 20) : 0, steer: Math.max(-1, Math.min(1, -d * 2.2)), handbrake: false };
  }
}
