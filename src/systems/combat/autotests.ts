import * as THREE from 'three/webgpu';
import type { Ctx } from '../../core/debug';
import type { Game } from '../../core/game';
import { WEAPONS } from '../../data/weapons';
import { CRIME_HEAT, STAR_THRESHOLDS, DEATH, RESPRAY } from '../../data/heat';

const S = (g: Game) => ({ c: g.registry.get<any>('combat'), w: g.registry.get<any>('wanted'), pl: g.registry.get<any>('player'), vs: g.registry.get<any>('vehicles') });
const step = (g: Game, s: number) => g.loop.step(s);
const island = (g: Game) => { const w: any = g.registry.get('world'); const n = w.city.nodes[w.city.nodes.length - 1]; return { x: n.x, z: 2760 }; };
function reset(g: Game) { const { w, pl, vs, c } = S(g); if (w.deathT > 0) { w.deathT = 0.001; w.update(0.01); } w.heat = 0; w.updateStars(); w.clearCops(); if (pl.state !== 'foot') pl.exitVehicleNow(true); for (const v of [...vs.list]) vs.remove(v); for (const d of c.dummies) g.scene.remove(d.mesh); c.dummies = []; g.state.player.health = 100; g.state.player.armour = 0; }

export const COMBAT_TESTS: Record<string, (c: Ctx) => Promise<void>> = {
  async weapons_damage({ g, assert }) {
    const { c, pl } = S(g); reset(g); const I = island(g); pl.teleport(I.x, 0.5, I.z); step(g, 0.3);
    for (const id of ['pistol', 'smg', 'shotgun', 'rifle']) {
      c.give(id, 200); c.equip(id); const d = c.spawnDummy(I.x + (id === 'shotgun' ? 3.5 : 8), I.z); step(g, 0.05);
      c.fireAt(new THREE.Vector3(d.x, 1.0, d.z));
      const w = WEAPONS[id]; const total = d.log.reduce((a: number, b: any) => a + b.dmg, 0); const expect = w.damage * (w.pellets || 1);
      if (id === 'shotgun') assert(total % w.damage === 0 && total >= w.damage * 8 && total <= expect, 'shotgun pellets ' + total + ' (want 8 per pellet, up to ' + expect + ' at 3.5 m)');
      else assert(total === w.damage, id + ' did ' + total + ' (want ' + w.damage + ')');
      g.scene.remove(d.mesh); c.dummies = [];
    }
    // bat (melee)
    c.give('bat'); c.equip('bat'); const d = c.spawnDummy(pl.cur.x + Math.sin(pl.yaw) * 1.5, pl.cur.z + Math.cos(pl.yaw) * 1.5); c.cooldown = 0; c.fire();
    assert(d.log.length === 1 && d.log[0].dmg === WEAPONS.bat.damage, 'bat did ' + JSON.stringify(d.log)); reset(g);
  },
  async headshot({ g, assert }) {
    const { c, pl } = S(g); reset(g); const I = island(g); pl.teleport(I.x, 0.5, I.z); step(g, 0.3); c.give('pistol', 50); c.equip('pistol');
    const d = c.spawnDummy(I.x + 8, I.z); c.fireAt(new THREE.Vector3(d.x, d.y + 1.72, d.z));
    assert(d.log.length === 1 && d.log[0].head && d.log[0].dmg === WEAPONS.pistol.damage * 2, 'headshot ' + JSON.stringify(d.log)); reset(g);
  },
  async reload({ g, assert }) {
    const { c, pl } = S(g); reset(g); const I = island(g); pl.teleport(I.x, 0.5, I.z); g.state.weapons.pistol = { ammo: 0, mag: 0 }; c.give('pistol', 30); c.equip('pistol');
    const inv = g.state.weapons.pistol; assert(inv.mag === 0 && inv.ammo === 30, 'setup ' + JSON.stringify(inv)); // owned already: ammo goes to reserve
    c.reload(); for (let i = 0; i < 100 && c.reloading > 0; i++) c.update(0.05);
    assert(inv.mag === 12 && inv.ammo === 18, 'reload result ' + JSON.stringify(inv)); reset(g);
  },
  async grenade_falloff({ g, assert, near }) {
    const { c, pl } = S(g); reset(g); const I = island(g); pl.teleport(I.x - 60, 0.5, I.z); step(g, 0.2);
    const ds = [0, 2.5, 4, 6].map(r => c.spawnDummy(I.x + r, I.z)); c.explodeAt(new THREE.Vector3(I.x, 0.18 + 0.9, I.z));
    const got = ds.map((d: any) => d.log.reduce((a: number, b: any) => a + b.dmg, 0));
    near(got[0], 150, 1, 'grenade centre'); near(got[1], 150 * (1 - 2.5 / 5), 2, 'grenade 2.5 m'); near(got[2], 150 * (1 - 4 / 5), 2, 'grenade 4 m'); assert(got[3] === 0, 'grenade hurt at 6 m (' + got[3] + ')');
    // thrown grenade explodes after the fuse
    c.give('grenade', 2); c.equip('grenade'); let boom = false; const off = g.events.on('explosion', () => boom = true); c.fireAt(new THREE.Vector3(pl.cur.x + 10, 0, pl.cur.z)); step(g, 3); off(); assert(boom, 'thrown grenade did not explode'); reset(g);
  },
  async heat_values({ g, assert }) {
    const { w } = S(g); reset(g);
    for (const [k, v] of Object.entries(CRIME_HEAT)) { if (!v) continue; w.heat = 0; w.onCrime({ type: k }); assert(w.heat === v, k + ' added ' + w.heat + ' (want ' + v + ')'); }
    STAR_THRESHOLDS.forEach((t, i) => { w.heat = t - 0.01; w.updateStars(); assert(w.stars === i, 'below ' + t + ' stars ' + w.stars); w.heat = t; w.updateStars(); assert(w.stars === i + 1, 'at ' + t + ' stars ' + w.stars); });
    reset(g);
  },
  async heat_los_drain({ g, assert }) {
    const { w, pl } = S(g); reset(g); const I = island(g); pl.teleport(I.x, 0.5, I.z); step(g, 0.2);
    w.heat = 60; w.updateStars(); w.unseenT = 0; w.spawnT = 999; // no police spawns: nobody can see us
    step(g, 3.5); assert(w.heat === 60, 'heat drained before 4 s unseen (' + w.heat.toFixed(1) + ')');
    step(g, 2); assert(w.heat < 60, 'heat did not drain after 4 s unseen');
    // in sight of a cop: no drain
    w.heat = 60; w.unseenT = 0; const cop = w.spawnCop(I.x + 10, I.z); step(g, 6); assert(w.heat >= 60, 'heat drained while a cop could see (' + w.heat.toFixed(1) + ')');
    cop.hp = 0; reset(g);
  },
  async respray({ g, assert }) {
    const { w, pl, vs } = S(g); reset(g); const rp = w.places.find((p: any) => p.kind === 'respray'); assert(rp, 'no respray shop');
    g.state.cash = 2000; w.heat = STAR_THRESHOLDS[2]; w.updateStars(); w.spawnT = 999; const v = vs.spawn('coastline', new THREE.Vector3(rp.door[0], 0.3, rp.door[1] + 12), Math.PI); v.locked = false; step(g, 0.5); pl.seat(v); pl.vehicle = v;
    v.body.setTranslation({ x: rp.door[0], y: 0.6, z: rp.door[1] }, true); v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); step(g, 0.5);
    assert(w.stars < 3 && w.stars >= 0, 'respray did not clear stars (' + w.stars + ')'); assert(g.state.cash === 2000 - RESPRAY.price, 'respray price ' + g.state.cash); reset(g);
  },
  async wasted_busted({ g, assert }) {
    const { w, pl } = S(g); reset(g); g.state.cash = 1000; w.heat = 60; w.updateStars();
    g.events.emit('playerDied', { cause: 'test' }); w.deathT = 0.001; w.update(0.01);
    const hosp = w.places.filter((p: any) => p.kind === 'hospital').some((p: any) => Math.hypot(p.door[0] - pl.cur.x, p.door[1] - pl.cur.z) < 3);
    assert(hosp, 'not respawned at a hospital'); assert(g.state.cash === 900, 'wasted cash ' + g.state.cash); assert(w.stars === 0 && g.state.player.health === 100, 'not reset after wasted');
    g.state.cash = 100000; g.state.weapons = { bat: { ammo: 0, mag: 0 }, rifle: { ammo: 30, mag: 30 } }; w.heat = 60; w.updateStars(); w.die('busted'); w.deathT = 0.001; w.update(0.01);
    const pol = w.places.filter((p: any) => p.kind === 'police').some((p: any) => Math.hypot(p.door[0] - pl.cur.x, p.door[1] - pl.cur.z) < 3);
    assert(pol, 'not respawned at a police station'); assert(g.state.cash === 100000 - DEATH.cashLossMax, 'busted cash ' + g.state.cash + ' (loss capped at $5,000)'); assert(Object.keys(g.state.weapons).join() === 'bat', 'busted kept weapons');
    reset(g);
  },
  async health_regen_armour({ g, assert }) {
    const { c } = S(g); reset(g); g.state.player.armour = 30; c.damagePlayer(50); assert(g.state.player.armour === 0 && g.state.player.health === 80, 'armour absorb ' + JSON.stringify(g.state.player));
    c.damagePlayer(50); step(g, 5); assert(g.state.player.health === 30, 'regen before 6 s'); step(g, 6); assert(Math.round(g.state.player.health) === 50, 'regen to 50 (got ' + g.state.player.health + ')'); reset(g);
  },
  async robbery_gunstore({ g, assert }) {
    const { w, pl, c } = S(g); reset(g); g.state.cash = 10000; assert(w.buy('smg'), 'could not buy SMG'); assert(g.state.cash === 10000 - WEAPONS.smg.price && g.state.weapons.smg, 'SMG purchase');
    assert(w.buy('armour') && g.state.player.armour === 100, 'armour purchase');
    const st = w.places.find((p: any) => p.kind === 'store'); pl.teleport(st.door[0], 0.5, st.door[1]); c.equip('smg'); step(g, 0.2); const cash = g.state.cash; const heat = w.heat;
    pl.aiming = true; const cam: any = g.registry.get('camera'); const orig = cam.update; cam.update = () => { pl.aiming = true; };
    try { for (let i = 0; i < 11 * 60; i++) { pl.aiming = true; step(g, 1 / 60); } } finally { cam.update = orig; }
    assert(g.state.cash >= cash + 300 && g.state.cash <= cash + 1500, 'robbery paid ' + (g.state.cash - cash)); assert(w.heat >= heat + 40 - 1, 'robbery heat'); reset(g);
  },
};
