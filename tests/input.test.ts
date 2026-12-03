import { describe, it, expect } from 'vitest';
import { wheelKind } from '../src/core/input';
import { migrateSettings } from '../src/core/settings';

describe('control scheme detection', () => {
  it('classifies mouse-wheel notches vs touchpad swipes', () => {
    expect(wheelKind({ deltaMode: 1, deltaX: 0, deltaY: 3 })).toBe('notch');
    expect(wheelKind({ deltaMode: 0, deltaX: 0, deltaY: 100, wheelDeltaY: -120 })).toBe('notch');
    expect(wheelKind({ deltaMode: 0, deltaX: 0, deltaY: 4.000244140625, wheelDeltaY: -12 })).toBe('smooth');
    expect(wheelKind({ deltaMode: 0, deltaX: 2.5, deltaY: 7 })).toBe('smooth');
  });
  it('defaults to Keyboard & touchpad and migrates old key bindings into Mouse & keyboard', () => {
    const s = migrateSettings({});
    expect(s.scheme).toBe('auto'); expect(s.autoScheme).toBe('touchpad');
    const old = migrateSettings({ bindings: { jump: ['KeyJ'] } } as any);
    expect(old.keyBindings.kbm.jump).toEqual(['KeyJ']); expect(old.bindings).toEqual({});
    expect(migrateSettings({ scheme: 'bogus' } as any).scheme).toBe('auto');
  });
});
