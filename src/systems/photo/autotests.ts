import type { Ctx } from '../../core/debug';
import { PRESETS } from '../../data/presets';

export const POLISH_TESTS: Record<string, (c: Ctx) => Promise<void>> = {
  async audio_mixer({ g, assert, wait }) {
    const a: any = g.registry.get('audio'); await a.start(); assert(a.started, 'audio did not start');
    g.settings.master = 0.5; g.settings.music = 0.25; g.events.emit('settingsChanged', g.settings); await wait(300);
    assert(Math.abs(a.master.gain.value - 0.5) < 0.05 && Math.abs(a.music.gain.value - 0.25) < 0.05, 'mixer sliders not applied (' + a.master.gain.value + ', ' + a.music.gain.value + ')');
    for (let i = 0; i < 4; i++) { a.tune(i, true); assert(a.playingStation === i && a.stationParts.length > 0, 'station ' + i + ' did not start'); }
    a.tune(-1, true); assert(a.playingStation === -1, 'radio off'); a.duckFor(0.5); await wait(350); assert(a.duck.gain.value < 0.6, 'no ducking'); await wait(1300); g.settings.master = 0.8; g.settings.music = 0.7; g.events.emit('settingsChanged', g.settings);
    for (const w of ['pistol', 'smg', 'shotgun', 'rifle']) a.gun(w, 10); a.boom({ x: 0, y: 0, z: 0 }); a.crash(1); a.thunder(800); a.blip();
  },
  async photo_mode({ g, assert, frames }) {
    const p: any = g.registry.get('photo'); if (g.mode !== 'play') g.resume?.(); p.enter(); assert(p.on && g.mode === 'pause', 'photo mode did not pause');
    const pl: any = g.registry.get('player'); p.pos.copy(pl.position).add({ x: 100, y: 0, z: 0 } as any); p.update(); assert(g.camera.position.distanceTo(pl.position) <= 31.6, 'camera left the 30 m bubble');
    p.fov = 35; p.filter = 'noir'; p.applyFilter(); p.update(); await frames(2); assert(g.camera.fov === 35, 'FOV slider');
    const url = p.capture(false); assert(url.startsWith('data:image/png') && url.length > 5000, 'PNG capture failed (' + url.length + ')');
    p.exit(); assert(!p.on && g.mode === 'play', 'photo mode did not exit');
  },
  async ticker({ g, assert }) {
    const t: any = g.registry.get('ticker'); const h1 = await g.debug.run('news.headline'); assert(typeof h1 === 'string' && h1.length > 10, 'no headline'); assert(!!document.getElementById('ticker'), 'ticker element missing');
  },
  async preset_effects({ g, assert, frames }) {
    const r = g.render; const prev = r.presetKey;
    for (const k of ['low', 'medium', 'high', 'ultra']) { r.applyPreset(k); await frames(3); const p = PRESETS[k]; assert(r.effects.includes(p.fxaa && !p.taa ? 'fxaa' : 'bloom') || k === 'low', k + ' effects ' + r.effects.join(',')); }
    r.applyPreset(prev); await frames(2); assert(g.registry.errors.length === 0, 'errors after preset effects');
  },
  async perf_drawcalls({ g, assert, frames }) {
    const pl: any = g.registry.get('player'); const prev = g.render.presetKey; g.render.applyPreset('medium'); g.state.world.time = 22; pl.teleport(0, 0.5, -380); await frames(12);
    const info = g.render.info(); g.render.applyPreset(prev); console.log('PERF drawCalls=' + info.drawCalls + ' triangles=' + info.triangles);
    assert(info.drawCalls > 0 && info.drawCalls < 1500, 'draw calls ' + info.drawCalls + ' (limit 1500 on Medium downtown at night)');
  },
};
