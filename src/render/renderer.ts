import * as THREE from 'three/webgpu';
import { pass, renderOutput, mrt, output, normalView, packNormalToRGB, unpackRGBToNormal, velocity, metalness, roughness, vec2, vec4, sample } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { PRESETS, Preset } from '../data/presets';
import type { Game } from '../core/game';
import { store } from '../core/storage';
import { dlog, dwarn } from '../core/devlog';
import { isSteadyCap, median } from './renderer-cap';

/** "Apple M2 (apple · metal-3)" for WebGPU, the unmasked GL renderer string for WebGL. */
function adapterText(r: any) {
  try {
    const be = r.backend; const a = be.adapter || be.device?.adapterInfo; const info = a?.info || be.device?.adapterInfo;
    if (info) return [info.description || info.device, '(' + [info.vendor, info.architecture].filter(Boolean).join(' · ') + ')'].filter(Boolean).join(' ') || 'webgpu';
    const gl = be.gl; if (gl) { const ext = gl.getExtension('WEBGL_debug_renderer_info'); return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); }
  } catch {}
  return '?';
}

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
  dynScale = 1; private ftAvg = 16.7; private resTimer = 0; private recentDt: number[] = [];
  canvasParent: HTMLElement; adapterInfo = '?';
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
    // WebGPU got stuck during boot on this device before (this version): Auto stays on WebGL until the player picks WebGPU
    const stuck: any = store.getJSON('gpuStuck', null); if (stuck && stuck.version === this.game.version) { console.log('[boot] auto renderer: WebGL (WebGPU got stuck at "' + stuck.step + '" last time)'); return 'webgl'; }
    return (await hasHardwareWebGPU()) ? 'webgpu' : 'webgl';
  }

  async create(backend?: Backend) {
    if (!this.preset) this.preset = PRESETS[this.presetKey] || PRESETS.medium;
    const want = backend || await this.decideBackend();
    const r = new THREE.WebGPURenderer({ antialias: false, forceWebGL: want === 'webgl', powerPreference: 'high-performance' } as any);
    await r.init();
    this.backend = (r.backend as any).isWebGPUBackend ? 'webgpu' : 'webgl';
    this.adapterInfo = adapterText(r);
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
    dwarn('gpu', 'device lost on ' + this.backend + ': ' + (info?.message || info) + (this.game.params.has('nofallback') ? ' (fallback disabled)' : ', switching to WebGL')); if (this.game.params.has('nofallback')) return;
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
    // ?fxoff=ao,taa switches single effects off (debugging / bisecting post-processing)
    const fxoff = (g.params.get('fxoff') || '').split(',').filter(Boolean); const p: any = { ...this.preset }; for (const k of fxoff) p[k] = false;
    const fx = this.effects = [] as string[];
    const scenePass = pass(g.scene, g.camera);
    const advanced = (p.ao || p.taa || p.ssr || p.ssgi) && !g.params.has('nofx');
    if (advanced) scenePass.setMRT(mrt({ output, normal: packNormalToRGB(normalView), metalrough: vec2(metalness, roughness), velocity }));
    const color: any = scenePass.getTextureNode('output'); const depth: any = scenePass.getTextureNode('depth');
    // Sanitise the HDR scene colour before any post pass: a near-mirror specular highlight can exceed half-float range
    // (Inf), and Inf/NaN then spreads through AO, bloom and the TAA history as black pixels (v0.5 "cars go black up close").
    // max/min also flush NaN to a finite value on GPUs with IEEE fmax semantics (Apple, most desktop GPUs).
    let col: any = g.params.has('nosanitize') ? color : vec4(color.rgb.max(0).min(60000), color.a);
    const normalTex: any = advanced ? scenePass.getTextureNode('normal') : null;
    const normal: any = advanced ? sample((uv: any) => unpackRGBToNormal(normalTex.sample(uv))) : null;
    // each effect is optional: if a node fails to build on this backend we keep going without it
    const tryFx = (name: string, fn: () => void) => { try { fn(); fx.push(name); } catch (e) { dwarn('fx', name + ' disabled on ' + this.backend + ': ' + ((e as any)?.message || e)); } };
    if (advanced && p.ssgi) tryFx('ssgi', () => { const gi: any = ssgi(color, depth, normal, g.camera); gi.resolutionScale = 0.5; col = vec4(col.rgb.add(gi.getGINode().rgb.mul(0.6)), col.a); });
    if (advanced && p.ao) tryFx('ao', () => { const a: any = ao(depth, normal, g.camera); a.resolutionScale = 0.5; col = vec4(col.rgb.mul(a.getTextureNode().r), col.a); });
    if (advanced && p.ssr) tryFx('ssr', () => { const mr: any = scenePass.getTextureNode('metalrough'); const s: any = ssr(color, depth, normal, { metalnessNode: mr.r, roughnessNode: mr.g, camera: g.camera }); s.resolutionScale = 0.5; col = vec4(col.rgb.add(s.rgb.mul(s.a).mul(0.5)), col.a); });
    const sun: any = (g.registry.get('sky') as any)?.sun;
    if (p.godrays && sun && !sun.shadow?.map && !g.params.has('nofx')) { dlog('fx', 'godrays waiting for the sun shadow map (rebuild after first frame)'); this.rebuildPending = true; }
    else if (p.godrays && sun && !g.params.has('nofx')) tryFx('godrays', () => { const gr: any = godrays(depth, g.camera, sun); col = col.add(gr.getTextureNode().mul(0.35)); });
    if (p.bloom) { col = col.add(bloom(col, 0.55, 0.4, 0.82)); fx.push('bloom'); }
    if (advanced && p.taa) tryFx('taa', () => { col = traa(col, depth, scenePass.getTextureNode('velocity'), g.camera); });
    const pipe = new THREE.RenderPipeline(this.renderer);
    if (p.fxaa && !fx.includes('taa')) { pipe.outputColorTransform = false; pipe.outputNode = fxaa(renderOutput(col)); fx.push('fxaa'); }
    else pipe.outputNode = col;
    this.pipeline = pipe;
    const want = ['ao', 'taa', 'ssr', 'godrays', 'ssgi', 'bloom', 'fxaa'].filter(k => (p as any)[k]);
    const off = want.filter(k => !fx.includes(k) && !(k === 'fxaa' && fx.includes('taa')));
    dlog('fx', 'pipeline ' + this.presetKey + ' on ' + this.backend + ': ' + (fx.join(', ') || 'none') + (off.length ? ' · off: ' + off.join(', ') + (g.params.has('nofx') ? ' (nofx)' : '') : ''), { key: 'pipe' + this.presetKey + fx.join(), every: 2000 });
  }
  rebuildPending = false;

  render(dt: number) {
    if (!this.renderer || this.switching) return;
    const g = this.game;
    if (this.rebuildPending && (g.registry.get('sky') as any)?.sun?.shadow?.map) { this.rebuildPending = false; this.buildPipeline(); }
    if (this.pipeline) this.pipeline.render(); else this.renderer.render(g.scene, g.camera);
    // dynamic resolution: keep ~60fps by scaling between 0.6x and 1x of the preset scale
    this.ftAvg = this.ftAvg * 0.95 + dt * 1000 * 0.05;
    this.resTimer += dt;
    this.recentDt.push(dt * 1000); if (this.recentDt.length > 90) this.recentDt.shift();
    if (g.settings.dynamicRes && this.resTimer > 1) {
      this.resTimer = 0;
      const prev = this.dynScale;
      // a flat browser cap (e.g. Chrome energy saver at 30 fps) is not GPU load: lowering resolution cannot help
      const capped = isSteadyCap(this.recentDt);
      if (capped) dlog('render', 'dynamic resolution holds: steady ' + (1000 / median(this.recentDt)).toFixed(0) + ' fps browser cap', { key: 'cap', every: 30000 });
      if (this.ftAvg > 18.5 && !capped) this.dynScale = Math.max(0.6, this.dynScale - 0.05);
      else if (this.ftAvg < 15.5) this.dynScale = Math.min(1, this.dynScale + 0.05);
      if (prev !== this.dynScale) this.updatePixelRatio();
    }
  }
  info() { const i: any = this.renderer?.info?.render || {}; return { drawCalls: i.drawCalls ?? i.calls ?? 0, triangles: i.triangles ?? 0 }; }
}

