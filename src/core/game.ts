import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { EventBus } from './events';
import { Registry, System } from './registry';
import { Loop, FIXED_DT } from './loop';
import { Input } from './input';
import { loadSettings, saveSettings, Settings, migrateSettings } from './settings';
import { GameState, newState } from './state';
import { hasLocal, loadLocal, writeLocal, exportFile, pickFile, SaveFile } from './save';
import { store } from './storage';
import { RenderManager } from '../render/renderer';
import { PRESETS, PRESET_ORDER } from '../data/presets';
import { WORLD_SEED } from '../data/city';
import { UI } from '../ui/ui';
import { Debug } from './debug';
import { t } from '../data/text';
import { BootTracker, BootStep, guard, WATCHDOG, etaText } from './boot';
import { installDevHooks, hookDevice, PerfLog, dwarn, DEVLOG } from './devlog';
import { PresetSearch, summarise, estimateRefresh } from './autopreset';

const nextPaint = () => new Promise<void>(r => { let done = false; const f = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(f); setTimeout(f, 40); });
export const BOOT_LABELS: Record<string, string> = { renderer: 'Starting the graphics', physics: 'Physics', world: 'Building Everglade Bay', sky: 'Sky and weather', vehicles: 'Cars', traffic: 'Traffic', peds: 'Pedestrians', player: 'Player', citylife: 'Street life', outskirts: 'Outskirts', camera: 'Camera', combat: 'Weapons', wanted: 'Police', jobs: 'Jobs', safehouse: 'Safehouse', map: 'Map', hud: 'HUD', tutorial: 'Tutorial', ticker: 'News ticker', audio: 'Audio', photo: 'Photo mode', bench: 'Benchmark', pipeline: 'Post-processing', shaders: 'Compiling shaders' };
const BOOT_EST: Record<string, number> = { physics: 150, world: 900, sky: 40, vehicles: 20, traffic: 250, peds: 350, player: 120, citylife: 120, outskirts: 40, camera: 10, combat: 30, wanted: 30, jobs: 30, safehouse: 120, map: 20, hud: 20, tutorial: 10, ticker: 20, audio: 120, photo: 10, bench: 5 };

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

  boot_: BootTracker | null = null; perf!: PerfLog;
  private bootTimer: any = 0; private bootStuckStep: string | null = null;

  async boot() {
    installDevHooks(this);
    this.ui = new UI(this);
    this.debug = new Debug(this);
    this.perf = new PerfLog(this);
    this.ui.showTitle(hasLocal());
    const profileKey = 'bootProfile';
    const sysSteps: BootStep[] = this.systems.map(s => ({ id: s.id, label: BOOT_LABELS[s.id] || s.id, est: BOOT_EST[s.id] ?? 60 }));
    const steps: BootStep[] = [{ id: 'renderer', label: 'Starting the graphics', est: 700 }, ...sysSteps, { id: 'pipeline', label: 'Post-processing', est: 150 }, { id: 'shaders', label: 'Compiling shaders', est: 2500 }];
    const bt = this.boot_ = new BootTracker(steps, undefined, store.getJSON<Record<string, number>>(profileKey, {}));
    this.bootTimer = setInterval(() => this.bootTick(), 250);
    const fb = this.params.get('fallback');
    console.log('[boot] Grand Theft Every v' + this.version + ' · ' + steps.length + ' steps · ' + navigator.userAgent.replace(/^Mozilla\/5\.0 /, ''));
    console.log('[boot] dev logs on: ' + DEVLOG.channels.map(c => '[' + c + ']').join(' ') + ' (always on in every build; ?quiet mutes [perf])');
    if (fb) console.log('[boot] restarted on WebGL after WebGPU got stuck at "' + fb + '"');
    this.input.attach();
    this.render = new RenderManager(this, document.body);
    const forcedPreset = this.params.get('preset');
    this.render.presetKey = forcedPreset && PRESETS[forcedPreset] ? forcedPreset : this.settings.preset !== 'auto' ? this.settings.preset : (this.settings.autoPicked || 'medium');
    await this.step('renderer', () => this.render.create());
    hookDevice(this);
    this.events.on('rendererChanged', () => hookDevice(this));
    console.log('[boot] renderer ' + this.render.backend + ' · adapter ' + this.render.adapterInfo + ' · preset ' + this.render.presetKey + (this.settings.preset === 'auto' ? ' (auto)' : ''));
    for (const s of this.systems) this.registry.register(s);
    const subset = this.params.get('systems');
    const filter = subset ? new Set(subset.split(',').map(x => x.trim()).filter(Boolean)) : undefined;
    await this.registry.initAll(filter, (s, init) => this.step(s.id, init));
    for (const s of this.systems) if (!bt.done.some(r => r.id === s.id)) { bt.start(s.id); bt.end(s.id); }
    await this.step('pipeline', () => this.render.buildPipeline());
    // Shader precompile never blocks boot: on a real GPU, pipeline creation can stall for a long time (Oliver's
    // v0.5.0 Mac hang). It is raced against a short watchdog; anything left compiles on demand while playing.
    await this.step('shaders', async () => {
      const r: any = this.render.renderer; if (!r.compileAsync) return;
      const res = await guard(r.compileAsync(this.scene, this.camera).catch((e: any) => dwarn('shader', 'precompile failed: ' + (e?.message || e))), this.params.has('bootwatchdog') ? +this.params.get('bootwatchdog')! : WATCHDOG.shaders, () => {});
      if (res === 'stuck') dwarn('shader', 'precompile still running after ' + (WATCHDOG.shaders / 1000) + ' s on ' + this.render.backend + ', continuing; remaining pipelines compile on demand');
    }, true);
    clearInterval(this.bootTimer);
    store.setJSON(profileKey, bt.profile());
    this.loop = new Loop(dt => this.fixedUpdate(dt), (dt, a) => this.frame(dt, a));
    this.loop.start();
    this.mode = 'title';
    this.ui.progress(1, t('ready'));
    this.ui.titleReady();
    this.titleShownMs = performance.now() - this.bootStart;
    this.ready = true;
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && this.mode === 'play' && !this.ui.open && !this.debug.testing) { this.lockPauseAt = performance.now(); this.pause(); } });
    this.checkWhatsNew();
    this.versionPoll();
    if (this.settings.preset === 'auto' && (!this.settings.autoPicked || this.settings.autoKey !== this.autoKey()) && !forcedPreset && !this.params.has('autotest') && !this.params.has('bench')) this.autoBenchmark();
    const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const bytes = res.reduce((a, r) => a + (r.encodedBodySize || r.transferSize || 0), 0);
    console.log('[boot] ready in ' + (this.titleShownMs / 1000).toFixed(1) + ' s on ' + this.render.backend + ' · ' + res.length + ' files, ' + (bytes / 1048576).toFixed(1) + ' MB · slowest: ' + [...bt.done].sort((a, b) => b.ms - a.ms).slice(0, 3).map(r => r.id + ' ' + Math.round(r.ms) + ' ms').join(', '));
    console.log('[core] ready in ' + Math.round(this.titleShownMs) + ' ms on ' + this.render.backend);
    if (fb) this.toast('WebGPU got stuck loading (' + (BOOT_LABELS[fb] || fb) + '), so the game is running on WebGL. You can switch back in Settings > Graphics.', 9000);
    await this.debug.afterBoot();
  }
  lockPauseAt = 0;
  /** One boot step: progress + [boot] logs + watchdog. A stuck step is named on screen; on WebGPU the game restarts on WebGL. */
  private async step(id: string, fn: () => any, soft = false) {
    const bt = this.boot_!; const s = bt.start(id); const i = bt.index(id) + 1, n = bt.steps.length;
    console.log('[boot] ' + id + ' start (' + i + '/' + n + ', ' + Math.round(bt.progress() * 100) + '%)');
    this.bootTick();
    await nextPaint();
    // debug hook for the watchdog autotest: ?bootstall=<step> never finishes that step
    const stall = this.params.get('bootstall') === id && !this.params.has('fallback');
    const work = stall ? new Promise(() => {}) : Promise.resolve().then(fn);
    let warned = false; const warnT = setInterval(() => { if (!warned && bt.stepElapsed() > WATCHDOG.warnAt) { warned = true; dwarn('boot', 'slow step ' + id + ': ' + (bt.stepElapsed() / 1000).toFixed(1) + ' s so far on ' + (this.render?.backend || '?')); } }, 500);
    const limit = this.params.has('bootwatchdog') ? +this.params.get('bootwatchdog')! : (WATCHDOG as any)[id] ?? WATCHDOG.default;
    const res = soft ? (await work, 'ok') : await guard(work, limit, () => this.bootStuck(s.id, s.label));
    clearInterval(warnT);
    if (res === 'stuck') { await work; this.bootUnstuck(id); } // still finishing: carry on if it ever completes (unless we restarted)
    const ms = bt.end(id);
    console.log('[boot] ' + id + ' done in ' + Math.round(ms) + ' ms (' + Math.round(bt.progress() * 100) + '%)');
    if (ms > WATCHDOG.warnAt) dwarn('boot', 'slow step ' + id + ' took ' + (ms / 1000).toFixed(1) + ' s');
  }
  private bootTick() { const bt = this.boot_; if (!bt || this.ready || this.bootStuckStep) return; const c = bt.current(); this.ui.progress(bt.progress(), c ? c.label : t('loading')); this.ui.bootInfo(etaText(bt.elapsed() / 1000, bt.eta())); }
  private cancelStuck: (() => void) | null = null;
  private bootUnstuck(id: string) { console.log('[boot] step ' + id + ' finished late, continuing'); this.bootStuckStep = null; this.cancelStuck?.(); this.cancelStuck = null; this.bootTimer = setInterval(() => this.bootTick(), 250); }
  private bootStuck(id: string, label: string) {
    this.bootStuckStep = id; clearInterval(this.bootTimer);
    const backend = this.render?.backend || 'webgl'; const secs = ((this.boot_?.stepElapsed() || 0) / 1000).toFixed(1);
    console.warn('[boot] STUCK at step "' + id + '" (' + label + ') after ' + secs + ' s on ' + backend + (backend === 'webgpu' ? ', restarting on WebGL' : ''));
    const url = new URL(location.href); url.searchParams.set('renderer', 'webgl'); url.searchParams.set('fallback', id);
    const retry = () => { if (backend === 'webgpu') store.setJSON('gpuStuck', { step: id, version: this.version, at: Date.now() }); location.replace(url.toString()); };
    this.cancelStuck = this.ui.bootStuck(label, backend, retry, backend === 'webgpu' && !this.params.has('nofallback') ? 4 : 0);
  }
  fixedUpdate(dt: number) {
    if (this.mode !== 'play') return;
    const t0 = performance.now(); this.input.inFixed = true;
    try { this.registry.fixedUpdate(dt); } finally { this.input.inFixed = false; this.input.endFixedStep(); }
    this.state.playTime += dt; this.perf.parts.sim += performance.now() - t0;
  }
  frame(dt: number, alpha: number) {
    const p = this.perf.parts; const simMs = p.sim; p.sim = 0; p.update = 0; p.render = 0; void simMs;
    this.input.poll();
    // gamepad: Start toggles pause; in menus B goes back one level, A activates, D-pad / stick moves focus
    if (this.ready) {
      if (this.input.padPressed(9)) { if (this.mode === 'play' && !this.anyOverlay()) this.pause(); else if (this.mode === 'pause') this.resumeAll(); }
      else if (this.ui.open || this.anyOverlay()) { if (this.input.padPressed(1)) this.back('pad'); else this.ui.padNav(); }
    }
    const t1 = performance.now();
    this.registry.update(this.mode === 'play' ? dt : 0);
    if (this.mode === 'play') { this.autosaveT += dt; if (this.autosaveT >= 60) { this.autosaveT = 0; this.saveNow(true); } }
    this.events.emit('frame', dt);
    this.debug.frame(dt);
    const t2 = performance.now(); p.update = t2 - t1;
    this.render.render(dt);
    p.render = performance.now() - t2; p.sim = simMs;
    this.perf.sample(dt * 1000);
  }
  /** Map, job brief, photo mode, safehouse panel: overlays that are not in the UI stack but take Esc / B. */
  anyOverlay() { const m: any = this.registry.get('map'); return !!m?.el; }
  /** Esc / B: back exactly one level. Rebind capture -> top menu -> overlays (map, brief, photo, panels) -> pause. */
  back(source: 'key' | 'pad' = 'key') {
    if (!this.ready) return;
    if (this.input.rebindTarget || this.input.padRebindTarget) { this.input.rebindTarget = null; this.input.padRebindTarget = null; this.events.emit('rebindCancelled'); return; }
    // Chrome swallows the first Esc to release pointer lock and we pause on that; a stray keydown right after must not unpause
    if (source === 'key' && performance.now() - this.lockPauseAt < 350) return;
    if (this.ui.back()) return;
    if (this.pauseGuards.some(f => f())) return;
    if (this.mode === 'play') this.pause();
  }
  /** Resume from pause even if a menu is open on top of it. */
  resumeAll() { this.ui.clear(); this.resume(); }
  saveSettingsQuiet() { saveSettings(this.settings); }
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
    if (s.settings) { this.settings = migrateSettings({ ...this.settings, ...s.settings }); saveSettings(this.settings); this.input.refreshBindings(); }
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
  /** Auto preset is re-measured when the game version or the GPU adapter changes. */
  autoKey() { return this.version + '|' + this.render.backend + '|' + this.render.adapterInfo; }
  autoRunning = false;
  /** Auto preset: wait for boot to settle (no long frames for 1.5 s, at least 3 s after ready), then measure each
   * candidate preset for 2.5 s after a 1 s warm-up, stepping up from Medium. Re-detect in Settings calls this again. */
  autoBenchmark(onDone?: (pick: string) => void) {
    if (this.autoRunning) return; this.autoRunning = true;
    const prev = this.render.presetKey; const t0 = performance.now();
    const dts: number[] = []; let phase: 'settle' | 'warm' | 'measure' = 'settle'; let phaseT = performance.now(); let calm = 0;
    let search: PresetSearch | null = null;
    console.log('[render] auto preset: waiting for boot to settle');
    const off = this.events.on('frame', (dt: number) => {
      const ms = dt * 1000; const now = performance.now();
      if (phase === 'settle') {
        dts.push(ms); calm = ms > 50 ? 0 : calm + dt;
        if ((now - t0 > 3000 && calm > 1.5) || now - t0 > 15000) {
          const hz = estimateRefresh(dts.slice(-120)); search = new PresetSearch(hz);
          console.log('[render] auto preset: settled after ' + ((now - t0) / 1000).toFixed(1) + ' s · display ~' + hz + ' Hz · target ' + Math.min(58, hz - 2) + ' fps');
          this.render.applyPreset(search.current); phase = 'warm'; phaseT = now; dts.length = 0;
        }
        return;
      }
      if (phase === 'warm') { if (now - phaseT > 1000) { phase = 'measure'; phaseT = now; dts.length = 0; } return; }
      dts.push(ms);
      if (now - phaseT < 2500) return;
      const smp = summarise(dts); const next = search!.feed(smp);
      console.log('[render] auto preset step: ' + search!.log[search!.log.length - 1]);
      if (next) { this.render.applyPreset(next); phase = 'warm'; phaseT = now; dts.length = 0; return; }
      off(); this.autoRunning = false;
      const pick = search!.best || 'medium';
      this.settings.autoPicked = pick; this.settings.autoKey = this.autoKey(); saveSettings(this.settings);
      if (this.settings.preset === 'auto') this.render.applyPreset(pick); else this.render.applyPreset(prev);
      console.log('[render] auto preset: ' + pick + ' (' + search!.log.join('; ') + ')');
      onDone?.(pick);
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
