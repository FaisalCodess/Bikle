import { BikeSim } from './sim/bike';
import type { SimInput } from './sim/input';
import type { World } from './sim/world';

/** Longest run that can go on a leaderboard. */
export const MAX_TICKS = 120 * 240;

/** Every button press of a run. The physics is exact, so replaying them gives the same time on any computer. */
export class InputLog {
  private data = new Uint8Array(4096);
  private n = 0;
  private a = -1;
  private b = 0;
  private c = 0;
  private f = 0;
  private run = 0;
  private ticks = 0;

  reset(): void {
    this.n = this.run = this.ticks = 0;
    this.a = -1;
  }

  add(i: SimInput): void {
    if (this.ticks++ > MAX_TICKS * 2) return;
    const a = Math.round(i.steer * 127) + 127;
    const b = Math.round(i.throttle * 15) | (Math.round(i.brake * 15) << 4);
    const c = (i.boost ? 1 : 0) | (i.drift ? 2 : 0) | (i.jump ? 4 : 0);
    const f = i.flip > 0 ? 1 : i.flip < 0 ? 2 : 0;
    if (a === this.a && b === this.b && c === this.c && f === this.f && this.run < 2047) {
      this.run++;
      return;
    }
    this.flush();
    this.a = a;
    this.b = b;
    this.c = c;
    this.f = f;
    this.run = 1;
  }

  // Four bytes per change: steering, pedals, buttons with the low bits of the length, the rest of it with the flip.
  private flush(): void {
    if (this.a < 0 || this.run === 0) return;
    if (this.n + 5 > this.data.length) {
      const d = new Uint8Array(this.data.length * 2);
      d.set(this.data);
      this.data = d;
    }
    const d = this.data;
    d[this.n++] = this.a;
    d[this.n++] = this.b;
    d[this.n++] = this.c | ((this.run & 31) << 3);
    d[this.n++] = (this.run >> 5) | (this.f << 6);
  }

  save(): string {
    this.flush();
    this.run = 0;
    this.a = -1;
    let out = '';
    for (let i = 0; i < this.n; i += 4096) out += String.fromCharCode(...this.data.subarray(i, Math.min(this.n, i + 4096)));
    return btoa(out);
  }
}

/** Ride a recorded run again. Returns its time in ticks, or null if it never reached the goal. */
export function replay(world: World, log: string, each?: (sim: BikeSim, input: SimInput) => void): number | null {
  const raw = atob(log);
  const sim = new BikeSim(world);
  const input: SimInput = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
  each?.(sim, input);
  let total = 0;
  for (let i = 0; i + 3 < raw.length; i += 4) {
    const [a, b, c, d] = [raw.charCodeAt(i), raw.charCodeAt(i + 1), raw.charCodeAt(i + 2), raw.charCodeAt(i + 3)];
    if (a > 254 || d >> 6 === 3) return null;
    for (let k = (c >> 3) | ((d & 63) << 5); k > 0; k--) {
      if (++total > MAX_TICKS * 2) return null;
      input.steer = (a - 127) / 127;
      input.throttle = (b & 15) / 15;
      input.brake = (b >> 4) / 15;
      input.boost = (c & 1) !== 0;
      input.drift = (c & 2) !== 0;
      input.jump = (c & 4) !== 0;
      input.flip = d >> 6 === 1 ? 1 : d >> 6 === 2 ? -1 : 0;
      sim.step(input);
      each?.(sim, input);
      if (sim.finished) return sim.clock <= MAX_TICKS ? sim.clock : null;
      if (sim.drowned || sim.wrecked) return null;
    }
  }
  return null;
}
