/** Safehouse (PRD §5.11): one canal-front house, three tiers, garage, customisation, shooting range. */
export const TIERS = [
  null,
  { tier: 1, price: 0, garage: 2, range: 'pistol', challenges: false, wardrobe: false, showroom: false },
  { tier: 2, price: 25000, garage: 4, range: 'full', challenges: false, wardrobe: false, showroom: false },
  { tier: 3, price: 100000, garage: 8, range: 'full', challenges: true, wardrobe: true, showroom: true },
] as const;
export const SAFEHOUSE_NEAR: [number, number] = [-150, 700]; // canal isles
export const INTERIOR_ORIGIN: [number, number, number] = [20000, 0, 20000]; // interiors live far from the city in the physics world
export const CATALOGUE = ['pico', 'coastline', 'brawler', 'riptide', 'vanta', 'mangrove', 'gator', 'wasp'];
export const CUSTOM = {
  paints: [0xf4f1ea, 0x111111, 0x9aa3ad, 0xb3202a, 0xff4fa3, 0x3ad6ff, 0xffa53a, 0x3ddc84, 0x9d4edd, 0xffd23f, 0x2b4c7e, 0x0b6e4f],
  finishes: { metallic: { roughness: 0.32, metalness: 0.6, clearcoat: 1 }, matte: { roughness: 0.85, metalness: 0.1, clearcoat: 0 }, pearl: { roughness: 0.2, metalness: 0.35, clearcoat: 1, iridescence: 0.8 } } as Record<string, any>,
  wheels: 8, tints: [0.0, 0.35, 0.65, 0.92],
  perf: { engine: [1, 1.08, 1.16, 1.25], brakes: [1, 1.12, 1.24, 1.36], suspension: [1, 1.1, 1.2, 1.3], tyres: [1, 1.06, 1.12, 1.18] } as Record<string, number[]>,
  underglow: [null, 0xff3ea5, 0x22e6ff, 0xff8a3d] as (number | null)[],
  prices: { paint: 400, finish: 600, wheels: 800, tint: 300, perf: [0, 2000, 5000, 9000], underglow: 1500 },
};
export interface Mods { paint: number; paint2: number; finish: string; wheels: number; tint: number; engine: number; brakes: number; suspension: number; tyres: number; underglow: number }
export const defaultMods = (paint: number): Mods => ({ paint, paint2: 0x15161a, finish: 'metallic', wheels: 0, tint: 1, engine: 0, brakes: 0, suspension: 0, tyres: 0, underglow: 0 });
export const WHEEL_STYLES = [0xc8ccd2, 0x222222, 0xd4af37, 0xffffff, 0xff3ea5, 0x22e6ff, 0x8a8f99, 0xb87333];
/** Range: 6 lanes x 50 m + a 100 m rifle lane + a grenade pit. Challenges are timed runs per weapon. */
export const RANGE = { lanes: 6, laneLen: 50, rifleLen: 100 };
export interface RangeChallenge { id: string; name: string; weapon: string; targets: number; lane: 'lane' | 'rifle' | 'pit'; medals: [number, number, number] }
export const CHALLENGES: RangeChallenge[] = [
  { id: 'pistol20', name: 'Pistol: 20 targets', weapon: 'pistol', targets: 20, lane: 'lane', medals: [4000, 6000, 8000] },
  { id: 'smg30', name: 'SMG: 30 targets', weapon: 'smg', targets: 30, lane: 'lane', medals: [5000, 8000, 11000] },
  { id: 'shotgun15', name: 'Shotgun: 15 targets', weapon: 'shotgun', targets: 15, lane: 'lane', medals: [3000, 4500, 6000] },
  { id: 'rifle20', name: 'Rifle: 20 targets at 100 m', weapon: 'rifle', targets: 20, lane: 'rifle', medals: [4500, 7000, 9500] },
  { id: 'grenade10', name: 'Grenade pit: 10 targets', weapon: 'grenade', targets: 10, lane: 'pit', medals: [2000, 3500, 5000] },
];
/** Score = 1000 per hit, +250 per headshot, x accuracy, minus 40 per second. */
export function rangeScore(hits: number, heads: number, shots: number, seconds: number) { const acc = shots ? Math.min(1, hits / shots) : 0; return Math.max(0, Math.round((hits * 1000 + heads * 250) * (0.5 + 0.5 * acc) - seconds * 40)); }
export const medalFor = (c: RangeChallenge, score: number) => (score >= c.medals[2] ? 'gold' : score >= c.medals[1] ? 'silver' : score >= c.medals[0] ? 'bronze' : 'none');
