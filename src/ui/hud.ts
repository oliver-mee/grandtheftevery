import * as THREE from 'three/webgpu';
import type { Game } from '../core/game';
import type { System } from '../core/registry';
import { WEAPONS } from '../data/weapons';
import { h } from './ui';
import { minimapRotation, arrowRotation } from './minimap-math';
const _fw = new THREE.Vector3();

/** HUD (PRD §5.13): health/armour arc, cash, heat stars, weapon + ammo, speed, rotating minimap with search area. Fades after 5 s idle. */
export class HudSystem implements System {
  id = 'hud'; deps = ['player', 'world'];
  g!: Game; el!: HTMLElement; arc!: SVGCircleElement; armArc!: SVGCircleElement; cash!: HTMLElement; stars!: HTMLElement; weap!: HTMLElement; speed!: HTMLElement; map!: HTMLCanvasElement; slow!: HTMLElement;
  idle = 0; last = ''; t = 0;
  init(g: Game) {
    this.g = g;
    const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('width', '64'); svg.setAttribute('height', '64'); svg.setAttribute('viewBox', '0 0 64 64');
    const mk = (r: number, col: string, w: number) => { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', '32'); c.setAttribute('cy', '32'); c.setAttribute('r', String(r)); c.setAttribute('fill', 'none'); c.setAttribute('stroke', col); c.setAttribute('stroke-width', String(w)); c.setAttribute('stroke-linecap', 'round'); c.setAttribute('transform', 'rotate(-90 32 32)'); svg.append(c); return c; };
    mk(26, 'rgba(255,255,255,.12)', 6); this.arc = mk(26, '#3ddc84', 6); this.armArc = mk(19, '#22e6ff', 4);
    this.cash = h('div', { style: 'font:900 26px/1 "Avenir Next",system-ui;color:#3ddc84;text-shadow:0 2px 6px #000' }, '$0');
    this.stars = h('div', { style: 'font-size:24px;letter-spacing:2px;text-shadow:0 2px 6px #000' });
    this.weap = h('div', { style: 'font:700 14px/1.2 "Avenir Next",system-ui;text-align:right;text-shadow:0 2px 6px #000' });
    this.slow = h('div', { style: 'height:4px;width:120px;background:rgba(255,255,255,.15);border-radius:4px;overflow:hidden;margin-left:auto' }, h('div', { style: 'height:100%;width:0;background:linear-gradient(90deg,#ff3ea5,#22e6ff)' }));
    this.el = h('div', { id: 'hud', style: 'position:absolute;right:18px;top:16px;display:flex;flex-direction:column;align-items:flex-end;gap:6px;transition:opacity .6s;pointer-events:none' }, h('div', { style: 'display:flex;align-items:center;gap:10px' }, this.cash, svg), this.stars, this.weap, this.slow);
    this.speed = h('div', { id: 'hud-speed', style: 'position:absolute;right:24px;bottom:22px;font:900 italic 40px/1 "Avenir Next",system-ui;text-shadow:0 2px 8px #000;pointer-events:none;display:none' });
    this.map = h('canvas', { id: 'minimap', width: 190, height: 190, style: 'position:absolute;left:18px;bottom:18px;width:190px;height:190px;border-radius:50%;border:2px solid rgba(255,255,255,.25);background:rgba(7,8,26,.7);pointer-events:none;transition:opacity .6s' }) as HTMLCanvasElement;
    document.getElementById('ui')!.append(this.el, this.speed, this.map);
    g.events.on('title', () => this.show(false)); g.events.on('gameStarted', () => this.show(true));
    this.show(false);
  }
  show(on: boolean) { for (const e of [this.el, this.map, this.speed]) e.style.visibility = on ? 'visible' : 'hidden'; }
  update(dt: number) {
    const g = this.g; if (g.mode !== 'play' && g.mode !== 'pause') { this.show(false); return; } this.show(true);
    const s = g.state; const p = s.player; const C = 2 * Math.PI * 26, CA = 2 * Math.PI * 19;
    this.arc.setAttribute('stroke-dasharray', (C * Math.max(0, p.health) / 100) + ' ' + C); this.arc.setAttribute('stroke', p.health > 30 ? '#3ddc84' : '#ff2d55');
    this.armArc.setAttribute('stroke-dasharray', (CA * p.armour / 100) + ' ' + CA);
    this.cash.textContent = '$' + Math.floor(s.cash).toLocaleString();
    const w: any = g.registry.get('wanted'); const stars = w?.stars || 0; const flash = w && !w.seen && w.unseenT > 0 && Math.floor(performance.now() / 300) % 2;
    this.stars.innerHTML = [0, 1, 2, 3, 4].map(i => '<span style="color:' + (i < stars ? (flash ? '#ffffff88' : '#ffd23f') : 'rgba(255,255,255,.18)') + '">★</span>').join('');
    const c: any = g.registry.get('combat'); if (c) { const wd = WEAPONS[c.current]; const inv = s.weapons[c.current]; this.weap.textContent = wd.name + (wd.mag ? '  ' + (inv?.mag ?? 0) + ' / ' + (inv?.ammo ?? 0) : '') + (c.reloading > 0 ? '  reloading' : ''); (this.slow.firstChild as HTMLElement).style.width = Math.round(c.slowmoMeter * 100) + '%'; }
    const pl: any = g.registry.get('player'); if (pl?.vehicle) { this.speed.style.display = ''; this.speed.textContent = Math.round(Math.abs(pl.vehicle.speed) * 3.6) + ' km/h'; } else this.speed.style.display = 'none';
    // fade after 5 s idle (stays up while wanted or hurt)
    const sig = [Math.round(p.health), p.armour, Math.floor(s.cash), stars, c?.current, s.weapons[c?.current]?.mag].join('|'); const inp = g.input;
    if (sig !== this.last || inp.move.x || inp.move.y || inp.down('aim') || inp.down('fire')) { this.idle = 0; this.last = sig; } else this.idle += dt;
    const op = this.idle > 5 && stars === 0 && p.health > 50 ? '0.15' : '1'; this.el.style.opacity = op;
    this.t -= dt; if (this.t <= 0) { this.t = 1 / 30; this.drawMap(); }
  }
  lastRot = 0; lastArrow = 0;
  drawMap() {
    const g = this.g; const ctx = this.map.getContext('2d')!; const W = 190, R = 95, S = 0.32; const wld: any = g.registry.get('world'); const pl: any = g.registry.get('player'); const cam: any = g.registry.get('camera');
    if (!wld || !pl) return; const px = pl.position.x, pz = pl.position.z; const driving = !!pl.vehicle && (cam?.mode === 'car' || cam?.mode === 'carFP'); const q = pl.vehicle?.vis?.root?.quaternion; const fw = q ? _fw.set(0, 0, 1).applyQuaternion(q) : null; const heading = fw ? Math.atan2(fw.x, fw.z) : 0;
    const rot = this.lastRot = minimapRotation(driving, cam?.yaw ?? 0, heading, cam?.carYawOff ?? 0);
    ctx.save(); ctx.clearRect(0, 0, W, W); ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = 'rgba(16,40,60,.85)'; ctx.fillRect(0, 0, W, W);
    ctx.translate(R, R); ctx.rotate(rot); ctx.scale(S, S); ctx.translate(-px, -pz);
    ctx.fillStyle = 'rgba(70,70,90,.9)'; for (const b of wld.city.blocks) { if (Math.abs(b.x0 - px) > 400 && Math.abs(b.x1 - px) > 400) continue; if (Math.abs(b.z0 - pz) > 400 && Math.abs(b.z1 - pz) > 400) continue; ctx.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); }
    ctx.strokeStyle = 'rgba(230,230,240,.85)'; for (const l of wld.city.links) { const a = wld.city.nodes[l.a], b = wld.city.nodes[l.b]; if (Math.min(Math.abs(a.x - px), Math.abs(b.x - px)) > 400 || Math.min(Math.abs(a.z - pz), Math.abs(b.z - pz)) > 400) continue; ctx.lineWidth = l.width; ctx.beginPath(); ctx.moveTo(a.x, a.z); ctx.lineTo(b.x, b.z); ctx.stroke(); }
    const w: any = g.registry.get('wanted');
    if (w) {
      if (w.stars > 0 && !w.seen) { ctx.fillStyle = 'rgba(255,60,80,.18)'; ctx.strokeStyle = 'rgba(255,60,80,.7)'; ctx.lineWidth = 3 / S; ctx.beginPath(); ctx.arc(w.lastSeen.x, w.lastSeen.z, w.searchR, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      const icon: Record<string, [string, string]> = { hospital: ['+', '#ffffff'], police: ['★', '#2f7cff'], respray: ['R', '#3ddc84'], gunstore: ['G', '#ff8a3d'], store: ['$', '#ffd23f'] };
      ctx.font = 'bold ' + (16 / S) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const pl2 of w.places) { const [ch, col] = icon[pl2.kind]; ctx.save(); ctx.translate(pl2.door[0], pl2.door[1]); ctx.rotate(-rot); ctx.fillStyle = col; ctx.fillText(ch, 0, 0); ctx.restore(); }
      const blink = Math.floor(performance.now() / 250) % 2; for (const c of w.cops) if (c.hp > 0 && !c.inCar) { ctx.fillStyle = blink ? '#ff2d55' : '#2f7cff'; ctx.beginPath(); ctx.arc(c.pos.x, c.pos.z, 5 / S, 0, Math.PI * 2); ctx.fill(); }
      for (const cc of w.cars) { ctx.fillStyle = blink ? '#2f7cff' : '#ff2d55'; ctx.fillRect(cc.veh.curPos.x - 6 / S, cc.veh.curPos.z - 6 / S, 12 / S, 12 / S); }
    }
    const job: any = g.registry.get('jobs'); job?.drawMinimap?.(ctx, S); const mp: any = g.registry.get('map'); mp?.drawMinimap?.(ctx, S); const sh: any = g.registry.get('safehouse'); if (sh?.door) { ctx.save(); ctx.translate(sh.door[0], sh.door[1]); ctx.rotate(-rot); ctx.fillStyle = '#ff3ea5'; ctx.font = 'bold ' + (18 / S) + 'px system-ui'; ctx.fillText('⌂', 0, 0); ctx.restore(); }
    ctx.restore();
    // player arrow: points the way the player (or car) faces; the map itself is heading-up
    ctx.save(); ctx.translate(R, R); ctx.rotate(this.lastArrow = arrowRotation(driving ? heading : pl.yaw, rot)); ctx.fillStyle = '#ff3ea5'; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.restore();
  }
}
