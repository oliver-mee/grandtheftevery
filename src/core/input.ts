import { KEY_DEFAULTS, PAD_DEFAULTS, keyName, padName } from '../data/bindings';
import type { Game } from './game';
export type Device = 'kbm' | 'pad';
const DEAD = 0.15;
const dz = (v: number) => Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD);

/** Action-mapped input over keyboard/mouse and the standard gamepad layout. */
export class Input {
  keys = new Set<string>();
  private kbPressedQ = new Set<string>();
  private padPrev: boolean[] = [];
  private padNow: boolean[] = [];
  private down_ = new Set<string>();
  private pressed_ = new Set<string>();
  private prevDown = new Set<string>();
  mouseDX = 0; mouseDY = 0; wheel = 0;
  move = { x: 0, y: 0 }; look = { x: 0, y: 0 };
  /** analog triggers 0..1 */
  rt = 0; lt = 0; steer = 0;
  lastDevice: Device = 'kbm';
  bindings: Record<string, string[]> = { ...KEY_DEFAULTS };
  pointerLocked = false;
  enabled = true;
  rebindTarget: ((code: string) => void) | null = null;
  constructor(private game: Game) {}
  attach() {
    const isCanvas = (e: Event) => (e.target as HTMLElement)?.id === 'game-canvas';
    const canvasEl = () => document.getElementById('game-canvas');
    const setDev = (d: Device) => { if (this.lastDevice !== d) { this.lastDevice = d; this.game.events.emit('deviceChanged', d); } };
    window.addEventListener('keydown', e => {
      if (this.rebindTarget) { e.preventDefault(); const t = this.rebindTarget; this.rebindTarget = null; t(e.code); return; }
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'range') return;
      if (['Space','Tab','F3'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.kbPressedQ.add(e.code);
      this.keys.add(e.code); setDev('kbm');
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousedown', e => { if (!isCanvas(e)) return; const c = 'Mouse' + e.button; if (!this.keys.has(c)) this.kbPressedQ.add(c); this.keys.add(c); setDev('kbm'); });
    window.addEventListener('mouseup', e => this.keys.delete('Mouse' + e.button));
    window.addEventListener('contextmenu', e => { if (isCanvas(e)) e.preventDefault(); });
    window.addEventListener('mousemove', e => { if (this.pointerLocked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; setDev('kbm'); } });
    window.addEventListener('wheel', e => { if (!isCanvas(e)) return; this.kbPressedQ.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'); }, { passive: true });
    window.addEventListener('click', e => { if (!isCanvas(e)) return; if (!this.pointerLocked && this.game.wantsPointerLock()) { try { (canvasEl() as any)?.requestPointerLock?.()?.catch?.(() => {}); } catch {} } });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = !!document.pointerLockElement && document.pointerLockElement === canvasEl(); });
    window.addEventListener('gamepadconnected', () => this.game.toast('Controller connected'));
  }
  pad(): Gamepad | null { try { const ps = navigator.getGamepads?.() || []; for (const p of ps) if (p && p.connected !== false) return p; } catch {} return null; }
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
      if (any && this.lastDevice !== 'pad') { this.lastDevice = 'pad'; this.game.events.emit('deviceChanged', 'pad'); }
    }
    this.prevDown = this.down_; this.down_ = new Set(); this.pressed_ = new Set();
    if (this.enabled) {
      for (const a in this.bindings) {
        let d = false, pr = false;
        for (const c of this.bindings[a]) { if (this.keys.has(c)) d = true; if (this.kbPressedQ.has(c)) pr = true; }
        for (const b of PAD_DEFAULTS[a] || []) { if (this.padNow[b]) { d = true; if (!this.padPrev[b]) pr = true; } }
        if (d) this.down_.add(a); if (pr) this.pressed_.add(a);
      }
    }
    this.kbPressedQ.clear();
    const kx = (this.down('moveR') ? 1 : 0) - (this.down('moveL') ? 1 : 0);
    const ky = (this.down('moveF') ? 1 : 0) - (this.down('moveB') ? 1 : 0);
    this.move.x = Math.max(-1, Math.min(1, kx + lx)); this.move.y = Math.max(-1, Math.min(1, ky - ly));
    const sens = this.game.settings.sensitivity;
    this.look.x = (this.mouseDX * 0.0022 + rx * 0.045) * sens;
    this.look.y = (this.mouseDY * 0.0022 + ry * 0.035) * sens * (this.game.settings.invertY ? -1 : 1);
    this.mouseDX = 0; this.mouseDY = 0;
    this.steer = Math.max(-1, Math.min(1, kx + lx));
    if (!this.enabled) { this.move.x = this.move.y = this.look.x = this.look.y = this.steer = 0; }
  }
  down(a: string) { return this.down_.has(a); }
  pressed(a: string) { return this.pressed_.has(a); }
  /** Mark an edge press as handled so a second fixed step in the same frame cannot act on it again. */
  consume(a: string) { const had = this.pressed_.has(a); this.pressed_.delete(a); return had; }
  throttle() { return Math.max(this.down('accelerate') && this.lastDevice === 'kbm' ? 1 : 0, this.rt); }
  brakeAmt() { return Math.max(this.down('brake') && this.lastDevice === 'kbm' ? 1 : 0, this.lt); }
  /** Prompt glyph for the last-used device. */
  glyph(a: string) {
    if (this.lastDevice === 'pad') { const b = PAD_DEFAULTS[a]; return b && b.length ? padName(b[0]) : '?'; }
    const k = this.bindings[a]; return k && k.length ? keyName(k[0]) : '?';
  }
  rumble(strength = 0.5, ms = 120) {
    const p: any = this.pad(); try { p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 })?.catch?.(() => {}); } catch {}
  }
  applyOverrides(o: Record<string, string[]>) { this.bindings = { ...KEY_DEFAULTS, ...o }; }
  /** Test hook: simulate a key press for one frame. */
  inject(code: string, hold = false) { this.kbPressedQ.add(code); this.keys.add(code); if (!hold) setTimeout(() => this.keys.delete(code), 50); this.lastDevice = 'kbm'; }
}
