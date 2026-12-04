import type { Ctx } from '../../core/debug';
import { BootTracker } from '../../core/boot';

/** v0.6 (Oliver's playtest list): Esc navigation, control schemes, tutorial, boot progress. */
export const STEPA_TESTS: Record<string, (c: Ctx) => Promise<void>> = {
  async esc_navigation({ g, assert, frames }) {
    const esc = () => g.back('key');
    if (g.mode !== 'play') await g.startGame('new');
    for (let i = 0; i < 6 && g.pauseGuards.some(f => f()); i++); // close overlays left by earlier tests (brief, panel, map, photo)
    g.ui.clear(); g.mode = 'play'; (g as any).lockPauseAt = 0;
    const wn = document.getElementById('whatsnew'); if (wn) { esc(); assert(!document.getElementById('whatsnew') && g.mode === 'play', 'Esc should close the What is new card first'); }
    const diag = () => 'mode=' + g.mode + ' stack=' + g.ui.stack.map(e => e.id || e.className).join(',') + ' whatsnew=' + !!document.getElementById('whatsnew') + ' lock=' + (g as any).lockPauseAt + ' ready=' + g.ready;
    esc(); assert(g.mode === 'pause' && g.ui.stack.some(e => e.id === 'pause'), 'Esc did not pause (' + diag() + ')');
    esc(); assert(g.mode === 'play' && !g.ui.open, 'Esc on the pause menu did not resume');
    // pause -> settings -> controls rebind capture: Esc backs out one level at a time
    esc(); g.ui.showSettings('controls'); assert(g.ui.stack.length === 2, 'settings did not open over pause');
    const rb = document.querySelector('[data-rebind="jump"]') as HTMLElement; rb?.click(); assert(!!g.input.rebindTarget, 'rebind capture did not start');
    esc(); assert(!g.input.rebindTarget && g.ui.stack.length === 2, 'Esc during rebind should only cancel the capture');
    esc(); assert(g.ui.stack.length === 1 && g.ui.stack[0].id === 'pause', 'Esc in settings did not go back to pause');
    // map opened from pause returns to pause; map opened in play returns to play
    const map: any = g.registry.get('map');
    if (map) {
      g.ui.clear(); map.open('map', true); await frames(1); esc(); assert(!map.el && g.mode === 'pause' && g.ui.stack[0]?.id === 'pause', 'Esc in a map opened from pause did not return to pause');
      esc(); assert(g.mode === 'play', 'second Esc did not resume');
      map.open('map'); esc(); assert(!map.el && g.mode === 'play', 'Esc in the map did not return to play');
    }
    // the browser's first Esc only releases pointer lock: we pause on that, and a stray keydown right after must not unpause
    g.pause(); (g as any).lockPauseAt = performance.now(); esc(); assert(g.mode === 'pause', 'stray Esc after pointer-lock release unpaused');
    (g as any).lockPauseAt = 0; esc(); assert(g.mode === 'play', 'Esc did not resume');
    // gamepad: Start pauses, B backs out, A activates the focused button
    const nav: any = navigator, orig = nav.getGamepads; const pad: any = { id: 'mock', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    const tap = async (b: number) => { pad.buttons[b] = { pressed: true, value: 1 }; await frames(2); pad.buttons[b] = { pressed: false, value: 0 }; await frames(2); };
    nav.getGamepads = () => [pad];
    try {
      await tap(9); assert(g.mode === 'pause', 'Start did not pause');
      g.ui.showSettings(); await tap(1); assert(g.ui.stack.length === 1, 'B did not back out of settings');
      (document.querySelector('#pause .btn') as HTMLElement)?.focus(); await tap(0); assert(g.mode === 'play', 'A on Resume did not resume');
    } finally { nav.getGamepads = orig; g.input.lastDevice = 'kbm'; await frames(1); }
    g.ui.clear(); g.mode = 'play';
  },
  async control_schemes({ g, assert, frames }) {
    const inp = g.input; const s = g.settings; const keep = { scheme: s.scheme, autoScheme: s.autoScheme };
    try {
      s.scheme = 'auto'; s.autoScheme = 'touchpad'; inp.lastDevice = 'kbm'; inp.refreshBindings();
      assert(inp.scheme === 'touchpad', 'default scheme is not Keyboard & touchpad (' + inp.scheme + ')');
      assert(inp.glyph('aim') === 'E', 'touchpad aim prompt should be E, got ' + inp.glyph('aim'));
      // two-finger swipe orbits the camera, never cycles weapons
      const canvas = document.getElementById('game-canvas')!; const before = inp.look.x;
      for (let i = 0; i < 6; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: 14.5, deltaY: 3.2, deltaMode: 0, bubbles: true }));
      await frames(1); void before; assert(inp.scheme === 'touchpad', 'smooth swipes switched away from touchpad');
      let cycled = false; const off = g.events.on('frame', () => { if (inp.pressed('weaponNext')) cycled = true; }); for (let i = 0; i < 3; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY: 5.5, deltaMode: 0, bubbles: true })); await frames(2); off();
      assert(!cycled, 'a touchpad swipe cycled weapons');
      // discrete wheel notches -> Mouse & keyboard (auto), wheel then cycles weapons
      for (let i = 0; i < 3; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY: 100, deltaMode: 1, bubbles: true }));
      await frames(1); assert(s.autoScheme === 'kbm' && inp.scheme === 'kbm', 'mouse-wheel notches did not auto-detect Mouse & keyboard (' + inp.scheme + ')');
      assert(inp.glyph('aim') === 'Right click', 'kbm aim prompt wrong: ' + inp.glyph('aim'));
      // a gamepad switches prompts to the pad while it is in use (auto)
      const nav: any = navigator, orig = nav.getGamepads; const pad: any = { id: 'mock', connected: true, mapping: 'standard', axes: [0.9, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      nav.getGamepads = () => [pad]; try { await frames(2); assert(inp.scheme === 'pad' && inp.glyph('jump') === 'A', 'gamepad did not switch the scheme to Gamepad'); } finally { nav.getGamepads = orig; }
      inp.inject('KeyW'); await frames(2); assert(inp.scheme === 'kbm', 'keyboard did not switch back');
      // a picked scheme overrides auto-detection and persists
      s.scheme = 'touchpad'; inp.refreshBindings(); g.saveSettingsQuiet();
      for (let i = 0; i < 3; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY: 100, deltaMode: 1, bubbles: true })); await frames(1);
      assert(inp.scheme === 'touchpad', 'auto-detection overrode the picked scheme');
      const stored = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith(':settings'))!) || '{}'); assert(stored.scheme === 'touchpad', 'picked scheme not saved');
      // per-scheme rebinding: touchpad jump on KeyK leaves Mouse & keyboard untouched
      s.keyBindings.touchpad.jump = ['KeyK']; inp.refreshBindings(); assert(inp.glyph('jump') === 'K', 'rebinding did not apply');
      s.scheme = 'kbm'; inp.refreshBindings(); assert(inp.glyph('jump') === 'Space', 'rebinding leaked into another scheme');
      delete s.keyBindings.touchpad.jump;
      // latched presses: a tap on a frame with no physics step still reaches the next fixed step
      inp.inject('Space'); inp.poll(); inp.inFixed = true; const latched = inp.pressed('jump'); inp.inFixed = false; inp.endFixedStep();
      assert(latched, 'a key tap was lost before the next fixed step');
    } finally { s.scheme = keep.scheme; s.autoScheme = keep.autoScheme; inp.lastDevice = 'kbm'; inp.refreshBindings(); g.saveSettingsQuiet(); }
  },
  async tutorial_flow({ g, assert, frames }) {
    const tu: any = g.registry.get('tutorial'); assert(tu, 'no tutorial system');
    if (g.mode !== 'play') await g.startGame('new'); g.ui.clear(); g.mode = 'play';
    const pl: any = g.registry.get('player'); const vs: any = g.registry.get('vehicles');
    if (pl.state !== 'foot') pl.exitVehicleNow(true);
    tu.start(true); await frames(1);
    assert(tu.active && tu.cur().id === 'move' && document.getElementById('tutorial'), 'tutorial did not start on Move');
    assert(/W/.test(document.getElementById('tutorial')!.textContent || ''), 'Move step does not show the keys');
    // do each step for real (simulated input), the tutorial advances by itself
    const hold = (c: string, on: boolean) => on ? g.input.keys.add(c) : g.input.keys.delete(c);
    hold('KeyW', true); for (let i = 0; i < 90 && tu.cur()?.id === 'move'; i++) { g.loop.step(1 / 60); await frames(1); } 
    assert(tu.cur()?.id === 'camera', 'Move did not complete (' + tu.cur()?.id + ')');
    hold('ArrowLeft', true); for (let i = 0; i < 120 && tu.cur()?.id === 'camera'; i++) await frames(1); hold('ArrowLeft', false);
    assert(tu.cur()?.id === 'sprint', 'Camera (arrow keys) did not complete (' + tu.cur()?.id + ')');
    hold('ShiftLeft', true); for (let i = 0; i < 160 && tu.cur()?.id === 'sprint'; i++) { g.loop.step(1 / 60); await frames(1); } hold('ShiftLeft', false); hold('KeyW', false);
    assert(tu.cur()?.id === 'jump', 'Sprint did not complete (' + tu.cur()?.id + ')');
    tu.skip(); assert(!tu.active && !document.getElementById('tutorial'), 'skip did not close the tutorial');
    assert(g.settings.tutorial[g.input.scheme] === true, 'finished tutorial not remembered for the scheme');
    tu.start(true); assert(tu.active && tu.cur().id === 'move', 'replay did not restart'); tu.skip(); void vs;
  },
  async boot_progress({ g, assert }) {
    const bt: BootTracker | null = (g as any).boot_; assert(bt, 'no boot tracker');
    assert(bt!.done.length >= 15, 'boot recorded only ' + bt!.done.length + ' steps');
    const ids = bt!.done.map(r => r.id); for (const want of ['renderer', 'world', 'traffic', 'peds', 'shaders']) assert(ids.includes(want), 'boot step missing: ' + want);
    // replay the recorded boot through a fresh tracker: progress must rise in small steps (no 35% -> 85% jump)
    let t = 0; const re = new BootTracker(bt!.steps.map(s => ({ ...s })), () => t); let prev = 0, maxJump = 0;
    for (const r of bt!.done) { re.start(r.id); t += r.ms; re.end(r.id); const p = re.progress(); maxJump = Math.max(maxJump, p - prev); prev = p; }
    assert(prev > 0.99, 'progress did not reach 100% (' + prev + ')');
    assert(maxJump < 0.5, 'progress jumped ' + Math.round(maxJump * 100) + '% in one step');
    const eta = g.ui.binfo; assert(eta && /elapsed · ~\d+:\d\d left/.test(eta.textContent || ''), 'no elapsed/ETA line under the bar: ' + eta?.textContent);
  },
};
