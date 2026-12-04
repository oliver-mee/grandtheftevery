import { t } from '../data/text';
import { ACTION_LABELS, SCHEME_KEYS, SCHEME_NAMES, PAD_DEFAULTS, PAD_FIXED, keyName, padName, Scheme } from '../data/bindings';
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
  push(el: HTMLElement, onBack?: () => void) { (el as any).onBack = onBack; this.stack.push(el); this.layer.append(el); this.focusTop(); return el; }
  pop() { this.stack.pop()?.remove(); this.focusTop(); }
  /** Esc / B: close the top menu (one level). Returns false when there is nothing to close here. */
  back(): boolean {
    const w = document.getElementById('whatsnew'); if (w) { w.remove(); return true; }
    const top = this.stack[this.stack.length - 1];
    if (!top || top === this.titleEl) return false;
    if (top.id === 'pause') { this.g.resume(); return true; }
    this.stack.pop(); top.remove(); (top as any).onBack?.(); this.focusTop(); return true;
  }
  /** The layer that owns keyboard / pad focus: map overlay, else the top menu. */
  activeLayer(): HTMLElement | null { const m: any = this.g.registry?.get('map'); if (m?.el && !this.stack.some(e => e !== this.titleEl)) return m.el; return this.stack[this.stack.length - 1] || null; }
  focusables(root: HTMLElement) { return [...root.querySelectorAll<HTMLElement>('button:not([disabled]),select,input')].filter(e => e.offsetParent !== null || e === document.activeElement); }
  focusTop() { const l = this.activeLayer(); if (!l) return; if (l.contains(document.activeElement) && document.activeElement !== document.body) return; const f = (l as any).lastFocus && l.contains((l as any).lastFocus) ? (l as any).lastFocus : (l.querySelector('.btn.sel') as HTMLElement) || this.focusables(l).find(e => e.classList.contains('btn')) || this.focusables(l)[0]; try { f?.focus({ preventScroll: false }); } catch {} }
  private navRepeat = 0; private navDir = 0;
  /** Gamepad menu navigation: D-pad / left stick moves focus, A activates, left/right adjusts sliders and selects. */
  padNav() {
    const inp = this.g.input; const l = this.activeLayer(); if (!l) return;
    const p = inp.pad(); const ly = p ? (p.axes[1] || 0) : 0, lx = p ? (p.axes[0] || 0) : 0;
    const dir = inp.padNow[12] || ly < -0.6 ? -1 : inp.padNow[13] || ly > 0.6 ? 1 : 0;
    const side = inp.padNow[14] || lx < -0.6 ? -1 : inp.padNow[15] || lx > 0.6 ? 1 : 0;
    const now = performance.now();
    const fire = (d: number) => { if (d !== this.navDir) { this.navDir = d; this.navRepeat = now + 380; return d !== 0; } if (d && now > this.navRepeat) { this.navRepeat = now + 140; return true; } return false; };
    const list = this.focusables(l); let i = list.indexOf(document.activeElement as HTMLElement);
    if (dir && fire(dir)) { i = i < 0 ? 0 : (i + dir + list.length) % list.length; list[i]?.focus(); (l as any).lastFocus = list[i]; }
    else if (side && fire(side + 10)) { const el = document.activeElement as any; if (el?.type === 'range') { el.value = String(+el.value + side * +(el.step || 0.05)); el.dispatchEvent(new Event('input')); } else if (el?.tagName === 'SELECT') { el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + side)); el.dispatchEvent(new Event('change')); } else { i = i < 0 ? 0 : (i + side + list.length) % list.length; list[i]?.focus(); } }
    else if (!dir && !side) this.navDir = 0;
    if (inp.padPressed(0)) { const el = document.activeElement as any; if (el && l.contains(el)) { if (el.type === 'checkbox') { el.checked = !el.checked; el.dispatchEvent(new Event('change')); } else el.click?.(); } }
  }
  /** Loading screen: elapsed + ETA line under the bar. */
  bootInfo(text: string) { if (this.binfo) this.binfo.textContent = text; }
  /** A boot step is stuck: name it, offer WebGL; on WebGPU count down and restart on WebGL automatically. Returns cancel. */
  bootStuck(label: string, backend: string, retry: () => void, countdown: number) {
    const box = h('div', { class: 'stuck', id: 'boot-stuck' });
    const msg = h('div', {}, 'Loading got stuck at: ', h('b', {}, label), ' (' + backend.toUpperCase() + ')');
    const sub = h('div', { class: 'ptext', style: 'letter-spacing:.05em;text-transform:none' }, backend === 'webgpu' ? 'Switching to WebGL…' : 'You can retry, or keep waiting.');
    const btn = h('button', { class: 'btn', id: 'btn-retry-webgl', onclick: () => retry() }, backend === 'webgpu' ? 'Retry with WebGL now' : 'Retry');
    box.append(msg, sub, h('div', { style: 'margin-top:10px' }, btn));
    this.titleEl?.append(box); btn.focus();
    let n = countdown; let timer: any = 0;
    if (countdown > 0) { sub.textContent = 'Switching to WebGL in ' + n + ' s…'; timer = setInterval(() => { n--; if (n <= 0) { clearInterval(timer); sub.textContent = 'Switching to WebGL…'; retry(); } else sub.textContent = 'Switching to WebGL in ' + n + ' s…'; }, 1000); }
    return () => { clearInterval(timer); box.remove(); };
  }
  binfo: HTMLElement | null = null;
  clear() { while (this.stack.length) this.pop(); }
  get open() { return this.stack.length > 0; }

  showTitle(hasSave: boolean) {
    const menu = h('div', { class: 'menu', style: 'visibility:hidden' },
      h('button', { class: 'btn', id: 'btn-continue', ...(hasSave ? {} : { disabled: '' }), onclick: () => this.g.startGame('continue') }, t('continue')),
      h('button', { class: 'btn', id: 'btn-new', onclick: () => this.g.startGame('new') }, t('newGame')),
      h('button', { class: 'btn', id: 'btn-loadfile', onclick: () => this.g.startGame('file') }, t('loadFile')),
      h('button', { class: 'btn', onclick: () => this.showSettings() }, t('settings')),
      h('button', { class: 'btn', onclick: () => this.showCredits() }, t('credits')));
    this.bar = h('div'); this.ptext = h('div', { class: 'ptext', id: 'boot-step' }, t('loading')); this.binfo = h('div', { class: 'binfo', id: 'boot-eta' }, '0:00 elapsed');
    const el = h('div', { class: 'screen', id: 'title' },
      h('div', { class: 'logo' }, 'Grand Theft', h('span', {}, 'Every')), h('div', { class: 'sub' }, t('city')),
      h('div', { class: 'progress', id: 'boot-bar' }, this.bar), this.ptext, this.binfo, menu,
      h('div', { class: 'version' }, 'v' + this.g.version));
    (el as any).menu = menu;
    this.titleEl = el; this.push(el);
  }
  progress(p: number, label?: string) { if (this.bar) this.bar.style.width = Math.round(p * 100) + '%'; if (label && this.ptext) this.ptext.textContent = label; }
  titleReady() {
    if (!this.titleEl) return;
    (this.titleEl.querySelector('.progress') as HTMLElement).style.display = 'none'; this.ptext!.style.display = 'none'; if (this.binfo) this.binfo.style.display = 'none';
    ((this.titleEl as any).menu as HTMLElement).style.visibility = 'visible';
    (this.titleEl.querySelector('.btn:not([disabled])') as HTMLElement)?.focus();
  }
  hideTitle() { if (this.titleEl) { this.stack = this.stack.filter(e => e !== this.titleEl); this.titleEl.remove(); this.titleEl = null; } }

  showPause() {
    const el = h('div', { class: 'screen dim', id: 'pause' },
      h('div', { class: 'logo', style: 'font-size:56px' }, 'Paused'),
      h('div', { class: 'menu' },
        h('button', { class: 'btn', onclick: () => this.g.resume() }, t('resume')),
        h('button', { class: 'btn', onclick: () => { const m: any = this.g.registry.get('map'); if (m) { this.clear(); m.open('map', true); } } }, 'Map'),
        h('button', { class: 'btn', onclick: () => this.showSettings() }, t('settings')),
        h('button', { class: 'btn', onclick: () => this.showSettings('controls') }, t('controls')),
        ...(this.g.registry.get('tutorial') ? [h('button', { class: 'btn', id: 'btn-tutorial', onclick: () => { const tu: any = this.g.registry.get('tutorial'); if (tu.active) tu.skip(); else { tu.start(true); this.g.resumeAll(); } } }, (this.g.registry.get('tutorial') as any).active ? 'Skip tutorial' : 'Controls tutorial')] : []),
        h('button', { class: 'btn', onclick: () => this.showSaveLoad() }, t('saveLoad')),
        h('button', { class: 'btn', onclick: () => this.showCredits() }, t('credits')),
        h('button', { class: 'btn', onclick: () => this.g.quitToTitle() }, t('quitTitle'))));
    this.push(el); (el.querySelector('.btn') as HTMLElement).focus();
  }
  modal(title: string, body: HTMLElement, onBack?: () => void) {
    const el = h('div', { class: 'screen dim' }, h('div', { class: 'panel' }, h('h2', {}, title), body,
      h('div', { style: 'margin-top:16px;text-align:right' }, h('button', { class: 'btn btn-back', onclick: () => { this.back(); } }, t('back') + ' (Esc)'))));
    return this.push(el, onBack);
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
  showSettings(tab = 'graphics', onBack?: () => void) {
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
        row('Auto preset', h('button', { class: 'btn', id: 'btn-redetect', onclick: (e: any) => { const b = e.currentTarget as HTMLButtonElement; b.textContent = 'Measuring…'; b.disabled = true; s.preset = 'auto'; save(); g.autoBenchmark(pick => { b.textContent = 'Re-detect (picked ' + pick + ')'; b.disabled = false; }); } }, g.autoRunning ? 'Measuring…' : 'Re-detect')),
      ],
      audio: () => [row('Master', slider(s.master, v => { s.master = v; save(); })), row('Music', slider(s.music, v => { s.music = v; save(); })), row('Effects', slider(s.sfx, v => { s.sfx = v; save(); })), row('Ambience', slider(s.ambience, v => { s.ambience = v; save(); }))],
      controls: () => {
        const inp = g.input; const effective = inp.scheme;
        const det = s.autoScheme === 'kbm' ? 'Mouse & keyboard' : 'Keyboard & touchpad';
        const schemeSel = sel(s.scheme, [['auto', 'Auto (now: ' + SCHEME_NAMES[effective] + ')'], ['touchpad', SCHEME_NAMES.touchpad], ['kbm', SCHEME_NAMES.kbm], ['pad', SCHEME_NAMES.pad]], v => { s.scheme = v as any; save(); inp.refreshBindings(); g.events.emit('schemeChanged', inp.scheme); render('controls'); }, 'set-scheme');
        const rows: HTMLElement[] = [
          row('Control scheme', schemeSel),
          h('div', { class: 'note' }, s.scheme === 'auto' ? 'Auto picks Gamepad when you use a controller, Mouse & keyboard when it sees mouse-wheel clicks, otherwise Keyboard & touchpad. Detected keyboard setup: ' + det + '.' : 'Your choice overrides auto-detection.'),
          row('Look sensitivity', slider(s.sensitivity, v => { s.sensitivity = v; save(); }, 0.2, 3, 0.1)), row('Invert look Y', check(s.invertY, v => { s.invertY = v; save(); })), row('Reduced motion (less camera shake)', check(s.reducedMotion, v => { s.reducedMotion = v; save(); })),
        ];
        // rebinding for the scheme being edited (the active one)
        const edit: Scheme = effective;
        rows.push(h('h3', { class: 'subh' }, 'Bindings · ' + SCHEME_NAMES[edit]));
        if (edit === 'touchpad') rows.push(h('div', { class: 'note' }, 'Look: move a finger on the touchpad (click the game first) or use the arrow keys. Two-finger swipe orbits the camera. Nothing needs a right-click drag or a scroll wheel.'));
        if (edit === 'pad') {
          for (const a of Object.keys(PAD_DEFAULTS)) {
            const cur = inp.padMap[a] || []; const b = h('button', { class: 'btn rb', 'data-rebind': a }, cur.length ? cur.map(padName).join(' / ') : '—');
            b.onclick = () => { b.textContent = 'Press a button… (B / Esc cancels)'; inp.padRebindTarget = (btn) => { if (btn === 1 && a !== 'handbrake') { render('controls'); return; } s.padBindings[a] = [btn]; save(); inp.refreshBindings(); render('controls'); }; };
            rows.push(row(ACTION_LABELS[a] || a, b));
          }
          for (const [a, n] of Object.entries(PAD_FIXED)) if (a === 'moveF' || a === 'lookL') rows.push(row(a === 'moveF' ? 'Move' : 'Look', h('span', { class: 'fixed' }, n)));
          rows.push(h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => { s.padBindings = {}; save(); inp.refreshBindings(); render('controls'); } }, 'Reset gamepad to default')));
        } else {
          const map = { ...SCHEME_KEYS[edit], ...(s.keyBindings[edit] || {}) };
          for (const a of Object.keys(SCHEME_KEYS[edit])) {
            if (a === 'pause') continue;
            const b = h('button', { class: 'btn rb', 'data-rebind': a }, (map[a] || []).map(keyName).join(' / '));
            b.onclick = () => { b.textContent = 'Press a key or button… (Esc cancels)'; g.input.rebindTarget = (code) => { s.keyBindings[edit][a] = [code]; save(); inp.refreshBindings(); render('controls'); }; };
            rows.push(row(ACTION_LABELS[a] || a, b));
          }
          rows.push(h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => { s.keyBindings[edit] = {}; save(); inp.refreshBindings(); render('controls'); } }, 'Reset ' + SCHEME_NAMES[edit] + ' to default')));
        }
        rows.push(h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn', id: 'btn-replay-tutorial', onclick: () => { const tu: any = g.registry.get('tutorial'); if (!tu) return; s.tutorial[inp.scheme] = false; save(); if (g.mode === 'pause') { tu.start(true); g.resumeAll(); } else g.toast('The controls tutorial will play when you start the game.'); } }, 'Replay controls tutorial')));
        rows.push(h('div', { class: 'note' }, 'Esc / B goes back one level in every menu. Enter / A confirms.'));
        return rows;
      },
    };
    let cur = tab;
    const render = (k: string) => { cur = k; content.replaceChildren(...pages[k]()); [...tabs.children].forEach(c => c.classList.toggle('sel', (c as any).dataset.k === k)); };
    for (const [k, l] of [['graphics', 'Graphics'], ['audio', 'Audio'], ['controls', 'Controls']]) { const b = h('button', { class: 'btn', 'data-k': k, onclick: () => render(k) }, l); tabs.append(b); }
    body.append(tabs, content); render(tab);
    const off = g.events.on('rebindCancelled', () => render(cur));
    this.modal(t('settings'), body, () => { off(); onBack?.(); });
    (body as any).setTab = (k: string) => { cur = k; render(k); };
  }
}
