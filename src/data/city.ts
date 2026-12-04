/** City identity + layout constants (PRD §2, §5.1). */
export const CITY_NAME = 'Everglade Bay';
export const WORLD_SEED = 20261203;
export const CORE_HALF = 1500;          // core is 3 x 3 km
export const COAST_X = CORE_HALF + 60;  // ocean east of this line
export const CHUNK = 200;               // streaming chunk size
export const COARSE = 800;              // coarse grid for super-LOD + heightmap
export const LANE_W = 3.5;
export enum Speed { Freeway = 0, Highway = 1, Major = 2, Street = 3, Residential = 4 }
export const SPEED_KMH = [110, 90, 60, 45, 30];
export const LinkFlag = { Junction: 1, Stop: 2, Yield: 4, Tunnel: 8, Elevated: 16, BoatPath: 32, Causeway: 64, Coastal: 128 };
export type DistrictId = 'strip' | 'downtown' | 'palmitas' | 'port' | 'canals' | 'keys';
export const DISTRICTS: Record<DistrictId, { name: string; color: string }> = {
  strip: { name: 'Ocean Drive Strip', color: '#ff4fa3' },
  downtown: { name: 'Downtown', color: '#3ad6ff' },
  palmitas: { name: 'Las Palmitas', color: '#ffa53a' },
  port: { name: 'Port & Docks', color: '#8aa0b8' },
  canals: { name: 'Canal Isles', color: '#5fe08a' },
  keys: { name: 'Causeway to the Keys', color: '#2f7cff' },
};
export function districtAt(x: number, z: number): DistrictId {
  if (z > CORE_HALF + 40) return 'keys';
  if (x > 1080) return 'strip';
  if (z < -900 && x > -500) return 'port';
  if (x < -550 && z < 450) return 'palmitas';
  if (z > 380) return 'canals';
  return 'downtown';
}
export const STREET_A = ['Flamingo','Coral','Mango','Heron','Pelican','Biscayne','Sunset','Tamarind','Royal Palm','Marlin','Hibiscus','Seagrape','Manatee','Lagoon','Orchid','Gumbo Limbo','Sawgrass','Egret','Cypress','Calypso','Neon','Tarpon','Ibis','Key Lime'];
export const STREET_B = ['Avenue','Boulevard','Street','Drive','Way','Parkway','Road','Terrace'];
