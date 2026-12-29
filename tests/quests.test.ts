import { expect, it } from 'vitest';
import { QUESTS, Quests, questsOf, type Saved } from '../src/quests';

const DAY = 20; // random map, ride 6 km, double flip
const make = (saved: Partial<Saved> | null = null, at = { day: DAY }): { q: Quests; paid: number[]; kept: Saved[]; at: { day: number } } => {
  const paid: number[] = [];
  const kept: Saved[] = [];
  return { q: new Quests(saved, (n) => paid.push(n), (s) => kept.push(structuredClone(s)), () => at.day), paid, kept, at };
};

it('gives three quests a day, none of them the same as yesterday', () => {
  const seen = new Set<string>();
  for (let d = 1; d <= 60; d++) {
    const [now, before] = [questsOf(d), questsOf(d - 1)];
    expect(now).toHaveLength(3);
    now.forEach((q, i) => (seen.add(q.text), expect(q.text).not.toBe(before[i].text)));
  }
  expect(seen.size).toBe(QUESTS.flat().length);
});
it('counts up, stops at the goal and pays once', () => {
  const { q, paid, kept } = make();
  expect(q.list.map((x) => x.deed)).toEqual(['random', 'metres', 'double']);
  expect(q.add('metres', 5999)).toEqual([]);
  expect(q.collect(1)).toBe(0);
  expect(q.add('metres', 50).map((x) => x.deed)).toEqual(['metres']);
  expect(q.done[1]).toBe(6000);
  expect(q.add('metres', 50)).toEqual([]);
  expect(q.add('flip', 9)).toEqual([]);
  expect([q.waiting, q.finished]).toEqual([1, 1]);
  expect([q.collect(1), q.collect(1)]).toEqual([50, 0]);
  expect(paid).toEqual([50]);
  expect(kept.at(-1)!.got).toEqual([false, true, false]);
  expect([q.waiting, q.finished]).toEqual([0, 1]);
});
it('keeps the top speed instead of adding speeds up', () => {
  const { q } = make(null, { day: 21 });
  q.add('speed', 90);
  q.add('speed', 80);
  expect(q.done[1]).toBe(90);
  expect(q.add('speed', 170)).toHaveLength(1);
});
it('pays what was left lying when the day turns, and starts again', () => {
  const { q, paid, at } = make({ day: DAY, done: [1, 10, 0], got: [false, false, false] });
  expect([q.done, q.turn()]).toEqual([[1, 10, 0], false]);
  at.day++;
  expect(q.turn()).toBe(true);
  expect(paid).toEqual([30]);
  expect(q.done).toEqual([0, 0, 0]);
});
it('survives a damaged save', () => {
  const { q } = make({ day: DAY, done: ['x', -5, 1e9] as never, got: 'yes' as never });
  expect(q.done).toEqual([0, 0, 1]);
  expect(q.got).toEqual([false, false, false]);
});
