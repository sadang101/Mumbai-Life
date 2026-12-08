/**
 * All of the game's sound, synthesised with the Web Audio API (the game ships no audio files):
 * a city bed that follows the time of day and whether you are indoors, footsteps in step with how
 * fast you move, an engine note while driving, occasional horns, crickets at night, and short tones
 * for buttons, money, story news and warnings.
 *
 * Browsers only allow sound after a click or key press, so the engine starts on the first one.
 * Volume and the ambience switch are remembered per browser. Nothing here allocates per frame
 * except the short one-shot sounds when they actually play.
 */
import { Music } from './Music.ts';
import { RainSound } from './RainSound.ts';

export type Cue = 'click' | 'money' | 'quest' | 'warn' | 'info' | 'talk' | 'door';

export interface SoundState {
  /** Walking speed in m/s (0 when standing or not on foot). */
  speed: number;
  grounded: boolean;
  /** "walk", or what you are riding. */
  mode: string;
  /** Vehicle speed in m/s. */
  vehicleSpeed: number;
  indoors: boolean;
  /** 0 = day, 1 = night. */
  night: number;
  /** People near you (drives the street murmur). */
  crowd: number;
  /** Traffic near you (drives how often a horn sounds). */
  traffic: number;
  /** The police are after you (the music turns tense). */
  tense: boolean;
  /** Rain, 0..1 (world/Weather.ts). */
  rain?: number;
}

function stored(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private amb!: GainNode;
  private rumble!: GainNode;
  private rumbleFilter!: BiquadFilterNode;
  private murmur!: GainNode;
  private crickets!: GainNode;
  private engine!: GainNode;
  private engineOsc!: OscillatorNode;
  private noise!: AudioBuffer;
  private stepIn = 0;
  private hornIn = 6;
  private leftFoot = false;
  private _volume = Number(stored('ml.volume', '0.6'));
  private _ambience = stored('ml.ambience', '1') === '1';
  private _music = Number(stored('ml.music', '0.5'));
  private tunes: Music | null = null;
  private rainSnd: RainSound | null = null;

  constructor() {
    const start = () => this.ensure();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, start, { passive: true });
    // A tab nobody is looking at goes quiet (the game stops drawing there, so nothing would steer the sound).
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
    // Every button in the interface gets the same soft click, without each panel having to ask.
    document.addEventListener('click', (e) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('button, .opt, select, .app-icon')) this.cue('click');
    }, true);
  }

  get volume() {
    return this._volume;
  }
  set volume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    store('ml.volume', String(this._volume));
    if (this.ctx) this.master.gain.setTargetAtTime(this._volume, this.ctx.currentTime, 0.05);
  }
  /** Music level, 0 (off) to 1. */
  get music() {
    return this._music;
  }
  set music(v: number) {
    this._music = Math.max(0, Math.min(1, v));
    store('ml.music', String(this._music));
  }
  get ambience() {
    return this._ambience;
  }
  set ambience(on: boolean) {
    this._ambience = on;
    store('ml.ambience', on ? '1' : '0');
  }

  /** Creates the audio graph on the first user gesture (and wakes it again after the tab slept). */
  private ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this._volume;
    this.master.connect(ctx.destination);
    this.amb = ctx.createGain();
    this.amb.gain.value = 0;
    this.amb.connect(this.master);
    this.tunes = new Music(ctx, this.master);
    this.rainSnd = new RainSound(ctx, this.amb);

    // Two seconds of noise, reused by everything that needs it.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      // Slightly "brown" noise: gentler on the ear than white.
      last = (last + (Math.random() * 2 - 1) * 0.08) * 0.985;
      d[i] = last * 1.2;
    }
    const loop = (filterType: BiquadFilterType, freq: number, q: number, out: GainNode) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      src.connect(f).connect(out);
      src.start();
      return f;
    };
    // The city: a low rumble (traffic far away) and a mid murmur (people).
    this.rumble = ctx.createGain();
    this.rumble.gain.value = 0;
    this.rumble.connect(this.amb);
    this.rumbleFilter = loop('lowpass', 220, 0.3, this.rumble);
    this.murmur = ctx.createGain();
    this.murmur.gain.value = 0;
    this.murmur.connect(this.amb);
    loop('bandpass', 900, 0.6, this.murmur);
    // Crickets: a high tone chopped at 22 Hz.
    this.crickets = ctx.createGain();
    this.crickets.gain.value = 0;
    this.crickets.connect(this.amb);
    const chirp = ctx.createOscillator();
    chirp.frequency.value = 4300;
    const chop = ctx.createGain();
    chop.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 22;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.5;
    lfo.connect(lfoGain).connect(chop.gain);
    chirp.connect(chop).connect(this.crickets);
    chirp.start();
    lfo.start();
    // Your own engine while driving.
    this.engine = ctx.createGain();
    this.engine.gain.value = 0;
    const ef = ctx.createBiquadFilter();
    ef.type = 'lowpass';
    ef.frequency.value = 420;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;
    this.engineOsc.connect(ef).connect(this.engine).connect(this.master);
    this.engineOsc.start();
  }

  /** Call once per frame. */
  update(dt: number, s: SoundState) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const out = s.indoors ? 0.25 : 1;
    this.amb.gain.setTargetAtTime(this._ambience ? 1 : 0, t, 0.2);
    // Busy by day, a hush at night; muffled indoors.
    this.rumble.gain.setTargetAtTime((0.1 + 0.16 * (1 - s.night)) * out, t, 0.6);
    this.rumbleFilter.frequency.setTargetAtTime(s.indoors ? 120 : 240, t, 0.6);
    this.murmur.gain.setTargetAtTime(Math.min(0.09, s.crowd * 0.0016) * out, t, 0.8);
    this.crickets.gain.setTargetAtTime(s.indoors ? 0 : 0.012 * s.night * (1 - (s.rain ?? 0)), t, 1.5);
    this.rainSnd?.set(s.rain ?? 0, s.indoors);

    this.tunes?.update(s.tense ? 'tense' : s.night > 0.5 ? 'night' : 'calm', this._music);

    const riding = s.mode !== 'walk';
    const driving = riding && s.mode !== 'train';
    this.engine.gain.setTargetAtTime(driving ? 0.05 + Math.min(0.07, s.vehicleSpeed * 0.004) : 0, t, 0.15);
    this.engineOsc.frequency.setTargetAtTime(55 + s.vehicleSpeed * 5, t, 0.1);

    // Footsteps: one per stride, faster when running.
    if (!riding && s.grounded && s.speed > 0.6) {
      this.stepIn -= dt;
      if (this.stepIn <= 0) {
        this.stepIn = s.speed > 3.6 ? 0.3 : 0.5;
        this.step(s.speed > 3.6 ? 0.55 : 0.38, s.indoors);
      }
    } else this.stepIn = 0.12;

    // A horn somewhere down the road, more often when the traffic is thick. Never indoors.
    if (this._ambience && !s.indoors && s.traffic > 4) {
      this.hornIn -= dt;
      if (this.hornIn <= 0) {
        this.hornIn = (9 + Math.random() * 22) * (s.night > 0.6 ? 2.2 : 1) * (40 / Math.min(60, s.traffic + 20));
        this.horn();
      }
    }
  }

  private burst(freq: number, q: number, gain: number, dur: number, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, dur + 0.02);
  }

  private step(gain: number, indoors: boolean) {
    this.leftFoot = !this.leftFoot;
    // Heel then a softer scuff; tiled floors indoors are brighter than the street.
    this.burst((indoors ? 520 : 300) * (this.leftFoot ? 1 : 1.12), 1.1, gain, 0.09, 'lowpass');
    this.burst(indoors ? 2600 : 1700, 0.8, gain * 0.25, 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', at = 0, slideTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private horn() {
    // Two slightly detuned reeds, heard from down the street: a short Mumbai "pip" or a longer lean.
    const long = Math.random() < 0.35;
    const base = 380 + Math.random() * 120;
    const g = 0.03 + Math.random() * 0.03;
    const dur = long ? 0.55 : 0.16;
    this.tone(base, dur, g, 'square');
    this.tone(base * 1.26, dur, g * 0.8, 'square');
    if (!long && Math.random() < 0.5) {
      this.tone(base, 0.14, g, 'square', 0.24);
      this.tone(base * 1.26, 0.14, g * 0.8, 'square', 0.24);
    }
  }

  /** A short interface or story sound. Safe to call before audio has started (it is simply skipped). */
  cue(kind: Cue | string) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    switch (kind) {
      case 'click': this.tone(880, 0.05, 0.07, 'triangle'); break;
      case 'money': this.tone(1320, 0.09, 0.15, 'triangle'); this.tone(1760, 0.16, 0.15, 'triangle', 0.07); break;
      case 'quest': this.tone(523, 0.16, 0.16); this.tone(659, 0.16, 0.16, 'sine', 0.12); this.tone(784, 0.3, 0.18, 'sine', 0.24); break;
      case 'warn': this.tone(220, 0.22, 0.13, 'sawtooth', 0, 160); this.tone(196, 0.26, 0.11, 'sawtooth', 0.2, 140); break;
      case 'talk': this.tone(600 + Math.random() * 120, 0.04, 0.06, 'triangle'); break;
      case 'door': this.burst(180, 0.7, 0.8, 0.22, 'lowpass'); break;
      default: this.tone(700, 0.1, 0.1); break;
    }
  }
}
