/**
 * Tiny synth: background music + sound effects, all generated with Web Audio
 * (no audio files). The AudioContext is created on the first user gesture.
 */

export type MusicStyle = "arcade" | "coffee";

interface Prefs {
  volume: number;
  music: boolean;
  sfx: boolean;
}

const PREFS_KEY = "arena-audio";
type Listener = (p: Prefs) => void;

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private noiseBuf!: AudioBuffer;
  private prefs: Prefs = { volume: 0.7, music: true, sfx: true };
  private listeners = new Set<Listener>();
  private lastPlay = new Map<string, number>();

  // music sequencer
  private style: MusicStyle | null = null;
  private playing = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextTime = 0;
  private step = 0;
  private intensity = 0;
  private seed = 1;

  constructor() {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) this.prefs = { ...this.prefs, ...JSON.parse(raw) };
    } catch {
      /* storage unavailable */
    }
  }

  // ---------- setup & prefs ----------

  /** call from a click/tap handler so the browser allows audio */
  unlock() {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(ctx.destination);
      this.musicBus = ctx.createGain();
      this.sfxBus = ctx.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.applyPrefs();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    if (this.style && !this.playing) this.playMusic(this.style);
  }

  getPrefs(): Prefs {
    return { ...this.prefs };
  }

  setPrefs(p: Partial<Prefs>) {
    this.prefs = { ...this.prefs, ...p };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      /* ignore */
    }
    this.applyPrefs();
    this.listeners.forEach((l) => l(this.getPrefs()));
  }

  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }

  private applyPrefs() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.prefs.volume, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.prefs.music ? 0.55 : 0, t, 0.1);
    this.sfxBus.gain.setTargetAtTime(this.prefs.sfx ? 1 : 0, t, 0.05);
  }

  // ---------- primitives ----------

  private ok(key?: string, gapMs = 0) {
    if (!this.ctx || !this.prefs.sfx || this.ctx.state !== "running") return false;
    if (key && gapMs) {
      const now = performance.now();
      if (now - (this.lastPlay.get(key) ?? 0) < gapMs) return false;
      this.lastPlay.set(key, now);
    }
    return true;
  }

  private tone(o: {
    f: number;
    f2?: number;
    dur: number;
    type?: OscillatorType;
    vol?: number;
    attack?: number;
    at?: number;
    lp?: number;
    bus?: GainNode;
    vibrato?: number;
  }) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + o.dur);
    if (o.vibrato) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = o.vibrato;
      lg.gain.value = o.f * 0.06;
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + o.dur + 0.05);
    }
    const g = ctx.createGain();
    const vol = o.vol ?? 0.2;
    const a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node: AudioNode = osc;
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = o.lp;
      node = node.connect(f);
    }
    node.connect(g).connect(o.bus ?? this.sfxBus);
    osc.start(t);
    osc.stop(t + o.dur + 0.02);
  }

  private noise(o: {
    dur: number;
    vol?: number;
    type?: BiquadFilterType;
    f: number;
    f2?: number;
    q?: number;
    at?: number;
    bus?: GainNode;
  }) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = o.type ?? "bandpass";
    flt.frequency.setValueAtTime(o.f, t);
    if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    flt.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol ?? 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(flt).connect(g).connect(o.bus ?? this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.dur + 0.02);
  }

  // ---------- shared effects ----------

  start() {
    if (!this.ok()) return;
    [0, 0.09, 0.18].forEach((at, i) => this.tone({ f: mtof(72 + i * 4), dur: 0.16, type: "square", vol: 0.08, at, lp: 2500 }));
    this.tone({ f: mtof(84), dur: 0.5, type: "triangle", vol: 0.14, at: 0.27 });
  }

  win() {
    if (!this.ok()) return;
    const notes = [67, 72, 76, 79, 84];
    notes.forEach((m, i) => this.tone({ f: mtof(m), dur: 0.25, type: "square", vol: 0.07, at: i * 0.1, lp: 3000 }));
    [72, 76, 79].forEach((m) => this.tone({ f: mtof(m), dur: 1.4, type: "triangle", vol: 0.09, at: 0.5, attack: 0.02 }));
    this.noise({ dur: 1.2, vol: 0.05, type: "highpass", f: 6000, at: 0.5 });
  }

  tick(urgent = false) {
    if (!this.ok("tick", 300)) return;
    this.tone({ f: urgent ? 1400 : 1000, dur: 0.06, type: "square", vol: 0.05, lp: 4000 });
  }

  // ---------- Latte vs Roast ----------

  bounce(team: 0 | 1) {
    if (!this.ok(`bounce${team}`, 55)) return;
    const base = team === 0 ? 880 : 520;
    this.tone({ f: base * (0.94 + Math.random() * 0.12), dur: 0.07, type: "sine", vol: 0.07 });
  }

  powerSpawn() {
    if (!this.ok("spawn", 200)) return;
    this.tone({ f: 600, f2: 900, dur: 0.12, type: "triangle", vol: 0.05 });
  }

  ability(id: string) {
    if (!this.ok()) return;
    switch (id) {
      case "nitro":
        this.tone({ f: 180, f2: 1400, dur: 0.45, type: "sawtooth", vol: 0.08, lp: 3000 });
        this.noise({ dur: 0.5, vol: 0.12, type: "bandpass", f: 800, f2: 5000, q: 2 });
        break;
      case "triple":
        [0, 0.08, 0.16].forEach((at, i) => this.tone({ f: mtof(76 + i * 5), dur: 0.12, type: "square", vol: 0.07, at, lp: 3500 }));
        break;
      case "wreck":
        this.tone({ f: 120, f2: 45, dur: 0.45, type: "sawtooth", vol: 0.18, lp: 600 });
        this.noise({ dur: 0.35, vol: 0.2, type: "lowpass", f: 1800, f2: 200 });
        break;
      case "bomb":
        this.noise({ dur: 0.9, vol: 0.45, type: "lowpass", f: 3000, f2: 80, q: 0.7 });
        this.tone({ f: 110, f2: 30, dur: 0.8, type: "sine", vol: 0.4 });
        break;
      case "wormhole":
        this.tone({ f: 900, f2: 150, dur: 0.35, type: "sine", vol: 0.12, vibrato: 18 });
        this.tone({ f: 150, f2: 1100, dur: 0.35, type: "sine", vol: 0.1, vibrato: 18, at: 0.33 });
        break;
      case "shield":
        [72, 76, 79, 84].forEach((m, i) =>
          this.tone({ f: mtof(m), dur: 0.9, type: "triangle", vol: 0.06, at: i * 0.03, attack: 0.02, vibrato: 6 }),
        );
        this.noise({ dur: 0.6, vol: 0.04, type: "highpass", f: 7000 });
        break;
      case "freeze":
        [96, 93, 91, 88, 84].forEach((m, i) => this.tone({ f: mtof(m), dur: 0.18, type: "sine", vol: 0.07, at: i * 0.06 }));
        this.noise({ dur: 0.5, vol: 0.05, type: "highpass", f: 8000 });
        break;
      case "mega":
        this.tone({ f: 70, f2: 220, dur: 0.5, type: "square", vol: 0.12, lp: 900 });
        this.tone({ f: 140, f2: 440, dur: 0.5, type: "sine", vol: 0.12 });
        break;
      case "cross":
        [0, 0.12].forEach((at) => this.tone({ f: 1800, f2: 220, dur: 0.12, type: "square", vol: 0.08, at, lp: 5000 }));
        break;
    }
  }

  // ---------- RPS Arena ----------

  convert(kind: 0 | 1 | 2) {
    if (!this.ok(`conv${kind}`, 45)) return;
    if (kind === 0) {
      // rock: thunk
      this.tone({ f: 160, f2: 70, dur: 0.12, type: "sine", vol: 0.22 });
      this.noise({ dur: 0.06, vol: 0.08, type: "lowpass", f: 900 });
    } else if (kind === 1) {
      // paper: rustle
      this.noise({ dur: 0.12, vol: 0.12, type: "highpass", f: 2500, f2: 5000 });
    } else {
      // scissors: snip
      this.noise({ dur: 0.03, vol: 0.14, type: "bandpass", f: 6000, q: 4 });
      this.noise({ dur: 0.03, vol: 0.12, type: "bandpass", f: 7500, q: 4, at: 0.05 });
    }
  }

  bumper() {
    if (!this.ok("bumper", 90)) return;
    this.tone({ f: 330, f2: 500, dur: 0.08, type: "triangle", vol: 0.05 });
  }

  alarm() {
    if (!this.ok()) return;
    [0, 0.3, 0.6].forEach((at) => this.tone({ f: 660, f2: 440, dur: 0.25, type: "sawtooth", vol: 0.07, at, lp: 1800 }));
  }

  eliminated() {
    if (!this.ok()) return;
    this.tone({ f: 400, f2: 90, dur: 0.6, type: "triangle", vol: 0.15 });
  }

  // ---------- music ----------

  playMusic(style: MusicStyle) {
    this.style = style;
    if (!this.ctx) return;
    if (this.playing) return;
    this.playing = true;
    this.step = 0;
    this.seed = 7;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stopMusic() {
    this.playing = false;
    this.style = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 0 = calm, 1 = max tension */
  setIntensity(x: number) {
    this.intensity = Math.max(0, Math.min(1, x));
  }

  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.playing || !this.style) return;
    const bpm = this.style === "coffee" ? 88 + this.intensity * 14 : 116 + this.intensity * 16;
    const stepDur = 60 / bpm / 4;
    // tab was asleep: don't try to catch up
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.15) {
      const swing = this.style === "coffee" && this.step % 2 === 1 ? stepDur * 0.18 : 0;
      this.playStep(this.step, this.nextTime + swing - ctx.currentTime, stepDur);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(step: number, at: number, sd: number) {
    const bus = this.musicBus;
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const I = this.intensity;

    if (this.style === "coffee") {
      // lo-fi: Fmaj7 – Em7 – Dm7 – Cmaj7
      const chords = [
        [53, 57, 60, 64],
        [52, 55, 59, 62],
        [50, 53, 57, 60],
        [48, 52, 55, 59],
      ];
      const ch = chords[bar];
      if (s === 0)
        ch.forEach((m) => this.tone({ f: mtof(m), dur: sd * 16, type: "triangle", vol: 0.035, attack: 0.25, at, lp: 1400, bus }));
      if (s === 0 || s === 7 || s === 10) this.tone({ f: mtof(ch[0] - 12), dur: sd * 3, type: "sine", vol: 0.16, at, bus });
      if (s === 0 || s === 8 || (I > 0.5 && s === 11)) this.kick(at, 0.35);
      if (s === 4 || s === 12) this.noise({ dur: 0.08, vol: 0.05, type: "bandpass", f: 1800, q: 1.5, at, bus });
      if ((I > 0.25 && s % 2 === 0) || I > 0.7) this.noise({ dur: 0.03, vol: 0.02 + I * 0.02, type: "highpass", f: 8000, at, bus });
      // keys melody: sparse, busier when tense
      if (s % 2 === 0 && this.rnd() < 0.18 + I * 0.3) {
        const pent = [ch[1], ch[2], ch[3], ch[1] + 12, ch[2] + 12];
        const m = pent[Math.floor(this.rnd() * pent.length)] + 12;
        this.tone({ f: mtof(m), dur: sd * 3, type: "sine", vol: 0.06, at, vibrato: 5, bus });
      }
    } else {
      // arcade: Am – F – C – G
      const chords = [
        [57, 60, 64],
        [53, 57, 60],
        [48, 52, 55],
        [55, 59, 62],
      ];
      const ch = chords[bar];
      if (s % 2 === 0) this.tone({ f: mtof(ch[0] - 24), dur: sd * 1.6, type: "sawtooth", vol: 0.07, at, lp: 500 + I * 700, bus });
      if (s % 4 === 0) this.kick(at, 0.4);
      if (s === 4 || s === 12) this.noise({ dur: 0.12, vol: 0.09, type: "bandpass", f: 2200, q: 0.8, at, bus });
      if (s % 4 === 2) this.noise({ dur: 0.04, vol: 0.03, type: "highpass", f: 7000, at, bus });
      // arpeggio fades in with tension
      if (I > 0.15 || s % 2 === 0) {
        const m = ch[s % 3] + 12 + (s % 8 >= 6 ? 12 : 0);
        this.tone({ f: mtof(m), dur: sd * 0.9, type: "square", vol: 0.018 + I * 0.025, at, lp: 1500 + I * 2500, bus });
      }
      if (s === 0) ch.forEach((m) => this.tone({ f: mtof(m), dur: sd * 15, type: "triangle", vol: 0.025, attack: 0.1, at, bus }));
    }
  }

  private kick(at: number, vol: number) {
    this.tone({ f: 120, f2: 40, dur: 0.22, type: "sine", vol, at, bus: this.musicBus });
  }
}

export const sound = new SoundEngine();
