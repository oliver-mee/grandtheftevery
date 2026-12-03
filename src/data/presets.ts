/** Graphics presets (PRD §4.2). Effects not yet implemented are listed in docs/PROGRESS.md. */
export interface Preset { name: string; resScale: number; shadowMap: number; cascades: number; fxaa: boolean; bloom: boolean; fog: boolean; ao: boolean; taa: boolean; ssr: boolean; godrays: boolean; ssgi: boolean; drawDistance: number; maxLights: number }
export const PRESETS: Record<string, Preset> = {
  low:    { name: 'Low',    resScale: 0.7,  shadowMap: 1024, cascades: 1, fxaa: true,  bloom: false, fog: true, ao: false, taa: false, ssr: false, godrays: false, ssgi: false, drawDistance: 900,  maxLights: 4 },
  medium: { name: 'Medium', resScale: 0.85, shadowMap: 2048, cascades: 2, fxaa: true,  bloom: true,  fog: true, ao: true,  taa: true,  ssr: false, godrays: false, ssgi: false, drawDistance: 1400, maxLights: 8 },
  high:   { name: 'High',   resScale: 1.0,  shadowMap: 2048, cascades: 3, fxaa: true,  bloom: true,  fog: true, ao: true,  taa: true,  ssr: true,  godrays: true,  ssgi: false, drawDistance: 2000, maxLights: 8 },
  ultra:  { name: 'Ultra',  resScale: 1.0,  shadowMap: 4096, cascades: 3, fxaa: true,  bloom: true,  fog: true, ao: true,  taa: true,  ssr: true,  godrays: true,  ssgi: true,  drawDistance: 2600, maxLights: 8 },
};
export const PRESET_ORDER = ['low', 'medium', 'high', 'ultra'];
