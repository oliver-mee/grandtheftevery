import { describe, it, expect } from 'vitest';
import { parseSave, fnv, SAVE_VERSION } from '../src/core/save';
describe('save migrations', () => {
  it('v1 save migrates to current with health/armour/heat', () => {
    const st = { player: { pos: [1, 2, 3], yaw: 0, outfit: 0 }, cash: 900, ownedVehicles: [], weapons: { bat: { ammo: 0 }, pistol: { ammo: 24 } }, safehouseTier: 1, rangeScores: {}, playTime: 5, stats: {}, world: { time: 12, weather: 'clear', seed: 1 } };
    const file = JSON.stringify({ game: 'grand-theft-every', version: 1, savedAt: '', checksum: fnv(JSON.stringify(st)), state: st });
    const s = parseSave(file);
    expect(s.version).toBe(SAVE_VERSION); expect(s.state.player.health).toBe(100); expect(s.state.player.armour).toBe(0); expect(s.state.heat).toBe(0); expect(s.state.weapons.pistol.ammo).toBe(24);
  });
  it('rejects tampered checksum', () => { expect(() => parseSave(JSON.stringify({ game: 'grand-theft-every', version: 2, checksum: 'x', state: { cash: 1, player: { pos: [0, 0, 0] } } }))).toThrow(); });
});
