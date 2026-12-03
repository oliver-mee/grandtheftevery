/** Timecycle as data (PRD §4.4; model inspired by weather-study, MIT). Values are original.
 * Each weather preset has keyframes over 24 h, eased between keys; a modifier stack and GLOBAL/URBAN regions sit on top. */
export interface TCKey { h: number; exposure: number; fogNear: number; fogFar: number; fog: [number, number, number]; turbidity: number; rayleigh: number; cloud: number; wind: number; wet: number; neon: number; hemi: number; sun: number }
export interface WeatherPreset { id: string; keys: TCKey[]; rain: number; lightning: number }
const K = (h: number, exposure: number, fog: [number, number, number], fogNear: number, fogFar: number, turbidity: number, rayleigh: number, cloud: number, wind: number, wet: number, neon: number, hemi: number, sun: number): TCKey => ({ h, exposure, fog, fogNear, fogFar, turbidity, rayleigh, cloud, wind, wet, neon, hemi, sun });
const clearKeys = [
  K(0, 0.85, [0.03, 0.03, 0.08], 300, 2600, 2, 0.5, 0.25, 0.2, 0, 1, 0.42, 0),
  K(5.5, 0.85, [0.08, 0.06, 0.14], 300, 2600, 4, 1, 0.3, 0.2, 0, 1, 0.45, 0),
  K(6.5, 0.9, [0.85, 0.55, 0.5], 450, 2800, 8, 2.5, 0.35, 0.3, 0, 0.6, 0.55, 1.6),
  K(9, 0.95, [0.55, 0.66, 0.82], 1000, 5200, 4, 1.4, 0.3, 0.3, 0, 0, 0.7, 2.8),
  K(15, 0.95, [0.58, 0.68, 0.84], 1000, 5200, 4, 1.4, 0.3, 0.35, 0, 0, 0.7, 2.8),
  K(17.5, 0.92, [0.95, 0.6, 0.45], 550, 3000, 9, 2.8, 0.4, 0.3, 0, 0.25, 0.6, 2.0),
  K(18.6, 0.9, [0.62, 0.32, 0.42], 400, 2800, 10, 3, 0.4, 0.25, 0, 0.8, 0.5, 0.6),
  K(20, 0.85, [0.06, 0.04, 0.12], 300, 2600, 3, 0.8, 0.3, 0.2, 0, 1, 0.42, 0),
  K(24, 0.85, [0.03, 0.03, 0.08], 300, 2600, 2, 0.5, 0.25, 0.2, 0, 1, 0.42, 0),
];
const scale = (keys: TCKey[], f: Partial<Record<'fogNear' | 'fogFar' | 'sun' | 'cloud' | 'wet' | 'exposure' | 'wind' | 'hemi', number>>, grey: number) => keys.map(k => ({ ...k,
  fogNear: k.fogNear * (f.fogNear ?? 1), fogFar: k.fogFar * (f.fogFar ?? 1), sun: k.sun * (f.sun ?? 1), cloud: Math.min(1, k.cloud + (f.cloud ?? 0)), wet: f.wet ?? k.wet, exposure: k.exposure * (f.exposure ?? 1), wind: k.wind + (f.wind ?? 0), hemi: k.hemi * (f.hemi ?? 1),
  fog: k.fog.map(c => c * (1 - grey) + 0.42 * grey * (k.sun > 0.5 ? 1 : 0.2)) as [number, number, number] }));
export const WEATHER: Record<string, WeatherPreset> = {
  clear: { id: 'clear', keys: clearKeys, rain: 0, lightning: 0 },
  cloudy: { id: 'cloudy', keys: scale(clearKeys, { sun: 0.45, cloud: 0.45, fogFar: 0.8, hemi: 1.1, wind: 0.2 }, 0.35), rain: 0, lightning: 0 },
  rain: { id: 'rain', keys: scale(clearKeys, { sun: 0.2, cloud: 0.6, fogNear: 0.4, fogFar: 0.55, wet: 1, exposure: 0.95, hemi: 1.1, wind: 0.4 }, 0.55), rain: 1, lightning: 0 },
  storm: { id: 'storm', keys: scale(clearKeys, { sun: 0.1, cloud: 0.7, fogNear: 0.3, fogFar: 0.45, wet: 1, exposure: 0.9, hemi: 1.0, wind: 0.8 }, 0.65), rain: 1.6, lightning: 1 },
};
export const WEATHER_ORDER = ['clear', 'cloudy', 'rain', 'storm'];
/** Region modifiers: URBAN (downtown) gets more haze + neon bloom. */
export const REGIONS = { GLOBAL: { fogMul: 1, neonMul: 1 }, URBAN: { fogMul: 0.8, neonMul: 1.35 } };
/** Modifier stack entries (interiors, tunnels, safehouse). */
export const MODIFIERS: Record<string, Partial<TCKey>> = { interior: { exposure: 1.1, fogNear: 2000, fogFar: 6000 }, safehouse: { exposure: 1.15, fogNear: 2000, fogFar: 6000 } };
export const DAY_MINUTES = 24; // one in-game day lasts 24 real minutes
export const WEATHER_BLEND_S: [number, number] = [20, 60];
