import { describe, it, expect } from 'vitest';
import { makeBoard } from '../src/world/jobgen';
import { generateCity } from '../src/world/citygen';
import { WORLD_SEED } from '../src/data/city';
describe('daily jobs', () => {
  const city = generateCity(WORLD_SEED);
  it('same UTC date -> identical board', () => { expect(JSON.stringify(makeBoard(city, '2026-12-03'))).toBe(JSON.stringify(makeBoard(city, '2026-12-03'))); });
  it('different date -> different board', () => { expect(JSON.stringify(makeBoard(city, '2026-12-03'))).not.toBe(JSON.stringify(makeBoard(city, '2026-12-04'))); });
  it('6-10 jobs covering all five types', () => { const b = makeBoard(city, '2026-12-03'); expect(b.length).toBeGreaterThanOrEqual(6); expect(b.length).toBeLessThanOrEqual(10); expect(new Set(b.map(j => j.type)).size).toBe(5); });
});
