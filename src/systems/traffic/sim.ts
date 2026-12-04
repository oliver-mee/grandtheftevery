/** Traffic/ped batch simulation interface + its TypeScript implementation (PRD §3.1).
 * One call per fixed tick over typed arrays. The Rust/WASM twin was removed in v0.6.1 (TS was faster on real hardware).
 * All state lives in typed arrays so JS reads positions without copying. */
export const CAR_CAP = 64, PED_CAP = 96, OBS_CAP = 24;
export const CF = 12; // car fields: link, dir, t, lane, speed, x, z, yaw, active, seed, wait, vmax
export const PF = 14; // ped fields: x, z, yaw, speed, state, tx, tz, timer, bx0, bz0, bx1, bz1, active, seed
export const PED = { IDLE: 0, WALK: 1, FLEE: 2, COWER: 3, RAGDOLL: 4, CALL: 5, FIGHT: 6 };
export interface ISim {
  readonly impl: 'ts';
  cars: Float32Array; peds: Float32Array; obstacles: Float32Array; signalState: Float32Array;
  setRoad(links: Float32Array, nodeAdj: Int32Array, nodeStart: Int32Array, signalled: Uint8Array, blocks: Float32Array): void;
  setObstacleCount(n: number): void;
  threat(x: number, z: number, r: number): void;
  tick(dt: number): void;
}
// link record: ax, az, bx, bz, len, vmax, lanes, a, b, axis, laneW, shift (12 floats)
// laneW/shift (0.6.1): narrower lanes moved away from a parked row; shift is along the A->B lanes' right-hand side
export const LF = 12;
const hash = (a: number, b: number) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class TsSim implements ISim {
  readonly impl = 'ts' as const;
  cars = new Float32Array(CAR_CAP * CF); peds = new Float32Array(PED_CAP * PF); obstacles = new Float32Array(OBS_CAP * 3);
  signalState = new Float32Array(0);
  links = new Float32Array(0); adj = new Int32Array(0); start = new Int32Array(0); sig = new Uint8Array(0); blocks = new Float32Array(0);
  nObs = 0; time = 0; tw = { x: 0, z: 0, r: 0, on: 0 };
  setRoad(links: Float32Array, nodeAdj: Int32Array, nodeStart: Int32Array, signalled: Uint8Array, blocks: Float32Array) {
    this.links = links; this.adj = nodeAdj; this.start = nodeStart; this.sig = signalled; this.blocks = blocks; this.signalState = new Float32Array(signalled.length);
  }
  setObstacleCount(n: number) { this.nObs = Math.min(OBS_CAP, n); }
  threat(x: number, z: number, r: number) { this.tw = { x, z, r, on: 1 }; }
  /** signal phase per node: 0 = axis0 green, 1 = axis0 amber, 2 = axis1 green, 3 = axis1 amber (30 s cycle, offset per node) */
  phase(n: number) { const t = (this.time + n * 7.3) % 30; return t < 12 ? 0 : t < 15 ? 1 : t < 27 ? 2 : 3; }
  tick(dt: number) {
    this.time += dt;
    for (let n = 0; n < this.sig.length; n++) this.signalState[n] = this.sig[n] ? this.phase(n) : -1;
    const C = this.cars, L = this.links;
    for (let i = 0; i < CAR_CAP; i++) {
      const o = i * CF; if (!C[o + 8]) continue;
      const li = C[o] | 0, dir = C[o + 1] | 0; const lo = li * LF; const len = L[lo + 4];
      let t = C[o + 2], v = C[o + 4]; const lane = C[o + 3] | 0; const v0 = Math.min(L[lo + 5], C[o + 11]);
      // gap to leader in the same lane
      let gap = 1e9, dv = 0;
      for (let j = 0; j < CAR_CAP; j++) { if (j === i) continue; const p = j * CF; if (!C[p + 8] || (C[p] | 0) !== li || (C[p + 1] | 0) !== dir || (C[p + 3] | 0) !== lane) continue; const d = C[p + 2] - t; if (d > 0 && d < gap) { gap = d; dv = v - C[p + 4]; } }
      // obstacles (player, physical cars, peds in the road) ahead in a narrow cone
      const yaw = C[o + 7], fx = Math.sin(yaw), fz = Math.cos(yaw), x = C[o + 5], z = C[o + 6];
      for (let k = 0; k < this.nObs; k++) { const ox = this.obstacles[k * 3] - x, oz = this.obstacles[k * 3 + 1] - z; const ahead = ox * fx + oz * fz; const lat = Math.abs(-ox * fz + oz * fx); if (ahead > 0 && ahead < 35 && lat < 2.4 + this.obstacles[k * 3 + 2]) { if (ahead < gap) { gap = ahead; dv = v; } } }
      // red light: stop line 11 m before the junction centre
      const endNode = dir === 0 ? L[lo + 8] | 0 : L[lo + 7] | 0; const axis = L[lo + 9] | 0;
      if (this.sig[endNode]) { const ph = this.signalState[endNode]; const green = (axis === 0 && ph === 0) || (axis === 1 && ph === 2); const toLine = len - 11 - t; if (!green && toLine > -1 && toLine < gap) { gap = Math.max(0.1, toLine); dv = v; } }
      const s = Math.max(0.1, gap - 5.0); const sStar = 3 + v * 1.2 + (v * dv) / (2 * Math.sqrt(2.5 * 3));
      let a = 2.5 * (1 - Math.pow(v / Math.max(1, v0), 4) - Math.pow(Math.max(0, sStar) / s, 2));
      a = Math.max(-9, Math.min(2.5, a)); v = Math.max(0, v + a * dt); t += v * dt;
      C[o + 10] = v < 0.3 ? C[o + 10] + dt : 0;
      if (t >= len) {
        // pick the next link at the end node (no U-turn unless dead end)
        const st = this.start[endNode], en = this.start[endNode + 1]; const n = en - st; let next = li;
        if (n > 1) { const r = hash(i * 131 + (C[o + 9] | 0), endNode + ((this.time * 10) | 0)); let k = Math.floor(r * (n - 1)); for (let q = st; q < en; q++) { const cand = this.adj[q]; if (cand === li) continue; if (k-- === 0) { next = cand; break; } } }
        const no = next * LF; const ndir = (L[no + 7] | 0) === endNode ? 0 : 1;
        C[o] = next; C[o + 1] = next === li ? 1 - dir : ndir; t = t - len; C[o + 3] = Math.min(lane, Math.max(0, (L[no + 6] | 0) - 1)); C[o + 9] = (C[o + 9] + 1) % 1000;
      }
      C[o + 2] = t; C[o + 4] = v;
      this.placeCar(o);
    }
    this.tickPeds(dt);
  }
  placeCar(o: number) {
    const C = this.cars, L = this.links; const lo = (C[o] | 0) * LF; const dir = C[o + 1] | 0;
    const ax = dir === 0 ? L[lo] : L[lo + 2], az = dir === 0 ? L[lo + 1] : L[lo + 3], bx = dir === 0 ? L[lo + 2] : L[lo], bz = dir === 0 ? L[lo + 3] : L[lo + 1];
    const len = L[lo + 4]; const ux = (bx - ax) / len, uz = (bz - az) / len; const t = Math.min(len, C[o + 2]); const lw = L[lo + 10] || 3.5, sh = L[lo + 11]; const off = ((C[o + 3] | 0) + 0.5) * lw + (dir === 0 ? sh : -sh);
    C[o + 5] = ax + ux * t - uz * off; C[o + 6] = az + uz * t + ux * off; C[o + 7] = Math.atan2(ux, uz);
  }
  tickPeds(dt: number) {
    const P = this.peds; const B = this.blocks; const tw = this.tw;
    for (let i = 0; i < PED_CAP; i++) {
      const o = i * PF; if (!P[o + 12]) continue; let st = P[o + 4] | 0; if (st === 4) continue;
      let x = P[o], z = P[o + 1];
      if (tw.on && (x - tw.x) ** 2 + (z - tw.z) ** 2 < tw.r * tw.r && st !== 2 && st !== 3) { st = hash(i, (this.time * 3) | 0) < 0.7 ? 2 : 3; P[o + 7] = 6 + hash(i, 3) * 4; }
      P[o + 7] -= dt;
      let sp = 0;
      if (st === 2) { const dx = x - tw.x, dz = z - tw.z, d = Math.hypot(dx, dz) || 1; P[o + 5] = x + dx / d * 10; P[o + 6] = z + dz / d * 10; sp = 4.5; if (P[o + 7] <= 0) st = 1; }
      else if (st === 3) { sp = 0; if (P[o + 7] <= 0) st = 1; }
      else if (st === 0) { if (P[o + 7] <= 0) st = 1; }
      else if (st === 1) {
        sp = 1.3 + hash(i, 1) * 0.4;
        if (Math.hypot(P[o + 5] - x, P[o + 6] - z) < 1) {
          // next corner of the sidewalk ring; sometimes cross to the next block
          const bx0 = P[o + 8] + 1.6, bz0 = P[o + 9] + 1.6, bx1 = P[o + 10] - 1.6, bz1 = P[o + 11] - 1.6; const r = hash(i * 7 + (P[o + 13] | 0), (this.time * 2) | 0); P[o + 13] = (P[o + 13] + 1) % 997;
          if (r < 0.08) { st = 0; P[o + 7] = 2 + r * 30; }
          else if (r < 0.3 && B.length) {
            const cx = Math.abs(x - bx0) < Math.abs(x - bx1) ? -1 : 1, cz = Math.abs(z - bz0) < Math.abs(z - bz1) ? -1 : 1; const alongX = r < 0.19;
            const tx = x + (alongX ? cx * 14 : 0), tz = z + (alongX ? 0 : cz * 14);
            for (let k = 0; k < B.length; k += 4) if (tx > B[k] && tx < B[k + 2] && tz > B[k + 1] && tz < B[k + 3]) { P[o + 8] = B[k]; P[o + 9] = B[k + 1]; P[o + 10] = B[k + 2]; P[o + 11] = B[k + 3]; P[o + 5] = tx; P[o + 6] = tz; break; }
          } else { const corners = [[bx0, bz0], [bx1, bz0], [bx1, bz1], [bx0, bz1]]; let best = 0, bd = 1e9; for (let k = 0; k < 4; k++) { const d = Math.hypot(corners[k][0] - x, corners[k][1] - z); if (d < bd) { bd = d; best = k; } } const nx = corners[(best + (r < 0.65 ? 1 : 3)) % 4]; P[o + 5] = nx[0]; P[o + 6] = nx[1]; }
        }
      }
      const dx = P[o + 5] - x, dz = P[o + 6] - z, d = Math.hypot(dx, dz);
      if (sp > 0 && d > 0.05) { x += dx / d * sp * dt; z += dz / d * sp * dt; P[o + 2] = Math.atan2(dx, dz); }
      // separation
      for (let j = i + 1; j < PED_CAP; j++) { const p = j * PF; if (!P[p + 12] || (P[p + 4] | 0) === 4) continue; const ex = P[p] - x, ez = P[p + 1] - z, e = ex * ex + ez * ez; if (e < 0.64 && e > 1e-6) { const k = (0.8 - Math.sqrt(e)) * 0.5 / Math.sqrt(e); x -= ex * k; z -= ez * k; P[p] += ex * k; P[p + 1] += ez * k; } }
      P[o] = x; P[o + 1] = z; P[o + 3] = sp; P[o + 4] = st;
    }
    this.tw.on = 0;
  }
}
