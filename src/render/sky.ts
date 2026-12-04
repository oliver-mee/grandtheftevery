import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { Game } from '../core/game';
import type { System } from '../core/registry';

/** Phase-1 sky + sun: physically based sky dome, sun/hemisphere lights, fog. Full timecycle arrives in phase 3. */
export class SkySystem implements System {
  id = 'sky'; deps = ['world'];
  sky!: SkyMesh; sun!: THREE.DirectionalLight; hemi!: THREE.HemisphereLight;
  night = 0; // 0 day .. 1 night
  private g!: Game;
  init(g: Game) {
    this.g = g;
    this.sky = new SkyMesh(); this.sky.scale.setScalar(9000);
    (this.sky as any).turbidity.value = 6; (this.sky as any).rayleigh.value = 1.6; (this.sky as any).mieCoefficient.value = 0.006; (this.sky as any).mieDirectionalG.value = 0.86;
    g.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const s = this.sun.shadow; s.camera.near = 1; s.camera.far = 900; (s.camera as any).left = -160; (s.camera as any).right = 160; (s.camera as any).top = 160; (s.camera as any).bottom = -160; s.bias = -0.0004; s.normalBias = 0.6;
    g.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x9fc7ff, 0x3a2a40, 0.8); g.scene.add(this.hemi);
    g.scene.fog = new THREE.Fog(0xd8a08a, 600, 2600);
    g.events.on('presetChanged', (p: any) => { this.sun.shadow.mapSize.set(p.shadowMap, p.shadowMap); this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null; if (g.scene.fog) (g.scene.fog as THREE.Fog).far = p.drawDistance * 1.8; });
    this.sun.shadow.mapSize.set(g.render.preset.shadowMap, g.render.preset.shadowMap);
  }
  update() {
    const g = this.g; const t = g.state.world.time; // hours
    const ang = ((t - 6) / 12) * Math.PI; // 6h sunrise, 18h sunset
    const elev = Math.sin(ang); const az = Math.cos(ang);
    const dir = new THREE.Vector3(az * 0.8, Math.max(elev, -0.3), 0.45).normalize();
    (this.sky as any).sunPosition.value.copy(dir);
    const day = THREE.MathUtils.smoothstep(elev, -0.08, 0.25);
    this.night = 1 - day;
    const golden = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.08) / 0.25, 0, 1);
    this.sun.intensity = 2.6 * day;
    this.sun.color.setRGB(1, 0.85 - 0.25 * golden, 0.7 - 0.4 * golden);
    this.hemi.intensity = 0.38 + 0.32 * day;
    this.hemi.color.setRGB(0.45 + 0.2 * day, 0.5 + 0.25 * day, 0.9);
    this.hemi.groundColor.setRGB(0.25, 0.12 + 0.05 * day, 0.3);
    const fog = g.scene.fog as THREE.Fog;
    fog.color.setRGB(0.04 + 0.62 * day * (0.85 + 0.25 * golden), 0.035 + 0.62 * day * (1 - 0.35 * golden), 0.09 + 0.7 * day * (1 - 0.55 * golden));
    fog.near = 250 + 450 * day;
    (this.sky as any).showSunDisc.value = day > 0.05 ? 1 : 0;
    g.render.renderer.toneMappingExposure = 0.8 + 0.15 * day;
    // shadow box follows the camera focus
    const f = g.focus;
    this.sun.position.set(f.x + dir.x * 400, f.y + Math.max(dir.y, 0.15) * 400, f.z + dir.z * 400);
    this.sun.target.position.copy(f);
    g.uNight.value = this.night;
  }
}
