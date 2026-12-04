import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { h } from '../../ui/ui';
import { SCHEME_NAMES } from '../../data/bindings';

/** Short, skippable first-run controls tutorial for the active control scheme (Oliver's v0.6 ask).
 * Steps are context-triggered (driving prompts appear once you are in a car) and finish by doing the thing.
 * Replay from Settings > Controls or the pause menu; Backspace (or the pause menu) skips. */
interface Step { id: string; title: string; text: (k: (a: string) => string, scheme: string) => string; when?: () => boolean; done: () => boolean; skipIf?: () => boolean }

export class TutorialSystem implements System {
  id = 'tutorial'; deps = ['player', 'camera'];
  g!: Game; active = false; i = 0; el: HTMLElement | null = null; steps: Step[] = [];
  private acc = { moved: 0, look: 0, sprint: 0, driven: 0, shots: 0, jumped: false, entered: false, exited: false, map: false, paused: false, t: 0 };
  private lastPos: any = null; completed: string[] = [];
  init(g: Game) {
    this.g = g;
    const pl: any = () => g.registry.get('player');
    this.steps = [
      { id: 'move', title: 'Move', text: (k, s) => s === 'pad' ? 'Left stick to move.' : 'Move with ' + k('moveF') + k('moveL') + k('moveB') + k('moveR') + '.', done: () => this.acc.moved > 4 },
      { id: 'camera', title: 'Camera', text: (k, s) => s === 'pad' ? 'Right stick to look around.' : s === 'kbm' ? 'Move the mouse to look around (click the game first if the cursor shows).' : 'Slide one finger on the touchpad to look (click the game first), or use ' + k('lookL') + k('lookR') + k('lookU') + k('lookD') + '. Two-finger swipe orbits the camera.', done: () => this.acc.look > 1.2 },
      { id: 'sprint', title: 'Sprint', text: k => 'Hold ' + k('sprint') + ' while moving to sprint.', done: () => this.acc.sprint > 0.8 },
      { id: 'jump', title: 'Jump', text: k => 'Press ' + k('jump') + ' to jump.', done: () => this.acc.jumped },
      { id: 'enter', title: 'Get in a car', text: k => 'Walk up to a car door and press ' + k('interact') + '. Locked cars take a second to break into.', done: () => this.acc.entered, skipIf: () => pl()?.state === 'driving' && (this.acc.entered = true) },
      { id: 'drive', title: 'Drive', text: (k, s) => s === 'pad' ? 'RT throttle, LT brake / reverse, left stick steers, B handbrake. ' + k('camera') + ' switches to the in-car view.' : k('accelerate') + ' throttle, ' + k('brake') + ' brake / reverse, ' + k('moveL') + k('moveR') + ' steer, ' + k('handbrake') + ' handbrake. ' + k('camera') + ' switches to the in-car view.', when: () => pl()?.state === 'driving', done: () => this.acc.driven > 60 },
      { id: 'exit', title: 'Get out', text: k => 'Slow down below 40 km/h and press ' + k('interact') + ' to get out.', when: () => pl()?.state === 'driving', done: () => this.acc.exited || pl()?.state === 'foot' },
      { id: 'aim', title: 'Aim and shoot', text: (k, s) => s === 'pad' ? 'Hold LT to aim, RT to fire. RB switches weapons, hold LB for the wheel.' : 'Hold ' + k('aim') + ' to aim, ' + k('fire') + ' to fire. ' + (s === 'kbm' ? 'Mouse wheel' : k('weaponNext') + ' / ' + k('weaponPrev')) + ' or 1-6 switch weapons.', when: () => pl()?.state === 'foot', done: () => this.acc.shots > 0 },
      { id: 'map', title: 'Map', text: k => 'Press ' + k('map') + ' for the map: set a waypoint, save and load.', done: () => this.acc.map },
      { id: 'pause', title: 'Pause', text: (k, s) => (s === 'pad' ? 'Menu (Start) pauses' : 'Esc pauses') + '. In menus ' + (s === 'pad' ? 'B' : 'Esc') + ' goes back one level. Replay this tutorial from Settings > Controls.', done: () => this.acc.paused || this.acc.t > 7 },
    ];
    g.events.on('gameStarted', () => { const sc = g.input.scheme; if (!g.settings.tutorial?.[sc] && !g.params.has('autotest') && !g.params.has('bench') && !g.params.has('notutorial')) this.start(false); });
    g.events.on('enteredVehicle', () => { this.acc.entered = true; });
    g.events.on('exitedVehicle', () => { this.acc.exited = true; });
    g.events.on('shotFired', () => { this.acc.shots++; });
    g.events.on('paused', () => { if (this.active && this.cur()?.id === 'pause') this.acc.paused = true; });
    g.events.on('schemeChanged', () => this.render());
    g.events.on('title', () => this.hide());
    g.debug.action('tutorial.start', () => { this.start(true); return this.cur()?.id; });
    g.debug.action('tutorial.state', () => ({ active: this.active, step: this.cur()?.id ?? null, completed: [...this.completed], text: this.el?.textContent || '' }));
    g.debug.action('tutorial.skip', () => { this.skip(); return this.active; });
  }
  cur() { return this.steps[this.i]; }
  start(replay: boolean) { this.active = true; this.i = 0; this.completed = []; for (const k in this.acc) (this.acc as any)[k] = typeof (this.acc as any)[k] === 'boolean' ? false : 0; this.lastPos = null; if (replay) this.g.events.emit('tutorialReplay'); this.render(); }
  skip() { if (!this.active) return; this.finish(true); }
  finish(skipped: boolean) {
    this.active = false; this.hide(); const sc = this.g.input.scheme; this.g.settings.tutorial = { ...(this.g.settings.tutorial || {}), [sc]: true }; this.g.saveSettingsQuiet();
    this.g.toast(skipped ? 'Tutorial skipped. Replay it any time from Settings > Controls.' : 'Tutorial done. Replay it any time from Settings > Controls.', 4000);
    this.g.events.emit('tutorialDone', { skipped });
  }
  hide() { this.el?.remove(); this.el = null; }
  render() {
    if (!this.active || this.g.mode === 'title') { this.hide(); return; }
    const st = this.cur(); if (!st) return; const u = this.g.ui; const k = (a: string) => u.key(a); const sc = this.g.input.scheme;
    const waiting = st.when && !st.when();
    const html = waiting ? (st.id === 'drive' || st.id === 'exit' ? 'Get in a car to try driving.' : 'Get out of the car first.') : st.text(k, sc);
    if (!this.el) { this.el = h('div', { class: 'tut', id: 'tutorial' }); document.getElementById('ui')!.append(this.el); }
    const skipKey = sc === 'pad' ? 'Pause menu > Skip tutorial' : 'Backspace';
    this.el.innerHTML = '<h4>Controls · ' + (this.i + 1) + '/' + this.steps.length + ' · ' + st.title + '</h4><div class="body">' + html + '</div><div class="bar"><div style="width:' + Math.round(this.i / this.steps.length * 100) + '%"></div></div><div class="foot">' + SCHEME_NAMES[sc] + ' · Skip: ' + skipKey + '</div>';
  }
  update(dt: number) {
    if (!this.active) return; const g = this.g;
    const m0: any = g.registry.get('map'); if (m0?.el && this.cur()?.id === 'map') this.acc.map = true;
    if (g.mode !== 'play') { if (this.el) this.el.style.display = g.mode === 'pause' ? 'none' : ''; if (g.mode === 'pause' && this.cur()?.id === 'pause') this.acc.paused = true; return; }
    if (this.el) this.el.style.display = '';
    if (g.input.keys.has('Backspace')) { g.input.keys.delete('Backspace'); this.skip(); return; }
    const pl: any = g.registry.get('player'); const st = this.cur(); if (!st || !pl) return;
    // measure what the player is doing
    const p = pl.cur; if (this.lastPos) { const d = Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z); if (d < 20) { if (pl.state === 'foot') this.acc.moved += d; else if (pl.state === 'driving') this.acc.driven += d; } } this.lastPos = { x: p.x, z: p.z };
    this.acc.look += Math.abs(g.input.look.x) + Math.abs(g.input.look.y);
    if (pl.sprinting) this.acc.sprint += dt; if (pl.vy > 1 && !pl.grounded) this.acc.jumped = true;
    const m: any = g.registry.get('map'); if (m?.el) this.acc.map = true;
    if (st.id === 'pause') this.acc.t += dt;
    if (st.skipIf?.()) { this.next(); return; }
    if ((!st.when || st.when()) && st.done()) this.next(); else this.renderT -= dt;
    if (this.renderT <= 0) { this.renderT = 0.5; this.render(); }
  }
  private renderT = 0;
  next() { this.completed.push(this.cur().id); this.i++; if (this.i >= this.steps.length) { this.finish(false); return; } if (this.cur().id === 'exit') this.acc.exited = false; this.render(); }
}
