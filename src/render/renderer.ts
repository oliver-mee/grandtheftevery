import * as THREE from 'three/webgpu';
import { pass, renderOutput, mrt, output, normalView, directionToColor, colorToDirection, velocity, metalness, roughness, vec2, vec4, sample } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { PRESETS, Preset } from '../data/presets';
import type { Game } from '../core/game';

export type Backend = 'webgpu' | 'webgl';

/** WebGPU only with a real hardware adapter; otherwise WebGL2. */
export async function hasHardwareWebGPU(): Promise<boolean> {
  try {
    const gpu = (navigator as any).gpu; if (!gpu) return false;
    const a = await gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!a) return false;
    if (a.isFallbackAdapter || a.info?.isFallbackAdapter) return false;
    return true;
  } catch { return false; }
}

export class RenderManager {
  renderer!: THREE.WebGPURenderer;
  pipeline: THREE.RenderPipeline | null = null;
  backend: Backend = 'webgl';
  preset!: Preset; presetKey = 'medium';
  dynScale = 1; private ftAvg = 16.7; private resTimer = 0;
  canvasParent: HTMLElement;
  switching = false;
  /** post effects active in the current pipeline */
  effects: string[] = [];
  /** WebGPU renderers we switched away from: kept alive so their device is not dropped mid-flight. */
  retired: THREE.WebGPURenderer[] = [];
  constructor(private game: Game, parent: HTMLElement) { this.canvasParent = parent; }

  async decideBackend(): Promise<Backend> {
    const forced = this.game.params.get('renderer') as any;
    const choice = forced || this.game.settings.renderer;
    if (choice === 'webgl') return 'webgl';
    if (choice === 'webgpu') return (navigator as any).gpu ? 'webgpu' : 'webgl';
    return (await hasHardwareWebGPU()) ? 'webgpu' : 'webgl';
  }

  async create(backend?: Backend) {
    if (!this.preset) this.preset = PRESETS[this.presetKey] || PRESETS.medium;
    const want = backend || await this.decideBackend();
    const r = new THREE.WebGPURenderer({ antialias: false, forceWebGL: want === 'webgl', powerPreference: 'high-performance' } as any);
    await r.init();
    this.backend = (r.backend as any).isWebGPUBackend ? 'webgpu' : 'webgl';
    r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.domElement.id = 'game-canvas';
    (r as any).onDeviceLost = (info: any) => { if (r === this.renderer) this.onDeviceLost(info); };
    if (this.renderer) { this.renderer.domElement.replaceWith(r.domElement); } else this.canvasParent.prepend(r.domElement);
    this.renderer = r;
    this.resize();
    window.addEventListener('resize', this.resize);
    this.applyPreset(this.presetKey);
    this.game.events.emit('rendererChanged', this.backend);
  }

  private onDeviceLost(info: any) {
    console.warn('[render] device lost:', info?.message || info);
    if (this.switching) return;
    this.switchBackend('webgl', 'Graphics device was lost, switched to WebGL. You are where you left off.');
  }

  /** Swap renderer backend live; the scene, camera and game state are untouched so play resumes at the same spot. */
  async switchBackend(b: Backend, toast?: string) {
    this.switching = true;
    try {
      const old = this.renderer; const oldPipe = this.pipeline;
      this.pipeline = null;
      await this.create(b);
      // A WebGPU renderer is not disposed explicitly: destroying its device with error scopes in flight
      // raises 'Instance dropped' rejections. Dropping the reference lets the browser reclaim it.
      if (old && !(old.backend as any).isWebGPUBackend) { try { oldPipe?.dispose?.(); } catch {} try { old.dispose(); } catch {} }
      else if (old) { try { old.setAnimationLoop(null); } catch {} this.retired.push(old); }
      if (toast) this.game.toast(toast);
    } finally { this.switching = false; }
  }

  resize = () => {
    if (!this.renderer) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, true);
    this.updatePixelRatio();
    const cam = this.game.camera; if (cam) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
  };
  updatePixelRatio() { this.renderer?.setPixelRatio(Math.min(2, window.devicePixelRatio || 1) * this.preset.resScale * this.dynScale); }

  applyPreset(key: string) {
    if (!PRESETS[key]) key = 'medium';
    this.presetKey = key; this.preset = PRESETS[key]; this.dynScale = 1;
    this.updatePixelRatio();
    this.game.events.emit('presetChanged', this.preset);
    this.buildPipeline();
  }

  buildPipeline() {
    const g = this.game; if (!g.scene || !g.camera || !this.renderer) return;
    try { this.pipeline?.dispose?.(); } catch {}
    const p = this.preset; const fx = this.effects = [] as string[];
    const scenePass = pass(g.scene, g.camera);
    const advanced = (p.ao || p.taa || p.ssr || p.ssgi) && !g.params.has('nofx');
    if (advanced) scenePass.setMRT(mrt({ output, normal: directionToColor(normalView), metalrough: vec2(metalness, roughness), velocity }));
    const color: any = scenePass.getTextureNode('output'); const depth: any = scenePass.getTextureNode('depth');
    let col: any = color;
    const normalTex: any = advanced ? scenePass.getTextureNode('normal') : null;
    const normal: any = advanced ? sample((uv: any) => colorToDirection(normalTex.sample(uv))) : null;
    // each effect is optional: if a node fails to build on this backend we keep going without it
    const tryFx = (name: string, fn: () => void) => { try { fn(); fx.push(name); } catch (e) { console.warn('[render] ' + name + ' unavailable:', (e as any)?.message || e); } };
    if (advanced && p.ssgi) tryFx('ssgi', () => { const gi: any = ssgi(color, depth, normal, g.camera); gi.resolutionScale = 0.5; col = vec4(col.rgb.add(gi.getTextureNode().rgb.mul(0.6)), col.a); });
    if (advanced && p.ao) tryFx('ao', () => { const a: any = ao(depth, normal, g.camera); a.resolutionScale = 0.5; col = vec4(col.rgb.mul(a.getTextureNode().r), col.a); });
    if (advanced && p.ssr) tryFx('ssr', () => { const mr: any = scenePass.getTextureNode('metalrough'); const s: any = ssr(color, depth, normal, { metalnessNode: mr.r, roughnessNode: mr.g, camera: g.camera }); s.resolutionScale = 0.5; col = vec4(col.rgb.add(s.rgb.mul(s.a).mul(0.5)), col.a); });
    const sun: any = (g.registry.get('sky') as any)?.sun;
    if (p.godrays && sun && !g.params.has('nofx')) tryFx('godrays', () => { const gr: any = godrays(depth, g.camera, sun); col = col.add(gr.getTextureNode().mul(0.35)); });
    if (p.bloom) { col = col.add(bloom(col, 0.55, 0.4, 0.82)); fx.push('bloom'); }
    if (advanced && p.taa) tryFx('taa', () => { col = traa(col, depth, scenePass.getTextureNode('velocity'), g.camera); });
    const pipe = new THREE.RenderPipeline(this.renderer);
    if (p.fxaa && !fx.includes('taa')) { pipe.outputColorTransform = false; pipe.outputNode = fxaa(renderOutput(col)); fx.push('fxaa'); }
    else pipe.outputNode = col;
    this.pipeline = pipe;
  }

  render(dt: number) {
    if (!this.renderer || this.switching) return;
    const g = this.game;
    if (this.pipeline) this.pipeline.render(); else this.renderer.render(g.scene, g.camera);
    // dynamic resolution: keep ~60fps by scaling between 0.6x and 1x of the preset scale
    this.ftAvg = this.ftAvg * 0.95 + dt * 1000 * 0.05;
    this.resTimer += dt;
    if (g.settings.dynamicRes && this.resTimer > 1) {
      this.resTimer = 0;
      const prev = this.dynScale;
      if (this.ftAvg > 18.5) this.dynScale = Math.max(0.6, this.dynScale - 0.05);
      else if (this.ftAvg < 15.5) this.dynScale = Math.min(1, this.dynScale + 0.05);
      if (prev !== this.dynScale) this.updatePixelRatio();
    }
  }
  info() { const i: any = this.renderer?.info?.render || {}; return { drawCalls: i.drawCalls ?? i.calls ?? 0, triangles: i.triangles ?? 0 }; }
}
