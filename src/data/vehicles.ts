/** Vehicle tables (PRD §3.6b, §5.4). All names, designs and values are original. */
export type VClass = 'compact' | 'sedan' | 'muscle' | 'sports' | 'supercar' | 'suv' | 'pickup' | 'taxi' | 'police' | 'motorbike';
export interface Handling { mass: number; power: number; grip: number; brake: number; suspension: number; topSpeed: number; driveRear: number; steer: number; drag: number }
export interface Profile { length: number; width: number; height: number; body: [number, number][]; cabin: [number, number][]; wheelR: number; wheelBase: number; track: number; rideH: number; bed?: boolean; bike?: boolean }
export interface ModelInfo { id: string; name: string; cls: VClass; seats: number; value: number; handling: Handling; profile: Profile; paints: number[]; damageParts: string[]; extras?: string[] }
export interface ModKitSlot { slot: string; parts: string[] }

const P = (length: number, width: number, height: number, wheelR: number, wheelBase: number, track: number, rideH: number, body: [number, number][], cabin: [number, number][], extra: Partial<Profile> = {}): Profile => ({ length, width, height, wheelR, wheelBase, track, rideH, body, cabin, ...extra });
const PROFILES: Record<string, Profile> = {
  sedan: P(4.6, 1.86, 1.44, 0.34, 2.75, 1.58, 0.3, [[2.3, 0.3], [2.33, 0.62], [2.1, 0.74], [1.0, 0.9], [-1.65, 0.97], [-2.28, 0.94], [-2.33, 0.62], [-2.28, 0.32]], [[0.95, 0.9], [0.18, 1.42], [-0.95, 1.44], [-1.62, 0.97]]),
  compact: P(3.9, 1.74, 1.48, 0.31, 2.45, 1.5, 0.28, [[1.95, 0.3], [1.98, 0.6], [1.75, 0.74], [0.95, 0.88], [-1.85, 0.95], [-1.95, 0.6], [-1.92, 0.32]], [[0.9, 0.88], [0.15, 1.46], [-1.55, 1.44], [-1.85, 0.95]]),
  muscle: P(4.9, 1.92, 1.34, 0.36, 2.9, 1.62, 0.28, [[2.45, 0.32], [2.48, 0.7], [2.3, 0.82], [0.75, 0.92], [-1.9, 0.96], [-2.42, 0.92], [-2.46, 0.62], [-2.42, 0.32]], [[0.7, 0.92], [0.05, 1.32], [-0.95, 1.34], [-1.85, 0.96]]),
  sports: P(4.45, 1.9, 1.24, 0.34, 2.6, 1.62, 0.24, [[2.22, 0.28], [2.25, 0.52], [1.9, 0.66], [0.75, 0.82], [-1.7, 0.9], [-2.2, 0.86], [-2.24, 0.55], [-2.2, 0.3]], [[0.75, 0.82], [-0.05, 1.22], [-0.9, 1.24], [-1.75, 0.9]]),
  supercar: P(4.55, 2.0, 1.14, 0.35, 2.7, 1.7, 0.2, [[2.28, 0.26], [2.3, 0.44], [1.2, 0.72], [0.55, 0.78], [-1.5, 0.86], [-2.26, 0.84], [-2.3, 0.5], [-2.26, 0.28]], [[0.6, 0.78], [-0.25, 1.12], [-1.05, 1.14], [-2.0, 0.86]]),
  suv: P(4.85, 1.98, 1.82, 0.4, 2.85, 1.68, 0.4, [[2.42, 0.42], [2.45, 0.86], [2.2, 1.0], [1.15, 1.12], [-2.3, 1.18], [-2.42, 1.14], [-2.45, 0.8], [-2.4, 0.44]], [[1.12, 1.12], [0.45, 1.8], [-2.25, 1.82], [-2.35, 1.18]]),
  pickup: P(5.2, 1.98, 1.8, 0.4, 3.15, 1.7, 0.42, [[2.6, 0.44], [2.62, 0.88], [2.35, 1.02], [1.35, 1.1], [-2.55, 1.1], [-2.6, 0.8], [-2.55, 0.46]], [[1.32, 1.1], [0.75, 1.78], [-0.45, 1.8], [-0.55, 1.1]], { bed: true }),
  bike: P(2.1, 0.78, 1.2, 0.32, 1.42, 0.36, 0.25, [[1.0, 0.45], [0.9, 0.85], [0.2, 0.98], [-0.6, 0.92], [-1.0, 0.7], [-0.7, 0.42]], [[0.6, 0.95], [0.45, 1.18], [0.3, 1.18], [0.25, 0.98]], { bike: true }),
};
const H = (mass: number, power: number, grip: number, brake: number, topSpeed: number, steer = 0.55, suspension = 32, drag = 0.42): Handling => ({ mass, power, grip, brake, suspension, topSpeed, driveRear: 1, steer, drag });
const PASTEL = [0xf4f1ea, 0x1c1f26, 0x9aa3ad, 0x2b4c7e, 0xb3202a, 0x3e8e7e, 0xe6b8a2, 0xffffff];
export const MODELS: Record<string, ModelInfo> = {
  pico:      { id: 'pico', name: 'Pico', cls: 'compact', seats: 4, value: 11000, handling: H(1150, 7000, 2.6, 50, 175, 0.6), profile: PROFILES.compact, paints: [0xff8fab, 0xa0e7e5, 0xfff1c1, 0xbde0fe, 0xffffff, 0x3ad6ff], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'] },
  coastline: { id: 'coastline', name: 'Coastline', cls: 'sedan', seats: 4, value: 18000, handling: H(1450, 9200, 2.6, 55, 205), profile: PROFILES.sedan, paints: PASTEL, damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'] },
  brawler:   { id: 'brawler', name: 'Brawler', cls: 'muscle', seats: 2, value: 32000, handling: H(1650, 13500, 2.35, 55, 235, 0.52, 28), profile: PROFILES.muscle, paints: [0xff6b35, 0x1c1f26, 0xb3202a, 0xffd23f, 0x2b4c7e], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'] },
  riptide:   { id: 'riptide', name: 'Riptide', cls: 'sports', seats: 2, value: 65000, handling: H(1350, 13500, 3.0, 65, 260, 0.55, 40, 0.38), profile: PROFILES.sports, paints: [0x3ad6ff, 0xff4fa3, 0xffffff, 0x111111, 0xffa53a], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'] },
  vanta:     { id: 'vanta', name: 'Vanta GT', cls: 'supercar', seats: 2, value: 180000, handling: H(1400, 17500, 3.3, 75, 310, 0.52, 46, 0.34), profile: PROFILES.supercar, paints: [0xff2d75, 0x00e5ff, 0x9d4edd, 0xffbe0b, 0x0b0b0b], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'] },
  mangrove:  { id: 'mangrove', name: 'Mangrove', cls: 'suv', seats: 5, value: 36000, handling: H(2100, 12000, 2.4, 55, 190, 0.5, 26, 0.5), profile: PROFILES.suv, paints: [0x2f3e46, 0xf4f1ea, 0x52796f, 0x9aa3ad, 0x1c1f26], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'] },
  gator:     { id: 'gator', name: 'Gator', cls: 'pickup', seats: 2, value: 26000, handling: H(2000, 11500, 2.35, 50, 180, 0.5, 26, 0.5), profile: PROFILES.pickup, paints: [0x6c757d, 0xb3202a, 0xf4f1ea, 0x2b4c7e, 0x386641], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'] },
  cab:       { id: 'cab', name: 'Coastline Cab', cls: 'taxi', seats: 4, value: 15000, handling: H(1450, 9000, 2.6, 55, 195), profile: PROFILES.sedan, paints: [0xffc300], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'], extras: ['taxiSign'] },
  cruiser:   { id: 'cruiser', name: 'Bay Patrol Cruiser', cls: 'police', seats: 4, value: 30000, handling: H(1600, 12500, 2.8, 65, 230, 0.55, 34), profile: PROFILES.sedan, paints: [0x14213d], damageParts: ['bumperF', 'bumperR', 'hood', 'doorL', 'doorR'], extras: ['lightbar', 'livery'] },
  wasp:      { id: 'wasp', name: 'Wasp 600', cls: 'motorbike', seats: 1, value: 14000, handling: H(260, 3400, 2.9, 30, 230, 0.42, 30, 0.12), profile: PROFILES.bike, paints: [0xff4fa3, 0x3ad6ff, 0x111111, 0xffbe0b], damageParts: [] },
};
/** District/time-weighted spawn configs (model, weight). */
export const SPAWN: Record<string, [string, number][]> = {
  downtown: [['coastline', 4], ['cab', 3], ['mangrove', 2], ['riptide', 1], ['pico', 2], ['vanta', 0.3]],
  strip: [['riptide', 2], ['vanta', 1], ['brawler', 2], ['coastline', 2], ['wasp', 1.5], ['cab', 1], ['pico', 1]],
  palmitas: [['pico', 3], ['coastline', 3], ['gator', 2], ['brawler', 1], ['wasp', 1]],
  port: [['gator', 4], ['mangrove', 2], ['coastline', 1]],
  canals: [['mangrove', 3], ['coastline', 3], ['pico', 2], ['riptide', 0.6]],
  keys: [['gator', 2], ['wasp', 1], ['mangrove', 1], ['brawler', 1]],
  outskirts: [['gator', 3], ['brawler', 2], ['coastline', 2], ['mangrove', 2]],
};
export const MOD_KIT: ModKitSlot[] = [
  { slot: 'paint', parts: ['metallic', 'matte', 'pearl'] }, { slot: 'wheels', parts: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'] },
  { slot: 'tint', parts: ['none', 'light', 'dark', 'limo'] }, { slot: 'engine', parts: ['1', '2', '3'] }, { slot: 'brakes', parts: ['1', '2', '3'] },
  { slot: 'suspension', parts: ['1', '2', '3'] }, { slot: 'tyres', parts: ['1', '2', '3'] }, { slot: 'underglow', parts: ['off', 'pink', 'cyan', 'orange'] },
];
/** Damage thresholds (vehicle health 1000). */
export const DAMAGE = { smokeBelow: 450, fireBelow: 180, explodeAfterFire: 5, impactScale: 0.0045, partDetachImpulse: 9000 };
