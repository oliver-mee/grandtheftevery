import * as THREE from 'three/webgpu';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { CRIME_HEAT, STAR_THRESHOLDS, LOS_GRACE, LOSE_TIME, RESPONSE, COP, RESPRAY, ROBBERY, DEATH , copWeapon } from '../../data/heat';
import { WEAPONS, WEAPON_ORDER, ARMOUR_PRICE } from '../../data/weapons';
import { makePlaces, Place } from '../../data/places';
import type { Vehicle } from '../../entities/vehicle';
import { mulberry32 } from '../../core/rng';
import { h } from '../../ui/ui';

export interface Cop { id: number; pos: THREE.Vector3; yaw: number; hp: number; swat: boolean; inCar: Vehicle | null; view: THREE.Object3D | null; mixer: THREE.AnimationMixer | null; actions: Record<string, THREE.AnimationAction>; anim: string; shootT: number; stuckT: number; weapon: string }
interface CopCar { veh: Vehicle; role: 'cruiser' | 'swat' | 'roadblock'; crew: Cop[]; deployed: boolean; reverseT: number; stuckT: number }

/** Heat + police (PRD §5.8), WASTED/BUSTED (§5.7), and the crime places: respray, gun store, store robberies. */
export class WantedSystem implements System {
  lastShotWeapon = '';
  id = 'wanted'; deps = ['player', 'vehicles', 'world', 'peds', 'combat'];
  g!: Game; heat = 0; stars = 0; unseenT = 99; seen = false; lastSeen = new THREE.Vector3(); searchR = 0;
  cops: Cop[] = []; cars: CopCar[] = []; nextId = 1; heli: { group: THREE.Group; rotor: THREE.Object3D; light: THREE.SpotLight; pos: THREE.Vector3; t: number } | null = null;
  places: Place[] = []; markers: THREE.Object3D[] = []; spawnT = 0; roadblockT = 10; zeroT = 0; bustT = 0;
  deathT = 0; deathKind: 'wasted' | 'busted' = 'wasted'; overlay: HTMLElement | null = null; robbery: { place: Place; t: number } | null = null; robbed = new Map<string, number>();
  rng = mulberry32(911); modal = false;
  init(g: Game) {
    this.g = g; const w: any = g.registry.get('world'); this.places = makePlaces(w.city);
    const colors: Record<string, number> = { hospital: 0xffffff, police: 0x2f7cff, respray: 0x3ddc84, gunstore: 0xff8a3d, store: 0xffd23f };
    for (const p of this.places) { const m = new THREE.Mesh(new THREE.CylinderGeometry(p.radius, p.radius, 0.25, 24, 1, true), w.mats.marker(colors[p.kind], 3)); m.position.set(p.door[0], 0.3, p.door[1]); m.name = 'marker-' + p.kind; g.scene.add(m); this.markers.push(m); }
    g.events.on('crime', (c: any) => this.onCrime(c));
    g.events.on('vehicleStolen', (e: any) => { const pl: any = g.registry.get('player'); if (e.seen || this.witnessed(pl.cur)) this.addHeat(CRIME_HEAT.carTheftSeen, 'carTheft'); });
    g.events.on('pedHit', (e: any) => { const pl: any = g.registry.get('player'); if (pl.vehicle && Math.hypot(pl.vehicle.curPos.x - e.x, pl.vehicle.curPos.z - e.z) < 7) this.onCrime({ type: e.dead ? 'killPed' : 'assault' }); });
    g.events.on('playerDied', (e: any) => this.die('wasted', e?.cause));
    g.events.on('stateLoaded', (s: any) => { this.heat = s.heat || 0; this.clearCops(); this.updateStars(); });
    const A = g.debug.action.bind(g.debug);
    A('heat.set', (v: number) => { this.heat = Math.max(0, +v); this.updateStars(); this.lastSeen.copy((g.registry.get('player') as any).cur); this.unseenT = 0; return { heat: this.heat, stars: this.stars }; });
    A('heat.info', () => ({ heat: +this.heat.toFixed(1), stars: this.stars, unseenT: +this.unseenT.toFixed(1), cops: this.cops.length, cars: this.cars.length, heli: !!this.heli }));
    A('places.list', () => this.places.map(p => ({ kind: p.kind, name: p.name, door: p.door.map(Math.round) })));
    A('player.bust', () => { this.die('busted'); return 'ok'; });
  }
  get state() { return this.g.state; }
  // ---------- heat ----------
  onCrime(c: any) { const v = CRIME_HEAT[c.type]; if (v) this.addHeat(v, c.type); }
  addHeat(v: number, why = '') { this.heat += v; const pl: any = this.g.registry.get('player'); this.lastSeen.copy(pl.cur); this.unseenT = 0; this.updateStars(); this.g.events.emit('heatChanged', { heat: this.heat, stars: this.stars, why }); }
  updateStars() { let s = 0; for (const t of STAR_THRESHOLDS) if (this.heat >= t) s++; if (s !== this.stars) { this.stars = s; this.g.events.emit('starsChanged', s); } this.state.heat = this.heat; }
  witnessed(p: THREE.Vector3) { const peds: any = this.g.registry.get('peds'); return (peds && peds.pedsNear(p.x, p.z, 25).length > 0) || this.copSees(p); }
  /** Line of sight from any officer (or the helicopter) to point p, using the static BVH. */
  copSees(p: THREE.Vector3) {
    const w: any = this.g.registry.get('world'); const target = p.clone().setY(p.y + 1.2);
    const eyes: THREE.Vector3[] = []; for (const c of this.cops) if (c.hp > 0 && !c.inCar) eyes.push(c.pos.clone().setY(c.pos.y + 1.6)); for (const cc of this.cars) if (cc.veh.health > 0) eyes.push(cc.veh.curPos.clone().setY(cc.veh.curPos.y + 1.4));
    for (const e of eyes) { const d = e.distanceTo(target); if (d > COP.sight) continue; const dir = target.clone().sub(e).normalize(); if (w.bvh.raycast(e, dir, d) >= d - 0.5) return true; }
    if (this.heli && Math.hypot(this.heli.pos.x - p.x, this.heli.pos.z - p.z) < 140 && w.roofAt(p.x, p.z) < p.y + 1) return true;
    return false;
  }
  // ---------- spawning ----------
  copView(swat: boolean) {
    const peds: any = this.g.registry.get('peds'); if (!peds?.template) return { view: null, mixer: null, actions: {} };
    const root = skClone(peds.template); root.scale.setScalar(peds.scale);
    root.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material?.name === 'M_Main') { o.material = o.material.clone(); o.material.color.setHex(swat ? 0x1b1b1f : 0x1d3b8b); } } });
    const mixer = new THREE.AnimationMixer(root); const actions: Record<string, THREE.AnimationAction> = {};
    for (const [k, n] of [['idle', 'Pistol_Idle_Loop'], ['run', 'Jog_Fwd_Loop'], ['aim', 'Pistol_Aim_Neutral'], ['die', 'Death01']]) { const c = peds.clips.find((a: any) => a.name === n); if (c) { const a = mixer.clipAction(c); if (k === 'die') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } actions[k] = a; } }
    this.g.world.add(root); return { view: root, mixer, actions };
  }
  spawnCop(x: number, z: number, swat = false): Cop { const v = this.copView(swat); const c: Cop = { id: this.nextId++, pos: new THREE.Vector3(x, 0.18, z), yaw: 0, hp: swat ? 150 : COP.health, swat, inCar: null, view: v.view, mixer: v.mixer, actions: v.actions, anim: '', shootT: 1 + this.rng(), stuckT: 0, weapon: copWeapon(this.stars, swat) }; this.arm(c); this.cops.push(c); return c; }
  /** Put the cop's firearm in its right hand (a copy of the combat system's weapon mesh). */
  arm(c: Cop) {
    if (!c.view) return; const combat: any = this.g.registry.get('combat'); const src = combat?.gunMeshes?.[c.weapon]; if (!src) return;
    let hand: THREE.Object3D | null = null; c.view.traverse((o: any) => { if (!hand && o.isBone && /hand/i.test(o.name) && /(r$|_r|right)/i.test(o.name)) hand = o; });
    if (!hand) return; const m = src.clone(); m.visible = true; m.name = 'copweapon_' + c.weapon; m.scale.setScalar(1 / Math.max(0.001, c.view.scale.x)); (hand as THREE.Object3D).add(m);
  }
  roadSpot(minD: number, maxD: number, ahead?: THREE.Vector3) {
    const w: any = this.g.registry.get('world'); const pl: any = this.g.registry.get('player'); const p = pl.cur; let best: any = null, bs = -1e9;
    for (const n of w.city.nodes) { const d = Math.hypot(n.x - p.x, n.z - p.z); if (d < minD || d > maxD) continue; let s = -Math.abs(d - (minD + maxD) / 2) + this.rng() * 30; if (ahead) s += ((n.x - p.x) * ahead.x + (n.z - p.z) * ahead.z) / d * 80; if (s > bs) { bs = s; best = n; } }
    return best;
  }
  spawnCar(role: CopCar['role']) {
    const vs: any = this.g.registry.get('vehicles'); const pl: any = this.g.registry.get('player');
    const vel = pl.vehicle ? new THREE.Vector3(pl.vehicle.body.linvel().x, 0, pl.vehicle.body.linvel().z) : null;
    const ahead = role === 'roadblock' && vel && vel.length() > 3 ? vel.normalize() : undefined;
    const n = this.roadSpot(role === 'roadblock' ? 110 : 90, role === 'roadblock' ? 200 : 170, ahead); if (!n) return null;
    const crew: Cop[] = [];
    if (role === 'roadblock') {
      const yaw = ahead ? Math.atan2(ahead.x, ahead.z) + Math.PI / 2 : 0;
      for (const s of [-1, 1]) { const v = vs.spawn('cruiser', new THREE.Vector3(n.x + Math.cos(yaw) * 0 + s * Math.sin(yaw + Math.PI / 2) * 2.6, 0.3, n.z + s * Math.cos(yaw + Math.PI / 2) * 2.6), yaw); v.siren = true; v.locked = true; v.input.handbrake = true; this.cars.push({ veh: v, role, crew: [], deployed: true, reverseT: 0, stuckT: 0 }); }
      for (let k = 0; k < 2; k++) crew.push(this.spawnCop(n.x + 5 * (k ? 1 : -1), n.z + 4, false));
      return n;
    }
    const v = vs.spawn(role === 'swat' ? 'mangrove' : 'cruiser', new THREE.Vector3(n.x, 0.3, n.z), Math.atan2(pl.cur.x - n.x, pl.cur.z - n.z), role === 'swat' ? 0x111111 : undefined); v.siren = true; v.locked = true;
    const k = role === 'swat' ? 4 : 2; for (let i = 0; i < k; i++) { const c = this.spawnCop(n.x, n.z, role === 'swat'); c.inCar = v; if (c.view) c.view.visible = false; crew.push(c); }
    this.cars.push({ veh: v, role, crew, deployed: false, reverseT: 0, stuckT: 0 }); return v;
  }
  spawnHeli() {
    const g = new THREE.Group(); const m = new THREE.MeshStandardNodeMaterial({ color: 0x1d3b8b, roughness: 0.5, metalness: 0.4 }); const glass = new THREE.MeshStandardNodeMaterial({ color: 0x0b1018, roughness: 0.1 });
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8).scale(1, 0.8, 1.6), m)); const tail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 5).translate(0, 0.3, -3.6), m); g.add(tail); const cock = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8).scale(1, 0.7, 1).translate(0, 0.2, 1.4), glass); g.add(cock);
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.06, 0.35).translate(0, 1.4, 0), m); g.add(rotor);
    const light = new THREE.SpotLight(0xf2f6ff, 3000, 160, 0.22, 0.4, 1.2); light.position.set(0, -1, 1.5); g.add(light, light.target);
    const pl: any = this.g.registry.get('player'); const pos = pl.cur.clone().add(new THREE.Vector3(120, 45, 0)); g.position.copy(pos); this.g.world.add(g); this.heli = { group: g, rotor, light, pos, t: 0 };
  }
  clearCops() {
    const vs: any = this.g.registry.get('vehicles');
    for (const c of this.cops) if (c.view) this.g.world.remove(c.view); this.cops = [];
    for (const cc of this.cars) if (vs.list.includes(cc.veh)) vs.remove(cc.veh); this.cars = [];
    if (this.heli) { this.g.world.remove(this.heli.group); this.heli = null; }
  }
  hitCop(c: Cop, dmg: number, head: boolean) {
    c.hp -= dmg; const combat: any = this.g.registry.get('combat'); combat?.bloodAt(c.pos.clone().setY(c.pos.y + (head ? 1.6 : 1.1)));
    if (c.hp <= 0) { this.onCrime({ type: 'killCop' }); combat?.onKill(); if (c.actions.die) { c.anim = 'die'; c.actions.die.reset().play(); } return true; }
    this.onCrime({ type: 'hitCop' }); return false;
  }
  // ---------- death / arrest ----------
  die(kind: 'wasted' | 'busted', cause?: string) {
    if (this.deathT > 0) return; this.deathT = 3.2; this.deathKind = kind;
    const el = h('div', { class: 'screen', id: 'wasted', style: 'background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,.1),rgba(0,0,0,.55));pointer-events:none' }, h('div', { class: 'logo', style: 'font-size:clamp(60px,12vw,150px);background:' + (kind === 'wasted' ? 'linear-gradient(90deg,#ff2d55,#ff8a3d)' : 'linear-gradient(90deg,#2f7cff,#22e6ff)') + ';-webkit-background-clip:text;background-clip:text' }, kind === 'wasted' ? 'Wasted' : 'Busted'), h('div', { class: 'sub' }, cause === 'drowned' ? 'You cannot swim' : ''));
    document.getElementById('ui')!.append(el); this.overlay = el;
    const cv = document.getElementById('game-canvas'); if (cv) cv.style.filter = 'grayscale(1) contrast(1.1)';
    this.g.events.emit(kind === 'wasted' ? 'wasted' : 'busted', {});
  }
  respawn() {
    const g = this.g; const pl: any = g.registry.get('player'); const kind = this.deathKind;
    const list = this.places.filter(p => p.kind === (kind === 'wasted' ? 'hospital' : 'police')); let best = list[0]; for (const p of list) if (Math.hypot(p.door[0] - pl.cur.x, p.door[1] - pl.cur.z) < Math.hypot(best.door[0] - pl.cur.x, best.door[1] - pl.cur.z)) best = p;
    const loss = Math.min(DEATH.cashLossMax, Math.round(g.state.cash * DEATH.cashLoss)); g.state.cash -= loss;
    if (pl.state !== 'foot') pl.exitVehicleNow(true); pl.teleport(best.door[0], 0.5, best.door[1]);
    g.state.player.health = 100; g.state.player.armour = 0; this.heat = 0; this.updateStars(); this.clearCops();
    if (kind === 'busted') { g.state.weapons = { bat: { ammo: 0, mag: 0 } }; (g.registry.get('combat') as any).equip('bat'); }
    this.overlay?.remove(); this.overlay = null; const cv = document.getElementById('game-canvas'); if (cv) cv.style.filter = '';
    g.toast((kind === 'wasted' ? best.name + ' bill: -$' : 'Bail: -$') + loss + (kind === 'busted' ? '. Weapons confiscated.' : ''), 4500);
    g.events.emit('respawned', { kind, place: best.id, loss }); g.events.emit('cashChanged', g.state.cash);
  }
  // ---------- places ----------
  placeNear(kind: string, p: THREE.Vector3, extra = 0) { return this.places.find(pl => pl.kind === kind && Math.hypot(pl.door[0] - p.x, pl.door[1] - p.z) < pl.radius + extra); }
  respray(v: Vehicle) {
    const g = this.g; if (this.stars === 0) { g.toast('Nothing to hide. Come back with some heat.'); return false; } if (g.state.cash < RESPRAY.price) { g.toast('Respray costs $' + RESPRAY.price); return false; }
    if (this.copSees(v.curPos)) { g.toast('A cop saw you drive in. No respray.'); return false; }
    const clear = RESPRAY.clearsMin + Math.floor(this.rng() * (RESPRAY.clearsMax - RESPRAY.clearsMin + 1)); const target = Math.max(0, this.stars - clear);
    this.heat = target === 0 ? 0 : STAR_THRESHOLDS[target - 1]; this.updateStars(); g.state.cash -= RESPRAY.price; (v.vis.paint as any).color.setHex(v.model.paints[Math.floor(this.rng() * v.model.paints.length)]);
    if (this.stars === 0) this.clearCops(); g.toast('Fresh coat: -' + clear + ' star' + (clear > 1 ? 's' : '') + ', -$' + RESPRAY.price); g.events.emit('resprayed', { cleared: clear }); return true;
  }
  openGunStore() {
    const g = this.g; const ui = g.ui; if (this.modal) return; this.modal = true; try { document.exitPointerLock?.(); } catch {}
    const body = h('div'); const render = () => { body.replaceChildren(h('div', { class: 'row' }, h('b', {}, 'Cash: $' + g.state.cash), h('span', {}, '')), ...WEAPON_ORDER.map(id => { const w = WEAPONS[id]; const own = !!g.state.weapons[id]; const buy = h('button', { class: 'btn', style: 'padding:5px 10px;font-size:12px' }, own ? (w.thrown ? '+1 ($' + w.ammoPrice + ')' : w.ammoPack ? 'Ammo x' + w.ammoPack + ' ($' + w.ammoPrice + ')' : 'Owned') : 'Buy $' + w.price); buy.onclick = () => { this.buy(id); render(); }; if (own && !w.ammoPack) buy.setAttribute('disabled', ''); return h('div', { class: 'row' }, h('span', {}, w.name + ' · dmg ' + w.damage + (w.pellets ? 'x' + w.pellets : '')), buy); }), h('div', { class: 'row' }, h('span', {}, 'Armour (full) · ' + g.state.player.armour + '/100'), (() => { const b = h('button', { class: 'btn', style: 'padding:5px 10px;font-size:12px' }, 'Buy $' + ARMOUR_PRICE); b.onclick = () => { this.buy('armour'); render(); }; return b; })())); };
    render(); ui.modal('Gulf Arms', body, () => { this.modal = false; });
  }
  buy(id: string) {
    const g = this.g; const combat: any = g.registry.get('combat');
    if (id === 'armour') { if (g.state.cash < ARMOUR_PRICE || g.state.player.armour >= 100) return false; g.state.cash -= ARMOUR_PRICE; g.state.player.armour = 100; return true; }
    const w = WEAPONS[id]; const own = !!g.state.weapons[id]; const cost = own ? w.ammoPrice : w.price; if (!cost || g.state.cash < cost) return false;
    g.state.cash -= cost; if (own) combat.give(id, w.thrown ? 1 : w.ammoPack); else { combat.give(id, w.thrown ? 1 : w.mag + w.ammoPack); combat.equip(id); }
    g.events.emit('cashChanged', g.state.cash); return true;
  }
  // ---------- per tick ----------
  fixedUpdate(dt: number) {
    const g = this.g; if (g.mode !== 'play' || this.deathT > 0) return; const pl: any = g.registry.get('player'); const p = pl.cur;
    // line of sight + cooling
    if (this.heat > 0) {
      this.seen = this.copSees(p);
      if (this.seen) { this.unseenT = 0; this.lastSeen.copy(p); } else this.unseenT += dt;
      if (this.unseenT > LOS_GRACE && this.stars > 0) { const rate = Math.max(this.heat, 20) / LOSE_TIME(this.stars); this.heat = Math.max(0, this.heat - rate * dt); this.updateStars(); }
      else if (this.unseenT > LOS_GRACE && this.stars === 0) { this.heat = Math.max(0, this.heat - 5 * dt); this.updateStars(); }
      this.searchR = 60 + 25 * this.stars;
    }
    if (this.stars === 0) { this.zeroT += dt; if (this.zeroT > 6 && (this.cops.length || this.cars.length || this.heli)) this.clearCops(); } else this.zeroT = 0;
    // response
    const R = RESPONSE[this.stars]; this.spawnT -= dt;
    if (this.stars > 0 && this.spawnT <= 0) {
      this.spawnT = 3;
      const cruisers = this.cars.filter(c => c.role === 'cruiser' && c.veh.health > 0).length; if (cruisers < R.cruisers) this.spawnCar('cruiser');
      const swat = this.cars.filter(c => c.role === 'swat').length; if (swat < R.swat) this.spawnCar('swat');
      const foot = this.cops.filter(c => !c.inCar && c.hp > 0).length; if (foot < R.foot && this.cars.length === 0) { const n = this.roadSpot(55, 90); if (n) this.spawnCop(n.x + 7, n.z + 7); }
      if (R.heli && !this.heli) this.spawnHeli();
    }
    if (R.roadblocks && pl.vehicle) { this.roadblockT -= dt; if (this.roadblockT <= 0) { this.roadblockT = 25; this.spawnCar('roadblock'); } }
    // cop cars: pursue, ram at 3+, stop and deploy crew
    for (const cc of this.cars) { if (cc.role === 'roadblock') continue; this.drive(cc, dt, R.ram); }
    // foot cops
    const target = this.seen ? p : this.lastSeen; const w: any = g.registry.get('world'); let bust = false;
    for (const c of this.cops) {
      if (c.hp <= 0 || c.inCar) continue;
      const to = new THREE.Vector3(target.x - c.pos.x, 0, target.z - c.pos.z); const d = to.length(); to.normalize(); c.yaw = Math.atan2(to.x, to.z);
      const los = this.seen && d < COP.sight && w.bvh.raycast(c.pos.clone().setY(c.pos.y + 1.6), p.clone().setY(p.y + 1.2).sub(c.pos.clone().setY(c.pos.y + 1.6)).normalize(), d) >= d - 0.5;
      const wantClose = this.stars <= 2 && pl.state === 'foot';
      const stop = los && (wantClose ? d < 1.6 : d < 14);
      if (!stop && d > 1) { const step = to.clone().multiplyScalar(COP.footSpeed * dt); const blocked = w.bvh.raycast(c.pos.clone().setY(c.pos.y + 0.9), to, 1.0) < 1.0; if (blocked) step.set(to.z, 0, -to.x).multiplyScalar(COP.footSpeed * dt); c.pos.add(step); c.pos.y = 0.18; c.anim = 'run'; }
      else c.anim = los ? 'aim' : 'idle';
      // shooting (always at 3+ stars, or when the player is armed and shooting)
      c.shootT -= dt;
      if (los && d < COP.fireRange && c.shootT <= 0 && !WEAPONS[c.weapon]?.melee && (this.stars >= 3 || (g.registry.get('combat') as any).current !== 'bat')) { c.shootT = 1 / COP.fireRate + this.rng() * 0.5; this.lastShotWeapon = c.weapon; const hitChance = Math.max(0.12, 0.45 - d / 100 - (pl.vehicle ? 0.15 : 0)); const combat: any = g.registry.get('combat'); combat.tracer(c.pos.clone().setY(c.pos.y + 1.4), p.clone().setY(p.y + 1.2 + (this.rng() - 0.5))); if (this.rng() < hitChance) g.events.emit('playerDamaged', { amount: c.swat ? 12 : COP.damage, cause: 'shot by police' }); }
      if (d < COP.bustRange && pl.state === 'foot' && pl.speedNow < 1.5) bust = true;
      // player's car runs a cop over
      if (pl.vehicle && Math.abs(pl.vehicle.speed) > 5 && pl.vehicle.curPos.distanceTo(c.pos) < 2.2) this.hitCop(c, Math.abs(pl.vehicle.speed) * 8, false);
    }
    if (pl.vehicle && this.stars > 0 && Math.abs(pl.vehicle.speed) < 0.8 && this.cops.some(c => c.hp > 0 && !c.inCar && c.pos.distanceTo(pl.vehicle.curPos) < 3.2)) bust = true;
    this.bustT = bust && this.stars > 0 ? this.bustT + dt : Math.max(0, this.bustT - dt * 2); if (this.bustT >= COP.bustTime) { this.bustT = 0; this.die('busted'); }
    // helicopter
    if (this.heli) { const hh = this.heli; hh.t += dt; const want = target.clone().add(new THREE.Vector3(Math.cos(hh.t * 0.3) * 35, 42, Math.sin(hh.t * 0.3) * 35)); hh.pos.lerp(want, Math.min(1, dt * 0.6)); }
    // places: respray (drive-in), robbery (hold-up), gun store (F)
    if (pl.vehicle) { const rp = this.placeNear('respray', pl.vehicle.curPos); if (rp && Math.abs(pl.vehicle.speed) < 4 && !(pl.vehicle as any)._resprayed) { (pl.vehicle as any)._resprayed = true; this.respray(pl.vehicle); } else if (!rp) (pl.vehicle as any)._resprayed = false; }
    const combat: any = g.registry.get('combat'); const st = pl.state === 'foot' ? this.placeNear('store', p, 1.2) : null;
    if (st && pl.aiming && combat.current !== 'bat' && (this.robbed.get(st.id) ?? -1e9) < g.state.playTime - 300) { if (!this.robbery || this.robbery.place !== st) this.robbery = { place: st, t: 0 }; this.robbery.t += dt; if (this.robbery.t >= ROBBERY.seconds) { const pay = ROBBERY.min + Math.round(this.rng() * (ROBBERY.max - ROBBERY.min)); g.state.cash += pay; this.robbed.set(st.id, g.state.playTime); this.robbery = null; this.onCrime({ type: 'robbery' }); g.toast('Grabbed $' + pay + ' from ' + st.name); g.events.emit('robbery', { pay, store: st.id }); g.events.emit('cashChanged', g.state.cash); } }
    else this.robbery = null;
    if (pl.state === 'foot' && this.placeNear('gunstore', p, 0.8) && g.input.pressed('interact')) { g.input.consume('interact'); this.openGunStore(); }
  }
  drive(cc: CopCar, dt: number, ram: boolean) {
    const v = cc.veh; const pl: any = this.g.registry.get('player'); if (v.health <= 0 || v.exploded) { v.input = { throttle: 0, brake: 0, steer: 0, handbrake: true }; return; }
    const target = (this.seen ? (pl.vehicle ? pl.vehicle.curPos : pl.cur) : this.lastSeen); const to = target.clone().sub(v.curPos); const d = Math.hypot(to.x, to.z);
    const f = v.forward(); let ang = Math.atan2(to.x, to.z) - Math.atan2(f.x, f.z); ang = Math.atan2(Math.sin(ang), Math.cos(ang));
    if (Math.abs(v.speed) < 1.5 && d > 12) cc.stuckT += dt; else cc.stuckT = 0; if (cc.stuckT > 3) { cc.reverseT = 1.6; cc.stuckT = 0; }
    if (cc.reverseT > 0) { cc.reverseT -= dt; v.input = { throttle: 0, brake: 1, steer: Math.sign(ang), handbrake: false }; return; }
    const close = d < (pl.vehicle ? 10 : 16);
    if (close && !ram) { v.input = { throttle: 0, brake: 1, steer: 0, handbrake: Math.abs(v.speed) < 2 }; if (!cc.deployed && Math.abs(v.speed) < 2) { cc.deployed = true; for (const c of cc.crew) { c.inCar = null; c.pos.copy(v.curPos).add(new THREE.Vector3((this.rng() - 0.5) * 4, 0, (this.rng() - 0.5) * 4)); c.pos.y = 0.18; if (c.view) c.view.visible = true; } } return; }
    v.input = { throttle: Math.abs(ang) > 1.8 ? 0.4 : 1, brake: 0, steer: Math.max(-1, Math.min(1, -ang * 2)), handbrake: Math.abs(ang) > 1.2 && v.speed > 10 };
  }
  update(dt: number) {
    const g = this.g; const real = dt / Math.max(0.05, g.loop?.timeScale || 1);
    if (this.deathT > 0) { this.deathT -= real; if (this.deathT <= 0) { this.deathT = 0; this.respawn(); } }
    for (const c of this.cops) { if (!c.view) continue; c.view.visible = !c.inCar; c.view.position.copy(c.pos); c.view.rotation.y = c.yaw; const a = c.hp <= 0 ? 'die' : c.anim || 'idle'; if (c.actions[a] && c.view.userData.anim !== a) { const prev = c.actions[c.view.userData.anim]; c.actions[a].reset().play(); if (prev && a !== 'die') c.actions[a].crossFadeFrom(prev, 0.2, false); c.view.userData.anim = a; } if (c.pos.distanceTo(g.camera.position) < 90) c.mixer?.update(dt); }
    const dead = this.cops.filter(c => c.hp <= 0 && (c as any)._t === undefined); for (const c of dead) (c as any)._t = 20; for (const c of this.cops) if ((c as any)._t !== undefined) (c as any)._t -= dt; const gone = this.cops.filter(c => (c as any)._t !== undefined && (c as any)._t <= 0); for (const c of gone) if (c.view) g.scene.remove(c.view); this.cops = this.cops.filter(c => !gone.includes(c));
    if (this.heli) { const hh = this.heli; hh.group.position.copy(hh.pos); hh.rotor.rotation.y += dt * 40; const pl: any = g.registry.get('player'); hh.group.lookAt(pl.cur.x, hh.pos.y, pl.cur.z); hh.light.target.position.copy(pl.cur); hh.light.target.updateMatrixWorld(); }
    for (const m of this.markers) m.rotation.y += dt;
    // prompts for places
    const pl: any = g.registry.get('player'); if (g.mode === 'play' && pl?.state === 'foot' && this.deathT <= 0) { if (this.placeNear('gunstore', pl.cur, 0.8)) g.ui.hint('Gulf Arms gun store ' + g.ui.key('interact')); else if (this.robbery) g.ui.hint('Hold-up… ' + Math.round(this.robbery.t / ROBBERY.seconds * 100) + '%'); else { const st = this.placeNear('store', pl.cur, 1.2); if (st) g.ui.hint(st.name + ': aim a gun ' + g.ui.key('aim') + ' to rob it'); } }
  }
  save() { return { heat: this.heat }; }
  load(d: any) { if (d) { this.heat = d.heat || 0; this.updateStars(); } }
}
