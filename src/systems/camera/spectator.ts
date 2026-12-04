import * as THREE from 'three/webgpu';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';

/** Phase-1 explore camera: orbit on the title screen, free-fly in play. Replaced by the player + third-person camera in phase 2. */
export class SpectatorCamera implements System {
  id = 'camera'; deps = ['world'];
  pos = new THREE.Vector3(120, 60, 420); yaw = 0.3; pitch = -0.18; t = 0;
  private g!: Game;
  init(g: Game) {
    this.g = g;
    g.events.on('teleport', (p: any) => { this.pos.set(p.x, p.y, p.z); });
    g.events.on('viewBookmark', (v: any) => { this.pos.set(v.p[0], v.p[1], v.p[2]); this.yaw = v.yaw; this.pitch = v.pitch; this.apply(); });
    g.events.on('stateLoaded', (s: any) => { const p = s.player.pos; if (p[1] > 3) this.pos.set(p[0], p[1], p[2]); else this.pos.set(120, 60, 420); this.yaw = s.player.yaw || 0; });
    g.events.on('deviceChanged', () => this.hint());
    g.events.on('gameStarted', () => this.hint());
    g.events.on('title', () => g.ui.hint(null));
    g.events.on('paused', () => g.ui.hint(null));
    g.events.on('resumed', () => this.hint());
    this.apply();
  }
  hint() { const u = this.g.ui; if (this.g.mode !== 'play') return; u.hint('Fly ' + (this.g.input.lastDevice === 'pad' ? '<span class="key">LS</span>' : u.key('moveF') + u.key('moveL') + u.key('moveB') + u.key('moveR')) + ' · Look ' + (this.g.input.lastDevice === 'pad' ? '<span class="key">RS</span>' : 'mouse') + ' · Faster ' + u.key('sprint') + ' · Up ' + u.key('jump') + ' · Pause ' + u.key('pause')); }
  update(dt: number) {
    const g = this.g;
    if (g.mode === 'title' || g.mode === 'boot') {
      this.t += 1 / 60;
      const a = this.t * 0.05; this.pos.set(Math.cos(a) * 700, 160, Math.sin(a) * 700 - 300);
      this.yaw = Math.atan2(this.pos.x - 0, this.pos.z + 300); this.pitch = -0.17;
    } else if (g.mode === 'play') {
      const i = g.input;
      this.yaw -= i.look.x; this.pitch = THREE.MathUtils.clamp(this.pitch - i.look.y, -1.45, 1.45);
      const sp = (i.down('sprint') ? 90 : 25) * dt;
      const f = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
      const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.pos.addScaledVector(f, i.move.y * sp).addScaledVector(r, i.move.x * sp);
      if (i.down('jump')) this.pos.y += sp;
      this.pos.y = Math.max(2, Math.min(900, this.pos.y));
      g.state.player.pos = [this.pos.x, this.pos.y, this.pos.z]; g.state.player.yaw = this.yaw;
    }
    this.apply();
  }
  apply() {
    const c = this.g.camera; c.position.copy(this.pos); c.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.g.focus.set(this.pos.x - Math.sin(this.yaw) * 60, 0, this.pos.z - Math.cos(this.yaw) * 60);
  }
}
