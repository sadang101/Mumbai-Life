/**
 * Rain you can hear, synthesised (the game ships no audio files): a steady filtered-noise hiss, a low
 * rumble underneath that grows in heavy rain, and now and then distant thunder when the rain is hard.
 * Indoors the whole thing is muffled and quieter. Every change is smoothed with setTargetAtTime.
 *
 *   const rain = new RainSound(ctx, destination);
 *   rain.set(0.8, false);   // call whenever the level or the indoors state changes (or every frame; it is cheap)
 *   rain.dispose();
 */
export class RainSound {
  private ctx: AudioContext;
  private master: GainNode;
  private hissGain: GainNode;
  private rumbleGain: GainNode;
  private hissFilter: BiquadFilterNode;
  private muffle: BiquadFilterNode;
  private sources: AudioBufferSourceNode[] = [];
  private noise: AudioBuffer;
  private level = 0;
  private indoors = false;
  private thunderTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx;
    // Four seconds of noise that loops without a click: white, then lightly smoothed
    const len = Math.floor(ctx.sampleRate * 4);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = last * 0.4 + (Math.random() * 2 - 1) * 0.6;
      d[i] = last;
    }
    // Crossfade the end into the start so the loop point is silent
    const fade = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[len - fade + i] = d[len - fade + i] * (1 - t) + d[i] * t;
    }

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 16000;
    this.muffle.Q.value = 0.4;
    this.master.connect(this.muffle);
    this.muffle.connect(out);

    // Steady rain: noise through a band, with a gentle high shelf of drops
    this.hissFilter = ctx.createBiquadFilter();
    this.hissFilter.type = 'bandpass';
    this.hissFilter.frequency.value = 2400;
    this.hissFilter.Q.value = 0.45;
    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = 0;
    this.loop(0).connect(this.hissFilter);
    this.hissFilter.connect(this.hissGain);
    this.hissGain.connect(this.master);

    // Heavy rain also has a low roar on roofs and streets
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 380;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    this.loop(1.7).connect(low);
    low.connect(this.rumbleGain);
    this.rumbleGain.connect(this.master);
  }

  private loop(offset: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(0, offset);
    this.sources.push(src);
    return src;
  }

  /** `level` 0..1 (the rain), and whether the listener is inside. */
  set(level: number, indoors: boolean) {
    if (this.disposed) return;
    const l = Math.max(0, Math.min(1, level));
    const t = this.ctx.currentTime;
    this.level = l;
    this.indoors = indoors;
    const inside = indoors ? 0.45 : 1;
    this.master.gain.setTargetAtTime(l < 0.005 ? 0 : inside, t, 0.6);
    this.hissGain.gain.setTargetAtTime(0.5 * Math.pow(l, 0.8), t, 0.8);
    this.rumbleGain.gain.setTargetAtTime(0.55 * l * l, t, 0.9);
    // Harder rain sounds fuller (a lower, wider band)
    this.hissFilter.frequency.setTargetAtTime(3000 - 1100 * l, t, 1.0);
    this.muffle.frequency.setTargetAtTime(indoors ? 650 : 16000, t, 0.25);
    if (l > 0.7 && !this.thunderTimer) this.scheduleThunder(6000 + Math.random() * 10000);
    else if (l <= 0.7 && this.thunderTimer) {
      clearTimeout(this.thunderTimer);
      this.thunderTimer = null;
    }
  }

  private scheduleThunder(ms: number) {
    this.thunderTimer = setTimeout(() => {
      this.thunderTimer = null;
      if (this.disposed || this.level <= 0.7) return;
      this.thunder();
      this.scheduleThunder(18000 + Math.random() * 40000);
    }, ms);
  }

  /** One distant rumble: a short crack of low noise that swells and rolls away. */
  private thunder() {
    const ctx = this.ctx;
    if (ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(260 + Math.random() * 160, t);
    lp.frequency.exponentialRampToValueAtTime(70, t + 4);
    const g = ctx.createGain();
    const peak = (0.55 + Math.random() * 0.35) * (this.indoors ? 0.6 : 1);
    const dur = 3 + Math.random() * 2.5;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.12 + Math.random() * 0.25);
    // A second, softer swell as the sound rolls across the sky
    g.gain.exponentialRampToValueAtTime(peak * 0.45, t + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(peak * 0.7, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp);
    lp.connect(g);
    // Thunder goes through the same indoor muffling but not the rain's own level
    g.connect(this.muffle);
    src.start(t, Math.random() * 3);
    src.stop(t + dur + 0.1);
    src.onended = () => {
      src.disconnect();
      lp.disconnect();
      g.disconnect();
    };
  }

  dispose() {
    this.disposed = true;
    if (this.thunderTimer) clearTimeout(this.thunderTimer);
    this.thunderTimer = null;
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
      s.disconnect();
    }
    this.sources.length = 0;
    this.hissFilter.disconnect();
    this.hissGain.disconnect();
    this.rumbleGain.disconnect();
    this.master.disconnect();
    this.muffle.disconnect();
  }
}
