import type { Game } from '../core/game';
import { wheelZoomFactor } from './minimap-math';
import type { System } from '../core/registry';
import { shortestPath } from '../world/roadpath';
import { DISTRICTS } from '../data/city';
import { JOB_TYPES } from '../data/jobs';
import { CHALLENGES } from '../data/safehouse';
import { h } from './ui';
// @ts-ignore bundled as text
import ASSETS_MD from '../../assets/ASSETS.md';

/** Map overlay (M) with tabs, click-to-waypoint, and the GPS route drawn on the minimap (PRD §5.13). */
export class MapSystem implements System {
  id = 'map'; deps = ['world', 'player'];
  g!: Game; waypoint: [number, number] | null = null; target: [number, number] | null = null; route: [number, number][] = []; routeT = 0; el: HTMLElement | null = null; tab = 'map';
  view = { x: 0, z: 0, s: 0.22 };
  init(g: Game) {
    this.g = g;
    g.pauseGuards.push(() => { if (this.el) { this.close(); return true; } return false; });
    g.debug.action('map.waypoint', (x: number, z: number) => { this.waypoint = [+x, +z]; this.routeT = 0; this.updateRoute(); return this.route.length; });
    g.debug.action('map.open', () => { this.open(); return 'ok'; });
  }
  setTarget(t: [number, number] | null) { this.target = t; }
  fromPause = false;
  open(tab = 'map', fromPause = false) {
    if (this.el) return; const g = this.g; this.fromPause = fromPause; if (g.mode === 'play') { g.mode = 'pause'; try { document.exitPointerLock?.(); } catch {} } this.tab = tab;
    const body = h('div', { style: 'display:flex;flex-direction:column;height:100%' }); const tabs = h('div', { class: 'tabs' }); const content = h('div', { style: 'flex:1;min-height:0;overflow:auto' });
    const pages: Record<string, () => HTMLElement> = {
      map: () => this.mapCanvas(),
      save: () => { const d = h('div', { class: 'menu', style: 'margin:0;max-width:320px' }, h('button', { class: 'btn', onclick: () => g.saveNow() }, 'Save now'), h('button', { class: 'btn', onclick: () => g.exportSave() }, 'Save to File'), h('button', { class: 'btn', onclick: () => g.importSave() }, 'Load from File')); return d; },
      settings: () => { const b = h('button', { class: 'btn' }, 'Open settings'); b.onclick = () => { const fp = this.fromPause; this.el?.remove(); this.el = null; g.ui.showSettings('graphics', () => this.open('settings', fp)); }; return h('div', {}, b); },
      stats: () => { const s = g.state.stats; const rows: [string, any][] = [['Play time', Math.round(g.state.playTime / 60) + ' min'], ['Cash', '$' + Math.floor(g.state.cash).toLocaleString()], ['Jobs done', s.jobsDone || 0], ['Job earnings', '$' + (s.jobEarnings || 0).toLocaleString()], ['Cars sold', s.carsSold || 0], ['Safehouse tier', g.state.safehouseTier], ['Cars in garage', g.state.ownedVehicles.length]]; for (const c of CHALLENGES) { const top = (g.state.rangeScores[c.id] || [])[0]; if (top) rows.push([c.name + ' best', top.score]); } return h('div', {}, rows.map(([k, v]) => h('div', { class: 'row' }, h('span', {}, k), h('b', {}, String(v))))); },
      daily: () => { const jobs: any = g.registry.get('jobs'); return h('div', {}, (jobs?.board || []).map((j: any) => h('div', { class: 'row' }, h('span', {}, JOB_TYPES[j.type as keyof typeof JOB_TYPES].name + (j.daily ? ' · Daily' : '')), h('span', {}, (jobs.done.has(j.id) ? 'done · ' : '') + '$' + j.pay.toLocaleString() + (g.state.stats['daily:' + j.id] ? ' · best ' + g.state.stats['daily:' + j.id] + ' s' : ''))))); },
      credits: () => h('pre', { class: 'credits' }, String(ASSETS_MD)),
    };
    const render = (k: string) => { this.tab = k; content.replaceChildren(pages[k]()); [...tabs.children].forEach(c => c.classList.toggle('sel', (c as any).dataset.k === k)); };
    for (const [k, l] of [['map', 'Map'], ['save', 'Save & Load'], ['settings', 'Settings'], ['stats', 'Stats'], ['daily', 'Daily Jobs'], ['credits', 'Credits']]) tabs.append(h('button', { class: 'btn', 'data-k': k, onclick: () => render(k) }, l));
    body.className = 'mapbody'; content.className = 'mapcontent'; body.append(tabs, content);
    this.el = h('div', { class: 'screen dim', id: 'mapscreen' }, h('div', { class: 'panel mappanel' }, h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('h2', {}, 'Everglade Bay'), h('button', { class: 'btn', onclick: () => this.close() }, 'Close')), body));
    // pinch / ctrl+wheel anywhere over the map screen must never zoom the page (0.6.1: map zoom and page zoom happened together)
    this.el.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    document.getElementById('ui')!.append(this.el); render(tab); g.ui.focusTop();
  }
  close() { this.ro?.disconnect(); this.ro = null; this.el?.remove(); this.el = null; if (this.fromPause && this.g.mode === 'pause') { this.fromPause = false; this.g.ui.showPause(); return; } if (this.g.mode === 'pause' && !this.g.ui.open) { this.g.mode = 'play'; try { (document.getElementById('game-canvas') as any)?.requestPointerLock?.()?.catch?.(() => {}); } catch {} } }
  ro: ResizeObserver | null = null; dpr = 1;
  mapCanvas() {
    const g = this.g; const cv = h('canvas', { class: 'mapcanvas' }) as HTMLCanvasElement;
    const wrap = h('div', { class: 'mapwrap' }, cv);
    const pl: any = g.registry.get('player'); this.view.x = pl.cur.x; this.view.z = pl.cur.z;
    // the canvas fills its part of the overlay at the screen's pixel density (no fixed 1040x640 box, no scrollbar)
    const fit = () => { const d = this.dpr = Math.min(2, window.devicePixelRatio || 1); const w = Math.max(200, Math.round(wrap.clientWidth * d)), hh = Math.max(150, Math.round(wrap.clientHeight * d)); if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; } this.drawMap(cv); };
    this.ro?.disconnect(); this.ro = new ResizeObserver(fit); this.ro.observe(wrap);
    const toWorld = (px: number, pz: number) => { const s = this.view.s * this.dpr; return [(px - cv.width / 2) / s + this.view.x, (pz - cv.height / 2) / s + this.view.z]; };
    cv.onclick = (e) => { const r = cv.getBoundingClientRect(); const [x, z] = toWorld((e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height); this.waypoint = [x, z]; this.routeT = 0; this.updateRoute(); this.drawMap(cv); };
    cv.oncontextmenu = (e) => { e.preventDefault(); this.waypoint = null; this.route = []; this.drawMap(cv); };
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.view.s = Math.max(0.08, Math.min(1.2, this.view.s * wheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey))); this.drawMap(cv); }, { passive: false });
    let drag: [number, number] | null = null; cv.onmousedown = (e) => { if (e.button === 1 || e.shiftKey) drag = [e.clientX, e.clientY]; }; window.addEventListener('mouseup', () => drag = null);
    cv.onmousemove = (e) => { if (!drag) return; this.view.x -= (e.clientX - drag[0]) / this.view.s; this.view.z -= (e.clientY - drag[1]) / this.view.s; drag = [e.clientX, e.clientY]; this.drawMap(cv); };
    requestAnimationFrame(fit);
    return h('div', { class: 'maptab' }, wrap, h('div', { style: 'font-size:12px;opacity:.7;margin-top:6px' }, 'Click: set waypoint · Right-click: clear · Wheel or pinch: zoom · Shift-drag: pan'));
  }
  drawMap(cv: HTMLCanvasElement) {
    const g = this.g; const ctx = cv.getContext('2d')!; const w: any = g.registry.get('world'); const v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0d2a3d'; ctx.fillRect(0, 0, cv.width, cv.height);
    const vs = v.s * this.dpr; ctx.setTransform(vs, 0, 0, vs, cv.width / 2 - v.x * vs, cv.height / 2 - v.z * vs);
    ctx.fillStyle = '#2b3a2b'; ctx.fillRect(-3000, -1600, 1500, 3200);
    for (const b of w.city.blocks) { ctx.fillStyle = DISTRICTS[b.district as keyof typeof DISTRICTS].color + '55'; ctx.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); }
    ctx.strokeStyle = '#e8e8f0'; for (const l of w.city.links) { const a = w.city.nodes[l.a], b = w.city.nodes[l.b]; ctx.lineWidth = l.width; ctx.beginPath(); ctx.moveTo(a.x, a.z); ctx.lineTo(b.x, b.z); ctx.stroke(); }
    ctx.font = 'bold ' + (26 / v.s) + 'px system-ui'; ctx.textAlign = 'center';
    const centers: Record<string, [number, number, number]> = {}; for (const b of w.city.blocks) { const c = centers[b.district] ||= [0, 0, 0]; c[0] += (b.x0 + b.x1) / 2; c[1] += (b.z0 + b.z1) / 2; c[2]++; }
    for (const [d, c] of Object.entries(centers)) { ctx.fillStyle = DISTRICTS[d as keyof typeof DISTRICTS].color; ctx.fillText(DISTRICTS[d as keyof typeof DISTRICTS].name, c[0] / c[2], c[1] / c[2]); }
    const dot = (x: number, z: number, col: string, label?: string) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, z, 9 / v.s, 0, Math.PI * 2); ctx.fill(); if (label) { ctx.font = (13 / v.s) + 'px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(label, x, z - 14 / v.s); } };
    const wanted: any = g.registry.get('wanted'); const names: Record<string, string> = { hospital: 'Hospital', police: 'Police', respray: 'Respray', gunstore: 'Gun store', store: 'Store' }; const cols: Record<string, string> = { hospital: '#ffffff', police: '#2f7cff', respray: '#3ddc84', gunstore: '#ff8a3d', store: '#ffd23f' };
    for (const p of wanted?.places || []) dot(p.door[0], p.door[1], cols[p.kind], names[p.kind]);
    const jobs: any = g.registry.get('jobs'); if (jobs) { dot(jobs.chop[0], jobs.chop[1], '#b26bff', 'Chop shop'); for (const j of jobs.board) if (!jobs.done.has(j.id)) dot(j.x, j.z, '#' + JOB_TYPES[j.type as keyof typeof JOB_TYPES].color.toString(16).padStart(6, '0'), JOB_TYPES[j.type as keyof typeof JOB_TYPES].name + (j.daily ? ' (daily)' : '')); }
    const sh: any = g.registry.get('safehouse'); if (sh?.door) dot(sh.door[0], sh.door[1], '#ff3ea5', 'Safehouse');
    if (this.route.length) { ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 6 / v.s; ctx.beginPath(); this.route.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.stroke(); }
    if (this.waypoint) dot(this.waypoint[0], this.waypoint[1], '#ffd23f', 'Waypoint');
    const pl: any = g.registry.get('player'); dot(pl.cur.x, pl.cur.z, '#ff3ea5', 'You');
  }
  /** GPS: shortest road path from the nearest node to the target (waypoint, else active job objective). */
  updateRoute() {
    const t = this.waypoint || this.target; if (!t) { this.route = []; return; } const w: any = this.g.registry.get('world'); const pl: any = this.g.registry.get('player'); const c = w.city;
    const near = (x: number, z: number) => { let b = 0, bd = 1e18; for (const n of c.nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = n.id; } } return b; };
    const path = shortestPath(c, near(pl.cur.x, pl.cur.z), near(t[0], t[1])); this.route = [[pl.cur.x, pl.cur.z], ...path.map((i: number) => [c.nodes[i].x, c.nodes[i].z] as [number, number]), t];
  }
  drawMinimap(ctx: CanvasRenderingContext2D, S: number) {
    if (!this.route.length) return; ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5 / S; ctx.beginPath(); this.route.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.stroke();
    const t = this.waypoint || this.target; if (t) { ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(t[0], t[1], 7 / S, 0, Math.PI * 2); ctx.fill(); }
  }
  update(dt: number) {
    const g = this.g; if (g.mode === 'play' && g.input.pressed('map')) { this.open(); return; }
    if (this.el && (g.input.pressed('map'))) { this.close(); return; }
    if (this.waypoint) { const pl: any = g.registry.get('player'); if (Math.hypot(pl.cur.x - this.waypoint[0], pl.cur.z - this.waypoint[1]) < 15) { this.waypoint = null; this.route = []; g.toast('Arrived'); } }
    this.routeT -= dt; if (this.routeT <= 0) { this.routeT = 1; this.updateRoute(); }
    if (!this.waypoint && !this.target) this.route = [];
  }
}
