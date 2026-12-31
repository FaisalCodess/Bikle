import { clamp } from './sim/dmath';
import type { SimInput } from './sim/input';

const EVERY = 6; // ticks, the same as a ghost
const STEER = 7; // steps to either side

/**
 * What a rider pressed, for everybody to see under a replay: two bytes, 20 times a second. A tap in between counts for the whole
 * step. That is plenty to look at and far too rough to ride: the exact presses stay on the server, or you could hand in somebody
 * else's run as your own.
 */
export class KeyLog {
  private data: number[] = [];

  /** `clock` is the clock of the run after this input. */
  tick(clock: number, i: SimInput): void {
    if (clock < 1) return;
    const o = Math.floor((clock - 1) / EVERY) * 2;
    const d = this.data;
    while (d.length < o + 2) d.push(STEER, 0);
    d[o] = Math.round(clamp(i.steer, -1, 1) * STEER) + STEER;
    d[o + 1] |= (i.throttle > 0.1 ? 1 : 0) | (i.brake > 0.1 ? 2 : 0) | (i.jump ? 4 : 0) | (i.drift ? 8 : 0) | (i.boost ? 16 : 0) | (i.flip < 0 ? 32 : 0) | (i.flip > 0 ? 64 : 0);
  }
  save(): string {
    let out = '';
    for (const b of this.data) out += String.fromCharCode(b);
    return btoa(out);
  }
}

/** Reads what a KeyLog wrote. */
export class KeyTrack {
  private readonly raw: string;

  constructor(text: string) {
    this.raw = atob(text);
  }
  get empty(): boolean {
    return this.raw.length < 2;
  }
  /** What was held at a moment of the run. Steering glides from one step to the next. */
  at(ticks: number, out: SimInput): void {
    const last = Math.floor(this.raw.length / 2) - 1;
    const k = clamp(ticks / EVERY, 0, Math.max(0, last));
    const i = Math.floor(k);
    const steer = (n: number): number => (this.raw.charCodeAt(Math.min(n, last) * 2) - STEER) / STEER;
    out.steer = steer(i) + (steer(i + 1) - steer(i)) * (k - i);
    const f = this.raw.charCodeAt(i * 2 + 1);
    out.throttle = f & 1;
    out.brake = f & 2 ? 1 : 0;
    out.jump = (f & 4) !== 0;
    out.drift = (f & 8) !== 0;
    out.boost = (f & 16) !== 0;
    out.flip = f & 32 ? -1 : f & 64 ? 1 : 0;
  }
}
