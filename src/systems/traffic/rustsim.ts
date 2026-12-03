import init, { Sim } from '../../../crates/gte-sim/pkg/gte_sim.js';
import { assetUrl } from '../../core/assets';
import { ISim, CAR_CAP, CF, PED_CAP, PF, OBS_CAP } from './sim';

/** gte-sim (Rust -> WASM) behind the ISim interface. Typed-array views over WASM memory are rebuilt if memory grows. */
export class RustSim implements ISim {
  readonly impl = 'rust' as const;
  private buf: ArrayBuffer | null = null; private _c!: Float32Array; private _p!: Float32Array; private _o!: Float32Array; private _s = new Float32Array(0);
  constructor(private s: Sim, private mem: WebAssembly.Memory) { this.refresh(); }
  private refresh() {
    const b = this.mem.buffer as ArrayBuffer; if (b === this.buf) return; this.buf = b;
    this._c = new Float32Array(b, this.s.cars_ptr() as any, CAR_CAP * CF); this._p = new Float32Array(b, this.s.peds_ptr() as any, PED_CAP * PF);
    this._o = new Float32Array(b, this.s.obstacles_ptr() as any, OBS_CAP * 3); this._s = new Float32Array(b, this.s.signal_ptr() as any, this.s.signal_len());
  }
  get cars() { this.refresh(); return this._c; }
  get peds() { this.refresh(); return this._p; }
  get obstacles() { this.refresh(); return this._o; }
  get signalState() { this.refresh(); return this._s; }
  setRoad(links: Float32Array, adj: Int32Array, start: Int32Array, sig: Uint8Array, blocks: Float32Array) { this.s.set_road(links, adj, start, sig, blocks); this.buf = null; this.refresh(); }
  setObstacleCount(n: number) { this.s.set_obstacle_count(n); }
  threat(x: number, z: number, r: number) { this.s.threat(x, z, r); }
  tick(dt: number) { this.s.tick(dt); }
}
export async function createRustSim(): Promise<RustSim> {
  const w: any = await init({ module_or_path: assetUrl('wasm/gte_sim_bg.wasm') });
  return new RustSim(new Sim(), w.memory);
}
