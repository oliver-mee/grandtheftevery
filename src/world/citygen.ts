import { mulberry32, range, pick, hashStr, RNG } from '../core/rng';
import { CORE_HALF, LANE_W, Speed, LinkFlag, districtAt, DistrictId, STREET_A, STREET_B } from '../data/city';

export interface RoadNode { id: number; x: number; z: number; flags: number; links: number[] }
export interface RoadLink { id: number; a: number; b: number; lanesAB: number; lanesBA: number; speed: Speed; flags: number; name: string; width: number }
export interface Lot { x: number; z: number; w: number; d: number; h: number; district: DistrictId; kind: string; tint: number; yaw: number }
export interface Block { id: number; x0: number; z0: number; x1: number; z1: number; district: DistrictId; kind: 'built' | 'park' | 'beach' | 'plaza' | 'filler' }
export interface Rect { x0: number; z0: number; x1: number; z1: number }
export interface CityData { seed: number; nodes: RoadNode[]; links: RoadLink[]; blocks: Block[]; lots: Lot[]; xs: number[]; zs: number[]; hash: string; canals: Rect[]; removed: { ax: number; az: number; bx: number; bz: number }[] }

function lines(r: RNG, from: number, to: number, minS: number, maxS: number) {
  const out = [from]; let p = from;
  while (true) { p += range(r, minS, maxS); if (p > to - minS * 0.7) break; out.push(Math.round(p)); }
  out.push(to); return out;
}

export function roadWidth(l: Pick<RoadLink, 'lanesAB' | 'lanesBA' | 'speed'>) { return (l.lanesAB + l.lanesBA) * LANE_W + (l.speed <= Speed.Major ? 2 : 1); }

/** Connected-components check over the road graph (BFS from node 0). */
export function isConnected(nodes: RoadNode[], links: RoadLink[], skip = -1) {
  if (!nodes.length) return true;
  const seen = new Uint8Array(nodes.length); const q = [0]; seen[0] = 1; let n = 1;
  while (q.length) { const id = q.pop()!; for (const li of nodes[id].links) { if (li === skip) continue; const l = links[li]; if (!l) continue; const o = l.a === id ? l.b : l.a; if (!seen[o]) { seen[o] = 1; n++; q.push(o); } } }
  return n === nodes.length;
}
export function graphHash(c: Pick<CityData, 'nodes' | 'links'>) {
  let s = ''; for (const n of c.nodes) s += n.x.toFixed(2) + ',' + n.z.toFixed(2) + ';';
  for (const l of c.links) s += l.a + '-' + l.b + ':' + l.lanesAB + l.lanesBA + l.speed + l.flags + ';';
  return hashStr(s).toString(16);
}

/** Deterministic city generator: perturbed grid street network + districts + lots. Pure TS (no three.js) so it can be unit-tested. */
export function generateCity(seed: number): CityData {
  const r = mulberry32(seed);
  const xs = lines(r, -CORE_HALF, CORE_HALF - 60, 150, 230);
  const zs = lines(r, -CORE_HALF, CORE_HALF, 140, 220);
  const nx = xs.length, nz = zs.length;
  const nodes: RoadNode[] = []; const links: RoadLink[] = [];
  const nid = (i: number, j: number) => j * nx + i;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) nodes.push({ id: nodes.length, x: xs[i], z: zs[j], flags: LinkFlag.Junction, links: [] });
  const majorX = new Set<number>(), majorZ = new Set<number>();
  for (let i = 0; i < nx; i++) if (i === 0 || i === nx - 1 || i % 4 === 2) majorX.add(i);
  for (let j = 0; j < nz; j++) if (j === 0 || j === nz - 1 || j % 4 === 2) majorZ.add(j);
  const nameX = xs.map((_, i) => pick(r, STREET_A) + ' ' + (majorX.has(i) ? 'Boulevard' : pick(r, STREET_B)));
  const nameZ2 = zs.map((_, j) => { const n = j + 1, s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'; return n + s + (majorZ.has(j) ? ' Avenue' : ' Street'); });
  const addLink = (a: number, b: number, speed: Speed, lanes: number, name: string, flags = 0) => {
    const l: RoadLink = { id: links.length, a, b, lanesAB: lanes, lanesBA: lanes, speed, flags, name, width: 0 };
    l.width = roadWidth(l); links.push(l); nodes[a].links.push(l.id); nodes[b].links.push(l.id); return l;
  };
  // east-west links (along x) belong to row j
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx - 1; i++) {
    const maj = majorZ.has(j); addLink(nid(i, j), nid(i + 1, j), maj ? Speed.Major : Speed.Street, maj ? 2 : 1, nameZ2[j]);
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz - 1; j++) {
    const maj = majorX.has(i); const coastal = i === nx - 1;
    addLink(nid(i, j), nid(i, j + 1), maj ? Speed.Major : Speed.Street, maj ? 2 : 1, coastal ? 'Ocean Drive' : nameX[i], coastal ? LinkFlag.Coastal : 0);
  }
  // knock out some minor links for variety, keeping the graph connected
  const removed = new Set<number>(); const removedGeo: CityData['removed'] = [];
  for (const l of links) {
    if (l.speed !== Speed.Street) continue;
    const ax = nodes[l.a].x, az = nodes[l.a].z;
    const d = districtAt(ax, az);
    const p = d === 'canals' ? 0.22 : d === 'port' ? 0.25 : d === 'downtown' ? 0.04 : 0.1;
    if (r() < p) {
      // tentatively remove
      const sa = nodes[l.a].links, sb = nodes[l.b].links;
      if (sa.length <= 2 || sb.length <= 2) continue;
      if (isConnected(nodes, links.map((x, k) => (removed.has(k) ? (null as any) : x)), l.id)) {
        removed.add(l.id); removedGeo.push({ ax: nodes[l.a].x, az: nodes[l.a].z, bx: nodes[l.b].x, bz: nodes[l.b].z });
        nodes[l.a].links = sa.filter(x => x !== l.id); nodes[l.b].links = sb.filter(x => x !== l.id);
      }
    }
  }
  // compact link ids
  const keep = links.filter(l => !removed.has(l.id));
  const remap = new Map<number, number>(); keep.forEach((l, k) => { remap.set(l.id, k); l.id = k; });
  for (const n of nodes) n.links = n.links.map(x => remap.get(x)!).filter(x => x !== undefined);
  // causeway south to the Keys
  const midI = Math.floor(nx / 2);
  const south = nid(midI, nz - 1);
  const cw: RoadNode = { id: nodes.length, x: xs[midI], z: CORE_HALF + 1100, flags: LinkFlag.Junction, links: [] };
  nodes.push(cw);
  const finalLinks = keep;
  const cl: RoadLink = { id: finalLinks.length, a: south, b: cw.id, lanesAB: 2, lanesBA: 2, speed: Speed.Highway, flags: LinkFlag.Elevated | LinkFlag.Causeway, name: 'Keys Causeway', width: 0 };
  cl.width = roadWidth(cl); finalLinks.push(cl); nodes[south].links.push(cl.id); cw.links.push(cl.id);

  // blocks between grid lines
  const blocks: Block[] = []; const lots: Lot[] = []; const canals: Rect[] = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    // blocks (with their sidewalk edge) start right at the kerb
    const hwX0 = (majorX.has(i) ? 16 : 8) / 2, hwX1 = (majorX.has(i + 1) ? 16 : 8) / 2;
    const hwZ0 = (majorZ.has(j) ? 16 : 8) / 2, hwZ1 = (majorZ.has(j + 1) ? 16 : 8) / 2;
    const b: Block = { id: blocks.length, x0: xs[i] + hwX0, x1: xs[i + 1] - hwX1, z0: zs[j] + hwZ0, z1: zs[j + 1] - hwZ1, district: districtAt((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2), kind: 'built' };
    const roll = r();
    if (b.district === 'downtown' && roll < 0.08) b.kind = 'plaza';
    else if (roll < 0.06) b.kind = 'park';
    if (b.district === 'canals' && b.kind === 'built' && b.z1 - b.z0 > 70) {
      const mid = (b.z0 + b.z1) / 2, cw = 8;
      const top: Block = { ...b, z1: mid - cw }; const bot: Block = { ...b, id: b.id + 0.5, z0: mid + cw };
      blocks.push(top, bot); canals.push({ x0: b.x0, x1: b.x1, z0: mid - cw, z1: mid + cw });
      makeLots(r, top, lots); makeLots(r, bot, lots); continue;
    }
    blocks.push(b);
    if (b.kind !== 'built') continue;
    makeLots(r, b, lots);
  }
  const city: CityData = { seed, nodes, links: finalLinks, blocks, lots, xs, zs, hash: '', canals, removed: removedGeo };
  city.hash = graphHash(city);
  return city;
}

const HEIGHT: Record<DistrictId, [number, number]> = { downtown: [40, 190], strip: [12, 42], palmitas: [6, 16], port: [9, 16], canals: [6, 10], keys: [6, 10] };
const LOT_SIZE: Record<DistrictId, [number, number]> = { downtown: [38, 70], strip: [26, 44], palmitas: [16, 28], port: [40, 80], canals: [22, 32], keys: [22, 32] };
function makeLots(r: RNG, b: Block, out: Lot[]) {
  const [smin, smax] = LOT_SIZE[b.district]; const [hmin, hmax] = HEIGHT[b.district];
  const W = b.x1 - b.x0, D = b.z1 - b.z0; if (W < 10 || D < 10) return;
  // perimeter lots facing the streets, two rows (north/south halves)
  const rows = D > smax * 1.6 ? 2 : 1;
  for (let row = 0; row < rows; row++) {
    const z0 = b.z0 + (row * D) / rows, z1 = b.z0 + ((row + 1) * D) / rows;
    let x = b.x0;
    while (x < b.x1 - 6) {
      const w = Math.min(range(r, smin, smax), b.x1 - x);
      if (w < 8) break;
      const inset = b.district === 'canals' ? 6 : b.district === 'downtown' ? 3 : 2.5;
      const lw = w - inset * 2; const full = (z1 - z0) - inset * 2; const ld = b.district === 'downtown' ? full : full * range(r, 0.55, 1);
      // keep the building on the street side of its half-block
      const zc = row === 0 && rows === 2 ? z0 + inset + ld / 2 : rows === 2 ? z1 - inset - ld / 2 : (z0 + z1) / 2;
      if (lw > 5 && ld > 5) {
        let h = range(r, hmin, hmax);
        if (b.district === 'downtown') h = hmin + (hmax - hmin) * Math.pow(r(), 2.2) * (1 - Math.min(1, Math.hypot((x + w / 2), (z0 + z1) / 2 + 400) / 1100) * 0.7);
        const kind = b.district === 'downtown' ? (h > 80 ? 'tower' : 'office') : b.district === 'strip' ? 'hotel' : b.district === 'port' ? 'warehouse' : b.district === 'canals' ? 'house' : 'shop';
        out.push({ x: x + w / 2, z: zc, w: lw, d: ld, h: Math.max(4, h), district: b.district, kind, tint: Math.floor(r() * 8), yaw: 0 });
      }
      x += w;
    }
  }
}
