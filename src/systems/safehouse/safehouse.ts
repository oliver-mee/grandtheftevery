import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { TIERS, SAFEHOUSE_NEAR, INTERIOR_ORIGIN, CATALOGUE, CUSTOM, Mods, defaultMods, WHEEL_STYLES, CHALLENGES, RangeChallenge, rangeScore, medalFor, RANGE } from '../../data/safehouse';
import { MODELS } from '../../data/vehicles';
import { PLAYER } from '../../data/player';
import { buildCar } from '../../render/carmesh';
import { StaticBVH } from '../../physics/bvh';
import type { Physics } from '../../physics/physics';
import type { Vehicle } from '../../entities/vehicle';
import { encodeChallenge, challengeUrl, decodeChallenge, Challenge } from '../../core/challenge';
import { h } from '../../ui/ui';
import { mulberry32 } from '../../core/rng';

type Room = 'living' | 'garage' | 'range';
interface Spot { room: Room; label: string; x: number; z: number; act: () => void; r?: number; tier?: number }
const O = INTERIOR_ORIGIN;
const ROOMS: Record<Room, { x0: number; z0: number; x1: number; z1: number; h: number; floor: number; wall: number; spawn: [number, number] }> = {
  living: { x0: 0, z0: 0, x1: 16, z1: 12, h: 3.2, floor: 0x7a5c44, wall: 0xf2e6d8, spawn: [8, 9] },
  garage: { x0: 30, z0: 0, x1: 70, z1: 22, h: 6, floor: 0x3a3d44, wall: 0xd7dbe0, spawn: [50, 19] },
  range: { x0: -40, z0: 40, x1: 12, z1: 160, h: 7, floor: 0x4b4f57, wall: 0x6b7280, spawn: [-24, 44] },
};

/** Safehouse (PRD §5.11): canal-front house, interior as a separate scene with a loading fade, 3 tiers, garage + catalogue +
 * live customisation on a turntable, wardrobe, and the basement shooting range with challenges, medals, top-10 scores,
 * share-score PNG and challenge links (§5.14). */
export class SafehouseSystem implements System {
  id = 'safehouse'; deps = ['world', 'player', 'vehicles', 'combat', 'wanted'];
  g!: Game; interior = new THREE.Scene(); bvh = new StaticBVH(); inside = false; room: Room = 'living'; door: [number, number] = [0, 0]; garageDoor: [number, number] = [0, 0];
  spots: Spot[] = []; bays: THREE.Object3D[] = []; turntable = new THREE.Group(); ttCar: any = null; showroom: THREE.Light[] = []; fade!: HTMLElement; panel: HTMLElement | null = null;
  range: { ch: RangeChallenge | null; practice: boolean; t: number; hits: number; heads: number; shots: number; spawned: number; targets: { d: any; t: number }[]; beat?: Challenge | null; done?: boolean } = { ch: null, practice: false, t: 0, hits: 0, heads: 0, shots: 0, spawned: 0, targets: [] };
  rng = mulberry32(2024); lastResult: any = null; markerOut!: THREE.Object3D; garageMarker!: THREE.Object3D;
  init(g: Game) {
    this.g = g; const w: any = g.registry.get('world');
    // exterior: the canal-front house closest to the configured spot
    let best: any = null, bd = 1e9; for (const l of w.city.lots) { if (l.district !== 'canals') continue; const d = Math.hypot(l.x - SAFEHOUSE_NEAR[0], l.z - SAFEHOUSE_NEAR[1]); if (d < bd) { bd = d; best = l; } }
    const blk = w.city.blocks.find((b: any) => best.x > b.x0 && best.x < b.x1 && best.z > b.z0 && best.z < b.z1); const north = blk ? (best.z - blk.z0) < (blk.z1 - best.z) : false;
    this.door = [best.x - 3, north ? best.z - best.d / 2 - 1.8 : best.z + best.d / 2 + 1.8]; this.garageDoor = [best.x + 5, blk ? (north ? blk.z0 - 3.5 : blk.z1 + 3.5) : this.door[1] + 6];
    const pink = w.mats.marker(0xff3ea5, 3); this.markerOut = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.25, 24, 1, true), pink); this.markerOut.position.set(this.door[0], 0.3, this.door[1]); g.world.add(this.markerOut);
    this.garageMarker = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 0.25, 24, 1, true), pink); this.garageMarker.position.set(this.garageDoor[0], 0.3, this.garageDoor[1]); g.world.add(this.garageMarker);
    w.landProviders.push((x: number, z: number) => x > O[0] - 200 && x < O[0] + 200 && z > O[2] - 200 && z < O[2] + 200);
    this.buildInterior();
    this.fade = h('div', { style: 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .35s' }); document.getElementById('ui')!.append(this.fade);
    g.pauseGuards.push(() => { if (this.panel) { this.closePanel(); return true; } return false; });
    const A = g.debug.action.bind(g.debug);
    A('safehouse.enter', async () => { await this.enter(); return this.room; }); A('safehouse.exit', async () => { await this.exit(); return 'out'; });
    A('safehouse.room', (r: Room) => { this.goRoom(r); return r; });
    A('safehouse.buyTier', (t: number) => this.buyTier(+t)); A('safehouse.buyCar', (id: string) => this.buyCar(String(id)));
    A('range.start', (id: string) => { this.startChallenge(CHALLENGES.find(c => c.id === id) || CHALLENGES[0]); return 'ok'; });
    A('range.info', () => ({ ...this.range, targets: this.range.targets.length, ch: this.range.ch?.id, result: this.lastResult }));
    g.events.on('gameStarted', () => this.checkChallengeLink());
    g.events.on('shotFired', () => { if (this.range.ch && this.range.t >= 0) this.range.shots++; });
    g.events.on('title', () => { if (this.inside) { this.inside = false; g.scene = g.world; g.world.add((g.registry.get('player') as any).model); (g as any).activeBVH = null; g.render.buildPipeline(); } });
  }
  get tier() { return TIERS[this.g.state.safehouseTier] || TIERS[1]!; }
  // ---------- interior ----------
  buildInterior() {
    const s = this.interior; const ph = this.g.registry.get<Physics>('physics')!; const boxes: any[] = [];
    s.add(new THREE.HemisphereLight(0xfff1e0, 0x303040, 1.2));
    const solid = (x: number, y: number, z: number, w: number, hh: number, d: number, col: number, collide = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), new THREE.MeshStandardNodeMaterial({ color: col, roughness: 0.8 })); m.position.set(O[0] + x, y, O[2] + z); m.receiveShadow = true; s.add(m); if (collide) { ph.addStaticBox(O[0] + x, y, O[2] + z, w / 2, hh / 2, d / 2, 'concrete'); boxes.push({ x: O[0] + x, y, z: O[2] + z, w, h: hh, d }); } return m; };
    for (const [k, r] of Object.entries(ROOMS) as [Room, any][]) {
      const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, W = r.x1 - r.x0, D = r.z1 - r.z0;
      solid(cx, -0.5, cz, W, 1, D, r.floor); solid(cx, r.h + 0.25, cz, W, 0.5, D, 0xffffff, false);
      solid(r.x0 - 0.25, r.h / 2, cz, 0.5, r.h, D, r.wall); solid(r.x1 + 0.25, r.h / 2, cz, 0.5, r.h, D, r.wall); solid(cx, r.h / 2, r.z0 - 0.25, W, r.h, 0.5, r.wall); solid(cx, r.h / 2, r.z1 + 0.25, W, r.h, 0.5, r.wall);
      for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xfff0d8, 40, 30, 1.4); l.position.set(O[0] + r.x0 + W * (i + 0.5) / 3, r.h - 0.4, O[2] + cz); s.add(l); }
      void k;
    }
    // living room furniture
    solid(3, 0.3, 2, 3, 0.6, 2.2, 0x2b3a67); solid(12, 0.45, 2.5, 3.2, 0.9, 1.6, 0x6b4f3a); solid(8, 1.4, 0.4, 3.2, 1.8, 0.2, 0x111111); solid(14.5, 1, 9, 1, 2, 2.5, 0x8b5e3c);
    // garage bays + turntable
    for (let i = 0; i < 8; i++) { const bx = ROOMS.garage.x0 + 3 + i * 4.6; solid(bx + 1.8, 0.01, 6, 3.2, 0.02, 7, 0xffd23f, false); const b = new THREE.Group(); b.position.set(O[0] + bx + 1.8, 0, O[2] + 6); s.add(b); this.bays.push(b); }
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.15, 40), new THREE.MeshStandardNodeMaterial({ color: 0x22252c, metalness: 0.6, roughness: 0.3 })); this.turntable.add(disc); this.turntable.position.set(O[0] + 50, 0.08, O[2] + 15); s.add(this.turntable);
    for (let i = 0; i < 4; i++) { const sp = new THREE.SpotLight(0xffffff, 0, 30, 0.5, 0.5); sp.position.set(O[0] + 50 + Math.cos(i * 1.57) * 8, 5.5, O[2] + 15 + Math.sin(i * 1.57) * 6); sp.target.position.set(O[0] + 50, 0, O[2] + 15); s.add(sp, sp.target); this.showroom.push(sp); }
    // range: 6 lanes x 50 m + a 100 m rifle lane + grenade pit (all along +z)
    const r = ROOMS.range; for (let i = 0; i <= RANGE.lanes + 1; i++) solid(r.x0 + 4 + i * 4, 0.6, 46, 0.15, 1.2, 4, 0x9aa3ad);
    solid(r.x0 + 4 + RANGE.lanes * 4 + 2, 0.02, 46 + 55, 3.6, 0.04, 105, 0x2f3a2f, false); solid(-34, 0.5, 120, 10, 1, 0.4, 0x5c4033); solid(-34, 0.5, 130, 10, 1, 0.4, 0x5c4033);
    solid(-14, 2, 41, 3, 4, 0.2, 0x222222, false);
    this.bvh.build(boxes);
    // interactive spots (markers)
    const mk = (room: Room, label: string, x: number, z: number, act: () => void, tier = 1) => { this.spots.push({ room, label, x: O[0] + x, z: O[2] + z, act, r: 1.4, tier }); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.1, 20), new THREE.MeshBasicNodeMaterial({ color: 0xff3ea5 } as any)); m.position.set(O[0] + x, 0.06, O[2] + z); s.add(m); };
    mk('living', 'Exit to the street', 8, 11, () => this.exit()); mk('living', 'Garage', 15, 6, () => this.goRoom('garage')); mk('living', 'Range (basement)', 1, 6, () => this.goRoom('range'));
    mk('living', 'Computer: upgrades + car catalogue', 12, 4, () => this.openComputer()); mk('living', 'Wardrobe', 14, 9, () => this.openWardrobe(), 3); mk('living', 'Bed: save', 3, 4, () => { this.g.saveNow(); });
    mk('garage', 'Back to the house', 50, 21, () => this.goRoom('living')); mk('garage', 'Garage: drive out / customise', 50, 11, () => this.openGarage());
    mk('range', 'Back upstairs', -14, 42, () => this.goRoom('living')); mk('range', 'Range console', -10, 42, () => this.openRange());
  }
  async enter() {
    const g = this.g; const pl: any = g.registry.get('player'); const wanted: any = g.registry.get('wanted');
    if (wanted.stars > 0) { g.toast('Lose the heat before you go home.'); return; } if (this.inside) return;
    await this.fadeTo(1); if (pl.state !== 'foot') pl.exitVehicleNow(true);
    this.inside = true; g.scene = this.interior; this.interior.add(pl.model); (g as any).activeBVH = this.bvh; g.render.buildPipeline(); g.events.emit('modifier', { id: 'safehouse', on: true });
    this.refreshGarage(); this.goRoom('living', false); this.applyTierLook(); g.saveNow(true); g.events.emit('enteredSafehouse');
    await this.fadeTo(0);
  }
  async exit() {
    const g = this.g; const pl: any = g.registry.get('player'); if (!this.inside) return; this.endRange(); this.closePanel();
    await this.fadeTo(1); this.inside = false; g.scene = g.world; g.world.add(pl.model); (g as any).activeBVH = null; g.render.buildPipeline(); g.events.emit('modifier', { id: 'safehouse', on: false });
    pl.teleport(this.door[0], 0.5, this.door[1]); await this.fadeTo(0); g.events.emit('exitedSafehouse');
  }
  goRoom(r: Room, fade = true) { const pl: any = this.g.registry.get('player'); const go = () => { this.room = r; const sp = ROOMS[r].spawn; pl.teleport(O[0] + sp[0], 0.3, O[2] + sp[1]); if (r !== 'range') this.endRange(); if (r === 'range') this.startPractice(); }; if (fade) this.fadeTo(1).then(() => { go(); this.fadeTo(0); }); else go(); }
  fadeTo(v: number) { this.fade.style.opacity = String(v); return new Promise<void>(res => setTimeout(res, this.g.debug.testing ? 0 : 380)); }
  applyTierLook() { for (const l of this.showroom) (l as any).intensity = this.tier.showroom ? 400 : 0; }
  // ---------- garage ----------
  refreshGarage() {
    for (const b of this.bays) b.clear(); const cars = this.g.state.ownedVehicles;
    cars.forEach((c: any, i: number) => { if (i >= this.bays.length) return; const vis = buildCar(MODELS[c.model].profile, c.mods.paint, MODELS[c.model].extras || []); this.applyModsToVisual(vis, c.mods); this.bays[i].add(vis.root); });
  }
  applyModsToVisual(vis: any, m: Mods) {
    const p = vis.paint; p.color.setHex(m.paint); const f = CUSTOM.finishes[m.finish] || CUSTOM.finishes.metallic; p.roughness = f.roughness; p.metalness = f.metalness; p.clearcoat = f.clearcoat; if ('iridescence' in p) p.iridescence = f.iridescence || 0;
    vis.root.traverse((o: any) => { if (!o.isMesh) return; const n = o.material; if (n?.metalness > 0.85 && n?.roughness < 0.3 && o.geometry.type === 'CylinderGeometry') { if (!o.userData.own) { o.material = n.clone(); o.userData.own = true; } o.material.color.setHex(WHEEL_STYLES[m.wheels % 8]); } if (n?.color && n.color.getHex() === 0x0b1018 && o.geometry.type === 'ExtrudeGeometry') { if (!o.userData.own) { o.material = n.clone(); o.userData.own = true; } o.material.color.setScalar(0.25 - CUSTOM.tints[m.tint] * 0.22); } });
    for (const part of ['bumperF', 'bumperR']) { const o = vis.parts[part]; if (o?.material) { if (!o.userData.own) { o.material = o.material.clone(); o.userData.own = true; } o.material.color.setHex(m.paint2); } }
    const old = vis.root.getObjectByName('underglow'); if (old) vis.root.remove(old); const ug = CUSTOM.underglow[m.underglow];
    if (ug) { const gl = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 3.8).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ color: ug, transparent: true, opacity: 0.7 } as any)); gl.position.y = 0.05; gl.name = 'underglow'; const l = new THREE.PointLight(ug, 15, 6, 2); l.position.y = 0.2; gl.add(l); vis.root.add(gl); }
  }
  /** Drive a car into the outside garage marker to store it. */
  storeVehicle(v: Vehicle) {
    const g = this.g; const cars = g.state.ownedVehicles; if (cars.length >= this.tier.garage) { g.toast('Garage full (' + this.tier.garage + ' cars). Upgrade the safehouse for more.'); return false; }
    const mods: Mods = (v as any).mods || defaultMods(v.paint); cars.push({ model: v.model.id, mods, health: v.health }); const pl: any = g.registry.get('player'); pl.exitVehicleNow(false); (g.registry.get('vehicles') as any).remove(v);
    g.toast(v.model.name + ' stored in the garage'); g.events.emit('carStored', { model: v.model.id }); g.saveNow(true); return true;
  }
  /** Spawn a stored car outside with its customisation and put the player in it. */
  async driveOut(i: number) {
    const g = this.g; const c = g.state.ownedVehicles[i]; if (!c) return null; await this.exit(); g.state.ownedVehicles.splice(i, 1);
    const vs: any = g.registry.get('vehicles'); const v = vs.spawn(c.model, new THREE.Vector3(this.garageDoor[0], 0.3, this.garageDoor[1]), 0, c.mods.paint); this.applyMods(v, c.mods); v.health = c.health ?? 1000; v.locked = false; v.owned = true;
    const pl: any = g.registry.get('player'); pl.seat(v); pl.vehicle = v; g.events.emit('carRetrieved', { model: c.model }); return v;
  }
  applyMods(v: any, m: Mods) {
    v.mods = { ...m }; this.applyModsToVisual(v.vis, m); const base = MODELS[v.model.id].handling; const P = CUSTOM.perf;
    v.handling = { ...base, power: base.power * P.engine[m.engine], brake: base.brake * P.brakes[m.brakes], suspension: base.suspension * P.suspension[m.suspension], grip: base.grip * P.tyres[m.tyres] };
    for (let k = 0; k < 4; k++) { v.ctrl.setWheelSuspensionStiffness(k, v.handling.suspension); v.ctrl.setWheelFrictionSlip(k, v.handling.grip); }
  }
  buyCar(id: string) { const g = this.g; const m = MODELS[id]; if (!m || !CATALOGUE.includes(id)) return 'not for sale'; if (g.state.ownedVehicles.length >= this.tier.garage) return 'garage full'; if (g.state.cash < m.value) return 'not enough cash'; g.state.cash -= m.value; g.state.ownedVehicles.push({ model: id, mods: defaultMods(m.paints[0]), health: 1000 }); if (this.inside) this.refreshGarage(); g.events.emit('cashChanged', g.state.cash); return 'delivered'; }
  buyTier(t: number) { const g = this.g; const T = TIERS[t]; if (!T || t !== g.state.safehouseTier + 1) return 'not available'; if (g.state.cash < T.price) return 'not enough cash'; g.state.cash -= T.price; g.state.safehouseTier = t; this.applyTierLook(); g.events.emit('tierChanged', t); g.saveNow(true); return 'tier ' + t; }
  // ---------- panels ----------
  openPanel(title: string, body: HTMLElement) { this.closePanel(); try { document.exitPointerLock?.(); } catch {} this.panel = h('div', { class: 'screen dim' }, h('div', { class: 'panel' }, h('h2', {}, title), body, h('div', { style: 'margin-top:14px;text-align:right' }, h('button', { class: 'btn', onclick: () => this.closePanel() }, 'Close')))); document.getElementById('ui')!.append(this.panel); this.g.input.enabled = false; }
  closePanel() { this.panel?.remove(); this.panel = null; this.g.input.enabled = true; if (this.ttCar) { this.turntable.remove(this.ttCar.root); this.ttCar = null; } }
  btn(label: string, fn: () => void, disabled = false) { const b = h('button', { class: 'btn', style: 'padding:5px 10px;font-size:12px', ...(disabled ? { disabled: '' } : {}) }, label); b.onclick = fn; return b; }
  openComputer() {
    const g = this.g; const body = h('div'); const render = () => { body.replaceChildren(
      h('div', { class: 'row' }, h('b', {}, 'Cash $' + Math.floor(g.state.cash).toLocaleString()), h('span', {}, 'Tier ' + g.state.safehouseTier + ' · garage ' + g.state.ownedVehicles.length + '/' + this.tier.garage)),
      ...[2, 3].map(t => h('div', { class: 'row' }, h('span', {}, 'Tier ' + t + ': ' + TIERS[t]!.garage + ' cars, ' + (t === 2 ? 'full range' : 'range challenges, wardrobe, showroom lights')), this.btn(g.state.safehouseTier >= t ? 'Owned' : '$' + TIERS[t]!.price.toLocaleString(), () => { const r = this.buyTier(t); g.toast(r); render(); }, g.state.safehouseTier >= t))),
      h('div', { style: 'margin-top:10px;font-weight:800' }, 'Car catalogue (delivered to the garage)'),
      ...CATALOGUE.map(id => h('div', { class: 'row' }, h('span', {}, MODELS[id].name + ' · ' + MODELS[id].cls), this.btn('$' + MODELS[id].value.toLocaleString(), () => { g.toast(this.buyCar(id)); render(); })))); };
    render(); this.openPanel('Home computer', body);
  }
  openWardrobe() { const g = this.g; if (!this.tier.wardrobe) { g.toast('The wardrobe comes with tier 3'); return; } const pl: any = g.registry.get('player'); const body = h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, PLAYER.outfits.map((c, i) => { const b = this.btn('Outfit ' + (i + 1), () => { g.state.player.outfit = i; pl.applyOutfit(i); }); b.style.background = '#' + c.toString(16).padStart(6, '0'); b.style.color = '#000'; return b; })); this.openPanel('Wardrobe', body); }
  openGarage() {
    const g = this.g; const body = h('div'); const cars = g.state.ownedVehicles;
    const render = () => body.replaceChildren(...(cars.length ? cars.map((c: any, i: number) => h('div', { class: 'row' }, h('span', {}, MODELS[c.model].name + ' · health ' + Math.round((c.health ?? 1000) / 10) + '%'), h('span', {}, this.btn('Customise', () => this.openCustomise(i)), ' ', this.btn('Drive out', () => { this.closePanel(); this.driveOut(i); })))) : [h('div', {}, 'No cars yet. Drive one into the garage door outside, or buy one on the computer.')]));
    render(); this.openPanel('Garage', body);
  }
  openCustomise(i: number) {
    const g = this.g; const c = g.state.ownedVehicles[i]; const m: Mods = c.mods; const P = CUSTOM.prices;
    if (this.ttCar) this.turntable.remove(this.ttCar.root); this.ttCar = buildCar(MODELS[c.model].profile, m.paint, MODELS[c.model].extras || []); this.ttCar.root.position.y = 0.08; this.turntable.add(this.ttCar.root); this.applyModsToVisual(this.ttCar, m);
    const pl: any = g.registry.get('player'); pl.teleport(O[0] + 50, 0.3, O[2] + 21.5); const cam: any = g.registry.get('camera'); cam.pose = { p: new THREE.Vector3(O[0] + 56, 3, O[2] + 22), l: new THREE.Vector3(O[0] + 50, 0.8, O[2] + 15) };
    const charge = (cost: number) => { if (g.state.cash < cost) { g.toast('Not enough cash'); return false; } g.state.cash -= cost; return true; };
    const set = (k: keyof Mods, v: any, cost: number) => { if ((m as any)[k] === v) return; if (!charge(cost)) return; (m as any)[k] = v; this.applyModsToVisual(this.ttCar, m); render(); };
    const sw = (col: number, on: () => void) => { const b = h('button', { class: 'btn', style: 'width:26px;height:26px;padding:0;background:#' + col.toString(16).padStart(6, '0') }); b.onclick = on; return b; };
    const body = h('div');
    const render = () => body.replaceChildren(
      h('div', { class: 'row' }, h('b', {}, MODELS[c.model].name), h('span', {}, 'Cash $' + Math.floor(g.state.cash).toLocaleString())),
      h('div', { class: 'row' }, h('span', {}, 'Primary paint ($' + P.paint + ')'), h('span', { style: 'display:flex;gap:4px;flex-wrap:wrap;max-width:360px' }, CUSTOM.paints.map(col => sw(col, () => set('paint', col, P.paint))))),
      h('div', { class: 'row' }, h('span', {}, 'Secondary paint ($' + P.paint + ')'), h('span', { style: 'display:flex;gap:4px;flex-wrap:wrap;max-width:360px' }, CUSTOM.paints.map(col => sw(col, () => set('paint2', col, P.paint))))),
      h('div', { class: 'row' }, h('span', {}, 'Finish ($' + P.finish + ')'), h('span', {}, Object.keys(CUSTOM.finishes).map(f => this.btn(f + (m.finish === f ? ' ✓' : ''), () => set('finish', f, P.finish))))),
      h('div', { class: 'row' }, h('span', {}, 'Wheels ($' + P.wheels + ')'), h('span', {}, Array.from({ length: 8 }, (_, k) => this.btn(String(k + 1) + (m.wheels === k ? '✓' : ''), () => set('wheels', k, P.wheels))))),
      h('div', { class: 'row' }, h('span', {}, 'Window tint ($' + P.tint + ')'), h('span', {}, ['None', 'Light', 'Dark', 'Limo'].map((t, k) => this.btn(t + (m.tint === k ? ' ✓' : ''), () => set('tint', k, P.tint))))),
      ...(['engine', 'brakes', 'suspension', 'tyres'] as const).map(k => h('div', { class: 'row' }, h('span', {}, k[0].toUpperCase() + k.slice(1)), h('span', {}, [0, 1, 2, 3].map(l => this.btn(l === 0 ? 'Stock' : 'Lv ' + l + (l > (m as any)[k] ? ' $' + P.perf[l] : '') + ((m as any)[k] === l ? ' ✓' : ''), () => set(k, l, P.perf[l])))))),
      h('div', { class: 'row' }, h('span', {}, 'Neon underglow ($' + P.underglow + ')'), h('span', {}, ['Off', 'Pink', 'Cyan', 'Orange'].map((t, k) => this.btn(t + (m.underglow === k ? ' ✓' : ''), () => set('underglow', k, k ? P.underglow : 0))))));
    render(); this.openPanel('Customise', body);
    const close = this.closePanel.bind(this); this.closePanel = () => { close(); cam.pose = null; this.closePanel = close; this.refreshGarage(); };
  }
  // ---------- range ----------
  openRange() {
    const g = this.g; const body = h('div'); const tier = this.tier;
    body.append(h('div', { class: 'row' }, h('span', {}, 'Free practice: infinite ammo, ' + (tier.range === 'pistol' ? 'pistol lane only (tier 2 unlocks the full range)' : 'every lane')), this.btn('Practice', () => { this.closePanel(); this.startPractice(); })));
    for (const ch of CHALLENGES) { const top = (g.state.rangeScores[ch.id] || []).slice(0, 3).map((s: any) => s.score).join(' · '); body.append(h('div', { class: 'row' }, h('span', {}, ch.name + (top ? ' · best ' + top : '')), this.btn(tier.challenges ? 'Start' : 'Tier 3', () => { this.closePanel(); this.startChallenge(ch); }, !tier.challenges))); }
    this.openPanel('Shooting range', body);
  }
  laneSpot(ch: RangeChallenge | null) { const r = ROOMS.range; if (ch?.lane === 'rifle') return [O[0] + r.x0 + 4 + RANGE.lanes * 4 + 2, O[2] + 48 + 20 + this.rng() * 80]; if (ch?.lane === 'pit') return [O[0] - 34 + (this.rng() - 0.5) * 8, O[2] + 112 + this.rng() * 14]; const lane = this.tier.range === 'pistol' && !ch ? 0 : Math.floor(this.rng() * RANGE.lanes); return [O[0] + r.x0 + 6 + lane * 4, O[2] + 50 + this.rng() * (RANGE.laneLen - 10)]; }
  startPractice() { this.endRange(); this.range = { ch: null, practice: true, t: 0, hits: 0, heads: 0, shots: 0, spawned: 0, targets: [] }; (this.g.registry.get('combat') as any).infiniteAmmo = true; }
  startChallenge(ch: RangeChallenge, beat: Challenge | null = null) {
    const g = this.g; if (!this.inside) { this.inside = true; g.scene = this.interior; this.interior.add((g.registry.get('player') as any).model); (g as any).activeBVH = this.bvh; g.render.buildPipeline(); }
    this.endRange(); this.room = 'range'; const pl: any = g.registry.get('player'); pl.teleport(O[0] + (ch.lane === 'rifle' ? 2 : ch.lane === 'pit' ? -34 : -24), 0.3, O[2] + (ch.lane === 'pit' ? 100 : 44)); const cam: any = g.registry.get('camera'); cam.yaw = Math.PI; cam.pitch = -0.05;
    const combat: any = g.registry.get('combat'); combat.give(ch.weapon, 0); if (!g.state.weapons[ch.weapon]) g.state.weapons[ch.weapon] = { ammo: 0, mag: 0 }; combat.equip(ch.weapon); combat.infiniteAmmo = true; const inv = g.state.weapons[ch.weapon]; inv.mag = Math.max(inv.mag, 1);
    this.range = { ch, practice: false, t: -3, hits: 0, heads: 0, shots: 0, spawned: 0, targets: [], beat }; this.lastResult = null; this.rng = mulberry32(beat?.seed ?? Math.floor(Math.random() * 1e9)); (this.range as any).seed = beat?.seed ?? Math.floor(this.rng() * 1e9);
    g.toast(ch.name + (beat ? ' · beat ' + beat.score + ' by ' + beat.tag : '') + ' · 3, 2, 1…', 3000);
  }
  endRange() { const c: any = this.g.registry.get('combat'); for (const t of this.range.targets) { this.g.scene.remove(t.d.mesh); c.dummies = c.dummies.filter((d: any) => d !== t.d); } this.range.targets = []; this.range.ch = null; this.range.practice = false; if (c) c.infiniteAmmo = false; }
  onRangeHit(e: any) { const r = this.range; if (!r.ch && !r.practice) return; r.hits++; if (e.head) r.heads++; }
  finishChallenge() {
    const g = this.g; const r = this.range; const ch = r.ch!; const score = rangeScore(r.hits, r.heads, r.shots, r.t); const medal = medalFor(ch, score);
    const list = g.state.rangeScores[ch.id] = (g.state.rangeScores[ch.id] || []); list.push({ score, time: +r.t.toFixed(2), hits: r.hits, heads: r.heads, shots: r.shots, date: new Date().toISOString().slice(0, 10), medal }); list.sort((a: any, b: any) => b.score - a.score); list.splice(10);
    const res = { id: ch.id, name: ch.name, score, medal, time: r.t, hits: r.hits, heads: r.heads, shots: r.shots, seed: (r as any).seed, beat: r.beat }; this.lastResult = res; this.endRange(); g.saveNow(true); g.events.emit('rangeResult', res); this.showResult(res); return res;
  }
  challengeLink(res: any) { const c: Challenge = { type: 'range', id: res.id, seed: res.seed, score: res.score, time: res.time, tag: (localStorage.getItem('gte:tag') || 'player'), version: this.g.version }; return challengeUrl(location.href.replace(/[?&]challenge=[^&]*/, ''), c); }
  showResult(res: any) {
    const g = this.g; const beatMsg = res.beat ? (res.score > res.beat.score ? 'You beat ' + res.beat.tag + ' (' + res.beat.score + ')!' : res.beat.tag + ' still leads with ' + res.beat.score) : '';
    const body = h('div', {}, h('div', { class: 'row' }, h('span', {}, 'Score'), h('b', {}, String(res.score))), h('div', { class: 'row' }, h('span', {}, 'Medal'), h('b', {}, res.medal)), h('div', { class: 'row' }, h('span', {}, 'Time · hits · headshots · accuracy'), h('span', {}, res.time.toFixed(1) + ' s · ' + res.hits + ' · ' + res.heads + ' · ' + Math.round(100 * res.hits / Math.max(1, res.shots)) + '%')), beatMsg ? h('div', { style: 'margin:8px 0;font-weight:800' }, beatMsg) : null,
      h('div', { style: 'display:flex;gap:8px;margin-top:10px;flex-wrap:wrap' }, this.btn('Share score (PNG)', () => this.shareCard(res, true)), this.btn(res.beat ? 'Send back' : 'Challenge a friend', () => { const url = this.challengeLink(res); navigator.clipboard?.writeText(url).catch(() => {}); g.toast('Challenge link copied'); (this as any).lastLink = url; })));
    this.openPanel(res.name, body);
  }
  /** 1200x630 PNG: logo, challenge, score, medal, date, player tag. */
  shareCard(res: any, download: boolean) {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 630; const x = c.getContext('2d')!;
    const bg = x.createLinearGradient(0, 0, 1200, 630); bg.addColorStop(0, '#120a2a'); bg.addColorStop(1, '#0b2a3d'); x.fillStyle = bg; x.fillRect(0, 0, 1200, 630);
    const lg = x.createLinearGradient(60, 0, 700, 0); lg.addColorStop(0, '#ff3ea5'); lg.addColorStop(0.5, '#ff8a3d'); lg.addColorStop(1, '#22e6ff'); x.fillStyle = lg; x.font = 'italic 900 76px "Avenir Next", system-ui'; x.fillText('GRAND THEFT EVERY', 60, 120);
    x.fillStyle = '#fff'; x.font = '700 44px "Avenir Next", system-ui'; x.fillText(res.name, 60, 230); x.font = '900 150px "Avenir Next", system-ui'; x.fillText(String(res.score), 60, 400);
    const mc: Record<string, string> = { gold: '#ffd23f', silver: '#cfd8dc', bronze: '#d4895a', none: '#666' }; x.fillStyle = mc[res.medal]; x.beginPath(); x.arc(1010, 320, 120, 0, Math.PI * 2); x.fill(); x.fillStyle = '#120a2a'; x.font = '900 40px system-ui'; x.textAlign = 'center'; x.fillText(res.medal.toUpperCase(), 1010, 334); x.textAlign = 'left';
    x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '600 30px system-ui'; x.fillText(new Date().toISOString().slice(0, 10) + ' · ' + (localStorage.getItem('gte:tag') || 'player') + ' · ' + res.hits + ' hits, ' + res.heads + ' headshots, ' + res.time.toFixed(1) + ' s', 60, 560);
    const url = c.toDataURL('image/png'); if (download) { const a = document.createElement('a'); a.href = url; a.download = 'gte-' + res.id + '-' + res.score + '.png'; document.body.append(a); a.click(); a.remove(); } return url;
  }
  checkChallengeLink() {
    const tok = this.g.params.get('challenge'); if (!tok) return; const d = decodeChallenge(tok, this.g.version);
    if (typeof d === 'string') { this.g.toast(d, 6000); return; }
    if (d.type === 'range') { const ch = CHALLENGES.find(c => c.id === d.id); if (ch) setTimeout(() => this.startChallenge(ch, d), 300); }
    else { this.g.toast('Race challenge: ' + d.tag + ' finished in ' + d.time.toFixed(1) + ' s. Find the race marker to beat it.', 6000); }
  }
  // ---------- tick ----------
  fixedUpdate(dt: number) {
    const g = this.g; if (g.mode !== 'play') return; const pl: any = g.registry.get('player');
    if (!this.inside) {
      if (pl.vehicle && Math.hypot(pl.vehicle.curPos.x - this.garageDoor[0], pl.vehicle.curPos.z - this.garageDoor[1]) < 4.5 && Math.abs(pl.vehicle.speed) < 3 && !(pl.vehicle as any)._stored) { (pl.vehicle as any)._stored = true; this.storeVehicle(pl.vehicle); }
      return;
    }
    // range targets: pop up, stay 2.5 s (practice) or until hit (challenge)
    const r = this.range; const combat: any = g.registry.get('combat');
    if (r.ch || r.practice) {
      r.t += dt; if (r.t < 0) return;
      for (const t of r.targets) { t.t -= dt; if (t.d.log.length && !t.d.counted) { t.d.counted = true; this.onRangeHit({ head: t.d.log.some((x: any) => x.head) }); t.t = 0; } }
      const gone = r.targets.filter(t => t.t <= 0); for (const t of gone) { g.scene.remove(t.d.mesh); combat.dummies = combat.dummies.filter((d: any) => d !== t.d); } r.targets = r.targets.filter(t => t.t > 0);
      const need = r.ch ? r.ch.targets : Infinity;
      if (r.targets.length === 0 && r.spawned < need) { const [x, z] = this.laneSpot(r.ch); const d = combat.spawnDummy(x, z); d.mesh.material.color.setHex(0xff3ea5); r.targets.push({ d, t: r.ch ? 4 : 2.5 }); r.spawned++; }
      if (r.ch && r.spawned >= need && r.targets.length === 0) this.finishChallenge();
    }
  }
  update(dt: number) {
    const g = this.g; const pl: any = g.registry.get('player'); if (g.mode !== 'play' || !pl) return;
    this.markerOut.rotation.y += dt; this.turntable.rotation.y += dt * 0.4;
    if (!this.inside) { if (pl.state === 'foot' && Math.hypot(pl.cur.x - this.door[0], pl.cur.z - this.door[1]) < 1.8) { g.ui.hint('Safehouse ' + g.ui.key('interact')); if (g.input.pressed('interact')) { g.input.consume('interact'); this.enter(); } } return; }
    if (this.panel) return; const sp = this.spots.find(s => s.room === this.room && Math.hypot(pl.cur.x - s.x, pl.cur.z - s.z) < (s.r || 1.4));
    if (sp) { g.ui.hint(sp.label + ' ' + g.ui.key('interact')); if (g.input.pressed('interact')) { g.input.consume('interact'); sp.act(); } } else if (this.range.ch) g.ui.hint(this.range.ch.name + ' · ' + this.range.spawned + '/' + this.range.ch.targets + ' · ' + Math.max(0, this.range.t).toFixed(1) + ' s');
  }
  save() { return null; }
}
