import type { Game } from '../core/game';
import { NEWS, EVERY_BRANDING, HQ_TITLE } from './brands';
import { DISTRICTS, districtAt } from './city';
import { MODELS } from './vehicles';
/** Spiral news ticker (PRD §5.14): headlines generated from templates + the player's stats. */
const T = [
  '{car} stolen on {place}, police baffled', 'Mystery driver flattens {n} lamp posts in {place}', 'Bay Patrol "closing in" on suspect, again', 'Local hero or menace? {place} can\'t decide',
  'Chop shop business booming, insiders say', 'Gulf Arms reports record week', 'Fresh Coat Respray: "we see nothing"', 'Street racers spotted near {place} at {time}',
  'Storm warning for Everglade Bay tonight', 'Range regular posts {score}, challenges the bay', '{jobs} jobs pulled off this week, police say "no pattern"', 'Tourists flock to {place} for the neon',
];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
export function headline(g: Game) {
  const s = g.state.stats || {}; const pl: any = g.registry.get('player'); const place = pl ? DISTRICTS[districtAt(pl.cur.x, pl.cur.z)].name : 'Ocean Drive';
  const best = Object.values(g.state.rangeScores || {}).map((l: any) => l[0]?.score || 0).sort((a: number, b: number) => b - a)[0] || 4200;
  const car = pick(Object.values(MODELS)).name; const h = Math.floor(g.state.world.time);
  const text = pick(T).replace('{car}', car).replace('{place}', place).replace('{n}', String(3 + Math.floor(Math.random() * 9))).replace('{time}', (h % 12 || 12) + (h < 12 ? 'am' : 'pm')).replace('{score}', String(best)).replace('{jobs}', String(s.jobsDone || 2));
  return text + (EVERY_BRANDING && Math.random() < 0.15 ? ' · live from ' + HQ_TITLE : '');
}
export const TICKER_NAME = NEWS;
