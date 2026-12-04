import { mulberry32, hashStr } from '../core/rng';
import { JOB_TYPES, BOARD, JobType } from '../data/jobs';
import type { CityData } from './citygen';
/** Deterministic job board: same UTC date (+ in-game day) -> same jobs for everyone. Pure TS for unit tests. */
export interface JobSpec { id: string; type: JobType; x: number; z: number; pay: number; seed: number; target?: string; drop?: [number, number]; checkpoints?: [number, number][]; daily: boolean }
export const utcDate = (d = new Date()) => d.toISOString().slice(0, 10);
const THEFT_TARGETS = ['riptide', 'brawler', 'vanta', 'mangrove', 'gator', 'pico'];
export function makeBoard(city: CityData, date: string, gameDay = 0): JobSpec[] {
  const seed = hashStr('gte-daily:' + date + ':' + gameDay); const r = mulberry32(seed);
  const n = BOARD.min + Math.floor(r() * (BOARD.max - BOARD.min + 1)); const types: JobType[] = ['theft', 'race', 'robbery', 'getaway', 'hit'];
  const nodes = city.nodes.filter(nd => nd.links.length >= 2 && Math.abs(nd.x) < 1400 && Math.abs(nd.z) < 1400);
  const pickNode = () => nodes[Math.floor(r() * nodes.length)];
  const out: JobSpec[] = [];
  for (let i = 0; i < n; i++) {
    const type = types[i % types.length]; const nd = pickNode(); const [lo, hi] = JOB_TYPES[type].pay;
    const pay = Math.round((lo + r() * (hi - lo)) / 50) * 50;
    const j: JobSpec = { id: date + '-' + gameDay + '-' + i, type, x: nd.x + 6, z: nd.z + 6, pay, seed: Math.floor(r() * 1e9), daily: gameDay === 0 };
    if (type === 'theft') { j.target = THEFT_TARGETS[Math.floor(r() * THEFT_TARGETS.length)]; }
    if (type === 'getaway' || type === 'theft') { let d = pickNode(); for (let k = 0; k < 8 && Math.hypot(d.x - nd.x, d.z - nd.z) < 700; k++) d = pickNode(); j.drop = [d.x + 6, d.z + 6]; }
    if (type === 'race') { const cps: [number, number][] = []; let cur = nd; for (let k = 0; k < 8; k++) { const li = cur.links[Math.floor(r() * cur.links.length)]; const l = city.links[li]; const nxt = city.nodes[l.a === cur.id ? l.b : l.a]; if (Math.abs(nxt.x) > 1450 || Math.abs(nxt.z) > 1450) continue; cps.push([nxt.x, nxt.z]); cur = nxt; } j.checkpoints = cps; }
    out.push(j);
  }
  return out;
}
