/** Default bindings (PRD §3.5 + Oliver's v0.6 control schemes). Keyboard uses KeyboardEvent.code; mouse uses Mouse0/1/2,
 * WheelUp/Down. Gamepad uses standard-layout button indices. */
export const ACTIONS = ['moveF','moveB','moveL','moveR','lookL','lookR','lookU','lookD','sprint','jump','interact','fire','aim','reload','weaponNext','weaponPrev','weaponWheel','accelerate','brake','handbrake','horn','camera','map','pause','photo','slowmo','weapon1','weapon2','weapon3','weapon4','weapon5','weapon6'] as const;
export type Action = typeof ACTIONS[number];
export type Scheme = 'kbm' | 'pad' | 'touchpad';
export const SCHEME_NAMES: Record<Scheme, string> = { kbm: 'Mouse & keyboard', pad: 'Gamepad', touchpad: 'Keyboard & touchpad' };
/** Mouse & keyboard: mouse looks and aims (right button), wheel cycles weapons. */
export const KEY_DEFAULTS: Record<string, string[]> = {
  moveF: ['KeyW'], moveB: ['KeyS'], moveL: ['KeyA'], moveR: ['KeyD'],
  lookL: ['ArrowLeft'], lookR: ['ArrowRight'], lookU: ['ArrowUp'], lookD: ['ArrowDown'],
  sprint: ['ShiftLeft','ShiftRight'], jump: ['Space'], interact: ['KeyF'],
  fire: ['Mouse0'], aim: ['Mouse2'], reload: ['KeyR'], weaponNext: ['WheelDown'], weaponPrev: ['WheelUp'], weaponWheel: ['KeyQ'],
  accelerate: ['KeyW'], brake: ['KeyS'], handbrake: ['Space'], horn: ['KeyH'], camera: ['KeyV'],
  map: ['KeyM'], pause: ['Escape'], photo: ['KeyP'], slowmo: ['KeyC'],
  weapon1: ['Digit1'], weapon2: ['Digit2'], weapon3: ['Digit3'], weapon4: ['Digit4'], weapon5: ['Digit5'], weapon6: ['Digit6'],
};
/** Keyboard & touchpad: nothing needs a right-click drag or a mouse wheel. Move a finger (or the arrow keys) to look,
 * two-finger swipe orbits the camera, hold E to aim, click/tap or J to fire, X / Z cycle weapons. */
export const TOUCHPAD_DEFAULTS: Record<string, string[]> = {
  ...KEY_DEFAULTS,
  fire: ['Mouse0', 'KeyJ'], aim: ['KeyE', 'Mouse2'], weaponNext: ['KeyX'], weaponPrev: ['KeyZ'],
};
export const SCHEME_KEYS: Record<'kbm' | 'touchpad', Record<string, string[]>> = { kbm: KEY_DEFAULTS, touchpad: TOUCHPAD_DEFAULTS };
/** Standard gamepad: 0 A,1 B,2 X,3 Y,4 LB,5 RB,6 LT,7 RT,8 Back,9 Start,10 LS,11 RS,12 Up,13 Down,14 Left,15 Right */
export const PAD_DEFAULTS: Record<string, number[]> = {
  sprint: [10], jump: [0], interact: [3], fire: [7], aim: [6], reload: [2], weaponNext: [5], weaponPrev: [], weaponWheel: [4],
  accelerate: [7], brake: [6], handbrake: [1], horn: [11], camera: [11], map: [8], pause: [9], photo: [13], slowmo: [12],
};
/** Actions with fixed pad controls (sticks) that are not rebindable on the pad. */
export const PAD_FIXED: Record<string, string> = { moveF: 'Left stick', moveB: 'Left stick', moveL: 'Left stick', moveR: 'Left stick', lookL: 'Right stick', lookR: 'Right stick', lookU: 'Right stick', lookD: 'Right stick' };
export const ACTION_LABELS: Record<string, string> = {
  moveF: 'Move forward', moveB: 'Move back', moveL: 'Move left', moveR: 'Move right', lookL: 'Look left', lookR: 'Look right', lookU: 'Look up', lookD: 'Look down',
  sprint: 'Sprint', jump: 'Jump', interact: 'Enter / exit vehicle',
  fire: 'Fire', aim: 'Aim', reload: 'Reload', weaponNext: 'Next weapon', weaponPrev: 'Previous weapon', weaponWheel: 'Weapon wheel',
  accelerate: 'Throttle', brake: 'Brake / reverse', handbrake: 'Handbrake', horn: 'Horn', camera: 'Car camera', map: 'Map', pause: 'Pause', photo: 'Photo mode', slowmo: 'Slow-motion aim',
  weapon1: 'Weapon 1', weapon2: 'Weapon 2', weapon3: 'Weapon 3', weapon4: 'Weapon 4', weapon5: 'Weapon 5', weapon6: 'Weapon 6',
};
const PAD_NAMES = ['A','B','X','Y','LB','RB','LT','RT','View','Menu','LS','RS','D-pad up','D-pad down','D-pad left','D-pad right'];
export const padName = (i: number) => PAD_NAMES[i] ?? 'B' + i;
export function keyName(code: string) {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return ({ Mouse0: 'Click', Mouse1: 'Middle click', Mouse2: 'Right click', WheelUp: 'Wheel up', WheelDown: 'Wheel down', ShiftLeft: 'Shift', ShiftRight: 'Shift', Space: 'Space', Escape: 'Esc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', ControlLeft: 'Ctrl', AltLeft: 'Alt', MetaLeft: 'Cmd' } as any)[code] || code;
}
