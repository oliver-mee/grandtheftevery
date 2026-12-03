import * as THREE from 'three/webgpu';
import type { Ctx } from '../../core/debug';
import type { Game } from '../../core/game';
import { CAR_CAP, CF, PF, PED } from '../traffic/sim';
import { MODELS } from '../../data/vehicles';
import { EVERY_BRANDING, EVERY_NAMES, HQ_NAME } from '../../data/brands';

const S = (g: Game) => ({ tr: g.registry.get<any>('traffic'), peds: g.registry.get<any>('peds'), life: g.registry.get<any>('citylife'), w: g.registry.get<any>('world'), sky: g.registry.get<any>('sky'), vs: g.registry.get<any>('vehicles'), pl: g.registry.get<any>('player'), out: g.registry.get<any>('outskirts') });
const step = (g: Game, s: number) => g.loop.step(s);
const island = (g: Game) => { const w: any = g.registry.get('world'); const n = w.city.nodes[w.city.nodes.length - 1]; return { x: n.x, z: 2760 }; };
function clearVehicles(g: Game) { const { vs, pl } = S(g); if (pl.state !== 'foot') pl.exitVehicleNow(true); for (const v of [...vs.list]) vs.remove(v); }

export const CITY_TESTS: Record<string, (c: Ctx) => Promise<void>> = {
  async traffic_moves({ g, assert }) {
    const { tr, pl } = S(g); clearVehicles(g); pl.teleport(0, 0.5, -300); step(g, 0.2);
    for (let i = 0; i < 30; i++) tr.spawnCar(true);
    const C = tr.sim.cars; const before: [number, number, number][] = []; for (let i = 0; i < CAR_CAP; i++) if (C[i * CF + 8]) before.push([i, C[i * CF + 5], C[i * CF + 6]]);
    assert(before.length >= 10, 'too few traffic cars (' + before.length + ')');
    step(g, 6);
    let moved = 0; for (const [i, x, z] of before) if (C[i * CF + 8] && Math.hypot(C[i * CF + 5] - x, C[i * CF + 6] - z) > 8) moved++;
    assert(moved >= before.length * 0.4, 'only ' + moved + '/' + before.length + ' cars moved');
    // no two cars overlapping in the same lane
    for (let i = 0; i < CAR_CAP; i++) for (let j = i + 1; j < CAR_CAP; j++) { const a = i * CF, b = j * CF; if (!C[a + 8] || !C[b + 8]) continue; if (C[a] === C[b] && C[a + 1] === C[b + 1] && C[a + 3] === C[b + 3]) assert(Math.abs(C[a + 2] - C[b + 2]) > 2.5, 'cars overlapping in a lane'); }
  },
  async traffic_lights({ g, assert }) {
    const { tr, w } = S(g); assert(w.signals.length > 20, 'no traffic lights'); const node = w.signals[0].node; const seen = new Set<number>();
    for (let i = 0; i < 40; i++) { step(g, 1); seen.add(tr.sim.signalState[node]); }
    assert(seen.has(0) && seen.has(2), 'signal phases do not cycle: ' + [...seen].join(','));
  },
  async gte_sim_rust({ g, assert }) {
    const { tr } = S(g); assert(tr.compare && tr.compare.rustMs > 0 && tr.compare.tsMs > 0, 'no Rust vs TS measurement');
    const faster = tr.compare.rustMs <= tr.compare.tsMs ? 'rust' : 'ts'; if (!g.params.get('sim')) assert(tr.impl === faster, 'did not pick the faster sim (' + tr.impl + ')');
  },
  async peds_react({ g, assert }) {
    const { peds, pl } = S(g); pl.teleport(0, 0.5, -300); step(g, 0.2);
    const ids: number[] = []; for (let i = 0; i < 8; i++) { const k = peds.spawnAt(8 + i, -290); if (k >= 0) ids.push(k); }
    assert(ids.length >= 4, 'could not spawn peds'); step(g, 1); const P = peds.sim().peds;
    peds.sim().threat(10, -290, 25); step(g, 0.1);
    const reacted = ids.filter(i => [PED.FLEE, PED.COWER].includes(P[i * PF + 4] | 0)).length;
    assert(reacted >= ids.length * 0.75, 'peds did not flee/cower (' + reacted + '/' + ids.length + ')');
  },
  async ped_hit({ g, assert }) {
    const { peds, vs, pl } = S(g); clearVehicles(g); const I = island(g); pl.teleport(I.x + 8, 0.5, I.z + 10); let hit: any = null; const off = g.events.on('pedHit', (e: any) => hit = e);
    const i = peds.spawnAt(I.x, I.z + 30); const P = peds.sim().peds; P[i * PF + 4] = PED.IDLE; P[i * PF + 7] = 99;
    const v = vs.spawn('coastline', new THREE.Vector3(I.x, 0.3, I.z), 0); v.locked = false; step(g, 0.5); v.body.setLinvel({ x: 0, y: 0, z: 14 }, true); v.input = { throttle: 1, brake: 0, steer: 0, handbrake: false };
    for (let k = 0; k < 180 && !hit; k++) step(g, 1 / 60); off();
    assert(hit && (P[i * PF + 4] | 0) === PED.RAGDOLL, 'ped not knocked down');
    step(g, 4); assert((P[i * PF + 4] | 0) !== PED.RAGDOLL || hit.dead, 'ped did not get up'); clearVehicles(g);
  },
  async carjack({ g, assert }) {
    const { tr, pl } = S(g); clearVehicles(g); pl.teleport(0, 0.5, -300); step(g, 0.2);
    let slot = -1; for (let k = 0; k < 40 && slot < 0; k++) slot = tr.spawnCar(true); assert(slot >= 0, 'no traffic car');
    const life: any = g.registry.get('citylife'); life.swapT = 999; // keep parked filler cars out of this test
    const C = tr.sim.cars; const o = slot * CF; C[o + 4] = 0; C[o + 11] = 0; step(g, 1 / 60); // one tick places the car
    const yaw = C[o + 7]; pl.teleport(C[o + 5] - Math.cos(yaw) * 1.8, 0.5, C[o + 6] + Math.sin(yaw) * 1.8);
    let fled = false; const off = g.events.on('driverFled', () => fled = true);
    g.input.inject('KeyF'); g.input.poll(); step(g, 1.5); off();
    life.swapT = 0;
    assert(fled, 'driver did not flee'); assert(pl.state === 'driving', 'player not driving after carjack (' + pl.state + ')'); clearVehicles(g);
  },
  async vehicle_classes({ g, assert }) {
    const { vs } = S(g); clearVehicles(g); const I = island(g); let k = 0; const ids = Object.keys(MODELS);
    assert(ids.length >= 10, 'expected 10 vehicles');
    const cars = ids.map(id => { const v = vs.spawn(id, new THREE.Vector3(I.x - 200 + (k++) * 12, 0.3, I.z - 120), 0); v.locked = false; return v; });
    step(g, 0.8); for (const v of cars) v.input = { throttle: 1, brake: 0, steer: 0, handbrake: false }; step(g, 3);
    for (const v of cars) assert(v.speed > 6, v.model.name + ' did not drive (' + v.speed.toFixed(1) + ' m/s)');
    const bike = cars.find(v => v.isBike)!; bike.input.steer = 1; step(g, 0.6); bike.render(1, 0.1); assert(Math.abs(bike.lean) > 0.05, 'bike does not lean');
    clearVehicles(g);
  },
  async damage_explosion({ g, assert }) {
    const { vs, life } = S(g); clearVehicles(g); const I = island(g); const ph: any = g.registry.get('physics');
    const wall = ph.addStaticBox(I.x + 120, 2, I.z + 40, 6, 2, 0.4, 'concrete');
    const v = vs.spawn('coastline', new THREE.Vector3(I.x + 120, 0.3, I.z), 0); v.locked = false; step(g, 0.5);
    v.body.setLinvel({ x: 0, y: 0, z: 25 }, true); step(g, 3); ph.world.removeCollider(wall, false);
    assert(v.health < 1000, 'crash did no damage (' + v.health + ')');
    let boom = false; const off = g.events.on('explosion', () => boom = true);
    v.health = 150; for (let k = 0; k < 8 && !boom; k++) { await new Promise(r => setTimeout(r, 0)); life.update(1); step(g, 0.1); } off();
    assert(boom && v.exploded, 'burning car did not explode after 5 s'); clearVehicles(g);
  },
  async breakable_props({ g, assert }) {
    const { w, vs } = S(g); clearVehicles(g); const p = w.props.find((x: any) => x.kind === 'hydrant' && !x.broken); assert(p, 'no hydrant');
    let broke = false; const off = g.events.on('propBroken', () => broke = true);
    const v = vs.spawn('coastline', new THREE.Vector3(p.x, 0.5, p.z - 6), 0); v.locked = false; step(g, 0.3); v.body.setTranslation({ x: p.x, y: 0.6, z: p.z - 1 }, true); v.body.setLinvel({ x: 0, y: 0, z: 12 }, true); v.readBack(); v.readBack();
    for (let k = 0; k < 60 && !broke; k++) step(g, 1 / 60); off(); assert(broke && p.broken, 'hydrant not knocked over'); clearVehicles(g);
  },
  async day_night_weather({ g, assert, frames }) {
    const { sky, w } = S(g); g.state.world.time = 13; await frames(2); assert(sky.night < 0.2, 'not day at 13:00');
    g.state.world.time = 23; await frames(2); assert(sky.night > 0.8, 'not night at 23:00');
    const lit = w.lights.filter((l: any) => l.intensity > 0).length; assert(lit > 0, 'street lamps did not switch on at night');
    sky.setWeather('rain', 0); sky.rainOn = 1; await frames(3); assert(sky.rain.count > 100, 'no rain streaks'); assert(w.mats.uWet.value > 0.5, 'roads not wet');
    let flash = false; const off = g.events.on('lightning', () => flash = true); sky.setWeather('storm', 0); sky.nextFlash = 0; await frames(3); off(); assert(flash, 'no lightning in a storm');
    sky.setWeather('cloudy', 2); assert(sky.blend < 1, 'weather did not blend smoothly'); sky.setWeather('clear', 0); g.state.world.time = 16;
  },
  async water_drowning({ g, assert }) {
    const { pl, w } = S(g); clearVehicles(g); assert(w.isWater(3000, 0), 'ocean not water'); assert(!w.isWater(0, -300), 'downtown is water');
    let drowned = false; const off = g.events.on('playerDrowned', () => drowned = true);
    pl.teleport(2600, 1, 0); for (let k = 0; k < 7 * 60 && !drowned; k++) step(g, 1 / 60); off();
    assert(drowned, 'player did not drown in deep water');
    const wanted: any = g.registry.get('wanted'); if (wanted?.deathT > 0) { wanted.deathT = 0.001; wanted.update(0.01); } // finish the WASTED screen
    assert(!w.isWater(pl.cur.x, pl.cur.z), 'not put back on land');
  },
  async outskirts_stream({ g, assert, frames }) {
    const { pl, out } = S(g); pl.teleport(-2600, 1.5, 3); await frames(3); out.t = 0; out.update(1); assert(out.chunks.size > 10, 'outskirts did not stream in');
    step(g, 2); assert(pl.cur.y > -0.3 && pl.cur.y < 0.6, 'no ground in the outskirts (y=' + pl.cur.y.toFixed(2) + ')');
    pl.teleport(0, 0.5, -300); await frames(2); out.t = 0; out.update(1); assert(out.chunks.size === 0, 'outskirts chunks not unloaded');
  },
  async branding({ assert, g }) {
    const w: any = g.registry.get('world'); const names = w.adTextures.map((t: any) => t.userData.brand).join(' ');
    if (EVERY_BRANDING) { assert(HQ_NAME === 'EVERY' && /Cora|Spiral|Sparkle|Monologue/.test(names), 'Every brands missing with the flag on'); }
    else { for (const n of EVERY_NAMES) assert(!names.includes(n) && HQ_NAME !== n.toUpperCase(), 'Every name "' + n + '" visible with the flag off'); }
    assert(!!w.hq, 'HQ tower missing');
  },
  async parked_cars({ g, assert }) {
    const { life, pl, vs } = S(g); clearVehicles(g); let p: any = null; for (const id in life.parkedMeshes) { p = life.parkedMeshes[id].list.find((x: any) => !x.taken); if (p) break; }
    assert(p, 'no parked cars'); pl.teleport(p.x + 4, 0.5, p.z); step(g, 0.5); assert(p.taken && vs.list.length > 0, 'parked filler car did not become a real car'); clearVehicles(g);
  },
};
