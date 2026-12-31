import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { MOST, isPicked, picksOn, togglePick } from '../src/rivals';
import { Ghost, Recorder } from '../src/ghost';
import { sees, stack, type Label } from '../src/render/ghosts';
import { BikeState } from '../src/sim/bike';
import { STARTER, itemOf, packWorn } from '../src/items';
import { wornBy, wornLike } from '../src/wallet';
import type { Obstacle } from '../src/sim/world';
import { flat } from './helpers';

const kept = new Map<string, string>();
beforeEach(() => vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }));

it('takes ten ghosts on a map and no more, and lets go of them again', () => {
  const [spec, other] = [{ seed: 5 }, { seed: 6 }];
  for (let i = 1; i <= MOST; i++) expect(togglePick(spec, { id: i, name: `R${i}` })).toBe('on');
  expect(togglePick(spec, { id: 99, name: 'Late' })).toBe('full');
  expect([picksOn(spec).length, isPicked(spec, 99), picksOn(other).length]).toEqual([MOST, false, 0]);
  expect(togglePick(other, { id: 99, name: 'Late' })).toBe('on');
  expect(togglePick(spec, { id: 3, name: 'R3' })).toBe('off');
  expect(togglePick(spec, { id: 99, name: 'Late' })).toBe('on');
  expect(Object.values(JSON.parse(kept.get('bikle.ghosts')!) as object).map((l: unknown[]) => l.length)).toEqual([1, MOST]);
});
it('starts a ghost exactly where you start, and plays it back without jitter', () => {
  const rec = new Recorder();
  rec.reset();
  const s = new BikeState();
  const ride = (tick: number): void => {
    const secs = tick / 120;
    Object.assign(s, { x: 30 + 4 * secs * secs, y: 5, z: -80 + 9 * secs * secs, speed: 20 * secs });
  };
  for (let t = 0; t <= 480; t++) (ride(t), rec.tick(t, s));
  const ghost = new Ghost(rec.save());
  const out = new BikeState();
  ghost.sample(0, out);
  expect([out.x, out.y, out.z]).toEqual([30, 5, -80]);
  // Frames at 144 a second: the speed on screen must not jump about.
  let [last, before, off, jump] = [0, NaN, 0, 0];
  for (let t = 60; t < 470; t += 120 / 144) {
    ghost.sample(t, out);
    ride(t);
    off = Math.max(off, Math.hypot(out.x - s.x, out.z - s.z));
    const step = (out.z - last) * 144;
    if (t > 62) jump = Math.max(jump, Math.abs(step - before));
    [last, before] = [out.z, step];
  }
  expect(off).toBeLessThan(0.08);
  expect(jump).toBeLessThan(0.35); // metres a second, from one frame to the next
});
it('stacks names that would cover each other, and leaves the others alone', () => {
  const at = (x: number, y: number): Label => ({ x, y, w: 60, h: 20 });
  expect(stack([at(100, 200), at(300, 200)])).toEqual([0, 0]);
  const all = Array.from({ length: 11 }, (_, i) => at(100 + i, 200 + (i % 3)));
  const y = stack(all).map((up, i) => all[i].y - up).sort((a, b) => a - b);
  for (let i = 1; i < y.length; i++) expect(y[i] - y[i - 1]).toBeGreaterThanOrEqual(20);
});
it('hides a name behind a wall or a hill, but not behind a fence', () => {
  const box = (breakable: boolean): Obstacle => ({ kind: 'wall', x: 0, y: 2, z: 10, hx: 4, hy: 2, hz: 0.5, yaw: 0, pitch: 0, breakable });
  const [a, b] = [new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 1.6, 20)];
  const over = [new THREE.Vector3(0, 6, 0), new THREE.Vector3(0, 6, 20)] as const;
  const open = flat();
  const wall = flat([box(false)]);
  const fence = flat([box(true)]);
  const hill = flat([], (_, z) => (Math.abs(z - 10) < 3 ? 5 : 0));
  expect([sees(open, a, b), sees(wall, a, b), sees(wall, ...over), sees(fence, a, b), sees(hill, a, b)]).toEqual([true, false, true, true, false]);
  for (const w of [open, wall, fence, hill]) w.dispose();
});
it('dresses somebody in a replay the way they look on the leaderboard', () => {
  const worn = wornLike({ bike: '#ffc224', trim: '#ff6a2b', kit: '#123456', helmet: '#fff6e2' });
  for (const id of Object.values(worn)) expect(itemOf.has(id)).toBe(true);
  expect(itemOf.get(worn.bike)!.colours[0]).toBe('#ffc224');
  // The whole outfit if it is known, else the closest thing to their colours, else what everybody starts with.
  const crown = { ...STARTER, hat: 'hat.crown' };
  expect(wornBy({ paint: '#ffc224,#ff6a2b,#123456,#fff6e2', worn: packWorn(crown) })).toEqual(crown);
  expect(wornBy({ paint: '#ffc224,#ff6a2b,#123456,#fff6e2', worn: '' })).toEqual(worn);
  expect(wornBy({})).toEqual(STARTER);
});
