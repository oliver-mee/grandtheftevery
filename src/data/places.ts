import type { CityData, Lot } from '../world/citygen';
/** Fixed places derived from the seeded city (PRD §5.8-5.9, §5.13 map markers). */
export type PlaceKind = 'hospital' | 'police' | 'respray' | 'gunstore' | 'store';
export interface Place { id: string; kind: PlaceKind; name: string; x: number; z: number; door: [number, number]; radius: number }
const WANT: { kind: PlaceKind; name: string; near: [number, number]; district?: string; drive?: boolean }[] = [
  { kind: 'hospital', name: 'Bay General Hospital', near: [300, -150], district: 'downtown' },
  { kind: 'hospital', name: 'Canal Isles Clinic', near: [-200, 900], district: 'canals' },
  { kind: 'police', name: 'Bay Patrol HQ', near: [-300, -500], district: 'downtown' },
  { kind: 'police', name: 'Palmitas Precinct', near: [-1000, 100], district: 'palmitas' },
  { kind: 'respray', name: 'Fresh Coat Respray', near: [-800, -300], district: 'palmitas', drive: true },
  { kind: 'gunstore', name: 'Gulf Arms', near: [-700, 200], district: 'palmitas' },
  { kind: 'store', name: 'Kwik Mango Mart', near: [-900, -600], district: 'palmitas' },
  { kind: 'store', name: 'Ocean Drive Liquor', near: [1250, 300], district: 'strip' },
  { kind: 'store', name: 'Canal 24/7', near: [400, 800], district: 'canals' },
  { kind: 'store', name: 'Dockside Deli', near: [100, -1100], district: 'port' },
];
export function makePlaces(c: CityData): Place[] {
  const used = new Set<Lot>(); const out: Place[] = [];
  for (const w of WANT) {
    let best: Lot | null = null, bd = Infinity;
    for (const l of c.lots) { if (used.has(l) || (w.district && l.district !== w.district) || l.w < 12 || l.d < 10) continue; const d = Math.hypot(l.x - w.near[0], l.z - w.near[1]); if (d < bd) { bd = d; best = l; } }
    if (!best) continue; used.add(best);
    // the door sits on the sidewalk of the street-facing side; drive-in markers sit in the road beyond the kerb
    const l = best; const b = c.blocks.find(b => l.x > b.x0 && l.x < b.x1 && l.z > b.z0 && l.z < b.z1);
    const north = b ? (l.z - b.z0) < (b.z1 - l.z) : false;
    const dz = w.drive ? (b ? (north ? b.z0 - 3.5 : b.z1 + 3.5) : l.z + l.d / 2 + 6) : (north ? l.z - l.d / 2 - 1.8 : l.z + l.d / 2 + 1.8);
    out.push({ id: w.kind + out.length, kind: w.kind, name: w.name, x: l.x, z: l.z, door: [l.x, dz], radius: w.drive ? 4.5 : 1.6 });
  }
  return out;
}
