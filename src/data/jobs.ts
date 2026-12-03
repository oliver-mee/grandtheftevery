/** Side jobs (PRD §5.10) + daily board (§5.14). Pay ranges and copy are data. */
import { EVERY_BRANDING } from './brands';
export type JobType = 'theft' | 'race' | 'robbery' | 'getaway' | 'hit';
export const JOB_TYPES: Record<JobType, { name: string; color: number; pay: [number, number] }> = {
  theft: { name: 'Theft order', color: 0x22e6ff, pay: [2000, 8000] },
  race: { name: 'Street race', color: 0xff3ea5, pay: [1000, 5000] },
  robbery: { name: 'Robbery', color: 0xffd23f, pay: [3000, 12000] },
  getaway: { name: 'Getaway', color: 0xff8a3d, pay: [4000, 4000] },
  hit: { name: 'Hit', color: 0xff2d55, pay: [5000, 5000] },
};
export const RACE_PAY_BY_POS = [5000, 3000, 2000, 1000];
export const THEFT_MAX_DAMAGE = 0.25;
export const BOARD = { min: 6, max: 10 };
export const BRIEF_FROM = EVERY_BRANDING ? 'Cora' : 'Kitebird Mail';
export const BRIEF_TITLE = EVERY_BRANDING ? 'Cora brief' : 'Inbox summary';
/** Brief copy templates. {placeholders} are filled from the job. */
export const BRIEFS: Record<JobType, { subject: string; summary: string[] }> = {
  theft: { subject: 'Order in: one {model}, clean', summary: ['A buyer wants a {model} ({cls}).', 'Deliver it to {drop} with under 25% damage.', 'Pays {pay}.'] },
  race: { subject: 'Street race at {place}, 3 rivals', summary: ['{checkpoints} checkpoints through {district}.', 'Finish first for {pay}; podium still pays.', 'Bring something quick.'] },
  robbery: { subject: 'Hit {store}, then go quiet', summary: ['Hold up {store} (aim, 10 seconds).', 'Lose every star to get paid.', 'Pays {pay}.'] },
  getaway: { subject: 'Getaway: three stars on your tail', summary: ['The heat is already on (3 stars).', 'Reach the drop-off at {drop}.', 'Pays {pay}.'] },
  hit: { subject: 'One target, three guards, {place}', summary: ['Take out the target. Guards are armed.', 'Pays {pay} on confirmation.', 'Armour helps.'] },
};
export const TIPS: Record<JobType, string> = {
  theft: 'Tip: the chop-shop route is shorter than it looks. Avoid kerbs.',
  race: 'Tip: the handbrake takes the 90-degree corners.',
  robbery: 'Tip: the respray shop clears stars if nobody sees you go in.',
  getaway: 'Tip: alleys break line of sight; the helicopter does not care.',
  hit: 'Tip: headshots do double damage.',
};
