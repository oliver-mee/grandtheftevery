import * as THREE from 'three/webgpu';
import { dlog } from '../core/devlog';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { generateCity, CityData, Lot } from './citygen';
import { WORLD_SEED, COAST_X, CORE_HALF, CITY_NAME, LANE_W, Speed, LinkFlag, districtAt } from '../data/city';
import { makeMaterials, Materials } from '../render/materials';
import { adTexture, signTexture } from '../render/ads';
import { BRANDS, LOCAL, HQ_NAME } from '../data/brands';
import { mulberry32, RNG, range } from '../core/rng';
import type { Game } from '../core/game';
import type { System } from '../core/registry';
import type { Physics, Surface } from '../physics/physics';
import { StaticBVH } from '../physics/bvh';

const PAL: Record<string, number[]> = {
  strip: [0xffc8dd, 0xbde0fe, 0xfff1c1, 0xcdf5e0, 0xffd6a5, 0xe0c3fc, 0xf7f7f7, 0xa0e7e5],
  downtown: [0x8aa4bc, 0x6d8299, 0xa7b8c8, 0x4f6478, 0x9fb2c0, 0x7b8fa6, 0xb8c6d2, 0x5e7389],
  palmitas: [0xf4a261, 0xe9c46a, 0x2a9d8f, 0xe76f51, 0xf6bd60, 0xf28482, 0x84a59d, 0xf5cac3],
  port: [0x8d99ae, 0x6c757d, 0xadb5bd, 0x9a8c98, 0x7d8597, 0x5c677d, 0xb0a8b9, 0x8e9aaf],
  canals: [0xfefae0, 0xe9edc9, 0xfaedcd, 0xd4a373, 0xccd5ae, 0xf1e3d3, 0xffe5d9, 0xd8e2dc],
  keys: [0xfefae0, 0xe9edc9, 0xfaedcd, 0xd4a373, 0xccd5ae, 0xf1e3d3, 0xffe5d9, 0xd8e2dc],
};
const NEON = [0xff3ea5, 0x22e6ff, 0xff8a3d, 0x3ddc84, 0xb26bff];
const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

/** Instanced box batch: one draw call per material. */
class Batch {
  data: number[] = [];
  add(x: number, y: number, z: number, w: number, h: number, d: number, color = 0xffffff, yaw = 0) { this.data.push(x, y, z, w, h, d, color, yaw); return this.data.length / 8 - 1; }
  build(mat: THREE.Material, geo: THREE.BufferGeometry = unitBox, cast = true, name = '') {
    const n = this.data.length / 8; const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); mesh.count = n; mesh.name = name;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) { const o = i * 8; q.setFromAxisAngle(up, this.data[o + 7]); m.compose(p.set(this.data[o], this.data[o + 1], this.data[o + 2]), q, s.set(this.data[o + 3], this.data[o + 4], this.data[o + 5])); mesh.setMatrixAt(i, m); c.setHex(this.data[o + 6]); mesh.setColorAt(i, c); }
    mesh.castShadow = cast; mesh.receiveShadow = true; mesh.computeBoundingSphere(); return mesh;
  }
}
function quad(pos: number[], col: number[], ax: number, az: number, bx: number, bz: number, w: number, y: number, c: THREE.Color) {
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L * w / 2, nz = dx / L * w / 2;
  pos.push(ax + nx, y, az + nz, bx - nx, y, bz - nz, ax - nx, y, az - nz, ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz);
  for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
}
function geo(pos: number[], col: number[]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g; }
function palmGeometry() {
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, 1, 6).translate(0, 0.5, 0);
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) { const f = new THREE.PlaneGeometry(0.5, 0.09).translate(0.25, 0, 0); f.rotateZ(-0.35); f.rotateY((i / 7) * Math.PI * 2); f.translate(0, 1, 0); fronds.push(f); }
  return { trunk, fronds: mergeGeometries(fronds)! };
}

export interface Lamp { x: number; z: number; h: number }
export interface Prop { kind: 'lamp' | 'hydrant' | 'bench' | 'bin'; x: number; z: number; yaw: number; mesh: THREE.InstancedMesh; idx: number; broken: boolean }
export interface SignalHead { node: number; axis: 0 | 1; idx: number }
/** Half width of the widest parked car plus a hair (m). */
export const PARK_HALF_W = 1.0;
/** Lateral clearance between traffic and the parked row (m). */
export const PARK_GAP = 0.25;
export const parkingSideFor = (linkId: number) => (linkId % 2 ? 1 : -1);
/** Lane width and lateral shift for a link with parking on one side: the carriageway is the road minus the parked row and
 * a gap, centred on what is left. Without parking: standard lanes, no shift. */
export function laneLayout(width: number, lanesPerDir: number, side: number, laneW = 3.5) {
  if (!side) return { laneW, shift: 0 };
  const span = width - 2 * PARK_HALF_W - PARK_GAP; return { laneW: Math.min(laneW, span / (2 * lanesPerDir)), shift: -side * (2 * PARK_HALF_W + PARK_GAP) / 2 };
}
/** Lateral offset (right of travel) of the inner lane centre for driving from node `from` to node `to`, matching the
 * traffic sim's lane layout (laneLayout + parkSide). Undefined when the nodes are not linked. */
export function laneOffsetBetween(city: { links: { a: number; b: number; width: number; lanesAB: number }[] }, parkSide: Int8Array, from: number, to: number) {
  const i = city.links.findIndex(l => (l.a === from && l.b === to) || (l.a === to && l.b === from)); if (i < 0) return undefined;
  const l = city.links[i]; const ly = laneLayout(l.width, l.lanesAB, parkSide[i] || 0);
  return 0.5 * ly.laneW + (l.a === from ? ly.shift : -ly.shift);
}
export interface ParkedCar { model: string; x: number; z: number; yaw: number; color: number; idx: number; taken: boolean }

/** Builds Everglade Bay: roads, sidewalks, district building grammar, props, landmarks, billboards, Every HQ, water, colliders. */
export class WorldSystem implements System {
  id = 'world'; deps = ['physics'];
  city!: CityData; mats!: Materials; root = new THREE.Group();
  buildings!: THREE.InstancedMesh; bvh = new StaticBVH();
  name = CITY_NAME; lamps: Lamp[] = []; props: Prop[] = []; propGrid = new Map<string, Prop[]>();
  signals: SignalHead[] = []; signalMeshes: { red: THREE.InstancedMesh; amber: THREE.InstancedMesh; green: THREE.InstancedMesh } | null = null;
  parked: ParkedCar[] = []; parkedMeshes: Record<string, THREE.InstancedMesh[]> = {};
  lotGrid = new Map<string, Lot[]>(); billboards: THREE.Mesh[] = []; hq: THREE.Group | null = null; adTextures: THREE.Texture[] = [];
  lights: THREE.PointLight[] = []; colliderBoxes: { x: number; y: number; z: number; w: number; h: number; d: number }[] = [];
  lighthouseBeam: THREE.Object3D | null = null;
  private g!: Game; private phys!: Physics; private rng: RNG = mulberry32(1);
  init(g: Game) {
    this.g = g; this.phys = g.registry.get<Physics>('physics')!;
    const seed = Number(g.params.get('seed')) || WORLD_SEED;
    this.city = generateCity(seed); this.rng = mulberry32(seed ^ 0x5eed);
    g.state.world.seed = seed;
    this.mats = makeMaterials(g.uNight);
    this.root.name = 'world-static'; g.scene.add(this.root);
    this.buildWaterAndBeach(); this.buildRoads(); this.buildBlocks(); this.addPlazaLots(); this.buildBuildings(); this.buildPort(); this.buildProps(); this.buildPlazaFurniture(); this.buildSignals();
    this.buildBillboards(); this.buildLandmarks(); this.buildParkedCars();
    this.buildColliders();
    this.bvh.build(this.colliderBoxes.filter(b => b.h > 2));
    for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0xffd29a, 0, 26, 1.6); this.lights.push(l); g.scene.add(l); }
    g.debug.action('world.info', () => ({ lots: this.city.lots.length, lamps: this.lamps.length, props: this.props.length, parked: this.parked.length, billboards: this.billboards.length, canals: this.city.canals.length }));
  }
  // ---------- water, beach, island ----------
  buildWaterAndBeach() {
    const m = this.mats;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), m.water); water.rotation.x = -Math.PI / 2; water.position.set(0, -0.6, 0); water.name = 'water'; this.root.add(water);
    const lastX = this.city.xs[this.city.xs.length - 1];
    const beach = new THREE.Mesh(new THREE.BoxGeometry(COAST_X + 60 - (lastX + 8), 0.6, CORE_HALF * 2 + 120), m.sand); beach.position.set((lastX + 8 + COAST_X + 60) / 2, -0.3, 0); beach.receiveShadow = true; this.root.add(beach);
    const isl = new THREE.Mesh(new THREE.CylinderGeometry(260, 270, 1, 40), m.sand); isl.position.set(this.keysCenter().x, -0.5, this.keysCenter().z); isl.receiveShadow = true; this.root.add(isl);
  }
  keysCenter() { const n = this.city.nodes[this.city.nodes.length - 1]; return { x: n.x, z: CORE_HALF + 1250 }; }
  beachX() { return [this.city.xs[this.city.xs.length - 1] + 8, COAST_X + 60]; }
  // ---------- roads ----------
  buildRoads() {
    const pos: number[] = [], col: number[] = [], mp: number[] = [], mc: number[] = [];
    const asph = new THREE.Color(0x44444c), asph2 = new THREE.Color(0x4c4c54), white = new THREE.Color(0xf0f0f0), yellow = new THREE.Color(0xf2c230);
    const { nodes, links } = this.city;
    for (const l of links) {
      const a = nodes[l.a], b = nodes[l.b]; const y = 0.03;
      quad(pos, col, a.x, a.z, b.x, b.z, l.width + 0.3, y, l.speed <= Speed.Major ? asph : asph2);
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L; const inset = 12;
      if (l.speed <= Speed.Major) { for (const o of [-0.15, 0.15]) quad(mp, mc, a.x + ux * inset - uz * o, a.z + uz * inset + ux * o, b.x - ux * inset - uz * o, b.z - uz * inset + ux * o, 0.14, y + 0.01, yellow); }
      else for (let s = inset; s < L - inset - 3; s += 9) quad(mp, mc, a.x + ux * s, a.z + uz * s, a.x + ux * (s + 3), a.z + uz * (s + 3), 0.14, y + 0.01, white);
      if (l.lanesAB > 1) for (const sgn of [-1, 1]) { const o = sgn * LANE_W; for (let s = inset; s < L - inset - 3; s += 9) quad(mp, mc, a.x + ux * s - uz * o, a.z + uz * s + ux * o, a.x + ux * (s + 3) - uz * o, a.z + uz * (s + 3) + ux * o, 0.12, y + 0.01, white); }
      // zebra crossings at both ends
      for (const [n0, sg] of [[a, 1], [b, -1]] as [any, number][]) { for (let k = -l.width / 2 + 0.6; k < l.width / 2 - 0.4; k += 1.1) { const cx = n0.x + ux * sg * 10.5 - uz * k, cz = n0.z + uz * sg * 10.5 + ux * k; quad(mp, mc, cx - ux * 1.5, cz - uz * 1.5, cx + ux * 1.5, cz + uz * 1.5, 0.5, y + 0.012, white); } }
    }
    for (const n of nodes) { if (n.links.length < 2 && n.id !== nodes.length - 1) continue; const w = 18; quad(pos, col, n.x - w / 2, n.z, n.x + w / 2, n.z, w, 0.032, asph); }
    const roads = new THREE.Mesh(geo(pos, col), this.mats.asphalt); roads.receiveShadow = true; roads.name = 'roads';
    const marks = new THREE.Mesh(geo(mp, mc), this.mats.marking); marks.name = 'markings';
    this.root.add(roads, marks);
  }
  // ---------- sidewalks / blocks ----------
  buildBlocks() {
    const gs: THREE.BufferGeometry[] = [];
    const add = (x0: number, z0: number, x1: number, z1: number, c: THREE.Color) => { const w = x1 - x0, d = z1 - z0; if (w <= 0.5 || d <= 0.5) return; const g = new THREE.BoxGeometry(w, 0.68, d); g.translate((x0 + x1) / 2, -0.16, (z0 + z1) / 2); const n = g.attributes.position.count, arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); g.deleteAttribute('uv'); gs.push(g); };
    const cs = new THREE.Color(0xbdb6ab), cp = new THREE.Color(0x6f9a5a), cpl = new THREE.Color(0xd9cfc0);
    for (const b of this.city.blocks) add(b.x0, b.z0, b.x1, b.z1, b.kind === 'park' ? cp : b.kind === 'plaza' ? cpl : cs);
    // where a minor street was removed, the gap becomes a paved walkway
    for (const r of this.city.removed) { const hw = 4.2; add(Math.min(r.ax, r.bx) - (r.ax === r.bx ? hw : 0), Math.min(r.az, r.bz) - (r.az === r.bz ? hw : 0), Math.max(r.ax, r.bx) + (r.ax === r.bx ? hw : 0), Math.max(r.az, r.bz) + (r.az === r.bz ? hw : 0), cpl); }
    const m = new THREE.Mesh(mergeGeometries(gs), this.mats.sidewalk); m.receiveShadow = true; m.name = 'blocks'; this.root.add(m);
  }
  // ---------- buildings (district grammar) ----------
  buildBuildings() {
    const bodies = new Batch(), plain = new Batch(), roofs = new Batch(); const neon = NEON.map(() => new Batch());
    const r = this.rng; const hqLot = this.pickHQLot();
    for (const l of this.city.lots) {
      this.indexLot(l);
      if (l === hqLot) continue;
      const pal = PAL[l.district]; const col = pal[l.tint];
      if (l.kind === 'tower') {
        const podH = range(r, 8, 16); bodies.add(l.x, 0.18, l.z, l.w, podH, l.d, col);
        const inset1 = range(r, 2, 6), h1 = l.h * range(r, 0.62, 0.8); bodies.add(l.x, 0.18 + podH, l.z, l.w - inset1 * 2, h1 - podH, l.d - inset1 * 2, col);
        const inset2 = inset1 + range(r, 3, 7); const h2 = l.h - h1; if (l.w - inset2 * 2 > 6 && l.d - inset2 * 2 > 6) bodies.add(l.x, 0.18 + h1, l.z, l.w - inset2 * 2, h2, l.d - inset2 * 2, col);
        // crown + antenna, neon edge at night
        const cw = Math.max(4, Math.min(l.w, l.d) - inset2 * 2 - 6); plain.add(l.x, 0.18 + l.h, l.z, cw, 4, cw, 0x2b2f3a);
        if (r() < 0.6) plain.add(l.x, 0.18 + l.h + 4, l.z, 0.4, range(r, 8, 22), 0.4, 0x999999);
        if (r() < 0.5) { const ni = Math.floor(r() * NEON.length); neon[ni].add(l.x, 0.18 + h1 - 0.6, l.z, l.w - inset1 * 2 + 0.3, 0.5, l.d - inset1 * 2 + 0.3, 0xffffff); }
        this.colliderBoxes.push({ x: l.x, y: 0.18 + l.h / 2, z: l.z, w: l.w - inset1 * 2, h: l.h, d: l.d - inset1 * 2 }, { x: l.x, y: 0.18 + podH / 2, z: l.z, w: l.w, h: podH, d: l.d });
        continue;
      }
      if (l.kind === 'hotel') {
        bodies.add(l.x, 0.18, l.z, l.w, l.h, l.d, col);
        // art-deco: stepped top, horizontal eyebrow ledges, a vertical neon fin facing the street
        plain.add(l.x, 0.18 + l.h, l.z, l.w * 0.6, range(r, 2, 5), l.d * 0.6, col);
        for (let y = 4; y < l.h - 2; y += 3.4 * 2) plain.add(l.x, 0.18 + y, l.z, l.w + 0.5, 0.25, l.d + 0.5, 0xffffff);
        const ni = Math.floor(r() * NEON.length); const face = l.x + l.w / 2 + 0.3; neon[ni].add(face, 0.18 + 3, l.z, 0.35, Math.max(3, l.h - 4), 1.2, 0xffffff);
        neon[(ni + 2) % NEON.length].add(l.x, 0.18 + l.h - 0.4, l.z, l.w + 0.4, 0.35, l.d + 0.4, 0xffffff);
        this.colliderBoxes.push({ x: l.x, y: 0.18 + l.h / 2, z: l.z, w: l.w, h: l.h, d: l.d }); continue;
      }
      if (l.kind === 'house') {
        const w = Math.min(l.w, range(r, 9, 14)), d = Math.min(l.d, range(r, 8, 12)); bodies.add(l.x, 0.18, l.z, w, l.h, d, col);
        roofs.add(l.x, 0.18 + l.h, l.z, w + 0.8, range(r, 2, 3.2), d + 0.8, 0xb5533c);
        this.colliderBoxes.push({ x: l.x, y: 0.18 + l.h / 2, z: l.z, w, h: l.h, d }); continue;
      }
      if (l.kind === 'shop') {
        bodies.add(l.x, 0.18, l.z, l.w, l.h, l.d, col);
        plain.add(l.x, 0.18 + l.h, l.z, l.w + 0.2, 0.8, l.d + 0.2, col);
        // awnings on the street faces
        const aw = PAL.palmitas[(l.tint + 3) % 8]; plain.add(l.x, 0.18 + 2.8, l.z - l.d / 2 - 0.9, l.w * 0.9, 0.18, 1.8, aw); plain.add(l.x, 0.18 + 2.8, l.z + l.d / 2 + 0.9, l.w * 0.9, 0.18, 1.8, aw);
        if (r() < 0.3) { const ni = Math.floor(r() * NEON.length); neon[ni].add(l.x, 0.18 + 3.6, l.z + l.d / 2 + 0.15, l.w * 0.5, 0.6, 0.2, 0xffffff); }
        this.colliderBoxes.push({ x: l.x, y: 0.18 + l.h / 2, z: l.z, w: l.w, h: l.h, d: l.d }); continue;
      }
      // office / warehouse
      bodies.add(l.x, 0.18, l.z, l.w, l.h, l.d, col);
      plain.add(l.x, 0.18 + l.h, l.z, l.w * 0.4, 2.5, l.d * 0.4, 0x6b7280);
      this.colliderBoxes.push({ x: l.x, y: 0.18 + l.h / 2, z: l.z, w: l.w, h: l.h, d: l.d });
    }
    this.buildings = bodies.build(this.mats.building, unitBox, true, 'buildings'); this.root.add(this.buildings);
    this.root.add(plain.build(this.mats.plain, unitBox, true, 'building-details'));
    const prism = new THREE.CylinderGeometry(0, 0.72, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
    this.root.add(roofs.build(this.mats.plain, prism, true, 'roofs'));
    neon.forEach((b, i) => { if (b.data.length) this.root.add(b.build(this.mats.neon(NEON[i], 3), unitBox, false, 'neon-' + i)); });
    if (hqLot) this.buildHQ(hqLot);
  }
  pickHQLot() { let best: Lot | null = null, bd = Infinity; for (const l of this.city.lots) { if (l.district !== 'downtown' || l.w < 30 || l.d < 30) continue; const d = Math.hypot(l.x - 0, l.z + 380); if (d < bd) { bd = d; best = l; } } return best; }
  buildHQ(l: Lot) {
    const g = new THREE.Group(); g.name = 'hq'; const H = 228;
    const glass = new THREE.MeshPhysicalNodeMaterial({ color: 0x1b2a44, roughness: 0.08, metalness: 0.85 } as any);
    const w = Math.min(l.w, l.d) - 4;
    const base = new THREE.Mesh(new THREE.BoxGeometry(l.w, 14, l.d).translate(0, 7, 0), this.mats.plain); (base.material as any) = this.mats.plain;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.42, w * 0.5, H, 8, 1).translate(0, H / 2 + 14, 0), glass);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.3, w * 0.42, 18, 8, 1).translate(0, H + 14 + 9, 0), glass);
    for (const o of [base, shaft, top]) { o.castShadow = true; o.receiveShadow = true; }
    const edge = this.mats.neon(0xff3ea5, 4);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; const s = new THREE.Mesh(new THREE.BoxGeometry(0.5, H, 0.5).translate(0, H / 2 + 14, 0), edge); s.position.set(Math.cos(a) * w * 0.46, 0, Math.sin(a) * w * 0.46); g.add(s); }
    const signMat = new THREE.MeshStandardNodeMaterial({ color: 0x000000 }); const tex = signTexture(HQ_NAME, '#ff3ea5'); this.adTextures.push(tex);
    (signMat as any).emissiveMap = tex; (signMat as any).emissive = new THREE.Color(0xffffff); (signMat as any).emissiveIntensity = 2.5; signMat.name = 'hq-sign';
    for (const s of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, w * 0.175), signMat); p.position.set(Math.sin(s) * w * 0.33, H + 14 + 26, Math.cos(s) * w * 0.33); p.rotation.y = s; g.add(p); }
    g.add(base, shaft, top); g.position.set(l.x, 0.18, l.z); this.root.add(g); this.hq = g;
    this.colliderBoxes.push({ x: l.x, y: 7.18, z: l.z, w: l.w, h: 14, d: l.d }, { x: l.x, y: 0.18 + 14 + H / 2, z: l.z, w: w * 0.85, h: H, d: w * 0.85 });
  }
  indexLot(l: Lot) { const c = 40; for (let x = Math.floor((l.x - l.w / 2) / c); x <= Math.floor((l.x + l.w / 2) / c); x++) for (let z = Math.floor((l.z - l.d / 2) / c); z <= Math.floor((l.z + l.d / 2) / c); z++) { const k = x + ',' + z; let a = this.lotGrid.get(k); if (!a) this.lotGrid.set(k, (a = [])); a.push(l); } }
  /** Roof height over a point (0 if open sky). Used for rain cover. */
  roofAt(x: number, z: number) { const a = this.lotGrid.get(Math.floor(x / 40) + ',' + Math.floor(z / 40)); if (!a) return 0; for (const l of a) if (Math.abs(x - l.x) < l.w / 2 && Math.abs(z - l.z) < l.d / 2) return l.h + 0.18; return 0; }
  // ---------- port: containers + cranes ----------
  buildPort() {
    const cont = new Batch(), metal = new Batch(); const r = this.rng; const cols = [0xc0392b, 0x2471a3, 0xd68910, 0x1e8449, 0x7d3c98, 0xe5e7e9];
    for (const b of this.city.blocks) {
      if (b.district !== 'port' || b.kind !== 'built' || r() > 0.5) continue;
      for (let x = b.x0 + 6; x < b.x1 - 14; x += 14) for (let z = b.z0 + 6; z < b.z1 - 4; z += 3.2) { const n = 1 + Math.floor(r() * 3); for (let k = 0; k < n; k++) cont.add(x + 6, 0.18 + k * 2.6, z + 1.25, 12, 2.6, 2.44, cols[Math.floor(r() * cols.length)]); if (r() < 0.12) z += 6; }
    }
    // gantry cranes on the north waterfront
    const zN = -CORE_HALF - 18;
    for (let i = 0; i < 4; i++) { const x = -350 + i * 210; for (const dx of [-8, 8]) for (const dz of [-6, 6]) metal.add(x + dx, -0.6, zN + dz, 1.2, 42, 1.2, 0xd35400); metal.add(x, 40, zN, 18, 2.5, 14, 0xd35400); metal.add(x, 41, zN - 26, 3, 2, 70, 0xe67e22); }
    this.root.add(cont.build(this.mats.metal, unitBox, true, 'containers'));
    this.root.add(metal.build(this.mats.metal, unitBox, true, 'cranes'));
    // quay along the north edge
    const quay = new THREE.Mesh(new THREE.BoxGeometry(1400, 1.2, 30).translate(-0, -0.6, zN), this.mats.sidewalk); quay.receiveShadow = true; this.root.add(quay);
    this.colliderBoxes.push({ x: 0, y: -0.6, z: zN, w: 1400, h: 1.2, d: 30 });
  }
  // ---------- props: lamps, palms, hydrants, benches, bins ----------
  buildProps() {
    const r = this.rng; const { nodes, links } = this.city;
    const poles = new Batch(), heads = new Batch(), hyd = new Batch(), bench = new Batch(), bin = new Batch();
    const palmsT = new Batch(), palmsF = new Batch();
    const lampKeys: [number, number, number][] = [], hydKeys: [number, number][] = [];
    for (const l of links) {
      if (l.flags & LinkFlag.Causeway) continue;
      const a = nodes[l.a], b = nodes[l.b]; const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
      const off = l.width / 2 + 1.0; const coastal = !!(l.flags & LinkFlag.Coastal);
      for (const side of [-1, 1]) {
        for (let s = 16; s < L - 14; s += 34) {
          const x = a.x + ux * s - uz * off * side, z = a.z + uz * s + ux * off * side;
          if (coastal && side < 0) { palmsT.add(x, 0.18, z, 1, range(r, 7, 11), 1, 0x8b6b4a, r() * 6); continue; }
          lampKeys.push([x, z, Math.atan2(uz * side, -ux * side)]);
        }
        for (let s = 25 + r() * 30; s < L - 20; s += 60 + r() * 40) {
          const x = a.x + ux * s - uz * (off - 0.2) * side, z = a.z + uz * s + ux * (off - 0.2) * side; const k = r();
          if (k < 0.35) hydKeys.push([x, z]); else if (k < 0.65) bench.add(x - uz * side * 0.8, 0.18, z + ux * side * 0.8, 1.6, 0.45, 0.5, 0x6d4c33, Math.atan2(ux, uz)); else bin.add(x, 0.18, z, 0.5, 0.9, 0.5, 0x2f4f3f);
        }
      }
    }
    // palms in beach, parks, plazas, canal isles and on the keys
    const [bx0, bx1] = this.beachX(); for (let z = -CORE_HALF; z < CORE_HALF; z += range(r, 14, 26)) palmsT.add(range(r, bx0 + 6, bx1 - 30), 0, z, 1, range(r, 7, 12), 1, 0x8b6b4a, r() * 6);
    for (const b of this.city.blocks) if (b.kind === 'park' || b.kind === 'plaza' || b.district === 'canals') { const n = b.kind === 'park' ? 10 : 3; for (let i = 0; i < n; i++) palmsT.add(range(r, b.x0 + 3, b.x1 - 3), 0.18, range(r, b.z0 + 3, b.z1 - 3), 1, range(r, 6, 10), 1, 0x8b6b4a, r() * 6); }
    const kc = this.keysCenter(); for (let i = 0; i < 40; i++) { const a = r() * Math.PI * 2, d = range(r, 20, 240); palmsT.add(kc.x + Math.cos(a) * d, 0, kc.z + Math.sin(a) * d, 1, range(r, 6, 11), 1, 0x8b6b4a, r() * 6); }
    // palms: trunk scale = height; fronds sit on top
    const pg = palmGeometry();
    for (let i = 0; i < palmsT.data.length / 8; i++) { const o = i * 8; const h = palmsT.data[o + 4]; palmsF.add(palmsT.data[o], palmsT.data[o + 1] + h - 1, palmsT.data[o + 2], 5.5, 1, 5.5, 0xffffff, palmsT.data[o + 7]); palmsT.data[o + 3] = 1; palmsT.data[o + 5] = 1; }
    for (const [x, z, yaw] of lampKeys) { poles.add(x, 0.18, z, 0.16, 7.5, 0.16, 0x3a3f47); heads.add(x + Math.sin(yaw) * 1.1, 7.5, z + Math.cos(yaw) * 1.1, 0.5, 0.18, 1.6, 0xffffff, yaw); this.lamps.push({ x: x + Math.sin(yaw) * 1.1, z: z + Math.cos(yaw) * 1.1, h: 7.4 }); }
    for (const [x, z] of hydKeys) hyd.add(x, 0.18, z, 0.32, 0.75, 0.32, 0xd62828);
    const poleMesh = poles.build(this.mats.metal, unitBox, true, 'lamp-poles'); const headMesh = heads.build(this.mats.lampHead, unitBox, false, 'lamp-heads');
    const hydMesh = hyd.build(this.mats.plain, new THREE.CylinderGeometry(0.5, 0.5, 1, 8).translate(0, 0.5, 0), true, 'hydrants');
    this.root.add(poleMesh, headMesh, hydMesh, bench.build(this.mats.plain, unitBox, true, 'benches'), bin.build(this.mats.plain, unitBox, true, 'bins'));
    this.root.add(palmsT.build(this.mats.plain, pg.trunk, true, 'palm-trunks'), palmsF.build(this.mats.leaf, pg.fronds, true, 'palm-fronds'));
    lampKeys.forEach(([x, z, yaw], i) => this.addProp({ kind: 'lamp', x, z, yaw, mesh: poleMesh, idx: i, broken: false, head: headMesh } as any));
    hydKeys.forEach(([x, z], i) => this.addProp({ kind: 'hydrant', x, z, yaw: 0, mesh: hydMesh, idx: i, broken: false }));
  }
  // ---------- plazas (v0.6: the big empty square by the spawn) ----------
  /** Plaza blocks get a frame of mid-rise offices on their north and east edges (placements on the same lot grammar),
   * leaving a civic square in the middle that buildPlazaFurniture fills. Seeded, so every client gets the same city. */
  addPlazaLots() {
    const r = mulberry32(0x91a2a); const lots = this.city.lots;
    for (const b of this.city.blocks) {
      if (b.kind !== 'plaza') continue; const W = b.x1 - b.x0, D = b.z1 - b.z0; if (W < 90 || D < 90) continue;
      const depth = 30, inset = 3;
      for (let x = b.x0; x < b.x1 - 20; ) { const w = Math.min(range(r, 34, 48), b.x1 - x); if (w < 20) break; lots.push({ x: x + w / 2, z: b.z0 + inset + depth / 2, w: w - inset * 2, d: depth, h: range(r, 22, 64), district: b.district, kind: 'office', tint: Math.floor(r() * 8), yaw: 0 }); x += w; }
      for (let z = b.z0 + depth + inset * 2; z < b.z1 - 20; ) { const d = Math.min(range(r, 34, 48), b.z1 - z); if (d < 20) break; lots.push({ x: b.x1 - inset - depth / 2, z: z + d / 2, w: depth, d: d - inset * 2, h: range(r, 18, 52), district: b.district, kind: 'office', tint: Math.floor(r() * 8), yaw: 0 }); z += d; }
      (b as any).square = { x0: b.x0 + 4, z0: b.z0 + depth + inset * 2 + 2, x1: b.x1 - depth - inset * 2 - 2, z1: b.z1 - 4 };
    }
  }
  /** Civic square furniture as instanced batches (one draw call per material): paving, fountain, planters with palms,
   * kiosks with awnings, benches, lamps and bins. Colliders for everything you can walk or drive into. */
  buildPlazaFurniture() {
    const r = mulberry32(0x5a11e); const canopy = new Batch(), table = new Batch(), umbrella = new Batch(); const pave = new Batch(), stone = new Batch(), grass = new Batch(), water = new Batch(), kiosk = new Batch(), awn = new Batch(), bench = new Batch(), bin = new Batch(), poles = new Batch(), heads = new Batch(), trunks = new Batch(), fronds = new Batch();
    const col = (x: number, y: number, z: number, w: number, h: number, d: number) => this.colliderBoxes.push({ x, y, z, w, h, d });
    const palm = (x: number, z: number, y = 0.18) => { const h = range(r, 6, 10); trunks.add(x, y, z, 1, h, 1, 0x8b6b4a, r() * 6); fronds.add(x, y + h - 1, z, 5.5, 1, 5.5, 0xffffff, r() * 6); col(x, y + h / 2, z, 0.5, h, 0.5); };
    const lamp = (x: number, z: number, yaw: number) => { poles.add(x, 0.18, z, 0.16, 6.5, 0.16, 0x3a3f47); heads.add(x + Math.sin(yaw) * 0.9, 6.5, z + Math.cos(yaw) * 0.9, 0.5, 0.18, 1.4, 0xffffff, yaw); this.lamps.push({ x: x + Math.sin(yaw) * 0.9, z: z + Math.cos(yaw) * 0.9, h: 6.4 }); col(x, 3.4, z, 0.3, 6.5, 0.3); };
    let squares = 0;
    for (const b of this.city.blocks) {
      const q = (b as any).square; if (!q) continue; squares++;
      const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, W = q.x1 - q.x0, D = q.z1 - q.z0;
      // paving: a cross of light stone paths and a ring round the fountain
      pave.add(cx, 0.19, cz, W, 0.02, 6, 0xece3d3); pave.add(cx, 0.19, cz, 6, 0.02, D, 0xece3d3);
      for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; pave.add(cx + Math.cos(a) * 15, 0.195, cz + Math.sin(a) * 15, 7, 0.02, 4, 0xe2d6c2, -a); }
      // fountain: basin, rim, column, water, plus a low collider
      stone.add(cx, 0.18, cz, 20, 0.8, 20, 0xd8cdbb, Math.PI / 8); water.add(cx, 0.8, cz, 18, 0.14, 18, 0x39c8e8, Math.PI / 8); stone.add(cx, 0.18, cz, 2.2, 5.2, 2.2, 0xcfc3ae); stone.add(cx, 5.2, cz, 6, 0.6, 6, 0xcfc3ae, Math.PI / 4); water.add(cx, 5.8, cz, 5, 1.6, 5, 0x7fe3ff); col(cx, 0.6, cz, 20, 0.8, 20); col(cx, 2.3, cz, 1.6, 4.2, 1.6);
      for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2 + Math.PI / 8; bench.add(cx + Math.cos(a) * 13.5, 0.18, cz + Math.sin(a) * 11, 1.8, 0.45, 0.55, 0x6d4c33, Math.PI / 2 - a); }
      // planters (grass beds with palms) in the quadrants, sized so paving stays between them, plus shade trees
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const pw = Math.min(26, Math.max(10, W / 2 - 24)), pd = Math.min(26, Math.max(10, D / 2 - 24)); const px = cx + sx * (W / 4 + 2), pz = cz + sz * (D / 4 + 2);
        stone.add(px, 0.18, pz, pw + 0.8, 0.55, pd + 0.8, 0xbfb3a0); grass.add(px, 0.2, pz, pw, 0.56, pd, 0x5f9a52); col(px, 0.45, pz, pw + 0.8, 0.55, pd + 0.8);
        for (let i = 0; i < 4; i++) palm(px + range(r, -pw / 2 + 2, pw / 2 - 2), pz + range(r, -pd / 2 + 2, pd / 2 - 2), 0.74);
        for (let i = 0; i < 3; i++) { const tx = px + range(r, -pw / 2 + 3, pw / 2 - 3), tz = pz + range(r, -pd / 2 + 3, pd / 2 - 3), th = range(r, 3.5, 5); trunks.add(tx, 0.74, tz, 1.4, th, 1.4, 0x6b4f36, 0); canopy.add(tx, 0.74 + th + 1.6, tz, range(r, 5, 7), range(r, 4, 5.5), range(r, 5, 7), [0x4f8f46, 0x5ea24f, 0x3f7f3c][i % 3], r() * 6); col(tx, 0.74 + th / 2, tz, 0.6, th, 0.6); }
        for (const e of [-1, 1]) bench.add(px + e * (pw / 2 + 1.6), 0.18, pz, 0.55, 0.45, 1.8, 0x6d4c33, 0);
        for (const e of [-1, 1]) bench.add(px, 0.18, pz + e * (pd / 2 + 1.6), 1.8, 0.45, 0.55, 0x6d4c33, 0);
      }
      // tree-lined paths: square tree pits every 12 m on both sides of both axes (skipping the fountain and bandstand)
      for (const axis of [0, 1]) { const len = axis === 0 ? W : D; for (let t = -len / 2 + 8; t <= len / 2 - 8; t += 12) { if (Math.abs(t) < 17) continue; for (const side of [-1, 1]) {
        const tx = axis === 0 ? cx + t : cx + side * 6.5, tz = axis === 0 ? cz + side * 6.5 : cz + t; if (Math.hypot(tx - (cx + W / 4 + 2), tz - cz) < 8) continue;
        stone.add(tx, 0.18, tz, 2.6, 0.32, 2.6, 0xbfb3a0); grass.add(tx, 0.2, tz, 2.2, 0.33, 2.2, 0x4d7a3f); const th = range(r, 3.2, 4.4); trunks.add(tx, 0.5, tz, 1.3, th, 1.3, 0x6b4f36, 0); canopy.add(tx, 0.5 + th + 1.4, tz, range(r, 4.2, 5.4), range(r, 3.6, 4.6), range(r, 4.2, 5.4), [0x4f8f46, 0x5ea24f, 0x3f7f3c][(Math.abs(Math.round(t)) + side + axis) % 3], r() * 6); col(tx, 0.5 + th / 2, tz, 0.6, th, 0.6); } } }
      // cafe terrace: tables with umbrellas in front of the kiosks
      for (let i = 0; i < 10; i++) { const tx = q.x0 + 12 + (i % 2) * 5, tz = q.z0 + 10 + Math.floor(i / 2) * 9; if (tz > q.z1 - 8) break; table.add(tx, 0.18, tz, 1, 0.75, 1, 0xf4efe6); stone.add(tx, 0.18, tz, 0.08, 2.4, 0.08, 0x777777); umbrella.add(tx, 2.4, tz, 3, 0.6, 3, [0xff3ea5, 0x22e6ff, 0xff8a3d][i % 3], 0); }
      // bandstand in the south-east quadrant gap and two food trucks on the east path
      { const bx = cx + W / 4 + 2, bz = cz; stone.add(bx, 0.18, bz, 9, 0.7, 9, 0xd8cdbb, Math.PI / 8); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; stone.add(bx + Math.cos(a) * 3.8, 0.88, bz + Math.sin(a) * 3.8, 0.25, 3.2, 0.25, 0xf4efe6); } umbrella.add(bx, 4.1, bz, 10, 1.6, 10, 0xff8a3d, Math.PI / 6); col(bx, 0.53, bz, 9, 0.7, 9); }
      for (let k = 0; k < 2; k++) { const fx = cx + 9 + k * 8, fz = cz - D / 2 + 14; kiosk.add(fx, 0.5, fz, 2.4, 2.6, 5.6, [0xffd23f, 0x3ddc84][k]); awn.add(fx - 1.45, 2.2, fz, 0.5, 0.1, 4, 0xff3ea5); stone.add(fx, 0.18, fz, 2.2, 0.32, 5.2, 0x222222); col(fx, 1.6, fz, 2.4, 2.9, 5.6); }
      // kiosks along the west edge: coffee, news, tacos, juice (awnings in the city palette)
      const aw = [0xff3ea5, 0x22e6ff, 0xff8a3d, 0x3ddc84]; const kz0 = q.z0 + 12;
      for (let i = 0; i < 4 && kz0 + i * 16 < q.z1 - 10; i++) { const kx = q.x0 + 5, kz = kz0 + i * 16; kiosk.add(kx, 0.18, kz, 4.4, 3.2, 3.4, 0xf4efe6); awn.add(kx + 2.6, 2.7, kz, 1.4, 0.12, 3.8, aw[i % 4]); col(kx, 1.8, kz, 4.4, 3.2, 3.4); bin.add(kx + 3.4, 0.18, kz + 2.4, 0.5, 0.9, 0.5, 0x2f4f3f); }
      // lamps along the paths, bins at the corners
      for (let t = -1; t <= 1; t += 0.5) { if (t === 0) continue; lamp(cx + t * (W / 2 - 6), cz + 4.5, 0); lamp(cx - 4.5, cz + t * (D / 2 - 6), Math.PI / 2); }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bin.add(cx + sx * 5, 0.18, cz + sz * 5, 0.5, 0.9, 0.5, 0x2f4f3f);
    }
    if (!squares) return;
    const pg = palmGeometry(); const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 16).translate(0, 0.5, 0);
    this.root.add(pave.build(this.mats.plain, unitBox, false, 'plaza-paving'), stone.build(this.mats.plain, unitBox, true, 'plaza-stone'), grass.build(this.mats.plain, unitBox, false, 'plaza-grass'),
      water.build(this.mats.water ?? this.mats.plain, cyl, false, 'plaza-water'), kiosk.build(this.mats.plain, unitBox, true, 'plaza-kiosks'), awn.build(this.mats.plain, unitBox, true, 'plaza-awnings'),
      bench.build(this.mats.plain, unitBox, true, 'plaza-benches'), bin.build(this.mats.plain, unitBox, true, 'plaza-bins'), poles.build(this.mats.metal, unitBox, true, 'plaza-lamps'), heads.build(this.mats.lampHead, unitBox, false, 'plaza-lamp-heads'),
      trunks.build(this.mats.plain, pg.trunk, true, 'plaza-palm-trunks'), fronds.build(this.mats.leaf, pg.fronds, true, 'plaza-palm-fronds'),
      canopy.build(this.mats.leaf, new THREE.IcosahedronGeometry(0.5, 1).translate(0, 0, 0), true, 'plaza-tree-canopies'), table.build(this.mats.plain, cyl, true, 'plaza-tables'), umbrella.build(this.mats.plain, new THREE.ConeGeometry(0.5, 1, 8).translate(0, 0.5, 0), true, 'plaza-umbrellas'));
    dlog('boot', 'plazas: ' + squares + ' civic squares furnished');
  }
  addProp(p: Prop) { this.props.push(p); const k = Math.floor(p.x / 20) + ',' + Math.floor(p.z / 20); let a = this.propGrid.get(k); if (!a) this.propGrid.set(k, (a = [])); a.push(p); }
  propsNear(x: number, z: number, r: number) { const out: Prop[] = []; for (let gx = Math.floor((x - r) / 20); gx <= Math.floor((x + r) / 20); gx++) for (let gz = Math.floor((z - r) / 20); gz <= Math.floor((z + r) / 20); gz++) { const a = this.propGrid.get(gx + ',' + gz); if (a) for (const p of a) if (!p.broken && Math.hypot(p.x - x, p.z - z) < r) out.push(p); } return out; }
  // ---------- traffic signals ----------
  buildSignals() {
    const { nodes, links } = this.city; const poles = new Batch(), red = new Batch(), amber = new Batch(), green = new Batch();
    for (const n of nodes) {
      if (n.links.length < 3) continue;
      const maj = n.links.some(li => links[li].speed <= Speed.Major); if (!maj && n.links.length < 4) continue;
      for (const [cx, cz, axis] of [[1, 1, 0], [-1, -1, 0], [1, -1, 1], [-1, 1, 1]] as [number, number, 0 | 1][]) {
        const x = n.x + cx * 9.5, z = n.z + cz * 9.5; poles.add(x, 0.18, z, 0.2, 5.2, 0.2, 0x222428);
        const hx = x - cx * 1.2 * (axis === 0 ? 1 : 0), hz = z - cz * 1.2 * (axis === 1 ? 1 : 0);
        const idx = red.add(hx, 4.6, hz, 0.28, 0.28, 0.28); amber.add(hx, 4.25, hz, 0.28, 0.28, 0.28); green.add(hx, 3.9, hz, 0.28, 0.28, 0.28);
        this.signals.push({ node: n.id, axis, idx });
      }
    }
    this.root.add(poles.build(this.mats.metal, unitBox, true, 'signal-poles'));
    const R = red.build(this.mats.neon(0xff2020, 5), unitBox, false, 'sig-red'), A = amber.build(this.mats.neon(0xffaa00, 5), unitBox, false, 'sig-amber'), G = green.build(this.mats.neon(0x20ff60, 5), unitBox, false, 'sig-green');
    this.root.add(R, A, G); this.signalMeshes = { red: R, amber: A, green: G };
  }
  /** state per head: 0 red, 1 amber, 2 green */
  setSignal(i: number, state: number) {
    const s = this.signalMeshes; if (!s) return; const h = this.signals[i]; const m = new THREE.Matrix4();
    for (const [mesh, on] of [[s.red, state === 0], [s.amber, state === 1], [s.green, state === 2]] as [THREE.InstancedMesh, boolean][]) {
      mesh.getMatrixAt(h.idx, m); const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); m.decompose(p, q, sc); const k = on ? 0.28 : 0.001;
      if (Math.abs(sc.x - k) > 1e-4) { m.compose(p, q, sc.set(k, k, k)); mesh.setMatrixAt(h.idx, m); mesh.instanceMatrix.needsUpdate = true; }
    }
  }
  // ---------- billboards ----------
  buildBillboards() {
    const all = [...BRANDS, ...LOCAL]; const mats = all.map(b => { const t = adTexture(b); this.adTextures.push(t); const m = new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.5 } as any); (m as any).emissiveMap = t; (m as any).emissive = new THREE.Color(0xffffff); (m as any).emissiveIntensity = 0.25; m.name = 'ad:' + b.name; return m; });
    const r = this.rng; let k = 0; const frame = this.mats.metal;
    const place = (x: number, y: number, z: number, yaw: number, w: number) => {
      const mat = mats[k++ % mats.length]; const p = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), mat); p.position.set(x, y + w / 4, z); p.rotation.y = yaw; p.name = 'billboard'; this.billboards.push(p); this.root.add(p);
      const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, w / 2 + 0.4, 0.3), frame); back.position.copy(p.position).add(new THREE.Vector3(-Math.sin(yaw) * 0.2, 0, -Math.cos(yaw) * 0.2)); back.rotation.y = yaw; this.root.add(back);
    };
    for (const l of this.city.lots) { if ((l.district === 'strip' || l.district === 'downtown') && l.h < 60 && l.w > 18 && r() < 0.12) place(l.x, 0.18 + l.h + 1, l.z, r() < 0.5 ? Math.PI / 2 : -Math.PI / 2, 12); }
    // roadside boards along Ocean Drive, facing the road
    const lastX = this.city.xs[this.city.xs.length - 1]; for (let z = -1300; z < 1300; z += 260) place(lastX + 16, 4, z, -Math.PI / 2, 10);
  }
  // ---------- landmarks: pier, lighthouse, stadium ----------
  buildLandmarks() {
    const [, bx1] = this.beachX(); const pier = new Batch();
    pier.add(bx1 + 110, 0.4, 0, 220, 0.5, 9, 0x8a6a4a); for (let x = 0; x < 220; x += 12) for (const s of [-1, 1]) pier.add(bx1 + x, -2, s * 4, 0.5, 2.6, 0.5, 0x5a4632);
    this.root.add(pier.build(this.mats.plain, unitBox, true, 'pier')); this.colliderBoxes.push({ x: bx1 + 110, y: 0.65, z: 0, w: 220, h: 0.5, d: 9 });
    // lighthouse on a rock beside the causeway
    const cw = this.city.nodes[this.city.nodes.length - 1]; const lx = cw.x + 60, lz = CORE_HALF + 560;
    const rock = new THREE.Mesh(new THREE.CylinderGeometry(22, 26, 3, 12).translate(0, -0.6, 0), this.mats.plain); rock.position.set(lx, 0, lz); this.root.add(rock);
    const white = new THREE.MeshStandardNodeMaterial({ color: 0xf5f5f5, roughness: 0.6 }), redM = new THREE.MeshStandardNodeMaterial({ color: 0xc0392b, roughness: 0.6 });
    for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(3.2 - i * 0.25, 3.45 - i * 0.25, 4.5, 16).translate(0, 2.25 + i * 4.5, 0), i % 2 ? redM : white); s.position.set(lx, 0.9, lz); s.castShadow = true; this.root.add(s); }
    const lampM = this.mats.neon(0xfff2b0, 8); const top = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 2.2, 12), lampM); top.position.set(lx, 0.9 + 27 + 1.1, lz); this.root.add(top);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(6, 70, 16, 1, true).rotateZ(Math.PI / 2).translate(35, 0, 0), new THREE.MeshBasicNodeMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide } as any));
    beam.position.copy(top.position); this.root.add(beam); this.lighthouseBeam = beam;
    this.colliderBoxes.push({ x: lx, y: 14, z: lz, w: 6.5, h: 28, d: 6.5 }, { x: lx, y: -0.5, z: lz, w: 40, h: 1, d: 40 });
    // stadium silhouette in the west
    const sx = -1250, sz = -350; const bowl = new THREE.Mesh(new THREE.CylinderGeometry(95, 80, 26, 40, 1, true).translate(0, 13, 0), new THREE.MeshStandardNodeMaterial({ color: 0xdedede, roughness: 0.7, side: THREE.DoubleSide }));
    bowl.position.set(sx, 0.18, sz); bowl.scale.z = 0.72; bowl.castShadow = true; this.root.add(bowl);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(96, 1.2, 6, 48).rotateX(Math.PI / 2), this.mats.neon(0x22e6ff, 4)); ring.position.set(sx, 26.5, sz); ring.scale.z = 0.72; this.root.add(ring);
    this.stadium = { x: sx, z: sz };
    this.colliderBoxes.push({ x: sx, y: 13, z: sz, w: 150, h: 26, d: 110 });
  }
  stadium = { x: 0, z: 0 };
  // ---------- parked car filler (instanced, swapped for a real car when approached) ----------
  buildParkedCars() {
    const r = this.rng; const { nodes, links } = this.city; this.parkSide = new Int8Array(links.length); const byModel: Record<string, ParkedCar[]> = {};
    for (const l of links) {
      if (l.speed !== Speed.Street || (l.flags & LinkFlag.Causeway)) continue;
      const a = nodes[l.a], b = nodes[l.b]; const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
      const d = districtAt((a.x + b.x) / 2, (a.z + b.z) / 2); if (d === 'port') continue;
      // 0.6.1 narrow-street stopgap: park on one side only, flush with the kerb, and move both traffic lanes away from it
      // (traffic reads parkSide/laneW below). Two-side parking on an 8 m street overlapped the lanes by ~0.7 m.
      const side = parkingSideFor(l.id); this.parkSide[l.id] = side;
      for (let s = 18; s < L - 18; s += 9 + r() * 22) {
        if (r() < 0.55) continue;
        const off = l.width / 2 - PARK_HALF_W; const x = a.x + ux * s - uz * off * side, z = a.z + uz * s + ux * off * side;
        const pool = (d === 'strip' ? ['riptide', 'brawler', 'coastline', 'pico'] : d === 'downtown' ? ['coastline', 'mangrove', 'pico', 'cab'] : ['pico', 'coastline', 'gator', 'mangrove']);
        const model = pool[Math.floor(r() * pool.length)];
        const pc: ParkedCar = { model, x, z, yaw: Math.atan2(ux * side, uz * side), color: 0, idx: 0, taken: false };
        (byModel[model] ||= []).push(pc); this.parked.push(pc);
      }
    }
    this.parkedByModel = byModel;
  }
  parkedByModel: Record<string, ParkedCar[]> = {};
  /** per link: 0 no parking, +1 / -1 the side (in the A->B frame, +1 = the A->B lanes' kerb) with parked cars */
  parkSide = new Int8Array(0);
  // ---------- colliders: land is built from roads, junctions, blocks, beach, islands; the rest is water ----------
  buildColliders() {
    const p = this.phys; const { nodes, links } = this.city;
    const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, s: Surface, yaw = 0) => p.addStaticBox(x, y, z, hx, hy, hz, s, yaw);
    for (const l of links) { const a = nodes[l.a], b = nodes[l.b]; const L = Math.hypot(b.x - a.x, b.z - a.z); box((a.x + b.x) / 2, -0.5, (a.z + b.z) / 2, (l.width + 0.6) / 2, 0.5, L / 2, 'asphalt', Math.atan2(b.x - a.x, b.z - a.z)); }
    for (const n of nodes) box(n.x, -0.5, n.z, 10, 0.5, 10, 'asphalt');
    for (const b of this.city.blocks) { const w = b.x1 - b.x0, d = b.z1 - b.z0; if (w > 0.5 && d > 0.5) box((b.x0 + b.x1) / 2, -0.16, (b.z0 + b.z1) / 2, w / 2, 0.34, d / 2, b.kind === 'park' ? 'grass' : 'concrete'); }
    for (const r of this.city.removed) { const hw = 4.2; const x0 = Math.min(r.ax, r.bx) - (r.ax === r.bx ? hw : 0), x1 = Math.max(r.ax, r.bx) + (r.ax === r.bx ? hw : 0), z0 = Math.min(r.az, r.bz) - (r.az === r.bz ? hw : 0), z1 = Math.max(r.az, r.bz) + (r.az === r.bz ? hw : 0); box((x0 + x1) / 2, -0.16, (z0 + z1) / 2, (x1 - x0) / 2, 0.34, (z1 - z0) / 2, 'concrete'); }
    const [bx0, bx1] = this.beachX(); for (let z = -CORE_HALF - 60; z < CORE_HALF + 60; z += 400) box((bx0 + bx1) / 2, -0.5, z + 200, (bx1 - bx0) / 2, 0.5, 200, 'sand');
    const kc = this.keysCenter(); for (let x = -240; x < 240; x += 80) for (let z = -240; z < 240; z += 80) if (Math.hypot(x + 40, z + 40) < 250) box(kc.x + x + 40, -0.5, kc.z + z + 40, 40, 0.5, 40, 'sand');
    for (const b of this.colliderBoxes) box(b.x, b.y, b.z, b.w / 2, b.h / 2, b.d / 2, 'concrete');
    // sea floor catches anything that sinks
    for (let x = -4000; x < 4800; x += 800) for (let z = -4000; z < 4800; z += 800) box(x + 400, -9, z + 400, 400, 0.5, 400, 'water');
  }
  /** Is there land under (x,z)? Water elsewhere (ocean, bay, canals). Outskirts register their own land. */
  landProviders: ((x: number, z: number) => boolean)[] = [];
  isWater(x: number, z: number) {
    for (const c of this.city.canals) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return true;
    for (const f of this.landProviders) if (f(x, z)) return false;
    const [, bx1] = this.beachX(); const kc = this.keysCenter();
    if (x >= -CORE_HALF - 10 && x <= bx1 && z >= -CORE_HALF - 33 && z <= CORE_HALF + 10) return false;
    if (Math.hypot(x - kc.x, z - kc.z) < 255) return false;
    const cw = this.city.nodes[this.city.nodes.length - 1]; if (Math.abs(x - cw.x) < 9 && z > CORE_HALF && z < cw.z + 10) return false;
    return true;
  }
  update(dt: number) {
    const g = this.g; const f = g.focus; const night = g.uNight.value as number;
    // real-light budget: only the nearest street lamps get real lights at night
    if (night > 0.3) {
      const near = this.lampsNear(f.x, f.z, 120).slice(0, this.lights.length);
      this.lights.forEach((l, i) => { const lp = near[i]; if (lp) { l.position.set(lp.x, lp.h, lp.z); l.intensity = 60 * night; } else l.intensity = 0; });
    } else for (const l of this.lights) l.intensity = 0;
    if (this.lighthouseBeam) this.lighthouseBeam.rotation.y += dt * 0.8;
  }
  lampsNear(x: number, z: number, r: number) { return this.lamps.filter(l => Math.abs(l.x - x) < r && Math.abs(l.z - z) < r).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)); }
}
