import { clamp } from '../sim/dmath';
import { Engine } from './engine';
import { Music, type Mood } from './music';
import { UI, type UiName } from './ui';

type Name = UiName | 'splash' | 'land' | 'wood' | 'crash' | 'flip' | 'finish' | 'rattle' | 'reveal';

/** All sounds are synthesised into buffers at start-up; nothing is downloaded. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private readonly bank = {} as Record<Name, AudioBuffer>;
  private volume = 0.7;
  private engineVolume = 0.7;
  private musicVolume = 0.7;
  private effects = 1;
  private buttons = 1;
  private windVolume = 1;
  private music: Music | null = null;
  private mood: Mood = 'menu';
  engine: Engine | null = null;

  /** Browsers only allow audio after a click or key press. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    const make = (secs: number, f: (t: number, noise: () => number) => number): AudioBuffer => {
      const b = ctx.createBuffer(1, Math.ceil(secs * ctx.sampleRate), ctx.sampleRate);
      const d = b.getChannelData(0);
      let low = 0;
      const noise = (): number => (low += (Math.random() * 2 - 1 - low) * 0.22);
      for (let i = 0; i < d.length; i++) d[i] = f(i / ctx.sampleRate, noise);
      return b;
    };
    const thump = (t: number, f0: number, f1: number, k: number): number => Math.sin(Math.PI * 2 * (f1 * t + ((f0 - f1) * (1 - Math.exp(-30 * t))) / 30)) * Math.exp(-k * t);
    this.bank.splash = make(0.5, (t, n) => n() * 1.8 * Math.exp(-8 * t) * (1 - Math.exp(-90 * t)));
    this.bank.land = make(0.35, (t, n) => thump(t, 130, 40, 12) + n() * Math.exp(-20 * t) * 1.2);
    this.bank.wood = make(0.35, (t, n) => (thump(t, 420, 260, 26) + thump(t + 0.004, 690, 510, 34) * 0.6) * 0.7 + n() * Math.exp(-25 * t) * 1.8);
    this.bank.crash = make(0.9, (t, n) => thump(t, 90, 32, 5) * 1.1 + n() * Math.exp(-6 * t) * 2 + (thump(t, 1320, 1180, 9) + thump(t, 1970, 1890, 12)) * 0.18);
    const bell = (t: number, f: number, at: number): number => (t < at ? 0 : Math.sin((t - at) * Math.PI * 2 * f) * Math.exp(-7 * (t - at)) * 0.35);
    this.bank.flip = make(0.6, (t) => bell(t, 660, 0) + bell(t, 880, 0.07) + bell(t, 1320, 0.14));
    this.bank.finish = make(1.4, (t) => bell(t, 523, 0) + bell(t, 659, 0.12) + bell(t, 784, 0.24) + bell(t, 1047, 0.36) * 1.3);

    // A box shaking on the ground, then what was inside it.
    this.bank.rattle = make(0.5, (t, n) => {
      const beat = (t * 10.8) % 1;
      const k = (0.35 + t * 1.3) * Math.exp(-beat * 9);
      return (Math.sin(beat * 92) * 0.5 + n() * 1.5) * k * 0.8;
    });
    this.bank.reveal = make(2.2, (t, n) => [0, 4, 7, 11, 14].reduce((s, m, i) => s + bell(t * 0.75, 440 * 2 ** (m / 12), i * 0.05), 0) * 0.8 + n() * Math.exp(-14 * t) * 0.9);

    for (const name of Object.keys(UI) as UiName[]) this.bank[name] = make(UI[name].secs, UI[name].at(ctx.sampleRate));

    const loop = ctx.createBufferSource();
    loop.buffer = make(3, (_, n) => n());
    loop.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    loop.connect(this.windFilter).connect(this.windGain).connect(this.master);
    loop.start();
    this.engine = new Engine(ctx, this.master, loop.buffer!);
    this.engine.volume = this.engineVolume;
    this.music = new Music(ctx, this.master);
    this.music.setVolume(this.musicVolume);
    this.music.play(this.mood);
  }

  /** The music never stops; it changes with what you are doing. Remembered until sound is allowed to start. */
  feel(mood: Mood): void {
    this.mood = mood;
    this.music?.play(mood);
  }
  /** A crash knocks the music back for a moment, and boost opens it up. */
  stun(on: boolean): void {
    this.music?.stun(on);
  }
  lift(on: boolean): void {
    this.music?.lift(on);
  }
  /** Silence everything while the page is out of sight, or everything but the music. */
  sleep(on: boolean, music: boolean): void {
    if (on) {
      this.engine?.update(1, 0, 0, false, false, 0, false);
      this.wind(0);
    }
    if (on && music) this.music?.ahead();
    else void (on ? this.ctx?.suspend() : this.ctx?.resume());
  }

  mix(m: { volume: number; engine: number; music: number; effects: number; buttons: number; wind: number }): void {
    this.effects = m.effects;
    this.buttons = m.buttons;
    this.windVolume = m.wind;
    this.volume = m.volume;
    this.engineVolume = m.engine;
    this.musicVolume = m.music;
    this.music?.setVolume(m.music);
    if (this.engine) this.engine.volume = m.engine;
    if (this.ctx) this.master.gain.value = m.volume;
  }

  play(name: Name, gain: number, rate = 1, share = this.effects): void {
    if (!this.ctx || this.volume === 0 || share === 0) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.bank[name];
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = gain * share;
    src.connect(g).connect(this.master);
    src.start();
  }

  /** A sound of the menu, at the loudness it was made for. */
  ui(name: UiName, rate = 1): void {
    this.play(name, UI[name].loud, rate, this.buttons);
  }

  wind(speed: number): void {
    if (!this.ctx) return;
    const k = clamp(speed / 45, 0, 1);
    this.windGain.gain.setTargetAtTime(k * k * 0.5 * this.windVolume, this.ctx.currentTime, 0.15);
    this.windFilter.frequency.setTargetAtTime(250 + k * 650, this.ctx.currentTime, 0.15);
  }
}
