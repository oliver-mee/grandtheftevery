import { describe, it, expect } from 'vitest';
import { encodeChallenge, decodeChallenge, challengeUrl } from '../src/core/challenge';
const c = { type: 'range' as const, id: 'pistol20', seed: 123456, score: 8423, time: 31.42, tag: 'oliver', version: '0.5.0' };
describe('challenge links', () => {
  it('round-trips', () => { const d = decodeChallenge(encodeChallenge(c), '0.5.0'); expect(d).toEqual(c); });
  it('stays under 300 chars', () => { expect(challengeUrl('https://commons.every.to/6e069fde59267d80/?view_token=' + 'x'.repeat(64), c).length).toBeLessThan(300); });
  it('rejects tampering', () => { const t = encodeChallenge(c); const bad = t.slice(0, 5) + (t[5] === 'A' ? 'B' : 'A') + t.slice(6); expect(typeof decodeChallenge(bad, '0.5.0')).toBe('string'); });
  it('rejects other versions', () => { expect(typeof decodeChallenge(encodeChallenge({ ...c, version: '0.4.0' }), '0.5.0')).toBe('string'); });
});
