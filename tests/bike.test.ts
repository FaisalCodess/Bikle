import { describe, expect, it } from 'vitest';
import { BikeSim, Ev } from '../src/sim/bike';
import { DT, TUNING } from '../src/sim/tuning';
import type { Obstacle } from '../src/sim/world';
import { flat, idle, recorder, ride, until } from './helpers';

const wall = (z: number, h: number, kind: Obstacle['kind'] = 'wall'): Obstacle => ({ kind, x: 0, y: h / 2, z, hx: 30, hy: h / 2, hz: 0.3, yaw: 0, pitch: 0, breakable: kind === 'fence' });

describe('speed', () => {
  it('reaches full speed in a few seconds just by holding forward', () => {
    const sim = new BikeSim(flat());
    let t90 = 0, t = 0;
    ride(sim, 6, { throttle: 1 }, (s) => { t += DT; if (!t90 && s.s.speed > TUNING.maxSpeed * 0.9) t90 = t; });
    console.log(`90% speed in ${t90.toFixed(2)} s, top ${(sim.s.speed * 3.6).toFixed(0)} km/h`);
    expect(t90).toBeLessThan(3.2);
    expect(sim.s.speed).toBeGreaterThan(35);
  });
  it('goes well past that on boost', () => {
    const sim = new BikeSim(flat());
    ride(sim, 4, { throttle: 1 });
    sim.s.boost = 1;
    ride(sim, 2, { throttle: 1, boost: true });
    expect(sim.s.speed).toBeGreaterThan(46);
  });
});

describe('drifting', () => {
  const corner = (drift: boolean, seconds = 0.9): { turned: number; speed: number; slip: number } => {
    const sim = new BikeSim(flat());
    ride(sim, 3, { throttle: 1 });
    const way = (): number => Math.atan2(sim.s.vx, sim.s.vz);
    const from = way();
    ride(sim, seconds, { throttle: 1, steer: 1, drift });
    const slip = Math.abs(sim.s.heading - way());
    ride(sim, 0.5, { throttle: 1 });
    return { turned: Math.abs(way() - from), speed: Math.hypot(sim.s.vx, sim.s.vz), slip };
  };
  it('goes sideways, turns tighter and keeps its speed', () => {
    const grip = corner(false), drift = corner(true);
    console.log('corner grip', JSON.stringify(grip), 'drift', JSON.stringify(drift));
    expect(drift.slip).toBeGreaterThan(0.4);
    expect(drift.turned).toBeGreaterThan(grip.turned * 1.35);
    expect(drift.speed).toBeGreaterThan(30);
  });
  it('is not a way to go faster than a straight line', () => {
    const sim = new BikeSim(flat());
    ride(sim, 4, { throttle: 1 });
    let top = 0;
    for (let k = 0; k < 8; k++) ride(sim, 0.5, { throttle: 1, drift: true, steer: k % 2 ? 1 : -1 }, () => (top = Math.max(top, Math.hypot(sim.s.vx, sim.s.vz))));
    expect(top).toBeLessThan(TUNING.maxSpeed + 1);
  });
});

/** Full-speed jump on the flat, holding a flip for `flip` seconds once airborne, and then one the other way for `then` seconds. */
function trick(flip: number, dir: 1 | -1 = 1, ramp = false, then = 0): { rec: ReturnType<typeof recorder>; sim: BikeSim; air: number; apex: number } {
  const lip = -120;
  const sim = new BikeSim(flat([], ramp ? (_, z) => (z > lip - 15 && z <= lip ? ((z - lip + 15) / 15) * 4.2 : 0) : undefined));
  const rec = recorder();
  until(sim, () => sim.s.z > lip - 1.2, { throttle: 1 });
  ride(sim, DT, { throttle: 1, jump: true }, rec.tick);
  let air = 0, apex = 0;
  ride(sim, 2 * DT, { throttle: 1 }, rec.tick);
  const left = (): boolean => sim.s.grounded === 1 || sim.s.crash > 0;
  for (let k = 0; k < 600 && !left(); k++) {
    air += DT;
    apex = Math.max(apex, sim.s.y);
    ride(sim, DT, { throttle: 1, flip: air < flip ? dir : air > flip + 0.05 && air < flip + 0.05 + then ? -dir : 0 }, rec.tick);
  }
  return { rec, sim, air, apex };
}

describe('jumps and flips', () => {
  it('jumps the moment you press, and a tap goes as high as a hold', () => {
    const top = (hold: number): number => {
      const sim = new BikeSim(flat());
      sim.step({ ...idle(), jump: true });
      expect(sim.s.grounded).toBe(0);
      let y = 0;
      for (let k = 1; k < 140; k++) { sim.step({ ...idle(), jump: k < hold }); y = Math.max(y, sim.s.y); }
      expect(Math.abs(sim.s.flips)).toBeLessThan(0.08);
      return y;
    };
    expect(top(2)).toBeGreaterThan(3.3);
    expect(top(100)).toBeCloseTo(top(2), 5);
  });
  it('lands one backflip off a flat jump, and is paid in boost', () => {
    const plain = trick(0), one = trick(0.72);
    console.log(`flat jump: ${plain.air.toFixed(2)} s in the air, ${plain.apex.toFixed(1)} m high`);
    expect(plain.rec.has(Ev.Crash)).toBe(false);
    expect(one.rec.list.find((e) => e[0] === Ev.Flip)?.[1]).toBe(1);
    expect(one.sim.s.boost).toBeGreaterThan(0.3);
    expect(one.sim.s.speed).toBeGreaterThan(plain.sim.s.speed + 3);
  });
  it('counts front flips too', () => {
    expect(trick(0.72, -1).rec.list.find((e) => e[0] === Ev.Flip)?.[1]).toBe(-1);
  });
  it('crashes when a flip is left half done', () => {
    let crashed = 0;
    for (let h = 0.3; h < 1.2; h += 0.05) if (trick(h).rec.has(Ev.Crash)) crashed++;
    expect(crashed).toBeGreaterThan(2);
  });
  it('counts one of each as a merge flip, paid like a double', () => {
    let found = 0;
    for (const dir of [1, -1] as const) for (let a = 0.6; a < 0.9; a += 0.04) for (let b = 0.7; b < 1.2; b += 0.04) {
      const r = trick(a, dir, true, b);
      const m = r.rec.list.find((e) => e[0] === Ev.Merge);
      if (!m) continue;
      found++;
      expect(m[1]).toBe(2);
      expect(r.rec.has(Ev.Flip)).toBe(false);
      expect(r.sim.s.boost).toBeCloseTo(trick(0, 1, true).sim.s.boost + 1, 5);
    }
    expect(found).toBeGreaterThan(5);
  });
  it('gives nothing for rocking to and fro', () => {
    const r = trick(0.3, 1, true, 0.3);
    expect(r.rec.has(Ev.Merge) || r.rec.has(Ev.Flip)).toBe(false);
  });
  it('braking in the air doesn’t flip, and a plain jump is never a rough landing', () => {
    // Onto hills of every size and slope
    for (let k = 0; k < 40; k++) {
      const sim = new BikeSim(flat([], (_x, z) => 6 + 5.5 * Math.sin(z / (5 + (k % 8) * 3) + k)));
      const rec = recorder();
      ride(sim, 5, { throttle: 1 }, rec.tick);
      for (let j = 0; j < 4 && !sim.wrecked; j++) {
        ride(sim, DT, { throttle: 1, jump: true }, rec.tick);
        ride(sim, 1.4, { throttle: 1, brake: j % 2 }, rec.tick);
      }
      expect(rec.has(Ev.Sloppy)).toBe(false);
      expect(rec.has(Ev.Flip)).toBe(false);
    }
  });
  it('has room for two flips off a ramp', () => {
    const plain = trick(0, 1, true);
    let best = 0;
    const holds: string[] = [];
    for (let h = 0.4; h < 2.2; h += 0.05) {
      const r = trick(h, 1, true);
      const f = r.rec.list.find((e) => e[0] === Ev.Flip)?.[1] ?? 0;
      best = Math.max(best, f);
      holds.push(`${h.toFixed(2)}:${r.rec.has(Ev.Crash) ? 'x' : f}`);
    }
    console.log(`ramp jump: ${plain.air.toFixed(2)} s, ${plain.apex.toFixed(1)} m high. flips by hold time: ${holds.join(' ')}`);
    expect(best).toBeGreaterThanOrEqual(2);
  });
});

describe('hitting things', () => {
  const into = (o: Obstacle, throttle = 1): { sim: BikeSim; rec: ReturnType<typeof recorder> } => {
    const sim = new BikeSim(flat([o]));
    const rec = recorder();
    ride(sim, 6, { throttle }, rec.tick);
    return { sim, rec };
  };
  it('smashes through fences and keeps going', () => {
    const { sim, rec } = into(wall(-180, 1.2, 'fence'));
    expect(rec.has(Ev.Smash)).toBe(true);
    expect(rec.has(Ev.Crash)).toBe(false);
    expect(sim.s.speed).toBeGreaterThan(28);
  });
  it('ends the run when it hits a wall at speed, and starts again from zero', () => {
    const { sim, rec } = into(wall(-180, 2));
    expect(rec.list.filter((e) => e[0] === Ev.Crash).length).toBe(1);
    expect(sim.wrecked).toBe(true);
    const stopped = sim.clock;
    ride(sim, 1, { throttle: 1 });
    expect(sim.clock).toBe(stopped);
    expect(sim.s.z).toBeLessThan(-180);
    sim.reset();
    expect([sim.wrecked, sim.clock, sim.s.z, sim.s.crash]).toEqual([false, 0, -290, 0]);
  });
  it('only bumps a wall at low speed', () => {
    expect(into(wall(-280, 2), 0.25).rec.has(Ev.Crash)).toBe(false);
  });
});
