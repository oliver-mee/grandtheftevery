import * as THREE from 'three/webgpu';
import type { Brand } from '../data/brands';
/** Ads drawn to canvas at load: no image files, no real brands beyond the flagged Every set. */
export function adTexture(b: Brand, w = 1024, h = 512) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, b.bg); g.addColorStop(1, shade(b.bg, -30)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = b.accent; x.beginPath(); x.arc(w * 0.82, h * 0.5, h * 0.32, 0, Math.PI * 2); x.fill();
  x.globalAlpha = 0.25; for (let i = 0; i < 6; i++) { x.fillRect(0, h * 0.12 * i + 20, w, 6); } x.globalAlpha = 1;
  x.fillStyle = b.fg; x.font = '900 ' + Math.round(h * 0.26) + 'px "Avenir Next", "Segoe UI", sans-serif'; x.textBaseline = 'middle'; x.fillText(b.name, w * 0.06, h * 0.4, w * 0.68);
  x.font = '600 ' + Math.round(h * 0.1) + 'px "Avenir Next", "Segoe UI", sans-serif'; x.globalAlpha = 0.9; x.fillText(b.tagline, w * 0.06, h * 0.7, w * 0.7); x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; (t as any).userData = { brand: b.name }; return t;
}
export function signTexture(text: string, color: string, w = 1024, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!;
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = color; x.shadowColor = color; x.shadowBlur = 30;
  x.font = '900 ' + Math.round(h * 0.7) + 'px "Avenir Next", "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2, w * 0.92);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; (t as any).userData = { brand: text }; return t;
}
function shade(hex: string, d: number) { const n = parseInt(hex.slice(1), 16); const r = Math.max(0, Math.min(255, (n >> 16) + d)), g = Math.max(0, Math.min(255, ((n >> 8) & 255) + d)), b = Math.max(0, Math.min(255, (n & 255) + d)); return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0'); }
