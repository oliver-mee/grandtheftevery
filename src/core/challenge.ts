import { fnv } from './save';
/** Challenge links (PRD §5.14): ?challenge=<base64url JSON>.<checksum>; under 300 characters; tampering or a wrong version is rejected. */
export interface Challenge { type: 'range' | 'race'; id: string; seed: number; score: number; time: number; tag: string; version: string }
const SALT = 'gte-challenge-v1';
const b64u = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
export function encodeChallenge(c: Challenge) {
  const body = b64u(JSON.stringify([c.type, c.id, c.seed, Math.round(c.score), +c.time.toFixed(2), c.tag.slice(0, 16), c.version]));
  return body + '.' + fnv(SALT + body).slice(0, 6);
}
export function challengeUrl(base: string, c: Challenge) { const u = base.split('#')[0]; return u + (u.includes('?') ? '&' : '?') + 'challenge=' + encodeChallenge(c); }
/** Returns the challenge or an error string the UI can show politely. */
export function decodeChallenge(token: string, currentVersion: string): Challenge | string {
  const [body, sum] = token.split('.'); if (!body || !sum) return 'That challenge link is incomplete.';
  if (fnv(SALT + body).slice(0, 6) !== sum) return 'That challenge link has been changed, so it can\'t be trusted.';
  try {
    const [type, id, seed, score, time, tag, version] = JSON.parse(unb64u(body));
    if (version.split('.')[0] !== currentVersion.split('.')[0] || version.split('.')[1] !== currentVersion.split('.')[1]) return 'That challenge was made on version ' + version + '. Ask for a fresh link.';
    return { type, id, seed, score, time, tag, version };
  } catch { return 'That challenge link could not be read.'; }
}
