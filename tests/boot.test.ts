import { describe, it, expect } from 'vitest';
import { BootTracker, etaText, fmtClock, guard } from '../src/core/boot';

describe('boot progress + ETA', () => {
  const steps = [{ id: 'a', label: 'A', est: 1000 }, { id: 'b', label: 'B', est: 3000 }, { id: 'c', label: 'C', est: 1000 }];
  it('moves through every step without jumps and never passes the current step share', () => {
    let t = 0; const bt = new BootTracker(steps, () => t);
    bt.start('a'); expect(bt.progress()).toBe(0);
    t = 500; const mid = bt.progress(); expect(mid).toBeGreaterThan(0); expect(mid).toBeLessThan(0.2);
    t = 5000; expect(bt.progress()).toBeCloseTo(0.9 * 1000 / 5000, 5); // capped at 90% of step a while it runs long
    bt.end('a'); expect(bt.progress()).toBeCloseTo(0.2, 5);
    bt.start('b'); t = 6500; const p = bt.progress(); expect(p).toBeGreaterThan(0.2); expect(p).toBeLessThan(0.8);
    bt.end('b'); bt.start('c'); bt.end('c'); expect(bt.progress()).toBe(1);
  });
  it('scales the ETA by how fast this machine is', () => {
    let t = 0; const bt = new BootTracker(steps, () => t);
    bt.start('a'); t = 2000; bt.end('a'); // twice as slow as expected
    bt.start('b'); expect(bt.eta()).toBeCloseTo((3000 + 1000) * 2 / 1000, 0);
    let t2 = 0; const fast = new BootTracker(steps, () => t2); fast.start('a'); t2 = 400; fast.end('a'); fast.start('b');
    expect(fast.eta()).toBeLessThan(4); expect(fast.eta()).toBeGreaterThan(1.5);
  });
  it('uses a stored profile from the last boot', () => {
    const bt = new BootTracker(steps, () => 0, { b: 10000 });
    expect(bt.steps[1].est).toBeCloseTo(10000 * 0.7 + 3000 * 0.3, 5);
  });
  it('formats elapsed + left', () => { expect(fmtClock(72)).toBe('1:12'); expect(etaText(12, 8)).toBe('0:12 elapsed · ~0:08 left'); });
  it('watchdog guard reports a stuck step and leaves fast steps alone', async () => {
    let stuck = 0; expect(await guard(Promise.resolve(1), 50, () => stuck++)).toBe('ok'); expect(stuck).toBe(0);
    expect(await guard(new Promise(() => {}), 20, () => stuck++)).toBe('stuck'); expect(stuck).toBe(1);
  });
});
