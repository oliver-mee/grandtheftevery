import { describe, it, expect } from 'vitest';
import { pickPreset, estimateRefresh, summarise } from '../src/core/autopreset';
import { isSteadyCap } from '../src/render/renderer-cap';

/** fake frame clock: GPU cost per preset (ms), capped by the display (vsync) with a little jitter */
const clock = (gpuMs: Record<string, number>, hz: number) => {
  const out: Record<string, number[]> = {};
  for (const [k, ms] of Object.entries(gpuMs)) { const frame = 1000 / hz; out[k] = Array.from({ length: 200 }, (_, i) => Math.ceil(ms / frame - 1e-6) * frame + ((i % 7) - 3) * 0.05); }
  return out;
};
describe('auto preset picker', () => {
  it('60 Hz display with lots of headroom picks Ultra (the old ratio maths could only reach Medium)', () => {
    expect(pickPreset(clock({ low: 3, medium: 5, high: 7, ultra: 10.5 }, 60), 60)).toBe('ultra');
  });
  it('120 Hz ProMotion with Ultra at ~92 fps still picks Ultra', () => {
    expect(pickPreset(clock({ low: 4, medium: 6, high: 8, ultra: 10.8 }, 120), 120)).toBe('ultra');
  });
  it('stops at the last preset that holds 58 fps', () => {
    expect(pickPreset(clock({ low: 8, medium: 12, high: 15, ultra: 24 }, 60), 60)).toBe('high');
  });
  it('drops to Low only when Medium cannot hold the target', () => {
    expect(pickPreset(clock({ low: 14, medium: 25, high: 30, ultra: 40 }, 60), 60)).toBe('low');
  });
  it('estimates the refresh rate from steady frames', () => {
    expect(estimateRefresh(Array(100).fill(1000 / 120))).toBe(120);
    expect(estimateRefresh(Array(100).fill(1000 / 60))).toBe(60);
  });
  it('ignores one-off compile stalls', () => {
    const d = [...Array(100).fill(16.7), 900, 1200]; expect(summarise(d).frames).toBe(100);
  });
});
describe('dynamic resolution browser cap', () => {
  it('a flat 30 fps is a browser cap, not GPU load', () => { expect(isSteadyCap(Array.from({ length: 90 }, (_, i) => 33.3 + (i % 3) * 0.2))).toBe(true); });
  it('jittery slow frames are GPU load', () => { expect(isSteadyCap(Array.from({ length: 90 }, (_, i) => 28 + (i % 9) * 2))).toBe(false); });
});
