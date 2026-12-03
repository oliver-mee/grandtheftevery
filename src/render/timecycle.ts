import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { Game } from '../core/game';
import type { System } from '../core/registry';
import { WEATHER, WEATHER_ORDER, TCKey, DAY_MINUTES, WEATHER_BLEND_S, REGIONS, MODIFIERS } from '../data/timecycle';
import { mulberry32 } from '../core/rng';

const ease = (t: number) => t * t * (3 - 2 * t);
function sample(keys: TCKey[], h: number): TCKey {
  let i = 0; while (i < keys.length - 2 && keys[i + 1].h <= h) i++;
  const a = keys[i], b = keys[i + 1]; const t = ease(Math.min(1, Math.max(0, (h - a.h) / Math.max(0.001, b.h - a.h))));
  const out: any = {}; for (const k in a) { const va = (a as any)[k], vb = (b as any)[k]; out[k] = Array.isArray(va) ? va.map((x: number, j: number) => x + (vb[j] - x) * t) : va + (vb - va) * t; }
  return out;
}
function mix(a: TCKey, b: TCKey, t: number): TCKey { const out: any = {}; for (const k in a) { const va = (a as any)[k], vb = (b as any)[k]; out[k] = Array.isArray(va) ? va.map((x: number, j: number) => x + (vb[j] - x) * t) : va + (vb - va) * t; } return out; }

/** Day/night + weather (PRD §4.4): 24-minute day, eased timecycle keys, smooth weather blends, rain, lightning, stars, moon. */
export class TimecycleSystem implements System {
  id = 'sky'; deps = ['world'];
  g!: Game; sky!: SkyMesh; sun!: THREE.DirectionalLight; hemi!: THREE.HemisphereLight; moon!: THREE.Mesh; stars!: THREE.Points;
  night = 0; cur!: TCKey; weather = 'clear'; target = 'clear'; blend = 1; blendDur = 30; modifiers = new Set<string>();
  flash = 0; nextFlash = 8; rng = mulberry32(7); rain!: THREE.InstancedMesh; rainN = 1400; rainPos!: Float32Array; rainOn = 0; urban = 0;
  uWet: any; uFlash: any; timeScale = 1; nextWeatherT = 240;
  private dummy = new THREE.Object3D();
  init(g: Game) {
    this.g = g;
    this.sky = new SkyMesh(); this.sky.scale.setScalar(9000); g.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true;
    const s = this.sun.shadow; s.camera.near = 1; s.camera.far = 900; Object.assign(s.camera, { left: -160, right: 160, top: 160, bottom: -160 }); s.bias = -0.0004; s.normalBias = 0.6;
    g.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x9fc7ff, 0x3a2a40, 0.8); g.scene.add(this.hemi);
    g.scene.fog = new THREE.Fog(0xd8a08a, 600, 2600);
    // moon + stars
    const mm = new THREE.MeshBasicNodeMaterial({ color: 0xdfe8ff, fog: false } as any); this.moon = new THREE.Mesh(new THREE.SphereGeometry(60, 16, 12), mm); g.scene.add(this.moon);
    const sp = new Float32Array(1500 * 3); const r = mulberry32(99); for (let i = 0; i < 1500; i++) { const u = r() * 2 - 1, th = r() * Math.PI * 2, y = Math.abs(u); const rr = Math.sqrt(1 - y * y); sp[i * 3] = Math.cos(th) * rr * 7000; sp[i * 3 + 1] = y * 7000 + 200; sp[i * 3 + 2] = Math.sin(th) * rr * 7000; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsNodeMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false } as any)); g.scene.add(this.stars);
    // rain streaks around the camera
    const rg = new THREE.BoxGeometry(0.015, 0.9, 0.015);
    const rm = new THREE.MeshBasicNodeMaterial({ color: 0xaad8ff, transparent: true, opacity: 0.35, fog: false } as any);
    this.rain = new THREE.InstancedMesh(rg, rm, this.rainN); this.rain.frustumCulled = false; this.rain.count = 0; g.scene.add(this.rain);
    this.rainPos = new Float32Array(this.rainN * 3); for (let i = 0; i < this.rainN; i++) { this.rainPos[i * 3] = (this.rng() - 0.5) * 60; this.rainPos[i * 3 + 1] = this.rng() * 30; this.rainPos[i * 3 + 2] = (this.rng() - 0.5) * 60; }
    const w: any = g.registry.get('world'); this.uWet = w.mats.uWet; this.uFlash = w.mats.uFlash;
    g.events.on('presetChanged', (p: any) => { this.sun.shadow.mapSize.set(p.shadowMap, p.shadowMap); this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null; });
    this.sun.shadow.mapSize.set(g.render.preset.shadowMap, g.render.preset.shadowMap);
    g.debug.action('weather.set', (id: string, secs = 0) => { this.setWeather(String(id), Number(secs)); return this.target; });
    g.debug.action('time.scale', (s: number) => { this.timeScale = +s; return this.timeScale; });
    this.weather = this.target = g.state.world.weather || 'clear';
    g.events.on('stateLoaded', (st: any) => { this.weather = this.target = st.world.weather || 'clear'; this.blend = 1; });
    g.events.on('modifier', (m: any) => { if (m.on) this.modifiers.add(m.id); else this.modifiers.delete(m.id); });
  }
  setWeather(id: string, secs?: number) {
    if (!WEATHER[id]) return; if (id === this.target) return;
    this.weather = this.blend >= 1 ? this.target : this.target; this.target = id; this.blend = secs === 0 ? 1 : 0;
    this.blendDur = secs || WEATHER_BLEND_S[0] + this.rng() * (WEATHER_BLEND_S[1] - WEATHER_BLEND_S[0]);
    if (this.blend >= 1) this.weather = id;
    this.g.state.world.weather = id;
  }
  update(dt: number) {
    const g = this.g; const st = g.state.world;
    if (g.mode === 'play') {
      st.time = (st.time + dt * this.timeScale * 24 / (DAY_MINUTES * 60)) % 24;
      this.nextWeatherT -= dt; if (this.nextWeatherT <= 0 && !g.params.has('bench') && !g.debug.testing) { this.nextWeatherT = 180 + this.rng() * 240; const r = this.rng(); this.setWeather(r < 0.45 ? 'clear' : r < 0.7 ? 'cloudy' : r < 0.9 ? 'rain' : 'storm'); }
    }
    if (this.blend < 1) { this.blend = Math.min(1, this.blend + dt / this.blendDur); if (this.blend >= 1) this.weather = this.target; }
    const t = st.time;
    const A = WEATHER[this.weather] || WEATHER.clear, B = WEATHER[this.target] || WEATHER.clear;
    let k = mix(sample(A.keys, t), sample(B.keys, t), ease(this.blend));
    for (const m of this.modifiers) Object.assign(k, MODIFIERS[m] || {});
    // URBAN region weight: inside downtown
    const f = g.focus; const urbanW = Math.max(0, 1 - Math.max(Math.abs(f.x) - 300, Math.abs(f.z + 350) - 300, 0) / 400);
    this.urban += (urbanW - this.urban) * Math.min(1, dt);
    const fogMul = 1 + (REGIONS.URBAN.fogMul - 1) * this.urban, neonMul = 1 + (REGIONS.URBAN.neonMul - 1) * this.urban;
    this.cur = k;
    const rainAmt = A.rain + (B.rain - A.rain) * ease(this.blend), lightning = A.lightning + (B.lightning - A.lightning) * ease(this.blend);
    // sun / moon
    const ang = ((t - 6) / 12) * Math.PI; const elev = Math.sin(ang), az = Math.cos(ang);
    const dir = new THREE.Vector3(az * 0.8, Math.max(elev, -0.3), 0.45).normalize();
    (this.sky as any).sunPosition.value.copy(dir);
    (this.sky as any).turbidity.value = k.turbidity; (this.sky as any).rayleigh.value = k.rayleigh;
    (this.sky as any).cloudCoverage.value = k.cloud; (this.sky as any).cloudDensity.value = 0.3 + k.cloud * 0.6;
    const day = THREE.MathUtils.smoothstep(elev, -0.1, 0.2);
    this.night = 1 - day;
    // lightning flash
    if (lightning > 0.3 && g.mode === 'play') { this.nextFlash -= dt; if (this.nextFlash <= 0) { this.flash = 1; this.nextFlash = 6 + this.rng() * 14; const dist = 300 + this.rng() * 2500; g.events.emit('lightning', { dist, delay: dist / 343 }); } }
    this.flash = Math.max(0, this.flash - dt * 3.5);
    const fl = this.flash > 0 ? (Math.sin(this.flash * 40) > 0 ? this.flash : this.flash * 0.3) : 0;
    this.sun.intensity = k.sun * day; const golden = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.08) / 0.25, 0, 1);
    this.sun.color.setRGB(1, 0.86 - 0.26 * golden, 0.72 - 0.42 * golden);
    this.hemi.intensity = k.hemi + fl * 4; this.hemi.color.setRGB(0.42 + 0.25 * day + fl, 0.48 + 0.28 * day + fl, 0.85 + fl);
    this.hemi.groundColor.setRGB(0.22, 0.12 + 0.06 * day, 0.3);
    const fog = g.world.fog as THREE.Fog; fog.color.setRGB(k.fog[0] + fl * 0.5, k.fog[1] + fl * 0.5, k.fog[2] + fl * 0.6);
    const dd = g.render.preset.drawDistance / 1400;
    fog.near = k.fogNear * fogMul; fog.far = Math.max(fog.near + 200, k.fogFar * fogMul * Math.min(1.4, dd));
    (this.sky as any).showSunDisc.value = day > 0.05 && k.sun > 0.8 ? 1 : 0;
    g.render.renderer.toneMappingExposure = k.exposure + fl * 0.6;
    this.moon.position.set(-dir.x * 6000, Math.max(400, -dir.y * 6000 + 900), -dir.z * 6000 + 800).add(g.camera.position);
    this.moon.visible = this.night > 0.3 && k.cloud < 0.85;
    (this.stars.material as any).opacity = this.night * (1 - k.cloud) * 0.9; this.stars.position.copy(g.camera.position);
    // shadow box follows the focus
    const fc = g.focus; this.sun.position.set(fc.x + dir.x * 400, fc.y + Math.max(dir.y, 0.15) * 400, fc.z + dir.z * 400); this.sun.target.position.copy(fc);
    g.uNight.value = Math.min(1, Math.max(this.night, k.neon * 0.6) * neonMul);
    if (this.uWet) this.uWet.value = k.wet * Math.min(1, rainAmt + 0.3 * (this.target === 'rain' || this.target === 'storm' ? 1 : 0));
    if (this.uFlash) this.uFlash.value = fl;
    this.updateRain(dt, rainAmt, k.wind);
  }
  /** Rain streaks in a box around the camera; drops under a roof (lot footprint) are hidden. */
  updateRain(dt: number, amt: number, wind: number) {
    this.rainOn += (amt - this.rainOn) * Math.min(1, dt * 0.5);
    const n = Math.floor(this.rainN * Math.min(1, this.rainOn)); this.rain.count = n; if (!n) return;
    const cam = this.g.camera.position; const w: any = this.g.registry.get('world'); const d = this.dummy;
    for (let i = 0; i < n; i++) {
      let y = this.rainPos[i * 3 + 1] - dt * 22; if (y < 0) { y += 30; this.rainPos[i * 3] = (this.rng() - 0.5) * 60; this.rainPos[i * 3 + 2] = (this.rng() - 0.5) * 60; }
      this.rainPos[i * 3 + 1] = y;
      const x = cam.x + this.rainPos[i * 3], z = cam.z + this.rainPos[i * 3 + 2], wy = cam.y - 8 + y;
      const roof = w?.roofAt ? w.roofAt(x, z) : 0;
      d.position.set(x + wind * (y - 15) * 0.15, wy, z); d.rotation.set(0, 0, wind * 0.15);
      d.scale.setScalar(wy < roof || wy < 0 ? 0 : 1); d.updateMatrix(); this.rain.setMatrixAt(i, d.matrix);
    }
    this.rain.instanceMatrix.needsUpdate = true;
  }
}
export { WEATHER_ORDER };
