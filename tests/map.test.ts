import { describe, expect, it } from 'vitest';
import { generateMap, heading, type MapData } from '../src/gen/map';
import { DIFFICULTIES, LAYOUTS, dailySpec, layoutOf, mapHash, parseHash, themeOf } from '../src/gen/spec';
import { DT } from '../src/sim/tuning';
import { make } from './helpers';

it('headings match atan2', () => {
  for (let a = -3.1; a < 3.14; a += 0.05) expect(heading(Math.sin(a) * 7, Math.cos(a) * 7)).toBeCloseTo(a, 5);
});
it('links come back as the same map', () => {
  for (const s of [dailySpec(3), { seed: 4294967295, difficulty: 'hard' as const }]) expect(parseHash(mapHash(s))).toEqual(s);
  expect(parseHash('#map=99999999999-hard')).toBeNull();
  expect(parseHash('#map=5-silly')).toBeNull();
});
it('builds exactly the same map from the same seed', () => {
  const hash = (m: MapData | null): string => { let h = 0; for (const v of new Uint32Array(m!.heights.buffer)) h = Math.imul(h ^ v, 0x01000193); return h + JSON.stringify(m!.obstacles).slice(0, 5000); };
  let a = 0;
  while (!generateMap(dailySpec(1), a)) a++;
  expect(hash(generateMap(dailySpec(1), a))).toBe(hash(generateMap(dailySpec(1), a)));
});
it('keeps every map different from the days around it', () => {
  for (let d = 2; d < 60; d++) {
    const [a, b] = [dailySpec(d - 1).seed, dailySpec(d).seed];
    expect(themeOf(a)).not.toBe(themeOf(b));
    expect(layoutOf(a)).not.toBe(layoutOf(b));
  }
});
it('puts lakes, buildings, and hills on the maps', () => {
  let ponds = 0;
  for (let i = 0; i < LAYOUTS.length; i++) {
    const { map } = make(dailySpec(i + 1));
    ponds += map.ponds.length;
    const built = map.props.filter((p) => ['house', 'hut', 'tower', 'windmill', 'lookout', 'lighthouse'].includes(p.kind)).length;
    expect(built, map.layout).toBeGreaterThan(15);
    expect(map.stretches.length, map.layout).toBeGreaterThan(1);
    expect(Math.max(...map.roadY) - Math.min(...map.roadY), map.layout).toBeGreaterThan(8);
  }
  expect(ponds).toBeGreaterThan(8);
}, 30000);
describe('the road can be ridden to the goal', () => {
  for (const difficulty of DIFFICULTIES) {
    it(difficulty, () => {
      const times: number[] = [], why: string[] = [];
      let tries = 0;
      for (let i = 0; i < 14; i++) {
        const r = make({ seed: 1000 + i * 7919, difficulty });
        times.push(r.ticks * DT); tries += r.tries; why.push(...r.log);
        expect(r.map.gaps.length).toBeLessThanOrEqual(3);
      }
      console.log(`${difficulty}: road ${Math.min(...times).toFixed(1)}-${Math.max(...times).toFixed(1)} s, ${(tries / 14).toFixed(1)} tries each. rejected: ${why.length}`);
    }, 30000);
  }
});
