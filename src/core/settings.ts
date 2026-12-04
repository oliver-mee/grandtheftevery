import { store } from './storage';
import type { Scheme } from '../data/bindings';
export type RendererChoice = 'auto' | 'webgpu' | 'webgl';
export type PresetName = 'auto' | 'low' | 'medium' | 'high' | 'ultra';
export interface Settings {
  renderer: RendererChoice; preset: PresetName; autoPicked?: string; autoKey?: string;
  master: number; music: number; sfx: number; ambience: number;
  sensitivity: number; invertY: boolean; reducedMotion: boolean; dynamicRes: boolean;
  /** legacy (<0.6): keyboard overrides, migrated into keyBindings.kbm */
  bindings: Record<string, string[]>;
  /** control scheme: 'auto' follows detection (default Keyboard & touchpad); a picked scheme overrides auto */
  scheme: 'auto' | Scheme; autoScheme: Scheme;
  /** per-scheme rebinding overrides: action -> codes / pad button indices */
  keyBindings: { kbm: Record<string, string[]>; touchpad: Record<string, string[]> };
  padBindings: Record<string, number[]>;
  /** controls tutorial finished/skipped, per scheme */
  tutorial: Partial<Record<Scheme, boolean>>;
}
export const defaultSettings = (): Settings => ({ renderer: 'auto', preset: 'auto', master: 0.8, music: 0.7, sfx: 0.8, ambience: 0.7, sensitivity: 1, invertY: false, reducedMotion: false, dynamicRes: true, bindings: {}, scheme: 'auto', autoScheme: 'touchpad', keyBindings: { kbm: {}, touchpad: {} }, padBindings: {}, tutorial: {} });
export function migrateSettings(raw: Partial<Settings>): Settings {
  const s: Settings = { ...defaultSettings(), ...raw };
  s.keyBindings = { kbm: { ...(raw.keyBindings?.kbm || {}) }, touchpad: { ...(raw.keyBindings?.touchpad || {}) } };
  if (raw.bindings && Object.keys(raw.bindings).length && !raw.keyBindings) s.keyBindings.kbm = { ...raw.bindings };
  s.bindings = {};
  if (!['auto', 'kbm', 'pad', 'touchpad'].includes(s.scheme as string)) s.scheme = 'auto';
  if (!['kbm', 'pad', 'touchpad'].includes(s.autoScheme)) s.autoScheme = 'touchpad';
  s.padBindings = { ...(raw.padBindings || {}) }; s.tutorial = { ...(raw.tutorial || {}) };
  return s;
}
export function loadSettings(): Settings { return migrateSettings(store.getJSON<Partial<Settings>>('settings', {})); }
export function saveSettings(s: Settings) { store.setJSON('settings', s); }
