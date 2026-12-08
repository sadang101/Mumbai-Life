/**
 * The game's music, composed as it plays (no audio files): a tanpura-style drone on Sa and Pa, a soft
 * bass note at the start of each bar, and a plucked melody that wanders over a five-note raga scale in
 * short phrases with rests between them. Three moods share the same instruments:
 *   calm  - day: a bright scale (Bhupali: Sa Re Ga Pa Dha) at an easy walk
 *   night - a darker scale, slower and an octave lower
 *   tense - police after you: a flat-second scale, quicker, with a low pulse on every beat
 * A mood change takes effect at the next phrase, so the music turns rather than jumps.
 *
 * Notes are scheduled a quarter of a second ahead on the audio clock, so a slow frame cannot make the
 * rhythm stumble. Everything is routed through `out`, whose level is the player's music volume.
 */
export type Mood = 'calm' | 'night' | 'tense';

interface Style { scale: number[]; root: number; bpm: number; density: number; pulse: boolean }

/** Semitones above Sa for each scale (five notes; the melody ranges over two octaves of it). */
const STYLES: Record<Mood, Style> = {
  calm: { scale: [0, 2, 4, 7, 9], root: 261.63, bpm: 66, density: 0.6, pulse: false },
  night: { scale: [0, 2, 3, 7, 9], root: 196.0, bpm: 50, density: 0.45, pulse: false },
  tense: { scale: [0, 1, 3, 7, 8], root: 220.0, bpm: 104, density: 0.5, pulse: true },
};
/** Scale steps the melody may move by; small steps are likelier than leaps. */
const MOVES = [-2, -1, -1, -1, 0, 1, 1, 1, 2];
/** Degrees (over two octaves of a five-note scale) that are Sa or Pa: where a phrase comes to rest. */
const RESTING = [0, 3, 5, 8, 10];

export class Music {
  readonly out: GainNode;
  private echo: DelayNode;
  private droneGain: GainNode;
  private drones: OscillatorNode[] = [];
  private mood: Mood = 'calm';
  private style = STYLES.calm;
  private next = 0;
  private beat = 0;
  private deg = 5;
  private phrase = 0;
  private rest = 4;

  constructor(private ctx: AudioContext, destination: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(destination);
    // One soft echo gives the plucks a room to ring in.
    this.echo = ctx.createDelay(1);
    this.echo.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 1800;
    this.echo.connect(damp).connect(fb).connect(this.echo);
    damp.connect(this.out);
    // The drone: Sa and Pa, each a pair of slightly detuned strings breathing slowly out of step.
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0;
    const warm = ctx.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 520;
    warm.Q.value = 0.8;
    warm.connect(this.droneGain).connect(this.out);
    [0.5, 0.75, 0.5, 1].forEach((ratio, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = i % 2 ? 5 : -5;
      const g = ctx.createGain();
      g.gain.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07 + i * 0.031;
      const depth = ctx.createGain();
      depth.gain.value = 0.35;
      lfo.connect(depth).connect(g.gain);
      o.connect(g).connect(warm);
      o.start();
      lfo.start();
      (o as OscillatorNode & { ratio?: number }).ratio = ratio;
      this.drones.push(o);
    });
    this.tune(0);
  }

  private tune(glide: number) {
    const t = this.ctx.currentTime;
    for (const o of this.drones) {
      const f = this.style.root * ((o as OscillatorNode & { ratio?: number }).ratio ?? 1) * 0.5;
      if (glide) o.frequency.setTargetAtTime(f, t, glide);
      else o.frequency.value = f;
    }
  }

  /** Frequency of a scale degree (0 = Sa; 5 = Sa an octave up). */
  private freq(deg: number) {
    const s = this.style.scale;
    const oct = Math.floor(deg / s.length);
    return this.style.root * 2 ** (oct + s[((deg % s.length) + s.length) % s.length] / 12);
  }

  private pluck(f: number, at: number, len: number, gain: number) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0004, at + len);
    g.connect(this.out);
    g.connect(this.echo);
    for (const [mult, type, level] of [[1, 'triangle', 1], [2, 'sine', 0.28]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      // A sitar-like dip into the note.
      o.frequency.setValueAtTime(f * mult * 0.985, at);
      o.frequency.exponentialRampToValueAtTime(f * mult, at + 0.05);
      const lv = ctx.createGain();
      lv.gain.value = level;
      o.connect(lv).connect(g);
      o.start(at);
      o.stop(at + len + 0.05);
    }
  }

  private low(f: number, at: number, len: number, gain: number) {
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.5, at);
    o.frequency.exponentialRampToValueAtTime(f, at + 0.04);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0004, at + len);
    o.connect(g).connect(this.out);
    o.start(at);
    o.stop(at + len + 0.05);
  }

  private scheduleBeat(at: number, dur: number) {
    const st = this.style;
    const inBar = this.beat % 4;
    // Bass: Sa at the top of the bar, Pa on the third beat of every other bar.
    if (inBar === 0) this.low(st.root / 4, at, dur * 3.2, 0.2);
    else if (inBar === 2 && this.beat % 8 === 6) this.low((st.root / 4) * 1.5, at, dur * 1.8, 0.12);
    if (st.pulse) {
      this.low(st.root / 4, at, 0.22, 0.26);
      this.low(st.root / 4, at + dur / 2, 0.16, 0.13);
    }
    // Melody: phrases of a bar or two, then a breath.
    if (this.rest > 0) {
      this.rest--;
      if (this.rest === 0) {
        // The breath between phrases is where a change of mood lands.
        if (STYLES[this.mood] !== this.style) {
          this.style = STYLES[this.mood];
          this.tune(1.5);
          this.deg = 5;
        }
        this.phrase = 5 + Math.floor(Math.random() * 6);
      }
    } else {
      this.phrase--;
      const last = this.phrase <= 0;
      if (last) {
        // Come to rest on the nearest Sa or Pa, and let it ring.
        this.deg = RESTING.reduce((a, b) => (Math.abs(b - this.deg) < Math.abs(a - this.deg) ? b : a));
        this.pluck(this.freq(this.deg), at, dur * 3.5, 0.13);
        this.rest = 3 + Math.floor(Math.random() * 5);
      } else if (Math.random() < st.density) {
        this.step();
        this.pluck(this.freq(this.deg), at, dur * 1.7, inBar === 0 ? 0.12 : 0.09);
        // Now and then a quick second note on the half beat.
        if (Math.random() < 0.3) {
          this.step();
          this.pluck(this.freq(this.deg), at + dur / 2, dur * 1.2, 0.07);
        }
      }
    }
    this.beat++;
  }

  private step() {
    const d = this.deg + MOVES[Math.floor(Math.random() * MOVES.length)];
    // Stay inside two octaves; turn back at the edges instead of sticking to them.
    this.deg = d < 0 ? 1 : d > 10 ? 9 : d;
  }

  /** Call once per frame with the mood the game is in and the music level (0 = off). */
  update(mood: Mood, level: number) {
    const now = this.ctx.currentTime;
    this.mood = mood;
    this.out.gain.setTargetAtTime(level, now, 0.4);
    this.droneGain.gain.setTargetAtTime(level > 0 ? 0.05 : 0, now, 1.2);
    if (level <= 0) {
      this.next = 0;
      return;
    }
    // Starting, or back from a sleeping tab: pick up from now rather than playing the backlog at once.
    if (this.next < now - 0.5) this.next = now + 0.1;
    while (this.next < now + 0.25) {
      const dur = 60 / this.style.bpm;
      this.scheduleBeat(this.next, dur);
      this.next += dur;
    }
  }
}
