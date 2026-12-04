import * as THREE from 'three/webgpu';
import type { Game } from '../core/game';
import type { System } from '../core/registry';
import { headline, TICKER_NAME } from '../data/news';
import { h } from './ui';

/** Spiral news ticker (PRD §5.14): title-screen crawl, the safehouse TV, and an occasional HUD toast. */
export class TickerSystem implements System {
  id = 'ticker'; deps = ['player'];
  g!: Game; el!: HTMLElement; text!: HTMLElement; t = 0; toastT = 150; tv: THREE.Mesh | null = null; tvCanvas = document.createElement('canvas'); tvTex!: THREE.CanvasTexture; tvT = 0; x = 0;
  init(g: Game) {
    this.g = g;
    this.text = h('div', { style: 'white-space:nowrap;display:inline-block;padding-left:100%;font-weight:700' });
    this.el = h('div', { id: 'ticker', style: 'position:absolute;left:0;right:0;bottom:0;height:30px;line-height:30px;overflow:hidden;background:linear-gradient(90deg,rgba(178,107,255,.85),rgba(255,62,165,.85));font-size:14px;pointer-events:none' }, h('div', { style: 'position:absolute;left:0;top:0;bottom:0;padding:0 12px;background:#1d0b2e;font-weight:900;z-index:1;letter-spacing:.08em' }, TICKER_NAME.toUpperCase()), this.text);
    document.getElementById('ui')!.append(this.el); this.refill();
    g.events.on('gameStarted', () => { this.el.style.display = 'none'; }); g.events.on('title', () => { this.el.style.display = ''; });
    // safehouse TV
    this.tvCanvas.width = 512; this.tvCanvas.height = 256; this.tvTex = new THREE.CanvasTexture(this.tvCanvas); this.tvTex.colorSpace = THREE.SRGBColorSpace;
    g.events.on('enteredSafehouse', () => this.attachTv());
    g.debug.action('news.headline', () => headline(g));
  }
  refill() { this.text.textContent = Array.from({ length: 6 }, () => headline(this.g)).join('   ◆   '); this.x = 0; }
  attachTv() {
    if (this.tv) return; const sh: any = this.g.registry.get('safehouse'); if (!sh) return; const O = [20000, 0, 20000];
    const m = new THREE.MeshStandardNodeMaterial({ color: 0x000000 }); (m as any).emissiveMap = this.tvTex; (m as any).emissive = new THREE.Color(0xffffff); (m as any).emissiveIntensity = 1.2;
    this.tv = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), m); this.tv.position.set(O[0] + 8, 1.4, O[2] + 0.52); sh.interior.add(this.tv); this.drawTv();
  }
  drawTv() { const x = this.tvCanvas.getContext('2d')!; x.fillStyle = '#1d0b2e'; x.fillRect(0, 0, 512, 256); x.fillStyle = '#ff3ea5'; x.fillRect(0, 0, 512, 46); x.fillStyle = '#fff'; x.font = '900 28px system-ui'; x.fillText(TICKER_NAME.toUpperCase(), 14, 33); x.font = '700 30px system-ui'; const words = headline(this.g).split(' '); let line = '', y = 100; for (const w of words) { if (x.measureText(line + w).width > 480) { x.fillText(line, 14, y); y += 40; line = ''; } line += w + ' '; } x.fillText(line, 14, y); this.tvTex.needsUpdate = true; }
  update(dt: number) {
    const g = this.g; const real = Math.min(0.1, dt || 1 / 60);
    if (this.el.style.display !== 'none') { this.x -= 70 * real; this.text.style.transform = 'translateX(' + this.x + 'px)'; if (-this.x > this.text.scrollWidth) this.refill(); }
    if (g.mode === 'play') { this.toastT -= dt; if (this.toastT <= 0) { this.toastT = 150 + Math.random() * 120; g.toast('📰 ' + TICKER_NAME + ': ' + headline(g), 6000); } }
    if (this.tv) { this.tvT -= dt; if (this.tvT <= 0) { this.tvT = 8; this.drawTv(); } }
  }
}
