/** The one serialisable game state object. Saves touch only this. */
export interface GameState {
  player: { pos: [number, number, number]; yaw: number; outfit: number; health: number; armour: number };
  heat: number;
  cash: number;
  ownedVehicles: any[];
  weapons: Record<string, { ammo: number; mag: number }>;
  safehouseTier: number;
  rangeScores: Record<string, any[]>;
  playTime: number;
  stats: Record<string, number>;
  world: { time: number; weather: string; seed: number };
}
export function newState(seed: number): GameState {
  return {
    player: { pos: [0, 2, 0], yaw: 0, outfit: 0, health: 100, armour: 0 }, heat: 0,
    cash: 500, ownedVehicles: [], weapons: { bat: { ammo: 0, mag: 0 } }, safehouseTier: 1,
    rangeScores: {}, playTime: 0, stats: {}, world: { time: 18.5, weather: 'clear', seed },
  };
}
