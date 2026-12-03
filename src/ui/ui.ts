import { t } from '../data/text';
import { ACTION_LABELS, KEY_DEFAULTS, keyName } from '../data/bindings';
import { PRESETS } from '../data/presets';
import { saveSettings } from '../core/settings';
import type { Game } from '../core/game';
// @ts-ignore bundled as text
import ASSETS_MD from '../../assets/ASSETS.md';

const h = (tag: string, attrs: any = {}, ...kids: any[]) => {
  const e = document.createElement(tag);
  for (const k in attrs) { if (k.startsWith('on')) (e as any)[k] = attrs[k]; else if (k === 'class') e.className = attrs[k]; else if (k === 'html') e.innerHTML = attrs[k]; else e.setAttribute(k, attrs[k]); }
  for (const k of kids.flat()) if (k != null) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
};
export { h };

/** HTML overlays: title, pause, settings, credits, what's new, toasts, prompts. */
export class UI {
  root: HTMLElement; layer: HTMLElement; toasts: HTMLElement; hintEl: HTMLElement;
  stack: HTMLElement[] = [];
  titleEl: HTMLElement | null = null; bar: HTMLElement | null = null; ptext: HTMLElement | null = null;
  constructor(private g: Game) {
    this.root = document.getElementById('ui')!;
    this.layer = h('div'); this.toasts = h('div', { class: 'toasts' }); this.hintEl = h('div', { class: 'hint', style: 'display:none' });
    this.root.append(this.layer, this.hintEl, this.toasts);
  }
  toast(msg: string, ms = 3200) { const e = h('div', { class: 'toast' }, msg); this.toasts.append(e); setTimeout(() => e.remove(), ms); }
  hint(html: string | null) { if (!html) { this.hintEl.style.display = 'none'; return; } this.hintEl.style.display = ''; this.hintEl.innerHTML = html; }
  key(action: string) { return '<span class="key">' + this.g.input.glyph(action) + '</span>'; }
  push(el: HTMLElement) { this.stack.push(el); this.layer.append(el); return el; }
  pop() { this.stack.pop()?.remove(); }
  clear() { while (this.stack.length) this.pop(); }
  get open() { return this.stack.length > 0; }

  showTitle(hasSave: boolean) {
    const menu = h('div', { class: 'menu', style: 'visibility:hidden' },
      h('button', { class: 'btn', id: 'btn-continue', ...(hasSave ? {} : { disabled: '' }), onclick: () => this.g.startGame('continue') }, t('continue')),
      h('button', { class: 'btn', id: 'btn-new', onclick: () => this.g.startGame('new') }, t('newGame')),
      h('button', { class: 'btn', id: 'btn-loadfile', onclick: () => this.g.startGame('file') }, t('loadFile')),
      h('button', { class: 'btn', onclick: () => this.showSettings() }, t('settings')),
      h('button', { class: 'btn', onclick: () => this.showCredits() }, t('credits')));
    this.bar = h('div'); this.ptext = h('div', { class: 'ptext' }, t('loading'));
    const el = h('div', { class: 'screen', id: 'title' },
      h('div', { class: 'logo' }, 'Grand Theft', h('span', {}, 'Every')), h('div', { class: 'sub' }, t('city')),
      h('div', { class: 'progress' }, this.bar), this.ptext, menu,
      h('div', { class: 'version' }, 'v' + this.g.version));
    (el as any).menu = menu;
    this.titleEl = el; this.push(el);
  }
  progress(p: number, label?: string) { if (this.bar) this.bar.style.width = Math.round(p * 100) + '%'; if (label && this.ptext) this.ptext.textContent = label; }
  titleReady() {
    if (!this.titleEl) return;
    (this.titleEl.querySelector('.progress') as HTMLElement).style.display = 'none'; this.ptext!.style.display = 'none';
    ((this.titleEl as any).menu as HTMLElement).style.visibility = 'visible';
    (this.titleEl.querySelector('.btn:not([disabled])') as HTMLElement)?.focus();
  }
  hideTitle() { if (this.titleEl) { this.stack = this.stack.filter(e => e !== this.titleEl); this.titleEl.remove(); this.titleEl = null; } }

  showPause() {
    const el = h('div', { class: 'screen dim', id: 'pause' },
      h('div', { class: 'logo', style: 'font-size:56px' }, 'Paused'),
      h('div', { class: 'menu' },
        h('button', { class: 'btn', onclick: () => this.g.resume() }, t('resume')),
        h('button', { class: 'btn', onclick: () => { const m: any = this.g.registry.get('map'); if (m) { this.clear(); m.open(); } } }, 'Map'),
        h('button', { class: 'btn', onclick: () => this.showSettings() }, t('settings')),
        h('button', { class: 'btn', onclick: () => this.showSettings('controls') }, t('controls')),
        h('button', { class: 'btn', onclick: () => this.showSaveLoad() }, t('saveLoad')),
        h('button', { class: 'btn', onclick: () => this.showCredits() }, t('credits')),
        h('button', { class: 'btn', onclick: () => this.g.quitToTitle() }, t('quitTitle'))));
    this.push(el); (el.querySelector('.btn') as HTMLElement).focus();
  }
  modal(title: string, body: HTMLElement, onBack?: () => void) {
    const el = h('div', { class: 'screen dim' }, h('div', { class: 'panel' }, h('h2', {}, title), body,
      h('div', { style: 'margin-top:16px;text-align:right' }, h('button', { class: 'btn', onclick: () => { this.pop(); onBack?.(); } }, t('back')))));
    return this.push(el);
  }
  showSaveLoad() {
    const g = this.g;
    const body = h('div', { class: 'menu', style: 'margin:0' },
      h('button', { class: 'btn', onclick: () => { g.saveNow(); } }, t('saveNow')),
      h('button', { class: 'btn', onclick: () => g.exportSave() }, t('saveFile')),
      h('button', { class: 'btn', onclick: () => g.importSave() }, t('loadFile')));
    this.modal(t('saveLoad'), body);
  }
  showCredits() { this.modal(t('credits'), h('pre', { class: 'credits' }, String(ASSETS_MD))); }
  showWhatsNew(version: string, notes: string[]) {
    const el = h('div', { class: 'panel card', id: 'whatsnew' }, h('h2', {}, t('whatsNew') + ' · v' + version), h('ul', { style: 'margin:0;padding-left:18px;font-size:14px;line-height:1.5' }, notes.map(n => h('li', {}, n))),
      h('div', { style: 'text-align:right;margin-top:10px' }, h('button', { class: 'btn', onclick: () => el.remove() }, 'Got it')));
    this.root.append(el);
  }
  showSettings(tab = 'graphics') {
    const g = this.g, s = g.settings;
    const body = h('div');
    const tabs = h('div', { class: 'tabs' });
    const content = h('div');
    const save = () => { saveSettings(s); g.events.emit('settingsChanged', s); };
    const row = (label: string, ctl: HTMLElement) => h('div', { class: 'row' }, h('span', {}, label), ctl);
    const sel = (val: string, opts: [string, string][], on: (v: string) => void, id?: string) => { const e = h('select', id ? { id } : {}, opts.map(([v, l]) => h('option', { value: v, ...(v === val ? { selected: '' } : {}) }, l))) as HTMLSelectElement; e.onchange = () => on(e.value); return e; };
    const slider = (val: number, on: (v: number) => void, min = 0, max = 1, step = 0.05) => { const e = h('input', { type: 'range', min, max, step, value: val }) as HTMLInputElement; e.oninput = () => on(Number(e.value)); return e; };
    const check = (val: boolean, on: (v: boolean) => void) => { const e = h('input', { type: 'checkbox', ...(val ? { checked: '' } : {}) }) as HTMLInputElement; e.onchange = () => on(e.checked); return e; };
    const pages: Record<string, () => HTMLElement[]> = {
      graphics: () => [
        row('Renderer (now: ' + g.render.backend.toUpperCase() + ')', sel(s.renderer, [['auto', 'Auto'], ['webgpu', 'WebGPU'], ['webgl', 'WebGL']], v => { s.renderer = v as any; save(); g.applyRendererChoice(); }, 'set-renderer')),
        row('Quality preset' + (s.preset === 'auto' && s.autoPicked ? ' (auto: ' + s.autoPicked + ')' : ''), sel(s.preset, [['auto', 'Auto'], ...Object.entries(PRESETS).map(([k, p]) => [k, p.name] as [string, string])], v => { s.preset = v as any; save(); g.applyPresetChoice(); }, 'set-preset')),
        row('Dynamic resolution', check(s.dynamicRes, v => { s.dynamicRes = v; save(); })),
      ],
      audio: () => [row('Master', slider(s.master, v => { s.master = v; save(); })), row('Music', slider(s.music, v => { s.music = v; save(); })), row('Effects', slider(s.sfx, v => { s.sfx = v; save(); })), row('Ambience', slider(s.ambience, v => { s.ambience = v; save(); }))],
      controls: () => {
        const rows: HTMLElement[] = [row('Look sensitivity', slider(s.sensitivity, v => { s.sensitivity = v; save(); }, 0.2, 3, 0.1)), row('Invert look Y', check(s.invertY, v => { s.invertY = v; save(); })), row('Reduced motion (less camera shake)', check(s.reducedMotion, v => { s.reducedMotion = v; save(); }))];
        for (const a of Object.keys(KEY_DEFAULTS)) {
          const b = h('button', { class: 'btn', style: 'padding:4px 10px;font-size:12px;min-width:90px' }, (g.input.bindings[a] || []).map(keyName).join(' / '));
          b.onclick = () => { b.textContent = 'Press a key…'; g.input.rebindTarget = (code) => { s.bindings[a] = [code]; g.input.applyOverrides(s.bindings); save(); b.textContent = keyName(code); }; };
          rows.push(row(ACTION_LABELS[a] || a, b));
        }
        rows.push(h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => { s.bindings = {}; g.input.applyOverrides({}); save(); render('controls'); } }, 'Reset keys to default')));
        rows.push(h('div', { style: 'margin-top:10px;font-size:12px;opacity:.7' }, 'Gamepad uses the standard layout (Xbox / PlayStation) and is detected automatically.'));
        return rows;
      },
    };
    const render = (k: string) => { content.replaceChildren(...pages[k]()); [...tabs.children].forEach(c => c.classList.toggle('sel', (c as any).dataset.k === k)); };
    for (const [k, l] of [['graphics', 'Graphics'], ['audio', 'Audio'], ['controls', 'Controls']]) { const b = h('button', { class: 'btn', 'data-k': k, onclick: () => render(k) }, l); tabs.append(b); }
    body.append(tabs, content); render(tab);
    this.modal(t('settings'), body);
  }
}
