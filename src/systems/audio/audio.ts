import * as Tone from 'tone';
import type { Game } from '../../core/game';
import type { System } from '../../core/registry';
import { RADIO_TALK, BRANDS, EVERY_BRANDING } from '../../data/brands';
import { districtAt } from '../../data/city';
import { headline } from '../../data/news';

type Station = { id: string; name: string; build: () => { parts: any[]; start: () => void } };
const dbFromLin = (v: number) => (v <= 0.0001 ? -80 : 20 * Math.log10(v));

/** Audio (PRD §5.12), all procedural with Tone.js: 4 radio stations with jingles, district ambience, engine/tyres/crashes,
 * per-weapon gunfire with distance attenuation, footsteps by surface, sirens with Doppler, thunder, UI clicks, mixer + ducking. */
export class AudioSystem implements System {
  id = 'audio'; deps = ['player'];
  g!: Game; started = false; master!: Tone.Gain; music!: Tone.Gain; sfx!: Tone.Gain; amb!: Tone.Gain; duck!: Tone.Gain;
  station = 0; stationParts: any[] = []; playingStation = -1; captionT = 0; caption: HTMLElement | null = null;
  engine: any; engineFilter: any; engineGain: any; squeal: any; squealGain: any; siren: any; sirenGain: any; waves: any; wavesGain: any; traffic: any; trafficGain: any; crowd: any; crowdGain: any; club: any; clubGain: any;
  stepT = 0; sirenPhase = 0; lastSirenDist = 0;
  stations: Station[] = [
    { id: 'neon', name: 'Neon FM · synthwave', build: () => this.buildSynthwave() },
    { id: 'calor', name: 'Calor 98 · reggaeton', build: () => this.buildReggaeton() },
    { id: 'bass', name: 'Bassline · Latin trap', build: () => this.buildTrap() },
    { id: 'talk', name: RADIO_TALK + ' · talk + music', build: () => this.buildTalk() },
  ];
  init(g: Game) {
    this.g = g;
    const kick = () => { this.start(); window.removeEventListener('pointerdown', kick); window.removeEventListener('keydown', kick); };
    window.addEventListener('pointerdown', kick); window.addEventListener('keydown', kick);
    document.addEventListener('click', (e) => { if ((e.target as HTMLElement)?.classList?.contains('btn')) this.blip(); });
    g.events.on('settingsChanged', () => this.applyVolumes());
    g.events.on('shotFired', (e: any) => this.gun(e.weapon, 0));
    g.events.on('explosion', (e: any) => this.boom(e));
    g.events.on('vehicleDamaged', (e: any) => { if (e.dmg > 15) this.crash(Math.min(1, e.dmg / 200)); });
    g.events.on('lightning', (e: any) => setTimeout(() => this.thunder(e.dist), e.delay * 1000));
    g.events.on('wasted', () => this.duckFor(3.2)); g.events.on('busted', () => this.duckFor(3.2));
    g.events.on('enteredVehicle', () => { if (this.station >= 0) this.tune(this.station, true); });
    g.events.on('exitedVehicle', () => this.stopStation());
    g.debug.action('audio.start', async () => { await this.start(); return Tone.getContext().state; });
    g.debug.action('audio.station', (i: number) => { this.tune(+i, true); return this.station; });
    g.debug.action('audio.info', () => ({ started: this.started, ctx: Tone.getContext().state, station: this.station, playing: this.playingStation, master: this.master?.gain.value, music: this.music?.gain.value, duck: this.duck?.gain.value }));
  }
  async start() {
    if (this.started) return; try { await Tone.start(); } catch {} this.started = true;
    this.master = new Tone.Gain(1).toDestination(); this.duck = new Tone.Gain(1).connect(this.master);
    this.music = new Tone.Gain(1).connect(this.duck); this.sfx = new Tone.Gain(1).connect(this.duck); this.amb = new Tone.Gain(1).connect(this.master);
    // engine: saw + square through a low-pass, pitched by RPM
    this.engineGain = new Tone.Gain(0).connect(this.sfx); this.engineFilter = new Tone.Filter(600, 'lowpass').connect(this.engineGain);
    this.engine = [new Tone.Oscillator(60, 'sawtooth').connect(this.engineFilter).start(), new Tone.Oscillator(30, 'square').connect(this.engineFilter).start()];
    this.squealGain = new Tone.Gain(0).connect(this.sfx); this.squeal = new Tone.Noise('white').connect(new Tone.Filter({ frequency: 3200, type: 'bandpass', Q: 6 }).connect(this.squealGain)).start();
    this.sirenGain = new Tone.Gain(0).connect(this.sfx); this.siren = new Tone.Oscillator(700, 'triangle').connect(this.sirenGain).start();
    // ambience beds
    const bed = (type: 'pink' | 'brown' | 'white', freq: number, ftype: BiquadFilterType) => { const gain = new Tone.Gain(0).connect(this.amb); const n = new Tone.Noise(type).connect(new Tone.Filter(freq, ftype).connect(gain)).start(); return [n, gain]; };
    [this.waves, this.wavesGain] = bed('pink', 700, 'lowpass'); [this.traffic, this.trafficGain] = bed('brown', 220, 'lowpass'); [this.crowd, this.crowdGain] = bed('pink', 1200, 'bandpass');
    this.clubGain = new Tone.Gain(0).connect(this.amb); this.club = new Tone.MembraneSynth({ octaves: 4, envelope: { attack: 0.001, decay: 0.3, sustain: 0 } }).connect(new Tone.Filter(180, 'lowpass').connect(this.clubGain));
    new Tone.Loop(t => this.club.triggerAttackRelease('C1', '8n', t), '4n').start(0);
    Tone.getTransport().start(); this.applyVolumes();
  }
  applyVolumes() { if (!this.started) return; const s = this.g.settings; this.master.gain.rampTo(s.master, 0.1); this.music.gain.rampTo(s.music, 0.1); this.sfx.gain.rampTo(s.sfx, 0.1); this.amb.gain.rampTo(s.ambience, 0.1); }
  duckFor(sec: number) { if (!this.started) return; this.duck.gain.rampTo(0.3, 0.2); setTimeout(() => this.duck.gain.rampTo(1, 0.8), sec * 1000); }
  // ---------- radio ----------
  stopStation() { for (const p of this.stationParts) { try { p.stop?.(); } catch {} try { p.dispose?.(); } catch {} } this.stationParts = []; this.playingStation = -1; }
  tune(i: number, announce: boolean) {
    if (!this.started) return; this.stopStation(); if (i < 0 || i >= this.stations.length) { this.station = -1; this.showCaption('Radio off'); return; }
    this.station = i; const st = this.stations[i]; const built = st.build(); this.stationParts = built.parts; built.start(); this.playingStation = i;
    if (announce) { this.jingle(i); this.showCaption('📻 ' + st.name); }
  }
  jingle(i: number) { const s = new Tone.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.005, decay: 0.12, sustain: 0.1, release: 0.2 } }).connect(this.music); const notes = [['C5', 'E5', 'G5', 'C6'], ['A4', 'C5', 'E5', 'A5'], ['F4', 'Ab4', 'C5', 'Eb5'], ['G4', 'B4', 'D5', 'G5']][i]; const now = Tone.now(); notes.forEach((n, k) => s.triggerAttackRelease(n, '16n', now + k * 0.09)); setTimeout(() => s.dispose(), 1500); }
  showCaption(text: string) { this.caption?.remove(); const el = document.createElement('div'); el.className = 'toast'; el.style.cssText = 'position:absolute;left:50%;bottom:90px;transform:translateX(-50%);pointer-events:none;border-color:#ff3ea5'; el.textContent = text; document.getElementById('ui')!.append(el); this.caption = el; this.captionT = 4; }
  seq(cb: (t: number, v: any) => void, events: any[], sub: string) { const s = new Tone.Sequence((t, v) => cb(t, v), events, sub); return s; }
  buildSynthwave() {
    const tr = Tone.getTransport(); tr.bpm.value = 100; const out = this.music;
    const pad = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'fatsawtooth' } as any, envelope: { attack: 0.4, decay: 0.3, sustain: 0.6, release: 1.2 } }).connect(new Tone.Reverb(2.5).connect(out)); pad.volume.value = -18;
    const bass = new Tone.MonoSynth({ oscillator: { type: 'sawtooth' }, filter: { Q: 2 }, envelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.2 } }).connect(out); bass.volume.value = -14;
    const kick = new Tone.MembraneSynth().connect(out); kick.volume.value = -10; const snare = new Tone.NoiseSynth({ envelope: { attack: 0.001, decay: 0.18, sustain: 0 } }).connect(new Tone.Reverb(1.5).connect(out)); snare.volume.value = -16;
    const chords = [['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['C3', 'E3', 'G3'], ['G3', 'B3', 'D4']]; let bar = 0;
    const p1 = new Tone.Loop(t => { pad.triggerAttackRelease(chords[bar % 4], '1m', t); bar++; }, '1m');
    const p2 = this.seq((t, n) => bass.triggerAttackRelease(n, '8n', t), ['A1', 'A1', 'A2', 'A1', 'F1', 'F1', 'F2', 'F1', 'C2', 'C2', 'C3', 'C2', 'G1', 'G1', 'G2', 'G1'], '8n');
    const p3 = this.seq((t, v) => { if (v === 'k') kick.triggerAttackRelease('C1', '8n', t); else if (v === 's') snare.triggerAttackRelease('8n', t); }, ['k', null, 's', null, 'k', 'k', 's', null], '8n');
    return { parts: [p1, p2, p3, pad, bass, kick, snare], start: () => { p1.start(0); p2.start(0); p3.start(0); } };
  }
  buildReggaeton() {
    const tr = Tone.getTransport(); tr.bpm.value = 95; const out = this.music;
    const kick = new Tone.MembraneSynth().connect(out); kick.volume.value = -8; const snare = new Tone.NoiseSynth({ envelope: { attack: 0.001, decay: 0.12, sustain: 0 } }).connect(out); snare.volume.value = -14;
    const pluck = new Tone.PluckSynth().connect(new Tone.FeedbackDelay('8n', 0.25).connect(out)); pluck.volume.value = -6;
    // dembow: kick on every beat, snare on the "a" of 1 and the "and" of 2 (16ths)
    const p1 = this.seq((t, v) => { if (v & 1) kick.triggerAttackRelease('C1', '16n', t); if (v & 2) snare.triggerAttackRelease('16n', t); }, [1, 0, 0, 2, 1, 0, 2, 0, 1, 0, 0, 2, 1, 0, 2, 0], '16n');
    const p2 = this.seq((t, n) => n && pluck.triggerAttack(n, t), ['E4', null, 'G4', null, 'B4', 'A4', null, 'G4', 'E4', null, 'D4', null, 'E4', null, null, null], '8n');
    return { parts: [p1, p2, kick, snare, pluck], start: () => { p1.start(0); p2.start(0); } };
  }
  buildTrap() {
    const tr = Tone.getTransport(); tr.bpm.value = 140; const out = this.music;
    const sub = new Tone.MembraneSynth({ pitchDecay: 0.08, octaves: 3, envelope: { attack: 0.001, decay: 0.9, sustain: 0.2, release: 0.6 } }).connect(out); sub.volume.value = -8;
    const hat = new Tone.MetalSynth({ envelope: { attack: 0.001, decay: 0.05, release: 0.01 }, harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5 } as any).connect(out); hat.volume.value = -28;
    const lead = new Tone.Synth({ oscillator: { type: 'triangle' } }).connect(new Tone.Reverb(2).connect(out)); lead.volume.value = -16;
    const p1 = this.seq((t, n) => n && sub.triggerAttackRelease(n, '4n', t), ['C1', null, null, null, null, null, 'C1', null, 'Eb1', null, null, null, null, null, null, null], '8n');
    const p2 = this.seq((t, v) => { if (v) hat.triggerAttackRelease('32n', t, v); }, [1, 0.5, 1, 0.5, 1, 1, 1, 0.5], '16n');
    const p3 = this.seq((t, n) => n && lead.triggerAttackRelease(n, '8n', t), ['C5', null, 'Eb5', null, 'G5', null, 'F5', 'Eb5', null, null, 'C5', null, null, null, null, null], '8n');
    return { parts: [p1, p2, p3, sub, hat, lead], start: () => { p1.start(0); p2.start(0); p3.start(0); } };
  }
  buildTalk() {
    const tr = Tone.getTransport(); tr.bpm.value = 88; const out = this.music;
    const bed = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 1, decay: 0.5, sustain: 0.7, release: 2 } }).connect(new Tone.Reverb(3).connect(out)); bed.volume.value = -24;
    const p1 = new Tone.Loop(t => bed.triggerAttackRelease(['D3', 'F3', 'A3', 'C4'], '2m', t), '2m');
    const lines = () => { const ad = BRANDS[Math.floor(Math.random() * BRANDS.length)]; return Math.random() < 0.5 ? 'DJ: ' + headline(this.g) : (EVERY_BRANDING ? 'Ad break: ' : 'Ad: ') + ad.name + '. ' + ad.tagline; };
    const p2 = new Tone.Loop(() => { if (this.playingStation === 3) this.showCaption('🎙 ' + lines()); }, '8m');
    return { parts: [p1, p2, bed], start: () => { p1.start(0); p2.start('1m'); this.showCaption('🎙 ' + lines()); } };
  }
  // ---------- sfx ----------
  oneShot(make: () => any, trig: (s: any) => void, vol: number, life = 1500) { if (!this.started) return; const s = make(); s.volume.value = vol; s.connect(this.sfx); trig(s); setTimeout(() => s.dispose(), life); }
  gun(weapon: string, dist: number) {
    const P: Record<string, [number, number, number]> = { pistol: [0.12, 2400, -6], smg: [0.07, 2800, -9], shotgun: [0.3, 1200, -2], rifle: [0.16, 3400, -5], grenade: [0.05, 600, -20] }; const p = P[weapon]; if (!p) return;
    const att = -Math.min(40, dist * 0.4);
    this.oneShot(() => new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: p[0], sustain: 0 } }), s => { const f = new Tone.Filter(p[1], 'lowpass'); s.disconnect(); s.connect(f); f.connect(this.sfx); s.triggerAttackRelease(p[0]); setTimeout(() => f.dispose(), 800); }, p[2] + att, 900);
    this.oneShot(() => new Tone.MembraneSynth({ envelope: { attack: 0.001, decay: 0.15, sustain: 0 } }), s => s.triggerAttackRelease('A1', '16n'), p[2] - 4 + att);
  }
  boom(e: any) { const pl: any = this.g.registry.get('player'); const d = pl ? Math.hypot(pl.cur.x - e.x, pl.cur.z - e.z) : 0; const att = -Math.min(40, d * 0.25); this.oneShot(() => new Tone.MembraneSynth({ pitchDecay: 0.3, octaves: 6, envelope: { attack: 0.001, decay: 1.2, sustain: 0 } }), s => s.triggerAttackRelease('C0', '2n'), 0 + att, 2500); this.oneShot(() => new Tone.NoiseSynth({ noise: { type: 'brown' }, envelope: { attack: 0.005, decay: 1.4, sustain: 0 } }), s => s.triggerAttackRelease(1.4), -4 + att, 2500); }
  crash(k: number) { this.oneShot(() => new Tone.NoiseSynth({ noise: { type: 'brown' }, envelope: { attack: 0.001, decay: 0.35 + k * 0.3, sustain: 0 } }), s => s.triggerAttackRelease(0.6), -10 + k * 8); if (k > 0.5) this.oneShot(() => new Tone.MetalSynth({ envelope: { attack: 0.001, decay: 0.4, release: 0.1 } } as any), s => s.triggerAttackRelease('C6', '16n'), -26); }
  thunder(dist: number) { this.oneShot(() => new Tone.NoiseSynth({ noise: { type: 'brown' }, envelope: { attack: 0.05 + dist / 4000, decay: 2.5, sustain: 0 } }), s => s.triggerAttackRelease(2.5), -2 - dist / 150, 4000); }
  blip() { this.oneShot(() => new Tone.Synth({ envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 } }), s => s.triggerAttackRelease('E6', '32n'), -22, 400); }
  footstep(surface: string) { const f = surface === 'sand' || surface === 'grass' ? 500 : 1800; this.oneShot(() => new Tone.NoiseSynth({ envelope: { attack: 0.001, decay: 0.05, sustain: 0 } }), s => { const fl = new Tone.Filter(f, 'lowpass'); s.disconnect(); s.connect(fl); fl.connect(this.sfx); s.triggerAttackRelease(0.05); setTimeout(() => fl.dispose(), 400); }, -24, 400); }
  update(dt: number) {
    const g = this.g; if (!this.started) return; const pl: any = g.registry.get('player'); if (!pl) return;
    if (this.captionT > 0) { this.captionT -= dt; if (this.captionT <= 0) { this.caption?.remove(); this.caption = null; } }
    const playing = g.mode === 'play';
    // radio: in cars only; next/prev with the weapon-cycle inputs while driving
    if (pl.vehicle && playing) { if (g.input.pressed('weaponNext')) this.tune(this.station + 1 >= this.stations.length ? -1 : this.station + 1, true); if (g.input.pressed('weaponPrev')) this.tune(this.station - 1 < -1 ? this.stations.length - 1 : this.station - 1, true); }
    // engine + tyres
    const v = pl.vehicle; if (v && playing) { const sp = Math.abs(v.speed); const gearSpan = 12; const rpm = 900 + ((sp % gearSpan) / gearSpan) * 5200 * Math.min(1, sp / 3 + v.input.throttle); this.engine[0].frequency.rampTo(rpm / 30, 0.05); this.engine[1].frequency.rampTo(rpm / 60, 0.05); this.engineFilter.frequency.rampTo(300 + rpm / 4, 0.05); this.engineGain.gain.rampTo(0.06 + v.input.throttle * 0.07, 0.08); this.squealGain.gain.rampTo(Math.abs(v.slip) > 3 && sp > 5 ? Math.min(0.25, (Math.abs(v.slip) - 3) * 0.05) : 0, 0.05); }
    else { this.engineGain.gain.rampTo(0, 0.2); this.squealGain.gain.rampTo(0, 0.1); }
    // footsteps
    if (pl.state === 'foot' && playing && pl.grounded && pl.speedNow > 1) { this.stepT -= dt * pl.speedNow / 1.6; if (this.stepT <= 0) { this.stepT = 0.5; const w: any = g.registry.get('world'); const sand = w && !w.isWater(pl.cur.x, pl.cur.z) && pl.cur.x > (w.beachX?.()[0] ?? 1e9); this.footstep(sand ? 'sand' : 'concrete'); } }
    // sirens with Doppler (nearest cop car)
    const wanted: any = g.registry.get('wanted'); let near: any = null, nd = 1e9; for (const cc of wanted?.cars || []) { const d = cc.veh.curPos.distanceTo(pl.cur); if (d < nd) { nd = d; near = cc.veh; } }
    if (near && nd < 250 && playing) { this.sirenPhase += dt; const base = Math.sin(this.sirenPhase * 2.2) > 0 ? 960 : 720; const rel = (this.lastSirenDist - nd) / Math.max(1e-3, dt); this.lastSirenDist = nd; const dop = 343 / Math.max(200, 343 - Math.max(-60, Math.min(60, rel))); this.siren.frequency.rampTo(base * dop, 0.03); this.sirenGain.gain.rampTo(Math.max(0, 0.12 * (1 - nd / 250)), 0.1); } else { this.sirenGain.gain.rampTo(0, 0.3); this.lastSirenDist = nd; }
    // district ambience (on foot loud, in a car quiet)
    const d = districtAt(pl.cur.x, pl.cur.z); const night = g.uNight.value as number; const k = playing && !(g.registry.get('safehouse') as any)?.inside ? (pl.vehicle ? 0.3 : 1) : 0;
    const w: any = g.registry.get('world'); const beach = w ? Math.max(0, 1 - Math.abs(pl.cur.x - (w.beachX?.()[1] ?? 1600)) / 250) : 0;
    this.wavesGain.gain.rampTo(0.08 * Math.max(beach, d === 'keys' ? 0.6 : 0) * k, 0.5); this.trafficGain.gain.rampTo((d === 'downtown' ? 0.09 : 0.04) * k, 0.5);
    this.crowdGain.gain.rampTo((d === 'strip' || d === 'palmitas' ? 0.04 : 0.015) * (1 - night * 0.5) * k, 0.5); this.clubGain.gain.rampTo(d === 'strip' ? night * 0.25 * k : 0, 0.8);
  }
}
