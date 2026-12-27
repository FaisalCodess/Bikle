import { clamp } from '../sim/dmath';

const FIRES = 48; // power strokes in the loop, enough that you never hear it repeat
const BASE = 44; // power strokes a second at normal playback speed

/**
 * A big, soft single-cylinder engine. The sound is a loop of separate exhaust thumps, each a
 * little different, played faster as the revs rise. It speaks up when you pull away, change gear
 * or open the boost, and settles into the background at a steady speed.
 */
export class Engine {
  volume = 0.7;
  private readonly thumps: AudioBufferSourceNode;
  private readonly hum: OscillatorNode;
  private readonly tone: BiquadFilterNode;
  private readonly gain: GainNode;
  private readonly jet: GainNode;
  private readonly scrub: GainNode;
  private rev = 0.1;
  private gear = 0;
  private work = 0;
  private last = 0;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer) {
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.4;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.thumps = ctx.createBufferSource();
    this.thumps.buffer = exhaust(ctx);
    this.thumps.loop = true;
    this.thumps.connect(this.tone);
    // A plain low note underneath gives it body without any buzz.
    this.hum = ctx.createOscillator();
    this.hum.type = 'sine';
    const low = ctx.createGain();
    low.gain.value = 0.16;
    this.hum.connect(low).connect(this.gain);
    this.tone.connect(this.gain).connect(out);
    this.thumps.start();
    this.hum.start();

    const n = ctx.createBufferSource();
    n.buffer = noise;
    n.loop = true;
    const rush = ctx.createBiquadFilter();
    rush.type = 'bandpass';
    rush.frequency.value = 520;
    rush.Q.value = 0.5;
    this.jet = ctx.createGain();
    this.jet.gain.value = 0;
    n.connect(rush).connect(this.jet).connect(out);
    // Tyres sliding over loose ground in a drift.
    const dirt = ctx.createBiquadFilter();
    dirt.type = 'bandpass';
    dirt.frequency.value = 1150;
    dirt.Q.value = 0.6;
    this.scrub = ctx.createGain();
    this.scrub.gain.value = 0;
    n.connect(dirt).connect(this.scrub).connect(out);
    n.start();
  }

  update(dt: number, speed: number, throttle: number, airborne: boolean, boosting: boolean, drift: number, on: boolean): void {
    // Few, long gears: the pitch climbs, eases back, and climbs again.
    while (this.gear < 2 && speed > GEARS[this.gear + 1]) this.gear++;
    while (this.gear > 0 && speed < GEARS[this.gear] - 2.5) this.gear--;
    const lo = GEARS[this.gear];
    const inGear = clamp((speed - lo) / (GEARS[this.gear + 1] - lo), 0, 1);
    const want = airborne ? this.rev + (0.62 + throttle * 0.12 - this.rev) * 0.5 : 0.08 + this.gear * 0.13 + inGear * 0.42 + throttle * 0.08 + (boosting ? 0.14 : 0);
    this.rev += (want - this.rev) * (1 - Math.exp(-dt * 4.5));
    // How hard the engine is pulling. Cruising flat out is not hard work.
    const gain = dt > 0 ? clamp((speed - this.last) / dt / 14, 0, 1) : 0;
    this.last = speed;
    const effort = boosting ? 1 : airborne ? 0.15 : throttle * (0.3 + 0.7 * gain);
    this.work += (effort - this.work) * (1 - Math.exp(-dt * (effort > this.work ? 5 : 1.6)));
    const t = this.ctx.currentTime;
    const rate = 0.72 + clamp(this.rev, 0, 1) * 1.25;
    this.thumps.playbackRate.setTargetAtTime(rate, t, 0.05);
    this.hum.frequency.setTargetAtTime(BASE * rate, t, 0.05);
    this.tone.frequency.setTargetAtTime(420 + this.rev * 340 + this.work * 560, t, 0.08);
    this.gain.gain.setTargetAtTime(on ? (0.3 + this.work * 0.42) * this.volume : 0, t, on ? 0.12 : 0.06);
    this.scrub.gain.setTargetAtTime(on && !airborne ? drift * 0.42 : 0, t, 0.09);
    this.jet.gain.setTargetAtTime(on && boosting ? 0.6 : 0, t, boosting ? 0.06 : 0.25);
  }
}
const GEARS = [0, 11, 23, 48];

/** One loop of exhaust thumps, wrapped round so the seam can't be heard. */
function exhaust(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const gap = rate / BASE;
  const size = Math.round(FIRES * gap);
  const buffer = ctx.createBuffer(1, size, rate);
  const out = buffer.getChannelData(0);
  const long = Math.floor(gap * 3);
  for (let i = 0; i < FIRES; i++) {
    const at = Math.round(i * gap + (Math.random() - 0.5) * gap * 0.035);
    const loud = 0.92 + Math.random() * 0.16;
    const f = 88 * (0.985 + Math.random() * 0.03);
    let hiss = 0;
    for (let k = 0; k < long; k++) {
      const t = k / rate;
      const rise = 1 - Math.exp(-t * 700); // no click at the front
      hiss += (Math.random() * 2 - 1 - hiss) * 0.12;
      out[(at + k + size) % size] += loud * rise * (Math.sin(6.2832 * f * t) * Math.exp(-t * 62) * 0.5 + Math.sin(6.2832 * f * 2.02 * t + 0.6) * Math.exp(-t * 90) * 0.42 + Math.sin(6.2832 * f * 3.4 * t + 1.1) * Math.exp(-t * 130) * 0.26 + hiss * Math.exp(-t * 85) * 0.3);
    }
  }
  return buffer;
}
