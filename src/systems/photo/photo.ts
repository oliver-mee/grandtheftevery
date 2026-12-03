import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { h } from '../../ui/ui';

const FILTERS: Record<string, string> = { none: '', warm: 'sepia(.25) saturate(1.25) hue-rotate(-8deg)', cool: 'saturate(1.1) hue-rotate(12deg) contrast(1.05)', noir: 'grayscale(1) contrast(1.25)', neon: 'saturate(1.6) contrast(1.15) hue-rotate(-12deg)', vhs: 'saturate(1.4) contrast(.9) blur(.4px) sepia(.15)' };

/** Photo mode (PRD §4.5): pauses, free camera within 30 m of the player, FOV / exposure / depth of field / filter / time-of-day, hide HUD, save PNG. */
export class PhotoSystem implements System {
  id = 'photo'; deps = ['camera', 'player'];
  g!: Game; on = false; el: HTMLElement | null = null; pos = new THREE.Vector3(); yaw = 0; pitch = 0; fov = 60; exposure = 1; dof = 0; filter = 'none'; hideHud = false; last = 0; savedTime = 0; drag: [number, number] | null = null;
  init(g: Game) {
    this.g = g; g.pauseGuards.push(() => { if (this.on) { this.exit(); return true; } return false; });
    g.debug.action('photo.toggle', () => { this.on ? this.exit() : this.enter(); return this.on; });
    g.debug.action('photo.capture', () => this.capture(false).length);
    window.addEventListener('mousedown', e => { if (this.on && (e.target as HTMLElement)?.id === 'game-canvas') this.drag = [e.clientX, e.clientY]; });
    window.addEventListener('mouseup', () => this.drag = null);
    window.addEventListener('mousemove', e => { if (!this.on || !this.drag) return; this.yaw -= (e.clientX - this.drag[0]) * 0.004; this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch - (e.clientY - this.drag[1]) * 0.004)); this.drag = [e.clientX, e.clientY]; });
  }
  enter() {
    const g = this.g; if (g.mode !== 'play') return; this.on = true; g.mode = 'pause'; try { document.exitPointerLock?.(); } catch {}
    const cam = g.camera; this.pos.copy(cam.position); const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ'); this.yaw = e.y; this.pitch = e.x; this.fov = cam.fov; this.exposure = 1; this.savedTime = g.state.world.time; this.last = performance.now();
    const slider = (label: string, min: number, max: number, step: number, val: number, on: (v: number) => void) => { const i = h('input', { type: 'range', min, max, step, value: val }) as HTMLInputElement; i.oninput = () => on(+i.value); return h('div', { class: 'row' }, h('span', {}, label), i); };
    const sel = h('select', {}, Object.keys(FILTERS).map(f => h('option', { value: f }, f))) as HTMLSelectElement; sel.onchange = () => { this.filter = sel.value; this.applyFilter(); };
    const hide = h('input', { type: 'checkbox' }) as HTMLInputElement; hide.onchange = () => { this.hideHud = hide.checked; this.applyHud(); };
    this.el = h('div', { class: 'panel', id: 'photo', style: 'position:absolute;right:18px;top:18px;width:300px;padding:14px 16px' }, h('h2', { style: 'font-size:18px;margin-bottom:8px' }, 'Photo mode'),
      slider('FOV', 20, 100, 1, this.fov, v => { this.fov = v; }), slider('Exposure', 0.3, 2.5, 0.05, 1, v => { this.exposure = v; }), slider('Depth of field', 0, 1, 0.05, 0, v => { this.dof = v; this.applyFilter(); }),
      h('div', { class: 'row' }, h('span', {}, 'Filter'), sel), slider('Time of day', 0, 24, 0.1, g.state.world.time, v => { g.state.world.time = v; }), h('div', { class: 'row' }, h('span', {}, 'Hide HUD'), hide),
      h('div', { style: 'display:flex;gap:8px;margin-top:10px' }, h('button', { class: 'btn', onclick: () => this.capture(true) }, 'Save PNG'), h('button', { class: 'btn', onclick: () => this.exit() }, 'Done')),
      h('div', { style: 'font-size:11px;opacity:.65;margin-top:8px' }, 'Move: WASD / left stick · Up/down: Space / C · Look: drag / right stick · stays within 30 m'));
    document.getElementById('ui')!.append(this.el); g.events.emit('photoMode', true);
  }
  exit() { const g = this.g; if (!this.on) return; this.on = false; this.el?.remove(); this.el = null; this.hideHud = false; this.applyHud(); this.filter = 'none'; this.dof = 0; this.applyFilter(); g.render.renderer.toneMappingExposure = 1; g.camera.fov = this.fov; g.camera.updateProjectionMatrix(); g.mode = 'play'; g.events.emit('photoMode', false); }
  applyHud() { for (const id of ['hud', 'minimap', 'hud-speed']) { const e = document.getElementById(id); if (e) e.style.opacity = this.hideHud ? '0' : ''; } const hint = document.querySelector('.hint') as HTMLElement; if (hint) hint.style.opacity = this.hideHud ? '0' : ''; }
  cssFilter() { return [FILTERS[this.filter], this.dof > 0 ? 'blur(' + (this.dof * 1.6).toFixed(2) + 'px)' : ''].filter(Boolean).join(' '); }
  applyFilter() { const cv = document.getElementById('game-canvas'); if (cv) cv.style.filter = this.cssFilter(); }
  /** Render a frame and save it (with the filter baked in) as a PNG. Returns the data URL. */
  capture(download: boolean) {
    const g = this.g; g.render.render(0); const src = g.render.renderer.domElement as HTMLCanvasElement;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const x = c.getContext('2d')!; x.filter = this.cssFilter() || 'none'; x.drawImage(src, 0, 0);
    const url = c.toDataURL('image/png'); if (download) { const a = document.createElement('a'); a.href = url; a.download = 'grand-theft-every-' + Date.now() + '.png'; document.body.append(a); a.click(); a.remove(); g.toast('Photo saved'); } return url;
  }
  update() {
    if (!this.on) { if (this.g.mode === 'play' && this.g.input.pressed('photo')) this.enter(); return; }
    const g = this.g; const now = performance.now(); const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; const inp = g.input; const k = inp.keys;
    const f = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)), r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const p: any = inp.pad(); const lx = p ? p.axes[0] || 0 : 0, ly = p ? p.axes[1] || 0 : 0, rx = p ? p.axes[2] || 0 : 0, ry = p ? p.axes[3] || 0 : 0;
    const mv = ((k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) - (Math.abs(ly) > 0.15 ? ly : 0)) * 8 * dt, st = ((k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + (Math.abs(lx) > 0.15 ? lx : 0)) * 8 * dt, up = ((k.has('Space') ? 1 : 0) - (k.has('KeyC') ? 1 : 0)) * 6 * dt;
    if (Math.abs(rx) > 0.15) this.yaw -= rx * dt * 2; if (Math.abs(ry) > 0.15) this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch - ry * dt * 2));
    this.pos.addScaledVector(f, mv).addScaledVector(r, st); this.pos.y += up;
    const pl: any = g.registry.get('player'); const anchor = pl.position.clone().setY(pl.position.y + 1.5); const off = this.pos.clone().sub(anchor); if (off.length() > 30) this.pos.copy(anchor.add(off.setLength(30))); this.pos.y = Math.max(0.3, this.pos.y);
    const cam = g.camera; cam.position.copy(this.pos); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); if (cam.fov !== this.fov) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    g.render.renderer.toneMappingExposure = this.exposure;
  }
}
