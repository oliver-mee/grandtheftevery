import { describe, it, expect } from 'vitest';
import { generateCity, isConnected } from '../src/world/citygen';
import { WORLD_SEED } from '../src/data/city';
describe('citygen', () => {
  it('same seed -> identical road graph hash', () => {
    const a = generateCity(WORLD_SEED), b = generateCity(WORLD_SEED);
    expect(a.hash).toBe(b.hash); expect(a.nodes.length).toBe(b.nodes.length);
  });
  it('different seed -> different graph', () => { expect(generateCity(1).hash).not.toBe(generateCity(2).hash); });
  it('graph is connected', () => { const c = generateCity(WORLD_SEED); expect(isConnected(c.nodes, c.links)).toBe(true); });
  it('core is about 3x3 km with lots', () => {
    const c = generateCity(WORLD_SEED);
    const xs = c.nodes.map(n => n.x); expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2800);
    expect(c.lots.length).toBeGreaterThan(300);
  });
});
