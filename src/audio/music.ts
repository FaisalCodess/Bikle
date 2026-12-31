/**
 * One song for the whole game, written as notes and played by a few synthesised instruments. Nothing is downloaded.
 * It is calm in the menu. On the bike, drums, a running bass and a bright lead join in at twice the speed, on the same
 * bars: they are always being played, and riding only turns them up. So the music never stops or starts over.
 */

const BEAT = 60 / 72;
const BAR = BEAT * 4;
type Note = readonly [beat: number, midi: number, beats: number];

const CHORDS: Record<string, number[]> = {
  F: [53, 57, 60, 64, 67], Em: [52, 59, 62, 67], Dm: [50, 57, 60, 65], C: [48, 55, 59, 64], G: [55, 59, 62, 64], Am: [57, 60, 64, 67],
  CE: [52, 55, 60, 64], Gs: [55, 60, 62, 65], Fl: [53, 57, 60, 64],
};
const ROOT: Record<string, number> = { F: 41, Em: 40, Dm: 38, C: 36, G: 43, Am: 45, CE: 40, Gs: 43, Fl: 41 };
const A = ['F', 'Em', 'Dm', 'C', 'F', 'G', 'Am', 'Am'];
const B = ['Am', 'Fl', 'CE', 'G', 'Am', 'Fl', 'Dm', 'Gs'];
const TUNE_A: Note[][] = [
  [[0, 76, 1.5], [1.5, 74, 0.5], [2, 72, 1], [3, 69, 1]], [[0, 67, 2], [2, 71, 1], [3, 74, 1]], [[0, 72, 1.5], [1.5, 69, 0.5], [2, 65, 1], [3, 69, 1]], [[0, 67, 3.5]],
  [[0, 76, 1.5], [1.5, 74, 0.5], [2, 76, 1], [3, 79, 1]], [[0, 74, 2], [2, 71, 1], [3, 67, 1]], [[0, 72, 1], [1, 71, 1], [2, 69, 2]], [[2, 76, 1], [3, 74, 1]],
];
const TUNE_B: Note[][] = [
  [[0.5, 76, 0.5], [1, 79, 1], [2, 81, 2]], [[0, 79, 1.5], [1.5, 76, 0.5], [2, 72, 2]], [[0.5, 74, 0.5], [1, 76, 1], [2, 79, 2]], [[0, 74, 3]],
  [[0.5, 76, 0.5], [1, 79, 1], [2, 81, 1], [3, 84, 1]], [[0, 81, 1.5], [1.5, 79, 0.5], [2, 76, 2]], [[0, 77, 1], [1, 76, 1], [2, 74, 1], [3, 72, 1]], [[0, 74, 3]],
];
interface Part { chords: string[]; tune: Note[][] | null; ripple: number; beat: boolean; bass: boolean }
/** The whole piece: about two and a half minutes, then round again. */
const SONG: Part[] = [
  { chords: A, tune: null, ripple: 0.7, beat: false, bass: false },
  { chords: A, tune: TUNE_A, ripple: 0.8, beat: false, bass: true },
  { chords: B, tune: TUNE_B, ripple: 0.9, beat: true, bass: true },
  { chords: A, tune: TUNE_A, ripple: 1, beat: true, bass: true },
  { chords: B, tune: null, ripple: 1, beat: false, bass: true },
  { chords: A, tune: TUNE_A, ripple: 0.8, beat: true, bass: true },
];
const RIPPLE = [0, 2, 1, 3, 2, 4, 3, 1]; // which chord note on each half beat
/** The riding band, in sixteenths of a bar. */
const KICK = [0, 4, 7, 8, 12];
const SNARE = [2, 6, 10, 14];
const RUN = [0, 0, 12, 0, 7, 0, 12, 7, 0, 0, 12, 0, 7, 12, 10, 7];
const LEAD = [0, 2, 3, 2, 1, 3, 2, 4, 0, 2, 4, 3, 1, 2, 3, 1];
/** Where you are: it sets how much of the band plays, how loud, and how open it sounds. */
export type Mood = 'menu' | 'ride' | 'pause';
const MOODS: Record<Mood, { band: number; loud: number; lid: number }> = {
  menu: { band: 0, loud: 1.7, lid: 19000 },
  ride: { band: 1, loud: 1.25, lid: 19000 },
  // As if from behind a door
  pause: { band: 0.55, loud: 1.2, lid: 520 },
};
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export class Music {
  private readonly out: GainNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  /** The riding band has its own volume and its own brightness. */
  private readonly band: GainNode;
  private readonly shine: BiquadFilterNode;
  /** Over everything: shut when paused or crashed. */
  private readonly lid: BiquadFilterNode;
  private readonly hiss: AudioBuffer;
  private bar = 0;
  private next = 0;
  private timer = 0;
  /** Notes still to be put on the timeline, in order. A few at a time, so a bar never costs a frame. */
  private sheet: [t: number, play: () => void][] = [];
  private mood: Mood | null = null;
  private stunned = false;
  private lifted = false;
  private volume = 0.6;

  constructor(private readonly ctx: BaseAudioContext, to: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.lid = ctx.createBiquadFilter();
    this.lid.type = 'lowpass';
    this.lid.Q.value = 0.5;
    this.lid.frequency.value = 19000;
    this.out.connect(this.lid).connect(to);
    this.band = ctx.createGain();
    this.band.gain.value = 0;
    this.shine = ctx.createBiquadFilter();
    this.shine.type = 'lowpass';
    this.shine.Q.value = 0.6;
    this.shine.frequency.value = 3400;
    this.band.connect(this.shine).connect(this.out);
    this.dry = ctx.createGain();
    this.dry.connect(this.out);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    const hall = ctx.createConvolver();
    hall.buffer = room(ctx);
    this.wet.connect(hall).connect(this.out);
    this.hiss = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
    const d = this.hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.mood) this.fade(0.1);
  }

  /** Starts the song, or carries on with it in another mood. */
  play(mood: Mood): void {
    if (mood === this.mood) return;
    const first = this.mood === null;
    this.mood = mood;
    this.stunned = false;
    this.fade(first ? 1.2 : 0.25);
    this.band.gain.setTargetAtTime(MOODS[mood].band, this.ctx.currentTime, mood === 'menu' ? 0.5 : 0.12);
    this.shut(0.12);
    if (!first) return;
    this.next = this.ctx.currentTime + 0.1;
    this.write(this.ctx.currentTime + 1);
    this.timer = setInterval(() => this.write(this.ctx.currentTime + (document.hidden ? 2.6 : 1)), 40) as unknown as number;
  }
  /** The page is out of sight, where timers run once a second at best: write further ahead. */
  ahead(): void {
    if (this.mood) this.write(this.ctx.currentTime + 2.6);
  }
  stop(): void {
    clearInterval(this.timer);
  }

  stun(on: boolean): void {
    if (on === this.stunned) return;
    this.stunned = on;
    this.shut(on ? 0.03 : 0.2);
  }
  lift(on: boolean): void {
    if (on === this.lifted) return;
    this.lifted = on;
    this.shine.frequency.setTargetAtTime(on ? 11000 : 3400, this.ctx.currentTime, on ? 0.12 : 0.5);
  }

  private shut(slow: number): void {
    this.lid.frequency.setTargetAtTime(this.stunned ? 420 : MOODS[this.mood ?? 'menu'].lid, this.ctx.currentTime, slow);
  }
  private fade(slow: number): void {
    this.out.gain.setTargetAtTime(this.volume * MOODS[this.mood ?? 'menu'].loud, this.ctx.currentTime, slow);
  }

  /** Put every note up to that moment on the timeline. */
  write(until: number): void {
    const bars = SONG.length * 8;
    while (this.next < until + 0.2) {
      const at = this.bar % bars;
      const part = SONG[Math.floor(at / 8)];
      this.measure(this.next, part, at % 8);
      this.sheet.sort((a, b) => a[0] - b[0]);
      this.bar++;
      this.next += BAR;
    }
    let n = 0;
    while (n < this.sheet.length && this.sheet[n][0] < until) this.sheet[n++][1]();
    this.sheet.splice(0, n);
  }

  private measure(t: number, part: Part, i: number): void {
    const at = (when: number, play: (t: number) => void): void => void this.sheet.push([when, () => play(when)]);
    const name = part.chords[i];
    const chord = CHORDS[name];
    at(t, (w) => this.pad(w, chord));
    if (part.bass) {
      at(t, (w) => this.bass(w, ROOT[name], BEAT * 2.4));
      at(t + BEAT * 2.5, (w) => this.bass(w, ROOT[name] + (i % 2 ? 7 : 0), BEAT * 1.4));
    }
    for (let k = 0; k < 8; k++) {
      const n = RIPPLE[(k + (i % 2) * 3) % 8];
      const note = chord[n % chord.length] + 12 + (n >= chord.length ? 12 : 0);
      at(t + k * BEAT * 0.5 + Math.random() * 0.012, (w) => this.pluck(w, note, (k % 4 === 0 ? 0.052 : 0.034) * part.ripple * (0.8 + Math.random() * 0.4), k % 2 ? 0.45 : -0.45));
    }
    for (const [b, midi, len] of part.tune?.[i] ?? []) at(t + b * BEAT + Math.random() * 0.015, (w) => this.keys(w, midi, len * BEAT, 0.12));
    if (part.beat) {
      at(t, (w) => this.thud(w));
      at(t + BEAT * 2.5, (w) => this.thud(w, 0.6));
      for (let k = 1; k < 8; k += 2) at(t + k * BEAT * 0.5, (w) => this.brush(w, k === 3 || k === 7 ? 0.03 : 0.016));
    }
    for (let k = 0; k < 16; k++) at(t + (k * BAR) / 16, (w) => this.race(w, k, ROOT[name], chord, i));
  }

  /** A sixteenth of a bar of the riding band. */
  private race(t: number, k: number, root: number, chord: number[], i: number): void {
    const step = BAR / 16;
    if (KICK.includes(k)) this.boom(t);
    // A roll into the next round of eight
    if (SNARE.includes(k) || (i === 7 && k > 12)) this.crack(t, k % 2 ? 0.1 : 0.17);
    this.hat(t, k % 2 ? 0.045 : 0.026, k === 15 ? 0.09 : 0.022);
    this.buzz(t, root + RUN[k], step * 0.82, 0.15, 480);
    const n = LEAD[(k + i * 3) % 16];
    this.buzz(t, chord[n % chord.length] + 12 + (n >= chord.length ? 12 : 0), step * 0.5, k % 4 === 0 ? 0.05 : 0.034, 2600);
  }
  private hand(t: number, loud: number, die: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.004);
    g.gain.setTargetAtTime(0, t + 0.006, die);
    g.connect(this.band);
    return g;
  }
  private boom(t: number): void {
    const o = this.voice('sine', 135, t, t + 0.4);
    o.frequency.setTargetAtTime(48, t, 0.028);
    o.connect(this.hand(t, 0.42, 0.085));
  }
  private crack(t: number, loud: number): void {
    this.dust(t, 1900, 0.7, this.hand(t, loud * 1.5, 0.05));
    this.voice('triangle', 205, t, t + 0.2).connect(this.hand(t, loud, 0.035));
  }
  private hat(t: number, loud: number, die: number): void {
    this.dust(t, 8200, 0.9, this.hand(t, loud * 1.8, die));
  }
  private dust(t: number, f: number, q: number, to: AudioNode): void {
    const s = this.ctx.createBufferSource();
    s.buffer = this.hiss;
    const b = this.ctx.createBiquadFilter();
    b.type = 'bandpass';
    b.frequency.value = f;
    b.Q.value = q;
    s.connect(b).connect(to);
    s.start(t);
  }
  /** Bass and lead: a saw with the edge taken off. */
  private buzz(t: number, midi: number, len: number, loud: number, bright: number): void {
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.setValueAtTime(bright * 2.2, t);
    low.frequency.setTargetAtTime(bright * 0.6, t, 0.05);
    this.voice('sawtooth', hz(midi), t, t + len + 0.2).connect(low).connect(this.hand(t, loud, len * 0.45));
  }

  private voice(type: OscillatorType, f: number, from: number, to: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.start(from);
    o.stop(to);
    return o;
  }
  private amp(send: number, pan = 0): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = 0;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    p.connect(this.dry);
    if (send > 0) {
      const s = this.ctx.createGain();
      s.gain.value = send;
      p.connect(s).connect(this.wet);
    }
    return g;
  }

  /** Slow, breathing chords. */
  private pad(t: number, chord: number[]): void {
    const end = t + BAR + 2.6;
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.Q.value = 0.3;
    low.frequency.setValueAtTime(420, t);
    low.frequency.linearRampToValueAtTime(1050, t + BAR * 0.6);
    low.frequency.linearRampToValueAtTime(480, end);
    const g = this.amp(0.8);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.032, t + 1.5);
    g.gain.setValueAtTime(0.032, t + BAR);
    g.gain.linearRampToValueAtTime(0, end);
    low.connect(g);
    for (const m of chord) for (const off of [-5, 6]) {
      const o = this.voice('sawtooth', hz(m), t, end);
      o.detune.value = off;
      o.connect(low);
    }
  }

  /** An electric piano with a soft bell in its attack. */
  private keys(t: number, midi: number, len: number, loud: number): void {
    const f = hz(midi);
    const end = t + len + 1.9;
    const g = this.amp(0.75, 0.12);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.012);
    g.gain.setTargetAtTime(loud * 0.42, t + 0.02, 0.5);
    g.gain.setTargetAtTime(0, t + len, 0.35);
    const o = this.voice('sine', f, t, end);
    const bell = this.voice('sine', f * 2, t, end);
    const bend = this.ctx.createGain();
    bend.gain.setValueAtTime(f * 1.1, t);
    bend.gain.setTargetAtTime(f * 0.16, t, 0.22);
    bell.connect(bend).connect(o.frequency);
    o.connect(g);
  }

  /** Little wooden notes rippling through the chord. */
  private pluck(t: number, midi: number, loud: number, pan: number): void {
    const g = this.amp(0.9, pan);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.01, 0.26);
    this.voice('triangle', hz(midi), t, t + 1.7).connect(g);
  }

  private bass(t: number, midi: number, len: number): void {
    const g = this.amp(0.05);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.15, t + 0.04);
    g.gain.setTargetAtTime(0.09, t + 0.05, 0.4);
    g.gain.setTargetAtTime(0, t + len, 0.12);
    this.voice('sine', hz(midi), t, t + len + 0.8).connect(g);
    const over = this.ctx.createGain();
    over.gain.value = 0.22;
    this.voice('triangle', hz(midi + 12), t, t + len + 0.8).connect(over).connect(g);
  }

  private thud(t: number, k = 1): void {
    const g = this.amp(0.05);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.16 * k, t + 0.008);
    g.gain.setTargetAtTime(0, t + 0.02, 0.075);
    const o = this.voice('sine', 88, t, t + 0.6);
    o.frequency.setTargetAtTime(47, t, 0.045);
    o.connect(g);
  }
  private brush(t: number, loud: number): void {
    const s = this.ctx.createBufferSource();
    s.buffer = this.hiss;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 5200;
    f.Q.value = 0.5;
    const g = this.amp(0.3, 0.2);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.012);
    g.gain.setTargetAtTime(0, t + 0.02, 0.045);
    s.connect(f).connect(g);
    s.start(t);
  }
}

/** The echo of a big, soft room. */
function room(ctx: BaseAudioContext): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * 3);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // Highs die away first, as they do in a real room.
      low += (Math.random() * 2 - 1 - low) * (0.42 * (1 - t) + 0.05);
      d[i] = low * (1 - t) ** 3.2 * Math.min(1, i / 300);
    }
  }
  return b;
}
