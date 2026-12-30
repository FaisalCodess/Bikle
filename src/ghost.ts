import type { BikeState } from './sim/bike';
import { clamp, lerp } from './sim/dmath';
import { DT } from './sim/tuning';

const EVERY = 6; // ticks, so 20 samples a second
const F = 7;
const TAU = Math.PI * 2;
const wrap = (a: number): number => a - Math.round(a / TAU) * TAU;

/** Records the current run in a fixed buffer, 14 bytes a sample. */
export class Recorder {
  private readonly data = new Int16Array(20 * 240 * F);
  private n = 0;

  reset(): void {
    this.n = 0;
  }
  tick(clock: number, s: BikeState): void {
    if (clock !== this.n * EVERY || this.n * F >= this.data.length) return;
    const o = this.n++ * F;
    const d = this.data;
    d[o] = s.x * 20;
    d[o + 1] = s.y * 20;
    d[o + 2] = s.z * 20;
    d[o + 3] = wrap(s.heading) * 10000;
    d[o + 4] = wrap(s.pitch) * 10000;
    d[o + 5] = s.speed * 100;
    d[o + 6] = s.grounded | (s.drift > 0.3 ? 2 : 0) | (s.boosting ? 4 : 0) | (s.crash > 0 ? 8 : 0);
  }
  save(): string {
    const b = new Uint8Array(this.data.buffer, 0, this.n * F * 2);
    let out = '';
    for (let i = 0; i < b.length; i += 4096) out += String.fromCharCode(...b.subarray(i, i + 4096));
    return btoa(out);
  }
}

/**
 * A smooth curve through a recording, `t` of the way from the second of four samples to the third. Samples are
 * 5 cm steps, 20 times a second: straight lines between them would jitter. Returns the place and, in `slope`, how fast it changes a sample.
 */
function curve(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  slope = (-u * u * a + (3 * t * t - 4 * t) * b + (-3 * t * t + 2 * t + 1) * c + t * t * d) / 2;
  return (u * u * u * a + (3 * t * t * t - 6 * t * t + 4) * b + (-3 * t * t * t + 3 * t * t + 3 * t + 1) * c + t * t * t * d) / 6;
}
let slope = 0;

/** Plays a recording back into a bike state. */
export class Ghost {
  private readonly d: Int16Array;
  readonly length: number;

  constructor(text: string) {
    const raw = atob(text);
    const b = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
    this.d = new Int16Array(b.buffer);
    this.length = Math.floor(this.d.length / F);
  }

  /** `ticks` may be fractional. */
  sample(ticks: number, out: BikeState): void {
    const at = clamp(ticks / EVERY, 0, this.length - 1.001);
    const i = Math.floor(at);
    const t = at - i;
    const a = i * F;
    const b = a + F;
    const d = this.d;
    const span = EVERY * DT;
    // Past either end the line goes straight on, so that it starts and ends exactly where the run did.
    const along = (k: number): number => {
      const [p, q] = [d[a + k], d[b + k]];
      return curve(i > 0 ? d[a - F + k] : 2 * p - q, p, q, i + 2 < this.length ? d[b + F + k] : 2 * q - p, t) / 20;
    };
    out.x = along(0);
    out.vx = slope / 20 / span;
    out.y = along(1);
    out.vy = slope / 20 / span;
    out.z = along(2);
    out.vz = slope / 20 / span;
    const turn = wrap((d[b + 3] - d[a + 3]) / 10000);
    const flip = wrap((d[b + 4] - d[a + 4]) / 10000);
    out.heading = d[a + 3] / 10000 + turn * t;
    out.pitch = d[a + 4] / 10000 + flip * t;
    out.yawVel = turn / span;
    out.spin = flip / span;
    out.speed = lerp(d[a + 5], d[b + 5], t) / 100;
    const f = d[a + 6];
    out.grounded = f & 1;
    out.drift = f & 2 ? 1 : 0;
    out.sliding = out.drift;
    out.boosting = f & 4 ? 1 : 0;
    out.crash = f & 8 ? 1 : 0;
  }
}
