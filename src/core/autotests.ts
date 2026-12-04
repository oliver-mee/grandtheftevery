import type { Ctx } from './debug';
import { generateCity, isConnected } from '../world/citygen';
import { KEY_DEFAULTS, PAD_DEFAULTS } from '../data/bindings';
import { loadLocal, makeSave, parseSave, SAVE_KEY, writeLocal } from './save';
import { store, spaceSlug } from './storage';
import { PRESET_ORDER } from '../data/presets';

export const AUTOTESTS: Record<string, (c: Ctx) => Promise<void>> = {
  async boot({ g, assert }) {
    assert(g.ready, 'game not ready');
    assert(['webgpu', 'webgl'].includes(g.render.backend), 'no backend');
    assert(g.titleShownMs < 15000, 'title took ' + Math.round(g.titleShownMs) + ' ms (limit 15000)');
    const want = g.params.get('renderer'); if (want === 'webgl') assert(g.render.backend === 'webgl', 'forced WebGL not honoured');
    if (want === 'webgpu' && (navigator as any).gpu) assert(g.render.backend === 'webgpu', 'forced WebGPU not honoured');
    assert(g.registry.errors.length === 0, 'system errors: ' + JSON.stringify(g.registry.errors));
  },
  async city({ g, assert }) {
    const w: any = g.registry.get('world');
    const again = generateCity(w.city.seed);
    assert(again.hash === w.city.hash, 'seed not deterministic');
    assert(isConnected(again.nodes, again.links), 'road graph not connected');
    assert(w.buildings.count > 300, 'too few buildings');
  },
  async controls({ g, assert, frames }) {
    const inp = g.input;
    for (const a of Object.keys(inp.bindings)) {
      if (a === 'pause') continue; const code = inp.bindings[a][0];
      let seen = false; const off = g.events.on('frame', () => { if (inp.pressed(a)) seen = true; });
      inp.inject(code); await frames(2); off();
      if (g.mode === 'pause') g.resume();
      assert(seen, 'keyboard did not fire ' + a + ' (' + code + ')');
    }
    // mocked standard gamepad
    const nav: any = navigator; const orig = nav.getGamepads;
    const pad: any = { id: 'mock', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    nav.getGamepads = () => [pad];
    try {
      for (const a of Object.keys(PAD_DEFAULTS)) {
        const b = PAD_DEFAULTS[a][0]; if (b == null) continue;
        let seen = false; const off = g.events.on('frame', () => { if (inp.down(a)) seen = true; });
        pad.buttons[b] = { pressed: true, value: 1 }; await frames(2); pad.buttons[b] = { pressed: false, value: 0 }; await frames(1); off();
        if (g.mode === 'pause') g.resume();
        assert(seen, 'gamepad did not fire ' + a + ' (button ' + b + ')');
      }
      pad.axes = [0.9, 0, 0, 0]; await frames(2);
      assert(inp.move.x > 0.5, 'left stick did not move');
      assert(inp.lastDevice === 'pad', 'prompt device did not switch to pad');
      assert(inp.glyph('jump') === 'A', 'pad glyph wrong: ' + inp.glyph('jump'));
      pad.axes = [0, 0, 0, 0];
    } finally { nav.getGamepads = orig; }
    inp.inject('KeyW'); await frames(2);
    assert(inp.lastDevice === 'kbm', 'prompt device did not switch back to keyboard');
    assert(inp.glyph('jump') === 'Space', 'keyboard glyph wrong');
  },
  async saves({ g, assert }) {
    g.state.cash = 1234; g.state.player.pos = [10, 20, 30];
    assert(writeLocal(g.collectState(), g.settings), 'write failed');
    g.state.cash = 0;
    let r = loadLocal(); assert(r.save && r.save.state.cash === 1234, 'autosave reload failed');
    // export -> clear storage -> import
    g.applySave(r.save!, false);
    const text = JSON.stringify(makeSave(g.collectState(), g.settings));
    store.clearAll(); assert(!store.get(SAVE_KEY), 'storage not cleared');
    const imported = parseSave(text); g.applySave(imported, false); writeLocal(g.state, g.settings);
    assert(g.state.cash === 1234 && g.state.player.pos[2] === 30, 'import did not restore state');
    // corrupt save recovers from last good copy
    g.state.cash = 777; writeLocal(g.state, g.settings); g.state.cash = 778; writeLocal(g.state, g.settings);
    store.set(SAVE_KEY, '{"game":"grand-theft-every","version":1,"checksum":"0","state":{brok');
    r = loadLocal(); assert(r.recovered && r.save && r.save.state.cash === 777, 'corrupt save did not recover');
    let bad = false; try { parseSave('{"game":"x"}'); } catch { bad = true; } assert(bad, 'invalid file accepted');
  },
  async storage({ assert }) {
    const slug = spaceSlug(); store.set('probe', '1');
    const keys = Object.keys(localStorage).filter(k => k.startsWith('gte:'));
    assert(keys.every(k => k.startsWith('gte:' + slug + ':')), 'un-namespaced key');
    store.del('probe');
  },
  async presets({ g, assert, frames }) {
    const prev = g.render.presetKey;
    for (const p of PRESET_ORDER) { g.render.applyPreset(p); await frames(4); assert(g.render.presetKey === p, 'preset ' + p + ' not applied'); }
    g.render.applyPreset(prev); await frames(2);
    assert(g.registry.errors.length === 0, 'errors after preset switch');
  },
  async renderer({ g, assert, frames }) {
    await frames(2); const start = g.render.backend; const pos = g.camera.position.clone();
    await g.debug.run('render.deviceLost'); await frames(10);
    assert(g.render.backend === 'webgl', 'device lost did not fall back to WebGL');
    const pl: any = g.registry.get('player'); assert(Math.hypot(g.camera.position.x - pos.x, g.camera.position.z - pos.z) < 5 || !pl, 'did not resume at same spot ' + JSON.stringify([pos, g.camera.position, g.mode]));
    if (start === 'webgpu') { await g.render.switchBackend('webgpu'); await frames(5); assert(g.render.backend === 'webgpu', 'could not switch back to WebGPU'); }
  },
  async faults({ g, assert, frames }) {
    const bad = { id: 'faulty-test', update() { throw new Error('boom'); } };
    g.registry.register(bad); await frames(3);
    assert(g.registry.disabled.has('faulty-test'), 'throwing system not disabled');
    assert(g.registry.errors.some(e => e.id === 'faulty-test'), 'error not reported');
    // game keeps running
    const f = g.loop.frame; await frames(3); assert(g.loop.frame > f, 'loop stopped');
    g.registry.errors = g.registry.errors.filter(e => e.id !== 'faulty-test');
  },
  async physics({ g, assert, frames }) {
    const ph: any = g.registry.get('physics'); const R = ph.R;
    const body = ph.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 30, 2000));
    ph.world.createCollider(R.ColliderDesc.ball(0.5), body);
    for (let i = 0; i < 240; i++) ph.world.step();
    const y = body.translation().y; ph.world.removeRigidBody(body);
    assert(y > 0.2 && y < 1.2, 'ball did not land on ground (y=' + y.toFixed(2) + ')');
    await frames(1);
  },
  async view({ g, assert, frames }) {
    const pl: any = g.registry.get('player'); pl.teleport(40, 0.4, 40); await frames(3);
    const s = g.debug.viewString(); const before = pl.position.clone();
    pl.teleport(400, 0.4, 400); await frames(3); g.debug.applyView(s); await frames(3);
    assert(pl.position.distanceTo(before) < 1.5, 'view bookmark did not restore player/camera');
  },
  async whatsnew({ g, assert }) {
    let shown = 0; const off = g.events.on('whatsNewShown', () => shown++);
    store.set('lastVersion', '0.0.0'); g.checkWhatsNew(); g.checkWhatsNew(); off();
    document.getElementById('whatsnew')?.remove();
    assert(shown === 1, "what's new should show exactly once per version (showed " + shown + ')');
  },
  async debugapi({ g, assert }) {
    const api = (window as any).__game; const list = api.debug.list();
    for (const a of ['time.set', 'player.teleport', 'vehicles.spawn', 'heat.set', 'money.add', 'core.errors', 'core.systems', 'core.perf', 'save.dump']) assert(list.includes(a), 'missing debug action ' + a);
    await api.debug.run('time.set', 22); assert(g.state.world.time === 22, 'time.set');
    const c = g.state.cash; await api.debug.run('money.add', 50); assert(g.state.cash === c + 50, 'money.add');
  },
};
