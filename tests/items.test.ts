import { expect, test } from 'vitest';
import { today } from '../src/gen/spec';
import { BOX, BOXES, FINISHES, ITEMS, RARITIES, SLOTS, STARTER, itemOf, roll } from '../src/items';
import { Rng } from '../src/sim/rng';
import { Wallet } from '../src/wallet';

test('every item is well formed and every slot has something of every rarity', () => {
  expect(itemOf.size).toBe(ITEMS.length);
  for (const i of ITEMS) {
    expect(FINISHES).toContain(i.finish);
    for (const c of i.colours) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    if (i.slot !== 'hat') expect(i.colours.length).toBeGreaterThan(0);
    if (['bike', 'wheels', 'suit', 'helmet'].includes(i.slot)) expect(i.colours.length).toBeGreaterThan(1);
  }
  for (const s of SLOTS) {
    expect(itemOf.get(STARTER[s])!.slot).toBe(s);
    for (const r of RARITIES) expect(ITEMS.some((i) => i.slot === s && i.rarity === r), `${s} ${r}`).toBe(true);
  }
});

test('the odds shown add up to 100 and are the odds you get', () => {
  const rng = new Rng(5);
  for (const k of BOXES) {
    expect(Object.values(BOX[k].odds).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    const n = 100000;
    const got: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const r = roll(k, new Set(), () => rng.next()).item.rarity;
      got[r] = (got[r] ?? 0) + 1;
    }
    for (const r of RARITIES) expect(Math.abs(((got[r] ?? 0) / n) * 100 - (BOX[k].odds[r] ?? 0))).toBeLessThan(0.6);
  }
});

test('no doubles while something of that rarity is missing, bolts back after', () => {
  const rng = new Rng(9);
  const w = new Wallet({ bolts: 1e9 });
  let spent = 0;
  while (w.owned.size < ITEMS.length && spent < 5000) {
    const size = w.owned.size;
    const d = w.open(spent % 3 === 0 ? 'legendary' : 'daily', () => rng.next())!;
    expect(w.owned.size).toBe(size + (d.fresh ? 1 : 0));
    expect(d.refund > 0).toBe(!d.fresh);
    spent++;
  }
  expect(w.owned.size).toBe(ITEMS.length);
});

test('boxes cost bolts, the daily one is free once a day, and you can’t overspend', () => {
  let saves = 0;
  const w = new Wallet(null, null, () => saves++);
  expect(w.data.bolts).toBe(100);
  expect(w.price('daily')).toBe(0);
  expect(w.open('daily', () => 0)).not.toBeNull();
  expect(w.data.bolts).toBe(100);
  expect(w.data.freeDay).toBe(today());
  expect(w.price('daily')).toBe(50);
  expect(w.open('rare')).toBeNull();
  expect(w.open('daily', () => 0)).not.toBeNull();
  expect(w.data.bolts).toBe(50);
  expect(saves).toBe(2);
});

test('riding pays, and today’s map pays extra once', () => {
  const w = new Wallet(null);
  const f = { first: true, best: true, beatRoad: false, daily: true };
  expect(w.earn(f, 7).total).toBe(90);
  expect(w.earn({ ...f, first: false, best: false }, 7).total).toBe(10);
  expect(w.earn({ ...f, first: false, best: false }, 8).total).toBe(50);
  expect(w.data.bolts).toBe(250);
});

test('old colours become the nearest items, and a damaged save is repaired', () => {
  const w = new Wallet(null, { bike: '#e5383f', trim: '#22a7d8', kit: '#5fae3e', helmet: '#f27aa5' });
  expect(w.data.worn).toMatchObject({ bike: 'bike.cherry', wheels: 'wheels.sky', suit: 'suit.fern', helmet: 'helmet.pink' });
  expect(w.paint()).toEqual({ bike: '#e5383f', trim: '#22a7d8', kit: '#5fae3e', helmet: '#f27aa5' });
  const bad = new Wallet({ bolts: -5, owned: ['bike.gold', 'nope', 3 as unknown as string], worn: { bike: 'hat.cone', hat: 'hat.halo' } as never, unseen: ['gone'] });
  expect(bad.data).toMatchObject({ bolts: 100, unseen: [], worn: STARTER });
  expect(bad.owned.has('bike.gold')).toBe(true);
  bad.wear('hat.halo');
  expect(bad.data.worn.hat).toBe('hat.none');
  bad.wear('bike.gold');
  expect(bad.data.worn.bike).toBe('bike.gold');
});
