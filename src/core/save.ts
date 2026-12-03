import { store } from './storage';
import type { GameState } from './state';

export const SAVE_VERSION = 2;
/** Storage key stays fixed across schema versions; the version inside the file drives migrations. */
export const SAVE_KEY = 'save:v1';
export const SAVE_BACKUP_KEY = SAVE_KEY + ':lastgood';

export interface SaveFile { game: 'grand-theft-every'; version: number; savedAt: string; checksum: string; state: GameState; settings?: any }

/** Stable FNV-1a checksum of a string. */
export function fnv(s: string): string { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); }

/** Migrations from version N to N+1. */
export const migrations: Record<number, (s: any) => any> = {
  // 0 -> 1: early prototype saves had no stats/world block
  0: (s) => ({ ...s, stats: s.stats || {}, world: s.world || { time: 18.5, weather: 'clear', seed: 1 } }),
  // 1 -> 2 (phase 4): health, armour, weapon magazines, heat
  1: (s) => ({ ...s, player: { health: 100, armour: 0, ...s.player }, weapons: Object.fromEntries(Object.entries(s.weapons || { bat: { ammo: 0 } }).map(([k, v]: any) => [k, { ammo: v.ammo || 0, mag: v.mag || 0 }])), heat: s.heat || 0 }),
};

export function makeSave(state: GameState, settings?: any): SaveFile {
  const body = JSON.stringify(state);
  return { game: 'grand-theft-every', version: SAVE_VERSION, savedAt: new Date().toISOString(), checksum: fnv(body), state, settings };
}

/** Parses + validates + migrates. Throws on anything invalid. */
export function parseSave(text: string): SaveFile {
  const d = JSON.parse(text);
  if (!d || d.game !== 'grand-theft-every' || typeof d.version !== 'number' || !d.state) throw new Error('not a Grand Theft Every save');
  if (d.version > SAVE_VERSION) throw new Error('save is from a newer version');
  if (fnv(JSON.stringify(d.state)) !== d.checksum) throw new Error('checksum mismatch');
  let v = d.version, st = d.state;
  while (v < SAVE_VERSION) { const m = migrations[v]; if (!m) throw new Error('no migration from v' + v); st = m(st); v++; }
  if (!Array.isArray(st.player?.pos) || typeof st.cash !== 'number') throw new Error('save state incomplete');
  return { ...d, version: SAVE_VERSION, state: st, checksum: fnv(JSON.stringify(st)) };
}

export type LoadResult = { save: SaveFile | null; recovered: boolean; error?: string };

/** Load from local storage; a corrupt main save falls back to the last good copy. */
export function loadLocal(): LoadResult {
  const main = store.get(SAVE_KEY);
  if (main) { try { return { save: parseSave(main), recovered: false }; } catch (e: any) {
    const bak = store.get(SAVE_BACKUP_KEY);
    if (bak) { try { const s = parseSave(bak); store.set(SAVE_KEY, bak); return { save: s, recovered: true, error: e.message }; } catch {} }
    return { save: null, recovered: false, error: e.message };
  } }
  return { save: null, recovered: false };
}
export function hasLocal() { return !!store.get(SAVE_KEY); }
export function writeLocal(state: GameState, settings?: any) {
  const prev = store.get(SAVE_KEY);
  if (prev) { try { parseSave(prev); store.set(SAVE_BACKUP_KEY, prev); } catch {} }
  return store.set(SAVE_KEY, JSON.stringify(makeSave(state, settings)));
}
export function exportFile(state: GameState, settings?: any) {
  const blob = new Blob([JSON.stringify(makeSave(state, settings), null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'grand-theft-every-save.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function pickFile(): Promise<SaveFile> {
  return new Promise((res, rej) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => { const f = i.files?.[0]; if (!f) return rej(new Error('no file')); try { res(parseSave(await f.text())); } catch (e) { rej(e); } };
    i.click();
  });
}
