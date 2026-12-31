import { expect, it } from 'vitest';
import { padStyle } from '../src/input/bindings';
import { FlipStick } from '../src/input/flipStick';
import { InputLog, replay } from '../src/replay';
import { BikeSim, Ev } from '../src/sim/bike';
import type { SimInput } from '../src/sim/input';
import { DT } from '../src/sim/tuning';
import { flat, idle, recorder } from './helpers';

it('forward is a front flip, back a backflip, and nothing happens on the ground', () => {
  const s = new FlipStick();
  expect([s.read(0, -1, -1, false), s.read(0, 0, -1, false)]).toEqual([0, 0]);
  expect(s.read(0, -0.9, 0.05, false)).toBe(-1);
  expect(s.read(0, 0, 0.1, false)).toBe(0);
  expect(s.read(0, 0.9, 0.15, false)).toBe(1);
  expect(s.read(0, -0.9, 0.2, false)).toBe(-1); // straight across to the other side
});
it('keeps steering and flipping apart', () => {
  const s = new FlipStick();
  expect(s.read(0.9, -0.65, 0.3, false)).toBe(0);
  expect(s.read(0.2, -0.5, 0.3, false)).toBe(0);
  expect(s.read(0.3, -0.8, 0.3, false)).toBe(-1);
  // Once it turns, a thumb that slides sideways doesn't stop it.
  expect(s.read(0.8, -0.45, 0.4, false)).toBe(-1);
  expect(s.read(0.8, -0.3, 0.5, false)).toBe(0);
});
it('ignores bumps while the stick is held, but not ramps', () => {
  const s = new FlipStick();
  s.read(0, -1, -1, false);
  expect(s.read(0, -1, 0.1, false)).toBe(0);
  expect(s.read(0, -1, 0.25, false)).toBe(-1);
  s.read(0, -1, -1, false);
  s.read(0, 0, 0.02, false);
  expect(s.read(0, -1, 0.05, false)).toBe(-1); // let go and pushed again: meant
  s.read(0, -1, -1, true);
  expect(s.read(0, -1, 0, true)).toBe(-1); // held while jumping: meant too
  expect(s.read(0, -1, 0.1, false)).toBe(-1);
});

/** Full speed, jump, and the stick held for `hold` seconds in the air. */
function jump(y: number, hold: number, button = 10): { flip: number | undefined; events: [number, number][]; sim: BikeSim; log: SimInput[] } {
  const sim = new BikeSim(flat());
  const rec = recorder();
  const stick = new FlipStick();
  const log: SimInput[] = [];
  for (let k = 0, left = 0; k < 900; k++) {
    const s = sim.s;
    if (!s.grounded) left++;
    const i = { ...idle(), throttle: 1, jump: k >= 360 && k < 360 + button };
    i.flip = stick.read(0, left * DT < hold ? y : 0, s.grounded ? -1 : s.airTime, i.jump);
    log.push(i);
    sim.step(i);
    rec.tick(sim);
    if (left > 5 && s.grounded) break;
  }
  return { flip: rec.list.find((e) => e[0] === Ev.Flip)?.[1], events: rec.list, sim, log };
}
it('lands a backflip and a front flip with the stick alone, even with the jump button still held', () => {
  expect(jump(-1, 0.72).flip).toBe(-1);
  expect(jump(1, 0.72).flip).toBe(1);
  expect(jump(-1, 0.72, 400).flip).toBe(-1);
  expect(jump(0, 0).flip).toBeUndefined();
});
it('never makes the bike jump', () => {
  const { events } = jump(1, 5);
  expect(events.filter((e) => e[0] === Ev.Jump)).toHaveLength(1);
});
it('is recorded and replayed exactly', () => {
  const world = flat();
  for (const y of [1, -1]) {
    const { log, sim } = jump(y, 0.72);
    const out = new InputLog();
    out.reset();
    for (const i of log) out.add(i);
    let last: BikeSim | null = null;
    replay(world, out.save(), (b) => (last = b));
    expect([last!.s.x, last!.s.y, last!.s.z, last!.s.pitch, last!.s.boost]).toEqual([sim.s.x, sim.s.y, sim.s.z, sim.s.pitch, sim.s.boost]);
  }
  // Longer than one entry can hold
  const long = new InputLog();
  long.reset();
  for (let k = 0; k < 5000; k++) long.add({ ...idle(), flip: 1 });
  let n = -1;
  replay(world, long.save(), () => n++);
  expect(n).toBe(5000);
});
it('shows the buttons of the controller you hold', () => {
  expect(padStyle('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')).toBe('xbox');
  expect(padStyle('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
  expect(padStyle('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('playstation');
  expect(padStyle('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('playstation');
});
