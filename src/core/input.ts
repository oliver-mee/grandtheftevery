import { SCHEME_KEYS, PAD_DEFAULTS, keyName, padName, Scheme } from '../data/bindings';
import type { Game } from './game';
import { dlog } from './devlog';
export type Device = 'kbm' | 'pad';
const DEAD = 0.15;
const dz = (v: number) => Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD);

/** Wheel classification: a physical wheel sends line-mode or large whole-notch deltas with no sideways part;
 * a touchpad sends many small, fractional, often two-axis deltas. Pure for unit tests. */
export function wheelKind(e: { deltaMode: number; deltaX: number; deltaY: number; wheelDeltaY?: number }): 'notch' | 'smooth' {
  if (e.deltaMode === 1 || e.deltaMode === 2) return 'notch';
  if (e.deltaX !== 0) return 'smooth';
  const wd = e.wheelDeltaY;
  if (wd != null && wd !== 0 && Math.abs(wd) >= 120 && wd % 120 === 0) return 'notch';
  if (Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)) return 'notch';
  return 'smooth';
}

/** Action-mapped input over three control schemes (Mouse & keyboard, Gamepad, Keyboard & touchpad).
 * Edge presses are kept twice: per render frame (UI, camera toggles) and latched until the next fixed simulation step,
 * so a key tapped on a frame with no physics step (120 Hz screens) is never lost. */
export class Input {
  keys = new Set<string>();
  private kbPressedQ = new Set<string>();
  private padPrev: boolean[] = [];
  padNow: boolean[] = [];
  private down_ = new Set<string>();
  private framePressed = new Set<string>();
  private stepPressed = new Set<string>();
  inFixed = false;
  mouseDX = 0; mouseDY = 0; swipeX = 0; swipeY = 0;
  move = { x: 0, y: 0 }; look = { x: 0, y: 0 };
  /** analog triggers 0..1 */
  rt = 0; lt = 0; steer = 0;
  lastDevice: Device = 'kbm';
  bindings: Record<string, string[]> = { ...SCHEME_KEYS.touchpad };
  padMap: Record<string, number[]> = { ...PAD_DEFAULTS };
  pointerLocked = false;
  enabled = true;
  rebindTarget: ((code: string) => void) | null = null;
  padRebindTarget: ((btn: number) => void) | null = null;
  notchCount = 0; lookAccum = 0;
  constructor(private game: Game) {}
  /** The scheme in effect: a picked scheme wins; Auto follows the last device (pad) or the detected keyboard scheme. */
  get scheme(): Scheme { const s = this.game.settings; if (s.scheme !== 'auto') return s.scheme; return this.lastDevice === 'pad' ? 'pad' : (s.autoScheme === 'pad' ? 'touchpad' : s.autoScheme); }
  /** Keyboard map used right now (the Gamepad scheme keeps the detected keyboard map so keys still work). */
  get keyScheme(): 'kbm' | 'touchpad' { const sc = this.scheme; if (sc !== 'pad') return sc; const a = this.game.settings.autoScheme; return a === 'kbm' ? 'kbm' : 'touchpad'; }
  refreshBindings() {
    const s = this.game.settings; const ks = this.keyScheme;
    this.bindings = { ...SCHEME_KEYS[ks], ...(s.keyBindings?.[ks] || {}) };
    this.padMap = { ...PAD_DEFAULTS, ...(s.padBindings || {}) };
  }
  /** legacy hook (saves, tests) */
  applyOverrides(o: Record<string, string[]>) { if (o && Object.keys(o).length) this.game.settings.keyBindings[this.keyScheme] = { ...o }; this.refreshBindings(); }
  private detect(kind: Scheme, why: string) {
    const s = this.game.settings; if (kind === 'pad') return; // pad presence switches live via lastDevice, not the stored keyboard scheme
    if (s.autoScheme === kind) return; s.autoScheme = kind; this.game.saveSettingsQuiet?.();
    dlog('input', 'auto-detected ' + kind + ' (' + why + ')' + (s.scheme === 'auto' ? '' : ', but the picked scheme ' + s.scheme + ' wins'));
    this.refreshBindings(); this.game.events.emit('schemeChanged', this.scheme);
  }
  private setDev(d: Device) { if (this.lastDevice !== d) { const before = this.scheme; this.lastDevice = d; this.game.events.emit('deviceChanged', d); if (before !== this.scheme) { this.refreshBindings(); this.game.events.emit('schemeChanged', this.scheme); } } }
  attach() {
    const isCanvas = (e: Event) => (e.target as HTMLElement)?.id === 'game-canvas';
    const canvasEl = () => document.getElementById('game-canvas');
    window.addEventListener('keydown', e => {
      if (this.rebindTarget) { e.preventDefault(); const t = this.rebindTarget; this.rebindTarget = null; t(e.code); return; }
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'range' && (e.target as HTMLInputElement).type !== 'checkbox') return;
      if (e.code === 'Escape') { e.preventDefault(); if (!e.repeat) this.game.back('key'); this.setDev('kbm'); return; }
      if (['Space','Tab','F3','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code) && !this.game.ui?.open) e.preventDefault();
      if (!this.keys.has(e.code)) this.kbPressedQ.add(e.code);
      this.keys.add(e.code); this.setDev('kbm');
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousedown', e => {
      if (this.rebindTarget) { e.preventDefault(); const t = this.rebindTarget; this.rebindTarget = null; t('Mouse' + e.button); return; }
      if (!isCanvas(e)) return; const c = 'Mouse' + e.button; if (!this.keys.has(c)) this.kbPressedQ.add(c); this.keys.add(c); this.setDev('kbm');
      if (e.button === 1) this.detect('kbm', 'middle button');
    });
    window.addEventListener('mouseup', e => this.keys.delete('Mouse' + e.button));
    window.addEventListener('contextmenu', e => { if (isCanvas(e)) e.preventDefault(); });
    window.addEventListener('mousemove', e => { if (this.pointerLocked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; this.setDev('kbm'); } });
    window.addEventListener('wheel', e => {
      if (!isCanvas(e)) return;
      const kind = wheelKind(e as any);
      if (kind === 'notch') { if (++this.notchCount >= 2) this.detect('kbm', 'mouse wheel notches'); } else { this.notchCount = 0; this.lookAccum += Math.abs(e.deltaX) + Math.abs(e.deltaY); if (this.lookAccum > 400) { this.lookAccum = 0; this.detect('touchpad', 'smooth two-finger scrolling'); } }
      if (this.rebindTarget && kind === 'notch') { const t = this.rebindTarget; this.rebindTarget = null; t(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'); return; }
      // Mouse & keyboard: wheel notches cycle weapons. Keyboard & touchpad: two-finger swipes orbit the camera.
      if (this.scheme === 'touchpad' && kind === 'smooth') { this.swipeX += e.deltaX; this.swipeY += e.deltaY; }
      else if (kind === 'notch' || this.scheme === 'kbm') this.kbPressedQ.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp');
      this.setDev('kbm');
      // a two-finger sideways swipe on a Mac touchpad is browser back/forward: never let it leave the game
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    window.addEventListener('click', e => { if (!isCanvas(e)) return; if (!this.pointerLocked && this.game.wantsPointerLock()) { try { (canvasEl() as any)?.requestPointerLock?.()?.catch?.(() => {}); } catch {} } });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = !!document.pointerLockElement && document.pointerLockElement === canvasEl(); });
    window.addEventListener('gamepadconnected', () => { this.game.toast('Controller connected'); dlog('input', 'gamepad connected: ' + (this.pad()?.id || '?')); });
    this.refreshBindings();
  }
  pad(): Gamepad | null { try { const ps = navigator.getGamepads?.() || []; for (const p of ps) if (p && p.connected !== false) return p; } catch {} return null; }
  /** Button edge this frame (for menus). */
  padPressed(i: number) { return !!this.padNow[i] && !this.padPrev[i]; }
  /** Called once per rendered frame before systems update. */
  poll() {
    const p = this.pad();
    this.padPrev = this.padNow; this.padNow = [];
    let lx = 0, ly = 0, rx = 0, ry = 0;
    this.rt = 0; this.lt = 0;
    if (p) {
      for (let i = 0; i < p.buttons.length; i++) this.padNow[i] = !!p.buttons[i]?.pressed;
      lx = dz(p.axes[0] || 0); ly = dz(p.axes[1] || 0); rx = dz(p.axes[2] || 0); ry = dz(p.axes[3] || 0);
      this.rt = p.buttons[7]?.value || 0; this.lt = p.buttons[6]?.value || 0;
      const any = this.padNow.some(Boolean) || Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) > 0;
      if (any) this.setDev('pad');
      if (this.padRebindTarget) { for (let i = 0; i < this.padNow.length; i++) if (this.padNow[i] && !this.padPrev[i]) { const t = this.padRebindTarget; this.padRebindTarget = null; t(i); break; } }
    }
    this.down_ = new Set(); this.framePressed = new Set();
    if (this.enabled) {
      for (const a in this.bindings) {
        let d = false, pr = false;
        for (const c of this.bindings[a]) { if (this.keys.has(c)) d = true; if (this.kbPressedQ.has(c)) pr = true; }
        if (pr) d = true;
        if (d) this.down_.add(a); if (pr) { this.framePressed.add(a); this.stepPressed.add(a); }
      }
      for (const a in this.padMap) for (const b of this.padMap[a] || []) { if (this.padNow[b]) { this.down_.add(a); if (!this.padPrev[b]) { this.framePressed.add(a); this.stepPressed.add(a); } } }
    }
    this.kbPressedQ.clear();
    // keyboard press-and-release within one frame still counts as held for this frame (taps register)
    const kx = (this.down('moveR') ? 1 : 0) - (this.down('moveL') ? 1 : 0);
    const ky = (this.down('moveF') ? 1 : 0) - (this.down('moveB') ? 1 : 0);
    this.move.x = Math.max(-1, Math.min(1, kx + lx)); this.move.y = Math.max(-1, Math.min(1, ky - ly));
    const sens = this.game.settings.sensitivity; const dt = Math.min(0.05, this.game.loop?.lastDt || 1 / 60);
    const ax = (this.down('lookR') ? 1 : 0) - (this.down('lookL') ? 1 : 0), ay = (this.down('lookD') ? 1 : 0) - (this.down('lookU') ? 1 : 0);
    this.look.x = (this.mouseDX * 0.0022 + this.swipeX * 0.0035 + rx * 0.045 + ax * 2.4 * dt) * sens;
    this.look.y = (this.mouseDY * 0.0022 + this.swipeY * 0.0035 + ry * 0.035 + ay * 1.6 * dt) * sens * (this.game.settings.invertY ? -1 : 1);
    this.mouseDX = 0; this.mouseDY = 0; this.swipeX = 0; this.swipeY = 0;
    this.steer = Math.max(-1, Math.min(1, kx + lx));
    if (!this.enabled) { this.move.x = this.move.y = this.look.x = this.look.y = this.steer = 0; }
    if (this.game.mode !== 'play') this.stepPressed.clear();
  }
  /** The game calls this after each fixed step: latched presses have now been seen by the simulation. */
  endFixedStep() { this.stepPressed.clear(); }
  down(a: string) { return this.down_.has(a); }
  pressed(a: string) { return this.inFixed ? this.stepPressed.has(a) : this.framePressed.has(a); }
  /** Mark an edge press as handled so neither a later fixed step nor the frame can act on it again. */
  consume(a: string) { const had = this.stepPressed.has(a) || this.framePressed.has(a); this.stepPressed.delete(a); this.framePressed.delete(a); return had; }
  throttle() { return Math.max(this.down('accelerate') ? 1 : 0, this.rt); }
  brakeAmt() { return Math.max(this.down('brake') ? 1 : 0, this.lt); }
  /** Prompt glyph for the active scheme. */
  glyph(a: string) {
    if (this.scheme === 'pad') { const b = this.padMap[a]; return b && b.length ? padName(b[0]) : a.startsWith('move') ? 'LS' : a.startsWith('look') ? 'RS' : '?'; }
    const k = this.bindings[a]; return k && k.length ? keyName(k[0]) : '?';
  }
  rumble(strength = 0.5, ms = 120) {
    const p: any = this.pad(); try { p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 })?.catch?.(() => {}); } catch {}
  }
  /** Test hook: simulate a key press for one frame. */
  inject(code: string, hold = false) { this.kbPressedQ.add(code); this.keys.add(code); if (!hold) setTimeout(() => this.keys.delete(code), 50); this.lastDevice = 'kbm'; }
}
