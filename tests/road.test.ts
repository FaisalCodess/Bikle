import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../src/gen/spec';
import { DT } from '../src/sim/tuning';
import { make } from './helpers';

describe('the road can be ridden to the goal', () => {
  for (const difficulty of DIFFICULTIES) {
    it(difficulty, () => {
      const times: number[] = [], why: string[] = [], starts = new Set<string>(), goals = new Set<string>();
      let tries = 0;
      for (let i = 0; i < 14; i++) {
        const r = make({ seed: 1000 + i * 7919, difficulty });
        times.push(r.ticks * DT); tries += r.tries; why.push(...r.log);
        starts.add(r.map.ends.start); goals.add(r.map.ends.goal);
        expect(r.map.gaps.filter((g) => !g.plain).length).toBeLessThanOrEqual(4);
      }
      // Every kind that was built has been ridden, from its start line to its goal line.
      expect(starts.size).toBeGreaterThan(5);
      expect(goals.size).toBeGreaterThan(5);
      console.log(`${difficulty}: road ${Math.min(...times).toFixed(1)}-${Math.max(...times).toFixed(1)} s, ${(tries / 14).toFixed(1)} tries each. rejected: ${why.length}. from ${[...starts].join(' ')} to ${[...goals].join(' ')}`);
    }, 60000);
  }
});
