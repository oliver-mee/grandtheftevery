import { describe, it, expect } from 'vitest';
import { minimapRotation, arrowRotation, canvasDir, wheelZoomFactor } from '../src/ui/minimap-math';

const up = (v: [number, number]) => { expect(v[0]).toBeCloseTo(0, 5); expect(v[1]).toBeCloseTo(-1, 5); };
describe('minimap heading-up', () => {
  it('car nose points up for any heading', () => {
    for (const h of [0, 0.7, Math.PI / 2, 2.5, -1.2]) up(canvasDir(Math.sin(h), Math.cos(h), minimapRotation(true, 0, h)));
  });
  it('turning the car 90 degrees rotates the map 90 degrees', () => {
    const a = minimapRotation(true, 0, 0), b = minimapRotation(true, 0, Math.PI / 2);
    expect(Math.abs(b - a)).toBeCloseTo(Math.PI / 2, 5);
  });
  it('arrow stays up while driving straight and follows a look offset', () => {
    const h = 1.1; const rot = minimapRotation(true, 0, h); expect(arrowRotation(h, rot)).toBeCloseTo(0, 5);
    const rot2 = minimapRotation(true, 0, h, 0.4); expect(arrowRotation(h, rot2)).toBeCloseTo(0.4, 5);
  });
  it('on foot the camera forward is up and an aiming player arrow points up', () => {
    const cy = 0.9; up(canvasDir(-Math.sin(cy), -Math.cos(cy), minimapRotation(false, cy, 0)));
    expect(arrowRotation(cy + Math.PI, minimapRotation(false, cy, 0))).toBeCloseTo(0, 5);
  });
});
describe('map wheel zoom', () => {
  it('a mouse notch still zooms about 15%', () => { expect(wheelZoomFactor(100)).toBeGreaterThan(0.84); expect(wheelZoomFactor(100)).toBeLessThan(0.88); expect(wheelZoomFactor(3, 1)).toBeCloseTo(wheelZoomFactor(120), 5); });
  it('a small touchpad delta barely zooms', () => { expect(Math.abs(1 - wheelZoomFactor(4))).toBeLessThan(0.01); });
  it('a pinch burst is clamped per event', () => { expect(wheelZoomFactor(-900, 0, true)).toBeLessThan(2.1); });
});
