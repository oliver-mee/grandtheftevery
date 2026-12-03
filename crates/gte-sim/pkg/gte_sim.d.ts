/* tslint:disable */
/* eslint-disable */

export class Sim {
    free(): void;
    [Symbol.dispose](): void;
    cars_ptr(): number;
    constructor();
    obstacles_ptr(): number;
    peds_ptr(): number;
    set_obstacle_count(n: number): void;
    set_road(links: Float32Array | number[], adj: Int32Array | number[], start: Int32Array | number[], sig: Uint8Array | number[], blocks: Float32Array | number[]): void;
    signal_len(): number;
    signal_ptr(): number;
    threat(x: number, z: number, r: number): void;
    tick(dt: number): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_sim_free: (a: number, b: number) => void;
    readonly sim_cars_ptr: (a: number) => number;
    readonly sim_new: () => number;
    readonly sim_obstacles_ptr: (a: number) => number;
    readonly sim_peds_ptr: (a: number) => number;
    readonly sim_set_obstacle_count: (a: number, b: number) => void;
    readonly sim_set_road: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => void;
    readonly sim_signal_len: (a: number) => number;
    readonly sim_signal_ptr: (a: number) => number;
    readonly sim_threat: (a: number, b: number, c: number, d: number) => void;
    readonly sim_tick: (a: number, b: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
