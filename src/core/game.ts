import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { EventBus } from './events';
import { Registry, System } from './registry';
import { Loop, FIXED_DT } from './loop';
import { Input } from './input';
import { loadSettings, saveSettings, Settings } from './settings';
import { GameState, newState } from './state';
import { hasLocal, loadLocal, writeLocal, exportFile, pickFile, SaveFile } from './save';
import { store } from './storage';
import { RenderManager } from '../render/renderer';
import { PRESETS, PRESET_ORDER } from '../data/presets';
import { WORLD_SEED } from '../data/city';
import { UI } from '../ui/ui';
import { Debug } from './debug';
import { t } from '../data/text';

declare const __VERSION__: string;
declare const __NOTES__: string[];

export type Mode = 'boot' | 'title' | 'play' | 'pause';

export class Game {
  version = __VERSION__; notes = __NOTES__;
  params = new URLSearchParams(location.search);
  events = new EventBus();
  registry = new Registry(this);
  input = new Input(this);
  settings: Settings = loadSettings();
  state: GameState = newState(WORLD_SEED);
  scene = new THREE.Scene();
  /** The city scene. `scene` is whatever is being rendered (the safehouse interior swaps it). */
  world = this.scene;
  camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 6000);
  focus = new THREE.Vector3();
  uNight = uniform(0);
  ui!: UI; render!: RenderManager; loop!: Loop; debug!: Debug;
  mode: Mode = 'boot';
  ready = false;
  /** Esc handlers that run before pausing (return true to consume). */
  pauseGuards: (() => boolean)[] = [];
  private autosaveT = 0;
  bootStart = performance.now(); titleShownMs = 0;

  constructor(public systems: System[]) {}

  async boot() {
    this.ui = new UI(this);
    this.debug = new Debug(this);
    this.ui.showTitle(hasLocal());
    this.ui.progress(0.05, t('loading') + ' renderer');
    this.input.attach();
    this.input.applyOverrides(this.settings.bindings);
    this.render = new RenderManager(this, document.body);
    const forcedPreset = this.params.get('preset');
    this.render.presetKey = forcedPreset && PRESETS[forcedPreset] ? forcedPreset : this.settings.preset !== 'auto' ? this.settings.preset : (this.settings.autoPicked || 'medium');
    await this.render.create();
    this.ui.progress(0.25, t('loading') + ' physics');
    for (const s of this.systems) this.registry.register(s);
    const subset = this.params.get('systems');
    const filter = subset ? new Set(subset.split(',').map(x => x.trim()).filter(Boolean)) : undefined;
    this.ui.progress(0.35, t('loading') + ' ' + t('city'));
    await this.registry.initAll(filter);
    this.ui.progress(0.85, t('loading') + ' shaders');
    this.render.buildPipeline();
    try { await (this.render.renderer as any).compileAsync?.(this.scene, this.camera); } catch (e) { console.warn('[render] precompile skipped', e); }
    this.loop = new Loop(dt => this.fixedUpdate(dt), (dt, a) => this.frame(dt, a));
    this.loop.start();
    this.mode = 'title';
    this.ui.progress(1, t('ready'));
    this.ui.titleReady();
    this.titleShownMs = performance.now() - this.bootStart;
    this.ready = true;
    this.events.on('settingsChanged', () => {});
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && this.mode === 'play' && !this.ui.open && !this.debug.testing) this.pause(); });
    this.checkWhatsNew();
    this.versionPoll();
    if (this.settings.preset === 'auto' && !this.settings.autoPicked && !forcedPreset && !this.params.has('autotest') && !this.params.has('bench')) this.autoBenchmark();
    console.log('[core] ready in ' + Math.round(this.titleShownMs) + ' ms on ' + this.render.backend);
    await this.debug.afterBoot();
  }

  fixedUpdate(dt: number) {
    if (this.mode === 'play') { this.registry.fixedUpdate(dt); this.state.playTime += dt; }
    else if (this.mode === 'title') { const p = this.registry.get('physics'); }
  }
  frame(dt: number, alpha: number) {
    this.input.poll();
    if (this.input.pressed('pause') && this.ready) {
      if (this.pauseGuards.some(f => f())) { /* a guard (job brief, map overlay) consumed Esc */ }
      else if (this.mode === 'play') this.pause();
      else if (this.mode === 'pause') { if (this.ui.stack.length > 1) this.ui.pop(); else this.resume(); }
    }
    this.registry.update(this.mode === 'play' ? dt : 0);
    if (this.mode === 'play') { this.autosaveT += dt; if (this.autosaveT >= 60) { this.autosaveT = 0; this.saveNow(true); } }
    this.events.emit('frame', dt);
    this.debug.frame(dt);
    this.render.render(dt);
  }
  wantsPointerLock() { return this.mode === 'play' && !this.ui.open; }

  async startGame(kind: 'new' | 'continue' | 'file') {
    try {
      if (kind === 'continue') { const r = loadLocal(); if (r.save) this.applySave(r.save, r.recovered); else { if (r.error) this.toast(t('loadFailed') + ': ' + r.error); this.state = newState(WORLD_SEED); } }
      else if (kind === 'file') { const s = await pickFile(); this.applySave(s, false); this.toast(t('loaded')); }
      else this.state = newState(WORLD_SEED);
    } catch (e: any) { this.toast(t('loadFailed') + ': ' + (e?.message || e)); return; }
    this.ui.hideTitle(); this.ui.clear();
    this.mode = 'play';
    this.events.emit('stateLoaded', this.state);
    this.events.emit('gameStarted', kind);
    try { (document.getElementById('game-canvas') as any)?.requestPointerLock?.()?.catch?.(() => {}); } catch {}
  }
  applySave(s: SaveFile, recovered: boolean) {
    this.state = s.state;
    for (const sys of this.registry.systems) if (sys.load && !this.registry.disabled.has(sys.id)) { try { sys.load((s.state as any).systems?.[sys.id]); } catch (e) { this.registry.fail(sys, 'load', e); } }
    if (s.settings) { this.settings = { ...this.settings, ...s.settings }; saveSettings(this.settings); this.input.applyOverrides(this.settings.bindings); }
    if (recovered) this.toast(t('recovered'), 5000);
    this.events.emit('stateLoaded', this.state);
  }
  collectState() {
    const sysData: any = {};
    for (const sys of this.registry.systems) if (sys.save && !this.registry.disabled.has(sys.id)) { try { sysData[sys.id] = sys.save(); } catch (e) { this.registry.fail(sys, 'save', e); } }
    (this.state as any).systems = sysData;
    return this.state;
  }
  saveNow(auto = false) { const ok = writeLocal(this.collectState(), this.settings); if (!auto) this.toast(ok ? t('saved') : 'Save failed: storage full or blocked'); return ok; }
  exportSave() { exportFile(this.collectState(), this.settings); }
  async importSave() { try { const s = await pickFile(); this.applySave(s, false); writeLocal(this.state, this.settings); this.toast(t('loaded')); } catch (e: any) { this.toast(t('loadFailed') + ': ' + (e?.message || e)); } }
  pause() { if (this.mode !== 'play') return; this.mode = 'pause'; try { document.exitPointerLock?.(); } catch {} this.ui.showPause(); this.events.emit('paused'); }
  resume() { if (this.mode !== 'pause') return; this.ui.clear(); this.mode = 'play'; try { (document.getElementById('game-canvas') as any)?.requestPointerLock?.()?.catch?.(() => {}); } catch {} this.events.emit('resumed'); }
  quitToTitle() { this.saveNow(true); this.ui.clear(); this.mode = 'title'; this.ui.showTitle(hasLocal()); this.ui.titleReady(); this.events.emit('title'); }
  toast(msg: string, ms?: number) { this.ui?.toast(msg, ms); }

  async applyRendererChoice() {
    const b = await this.render.decideBackend();
    if (b !== this.render.backend) await this.render.switchBackend(b, 'Renderer: ' + b.toUpperCase());
  }
  applyPresetChoice() {
    const k = this.settings.preset === 'auto' ? (this.settings.autoPicked || 'medium') : this.settings.preset;
    this.render.applyPreset(k);
  }
  /** First launch with Auto: 5 s hidden benchmark at Medium, then pick the highest preset expected to hold 58 fps. */
  private autoBenchmark() {
    const start = performance.now(); let frames = 0; const prev = this.render.presetKey; this.render.applyPreset('medium');
    const off = this.events.on('frame', () => {
      frames++;
      if (performance.now() - start > 5000) {
        off(); const fps = frames / ((performance.now() - start) / 1000);
        const cost: Record<string, number> = { low: 0.6, medium: 1, high: 1.5, ultra: 2.2 };
        let pick = 'low'; for (const k of PRESET_ORDER) if (fps / cost[k] >= 58) pick = k;
        this.settings.autoPicked = pick; saveSettings(this.settings);
        if (this.settings.preset === 'auto') this.render.applyPreset(pick); else this.render.applyPreset(prev);
        console.log('[render] auto preset: ' + pick + ' (' + fps.toFixed(1) + ' fps at Medium)');
      }
    });
  }
  checkWhatsNew() {
    const last = store.get('lastVersion');
    if (last !== this.version) { store.set('lastVersion', this.version); if (this.params.get('autotest') == null) this.ui.showWhatsNew(this.version, this.notes); this.events.emit('whatsNewShown', this.version); }
  }
  private versionPoll() {
    const check = async () => { try { const r = await fetch('./version.json?ts=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return; const v = await r.json(); if (v.version && v.version !== this.version) this.toast(t('newVersion'), 10000); } catch {} };
    setInterval(check, 5 * 60 * 1000);
  }
}
