import { store } from './storage';
export type RendererChoice = 'auto' | 'webgpu' | 'webgl';
export type PresetName = 'auto' | 'low' | 'medium' | 'high' | 'ultra';
export interface Settings {
  renderer: RendererChoice; preset: PresetName; autoPicked?: string;
  master: number; music: number; sfx: number; ambience: number;
  sensitivity: number; invertY: boolean; reducedMotion: boolean; dynamicRes: boolean;
  bindings: Record<string, string[]>; // keyboard overrides: action -> codes
}
export const defaultSettings = (): Settings => ({ renderer: 'auto', preset: 'auto', master: 0.8, music: 0.7, sfx: 0.8, ambience: 0.7, sensitivity: 1, invertY: false, reducedMotion: false, dynamicRes: true, bindings: {} });
export function loadSettings(): Settings { return { ...defaultSettings(), ...store.getJSON<Partial<Settings>>('settings', {}) }; }
export function saveSettings(s: Settings) { store.setJSON('settings', s); }
