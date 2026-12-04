import { CITY_NAME } from './city';
/** All UI/world strings in one keyed table, for easy renames. */
export const TEXT: Record<string, string> = {
  title: 'Grand Theft Every', city: CITY_NAME,
  continue: 'Continue', newGame: 'New Game', loadFile: 'Load from File', settings: 'Settings', credits: 'Credits', controls: 'Controls',
  resume: 'Resume', saveLoad: 'Save & Load', quitTitle: 'Quit to Title', saveNow: 'Save now', saveFile: 'Save to File', back: 'Back',
  loading: 'Loading', ready: 'Click or press a button to play',
  saved: 'Game saved', loaded: 'Save loaded', recovered: 'Your last save was damaged. Restored the last good copy.', loadFailed: 'Could not load that save',
  whatsNew: "What's new", newVersion: 'A new version is available. Refresh to update.',
  wasted: 'WASTED', busted: 'BUSTED',
  flyHint: 'Explore mode (phase 1): fly around the city',
};
export const t = (k: string) => TEXT[k] ?? k;
