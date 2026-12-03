import * as THREE from 'three/webgpu';
import type { Ctx } from '../../core/debug';
import type { Game } from '../../core/game';
import { makeBoard, utcDate } from '../../world/jobgen';
import { JOB_TYPES, RACE_PAY_BY_POS } from '../../data/jobs';
import { TIERS, CHALLENGES, CUSTOM } from '../../data/safehouse';
import { MODELS } from '../../data/vehicles';
import { decodeChallenge } from '../../core/challenge';

const S = (g: Game) => ({ jobs: g.registry.get<any>('jobs'), pl: g.registry.get<any>('player'), vs: g.registry.get<any>('vehicles'), w: g.registry.get<any>('wanted'), sh: g.registry.get<any>('safehouse'), map: g.registry.get<any>('map'), c: g.registry.get<any>('combat'), world: g.registry.get<any>('world') });
const step = (g: Game, s: number) => g.loop.step(s);
async function clean(g: Game) { const { jobs, pl, vs, w, sh } = S(g); if (jobs.active) jobs.end(); if (sh.inside) await sh.exit(); sh.closePanel(); if (w.deathT > 0) { w.deathT = 0.001; w.update(0.01); } w.heat = 0; w.updateStars(); w.clearCops(); if (pl.state !== 'foot') pl.exitVehicleNow(true); for (const v of [...vs.list]) vs.remove(v); g.state.player.health = 100; }
const jobOf = (g: Game, type: string) => S(g).jobs.board.find((j: any) => j.type === type);
function payDelta(g: Game, fn: () => void) { const c = g.state.cash; fn(); return g.state.cash - c; }

export const PROGRESSION_TESTS: Record<string, (c: Ctx) => Promise<void>> = {
  async daily_board({ g, assert }) {
    const { jobs, world } = S(g); const ref = makeBoard(world.city, utcDate(), 0);
    assert(jobs.board.length >= 6 && jobs.board.length <= 12, 'board size ' + jobs.board.length);
    assert(JSON.stringify(jobs.board.slice(0, ref.length).map((j: any) => j.id + j.type + j.pay)) === JSON.stringify(ref.map(j => j.id + j.type + j.pay)), 'board not seeded by the UTC date');
    assert(new Set(jobs.board.map((j: any) => j.type)).size === 5, 'not all job types on the board');
  },
  async job_theft({ g, assert }) {
    await clean(g); const { jobs, pl } = S(g); const j = jobOf(g, 'theft'); jobs.done.delete(j.id);
    let started = false; const off = g.events.on('jobStarted', () => started = true); pl.teleport(j.x, 0.5, j.z); step(g, 0.2); off(); assert(started && jobs.active?.spec.type === 'theft', 'walking into the marker did not start the job');
    const car = jobs.active.car; car.locked = false; pl.seat(car); pl.vehicle = car; step(g, 0.1); assert(jobs.active.stage === 1, 'stealing the target did not advance');
    const pay = payDelta(g, () => { car.body.setTranslation({ x: j.drop[0], y: 0.6, z: j.drop[1] }, true); car.body.setLinvel({ x: 0, y: 0, z: 0 }, true); step(g, 0.5); });
    assert(!jobs.active && pay === j.pay && pay >= JOB_TYPES.theft.pay[0] && pay <= JOB_TYPES.theft.pay[1], 'theft paid ' + pay);
    // failure: deliver a wreck
    await clean(g); jobs.start(j); const car2 = jobs.active.car; car2.locked = false; pl.seat(car2); pl.vehicle = car2; step(g, 0.1); car2.health = 500; let failed = false; const off2 = g.events.on('jobFailed', () => failed = true);
    const pay2 = payDelta(g, () => { car2.body.setTranslation({ x: j.drop[0], y: 0.6, z: j.drop[1] }, true); car2.body.setLinvel({ x: 0, y: 0, z: 0 }, true); step(g, 0.5); }); off2();
    assert(failed && pay2 === 0, 'damaged delivery should fail without pay'); await clean(g);
  },
  async job_race({ g, assert }) {
    await clean(g); const { jobs, pl, vs } = S(g); const j = jobOf(g, 'race'); const v = vs.spawn('vanta', new THREE.Vector3(j.x, 0.3, j.z), 0); v.locked = false; step(g, 0.3); pl.seat(v); pl.vehicle = v;
    jobs.start(j); assert(jobs.active?.racers?.length === 3, 'no AI racers'); step(g, 3.1);
    const pay = payDelta(g, () => { for (const [x, z] of j.checkpoints) { v.body.setTranslation({ x, y: 0.6, z }, true); v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); step(g, 0.1); } });
    assert(!jobs.active && pay === RACE_PAY_BY_POS[0], 'race win paid ' + pay);
    await clean(g); const v2 = vs.spawn('vanta', new THREE.Vector3(j.x, 0.3, j.z), 0); v2.locked = false; step(g, 0.3); pl.seat(v2); pl.vehicle = v2; jobs.start(j); step(g, 3.2); pl.exitVehicleNow(false); let failed = false; const off = g.events.on('jobFailed', () => failed = true); step(g, 21); off();
    assert(failed, 'leaving the car for 20 s should fail the race'); await clean(g);
  },
  async job_robbery({ g, assert }) {
    await clean(g); const { jobs, w } = S(g); const j = jobOf(g, 'robbery'); jobs.start(j); g.events.emit('robbery', { pay: 0 }); w.addHeat(40); assert(jobs.active.stage === 1 && w.stars >= 1, 'robbery stage');
    const pay = payDelta(g, () => { w.heat = 0; w.updateStars(); step(g, 0.1); }); assert(!jobs.active && pay === j.pay && pay >= 3000 && pay <= 12000, 'robbery paid ' + pay);
    jobs.start(j); let failed = false; const off = g.events.on('jobFailed', () => failed = true); g.events.emit('wasted', {}); off(); assert(failed && !jobs.active, 'robbery should fail when wasted'); await clean(g);
  },
  async job_getaway({ g, assert }) {
    await clean(g); const { jobs, w, pl } = S(g); const j = jobOf(g, 'getaway'); w.spawnT = 999; jobs.start(j); assert(w.stars >= 3, 'getaway did not start with 3 stars');
    const pay = payDelta(g, () => { pl.teleport(j.drop[0], 0.5, j.drop[1]); step(g, 0.1); }); assert(pay === 4000, 'getaway paid ' + pay);
    await clean(g); jobs.start(j); let failed = false; const off = g.events.on('jobFailed', () => failed = true); g.events.emit('busted', {}); off(); assert(failed, 'getaway should fail when busted'); await clean(g);
  },
  async job_hit({ g, assert }) {
    await clean(g); const { jobs, pl, c } = S(g); const j = jobOf(g, 'hit'); jobs.start(j); const tgt = jobs.active.guards.find((x: any) => x.target);
    pl.teleport(tgt.pos.x - 6, 0.5, tgt.pos.z); step(g, 0.2); c.give('rifle', 200); c.equip('rifle');
    const pay = payDelta(g, () => { for (let k = 0; k < 8 && jobs.active; k++) { c.fireAt(new THREE.Vector3(tgt.pos.x, tgt.pos.y + 1.7, tgt.pos.z)); step(g, 0.2); } });
    assert(!jobs.active && pay === 5000, 'hit paid ' + pay); await clean(g); jobs.start(j); let failed = false; const off = g.events.on('jobFailed', () => failed = true); g.events.emit('wasted', {}); off(); assert(failed, 'hit should fail when wasted'); await clean(g);
  },
  async chop_shop({ g, assert }) {
    await clean(g); const { jobs, pl, vs } = S(g); const v = vs.spawn('riptide', new THREE.Vector3(jobs.chop[0], 0.3, jobs.chop[1] + 30), 0); v.locked = false; step(g, 0.3); pl.seat(v); pl.vehicle = v;
    const pay = payDelta(g, () => { v.body.setTranslation({ x: jobs.chop[0], y: 0.6, z: jobs.chop[1] }, true); v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); step(g, 0.5); });
    assert(pay >= MODELS.riptide.value * 0.05 * 0.9 && pay <= MODELS.riptide.value * 0.25, 'chop paid ' + pay); await clean(g);
  },
  async map_gps({ g, assert }) {
    await clean(g); const { map, pl } = S(g); pl.teleport(0, 0.5, -300); await g.debug.run('map.waypoint', 800, 600); assert(map.route.length > 3, 'no GPS route');
    map.open(); assert(!!document.getElementById('mapscreen'), 'map overlay did not open'); map.close(); assert(!document.getElementById('mapscreen'), 'map overlay did not close'); map.waypoint = null; map.route = [];
  },
  async safehouse_tiers({ g, assert }) {
    await clean(g); const { sh } = S(g); g.state.safehouseTier = 1; g.state.cash = 200000;
    assert(sh.tier.garage === 2 && sh.tier.range === 'pistol' && !sh.tier.challenges, 'tier 1 features'); assert(sh.buyTier(3) === 'not available', 'skipped a tier');
    assert(sh.buyTier(2) === 'tier 2' && g.state.cash === 200000 - TIERS[2]!.price && sh.tier.garage === 4 && sh.tier.range === 'full', 'tier 2 features');
    assert(sh.buyTier(3) === 'tier 3' && sh.tier.garage === 8 && sh.tier.challenges && sh.tier.wardrobe && sh.tier.showroom, 'tier 3 features');
    await sh.enter(); assert(sh.inside && g.scene === sh.interior, 'did not enter the interior scene'); await sh.exit(); assert(!sh.inside && g.scene === g.world, 'did not leave the interior');
  },
  async garage_store_retrieve({ g, assert }) {
    await clean(g); const { sh, pl, vs } = S(g); g.state.safehouseTier = 3; g.state.ownedVehicles = [];
    const v = vs.spawn('brawler', new THREE.Vector3(sh.garageDoor[0], 0.3, sh.garageDoor[1] + 25), 0); v.locked = false; step(g, 0.3);
    const mods = { paint: CUSTOM.paints[4], paint2: 0x111111, finish: 'pearl', wheels: 5, tint: 3, engine: 2, brakes: 1, suspension: 0, tyres: 3, underglow: 2 }; sh.applyMods(v, mods);
    pl.seat(v); pl.vehicle = v; v.body.setTranslation({ x: sh.garageDoor[0], y: 0.6, z: sh.garageDoor[1] }, true); v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); step(g, 0.5);
    assert(g.state.ownedVehicles.length === 1 && g.state.ownedVehicles[0].mods.engine === 2 && g.state.ownedVehicles[0].mods.underglow === 2, 'car not stored with its customisation');
    const out = await sh.driveOut(0); assert(out && pl.vehicle === out, 'could not drive the car out');
    assert(out.vis.paint.color.getHex() === CUSTOM.paints[4] && Math.abs(out.handling.power - MODELS.brawler.handling.power * CUSTOM.perf.engine[2]) < 1 && out.vis.root.getObjectByName('underglow'), 'customisation lost on retrieve');
    assert(sh.buyCar('riptide') === 'delivered' && g.state.ownedVehicles.length === 1, 'catalogue purchase'); await clean(g);
  },
  async range_challenge({ g, assert }) {
    await clean(g); const { sh, c } = S(g); g.state.safehouseTier = 3; g.state.rangeScores = {}; const ch = CHALLENGES[0];
    sh.startChallenge(ch); step(g, 3.2); let guard = 0;
    while (sh.range.ch && guard++ < 400) { const t = sh.range.targets[0]; if (t) { for (let k = 0; k < 12 && !t.d.log.length; k++) { c.cooldown = 0; c.fireAt(new THREE.Vector3(t.d.x, t.d.y + (guard % 3 === 0 ? 1.6 : 1.2), t.d.z)); } } step(g, 0.1); }
    const res = sh.lastResult; const pl: any = g.registry.get('player'); assert(res && res.hits === ch.targets, 'challenge did not finish with all hits (' + JSON.stringify(res) + ' player ' + [pl.cur.x - 20000, pl.cur.y, pl.cur.z - 20000, pl.state].map((v: any) => typeof v === 'number' ? v.toFixed(1) : v).join(',') + ' targets ' + c.targets().length + ' deathT ' + (g.registry.get('wanted') as any).deathT + ')');
    const top = g.state.rangeScores[ch.id]; assert(top && top.length === 1 && top[0].score === res.score && ['bronze', 'silver', 'gold', 'none'].includes(top[0].medal), 'high score not recorded');
    const png = sh.shareCard(res, true); assert(png.startsWith('data:image/png') && png.length > 20000, 'share card PNG');
    const img = new Image(); await new Promise(r => { img.onload = r; img.src = png; }); assert(img.width === 1200 && img.height === 630, 'share card size ' + img.width + 'x' + img.height);
    // challenge link round trip: create, open, beat, send back
    const url = sh.challengeLink(res); assert(url.length < 300, 'challenge link too long (' + url.length + ')'); const tok = new URL(url).searchParams.get('challenge')!;
    const d: any = decodeChallenge(tok, g.version); assert(typeof d === 'object' && d.score === res.score && d.id === ch.id, 'link did not round-trip');
    const bad = tok.slice(0, 8) + (tok[8] === 'x' ? 'y' : 'x') + tok.slice(9); assert(typeof decodeChallenge(bad, g.version) === 'string', 'tampered link accepted');
    sh.endRange(); sh.closePanel(); (g as any).params = new URLSearchParams('challenge=' + tok); sh.checkChallengeLink(); await new Promise(r => setTimeout(r, 400));
    assert(sh.range.ch?.id === ch.id && sh.range.beat?.score === res.score, 'opening the link did not load the challenge with the score to beat');
    const back = sh.challengeLink({ ...res, score: res.score + 1, beat: d }); assert(back.includes('challenge='), 'send back link'); (g as any).params = new URLSearchParams(location.search);
    sh.endRange(); await clean(g);
  },
};
