/** In-world brands (PRD §2, §5.14). Every products appear only when EVERY_BRANDING is on (pending the Every team's OK);
 * switching it off swaps every Every name/logo for an invented brand in one change. */
declare const __EVERY_BRANDING__: boolean;
const urlOff = typeof location !== 'undefined' && new URLSearchParams(location.search).get('branding') === 'off';
export const EVERY_BRANDING: boolean = (typeof __EVERY_BRANDING__ === 'undefined' ? true : __EVERY_BRANDING__) && !urlOff;
export interface Brand { id: string; name: string; tagline: string; bg: string; fg: string; accent: string }
const EVERY: Brand[] = [
  { id: 'cora', name: 'Cora', tagline: 'Your inbox, briefed.', bg: '#0f1b3d', fg: '#ffffff', accent: '#ff7a59' },
  { id: 'spiral', name: 'Spiral', tagline: 'Write like you. Faster.', bg: '#1d0b2e', fg: '#f6e7ff', accent: '#b26bff' },
  { id: 'sparkle', name: 'Sparkle', tagline: 'Messy desktop? Not anymore.', bg: '#fff4e0', fg: '#2b1b00', accent: '#ffb000' },
  { id: 'monologue', name: 'Monologue', tagline: 'Talk. It types.', bg: '#06281f', fg: '#e8fff6', accent: '#2fe0a0' },
];
const INVENTED: Brand[] = [
  { id: 'cora', name: 'Kitebird Mail', tagline: 'Mail that reads itself.', bg: '#0f1b3d', fg: '#ffffff', accent: '#ff7a59' },
  { id: 'spiral', name: 'Loopwriter', tagline: 'Drafts in your voice.', bg: '#1d0b2e', fg: '#f6e7ff', accent: '#b26bff' },
  { id: 'sparkle', name: 'Glint', tagline: 'Files, sorted while you sleep.', bg: '#fff4e0', fg: '#2b1b00', accent: '#ffb000' },
  { id: 'monologue', name: 'Hum', tagline: 'Speak and it writes.', bg: '#06281f', fg: '#e8fff6', accent: '#2fe0a0' },
];
/** Always-invented local brands (no real companies). */
export const LOCAL: Brand[] = [
  { id: 'flamingo', name: 'Flamingo Cola', tagline: 'Pink. Fizzy. Florida.', bg: '#ff4fa3', fg: '#ffffff', accent: '#ffe066' },
  { id: 'gatorade', name: 'Swampjuice', tagline: 'Hydration with bite.', bg: '#2e6b3a', fg: '#eaffd0', accent: '#c6ff3a' },
  { id: 'surf', name: 'Bayside Surf Co.', tagline: 'Boards. Wax. Attitude.', bg: '#00a6c8', fg: '#ffffff', accent: '#ffb347' },
  { id: 'neonlite', name: 'Neonlite Motors', tagline: 'Drive something loud.', bg: '#120a2a', fg: '#ff4fa3', accent: '#3ad6ff' },
];
export const BRANDS: Brand[] = EVERY_BRANDING ? EVERY : INVENTED;
export const HQ_NAME = EVERY_BRANDING ? 'EVERY' : 'LUMEN';
export const HQ_TITLE = EVERY_BRANDING ? 'Every HQ' : 'Lumen Tower';
export const RADIO_TALK = EVERY_BRANDING ? 'Every FM' : 'Talk 104';
export const NEWS = EVERY_BRANDING ? 'Spiral News' : 'Bay Ticker';
/** All Every names, for the branding-off autotest. */
export const EVERY_NAMES = ['Every', 'Cora', 'Spiral', 'Sparkle', 'Monologue'];
