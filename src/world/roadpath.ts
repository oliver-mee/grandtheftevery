import type { CityData } from './citygen';
/** Dijkstra shortest path over the road graph; returns node ids. */
export function shortestPath(c: CityData, from: number, to: number): number[] {
  const n = c.nodes.length; const dist = new Float64Array(n).fill(Infinity); const prev = new Int32Array(n).fill(-1); const done = new Uint8Array(n);
  dist[from] = 0;
  for (;;) {
    let u = -1, best = Infinity; for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0 || u === to) break; done[u] = 1;
    for (const li of c.nodes[u].links) { const l = c.links[li]; const v = l.a === u ? l.b : l.a; const w = Math.hypot(c.nodes[v].x - c.nodes[u].x, c.nodes[v].z - c.nodes[u].z); if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; } }
  }
  const out: number[] = []; for (let v = to; v >= 0; v = prev[v]) out.unshift(v); return out[0] === from ? out : [];
}
/** Polyline for a node path, offset into the right-hand lane. */
export function lanePolyline(c: CityData, path: number[], offset = 1.9, laneOff?: (from: number, to: number) => number | undefined): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < path.length; i++) {
    const a = c.nodes[path[Math.max(0, i - 1)]], b = c.nodes[path[i]], n2 = c.nodes[path[Math.min(path.length - 1, i + 1)]];
    let dx = n2.x - a.x, dz = n2.z - a.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    // 0.6.1: follow the traffic sim's lane on each link (narrow streets shift their lanes away from the parked row);
    // at a node, average the incoming and outgoing link offsets
    let off = offset;
    if (laneOff) { const o1 = i > 0 ? laneOff(path[i - 1], path[i]) : undefined, o2 = i < path.length - 1 ? laneOff(path[i], path[i + 1]) : undefined; const v = [o1, o2].filter((x): x is number => x != null); if (v.length) off = v.reduce((p, q) => p + q, 0) / v.length; }
    // right-hand lane: right of travel direction (dx,dz) is (-dz, dx) seen from above
    pts.push([b.x - dz * off, b.z + dx * off]);
  }
  return pts;
}
