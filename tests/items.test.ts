import { expect, test } from 'vitest';
import { today } from '../src/gen/spec';
import { BOX, BOXES, FINISHES, ITEMS, NET, RARITIES, SLOTS, STARTER, itemOf, roll } from '../src/items';
import { Rng } from '../src/sim/rng';
import { DEALS, priceText } from '../src/deals';
import { PRICE, wares } from '../src/market';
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

test('a bigger box is worth its price, and the shop is the cheaper way to a mythic', () => {
  /** How many things of this rarity or better you get for a Bikle. */
  const each = (k: (typeof BOXES)[number], from: number): number => RARITIES.slice(from).reduce((s, r) => s + (BOX[k].odds[r] ?? 0), 0) / 100 / BOX[k].price;
  for (const [small, big] of [['daily', 'rare'], ['daily', 'legendary'], ['rare', 'legendary']] as const) {
    const own = RARITIES.findIndex((r) => BOX[big].odds[r]);
    for (let r = own; r < RARITIES.length; r++) expect(each(big, r), `${big} over ${small}: ${RARITIES[r]}`).toBeGreaterThan(each(small, r));
  }
  for (const k of BOXES) expect(BOX[k].price / ((BOX[k].odds.mythic ?? 0) / 100)).toBeGreaterThan(PRICE.mythic);
  expect(BOX.daily.odds.mythic).toBeUndefined();
});

test('a box can hold something you already own, and gives bolts back for it', () => {
  const rng = new Rng(9);
  const w = new Wallet({ bolts: 1e9 });
  let spent = 0;
  let early = 0; // doubles while others of that rarity were still missing
  while (w.owned.size < ITEMS.length && spent < 20000) {
    const size = w.owned.size;
    const before = new Set(w.owned);
    const d = w.open(spent % 3 === 0 ? 'legendary' : 'daily', () => rng.next())!;
    expect(w.owned.size).toBe(size + (d.fresh ? 1 : 0));
    expect(d.fresh).toBe(!before.has(d.item.id));
    expect(d.refund > 0).toBe(!d.fresh);
    if (!d.fresh && ITEMS.some((i) => i.rarity === d.item.rarity && !before.has(i.id))) early++;
    spent++;
  }
  expect(w.owned.size).toBe(ITEMS.length);
  expect(early).toBeGreaterThan(20);
});

test('fifty legendary boxes always hold a mythic, and a lucky one starts the count again', () => {
  const w = new Wallet({ bolts: 1e6 });
  for (let i = 1; i < NET; i++) {
    expect(w.net()).toBe(NET - i + 1);
    expect(w.open('legendary', () => 0)!.item.rarity).toBe('epic');
    w.open('rare', () => 0); // other boxes don't count
  }
  const later = new Wallet(w.data); // it is kept
  expect(later.net()).toBe(1);
  expect(later.open('legendary', () => 0)!.item.rarity).toBe('mythic');
  expect(later.net()).toBe(NET);
  later.open('legendary', () => 0);
  expect(later.open('legendary', () => 0.999)!.item.rarity).toBe('mythic');
  expect(later.net()).toBe(NET);
  // Even so the shop stays the cheaper way.
  const p = BOX.legendary.odds.mythic! / 100;
  expect((BOX.legendary.price * (1 - (1 - p) ** NET)) / p).toBeGreaterThan(PRICE.mythic);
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
  // The same thing again: 50 for the box, 10 back.
  expect(w.open('daily', () => 0)).toMatchObject({ fresh: false, refund: 10 });
  expect(w.data.bolts).toBe(60);
  expect(saves).toBe(2);
});

test('a leaderboard prize is paid once, however often the server is asked', () => {
  const w = new Wallet(null);
  const won = [{ day: 5, rank: 2, pay: 600 }];
  expect(w.prize({ last: 5, won })).toEqual(won);
  expect(w.prize({ last: 5, won })).toEqual([]);
  expect(w.prize({ last: 6, won })).toEqual([]);
  expect(w.prize({ last: 7, won: [...won, { day: 7, rank: 1, pay: 1100 }] })).toHaveLength(1);
  expect(w.data).toMatchObject({ bolts: 1800, prized: 7 });
});

test('the item shop: eight things a day, no doubles, and everything comes round', () => {
  const seen = new Set<string>();
  for (let d = 20000; d < 20060; d++) {
    const day = wares(d);
    expect(day.map((i) => i.rarity)).toEqual(['mythic', 'legendary', 'legendary', 'epic', 'epic', 'rare', 'rare', 'common']);
    expect(new Set(day).size).toBe(8);
    expect(day).toEqual(wares(d));
    expect(day.some((i) => i.free)).toBe(false);
    day.forEach((i) => seen.add(i.id));
  }
  expect(ITEMS.filter((i) => !i.free && !seen.has(i.id)).map((i) => i.id)).toEqual([]);
});

test('buying an item costs its price, once, and only if you can pay', () => {
  const [mythic, , , , , , , common] = wares(20000);
  const w = new Wallet(null);
  expect(w.take(mythic.id)).toBe(false);
  expect(w.take('nope')).toBe(false);
  expect(w.data.bolts).toBe(100);
  expect(w.take(common.id)).toBe(true);
  expect(w.take(common.id)).toBe(false);
  expect(w.data.bolts).toBe(100 - PRICE.common);
  expect(w.owned.has(common.id)).toBe(true);
  expect(w.data.unseen).toEqual([common.id]);
});

test('deals hand over what they promise, and the starter pack only once', () => {
  expect(DEALS.map((d) => [priceText(d.cents), d.bikles, d.chests, d.chest, !!d.once])).toEqual([
    ['$1.99', 900, 1, 'rare', true], ['$4.99', 1100, 2, 'rare', false], ['$9.99', 2400, 1, 'legendary', false], ['$19.99', 5200, 2, 'legendary', false], ['$49.99', 14000, 6, 'legendary', false],
  ]);
  const w = new Wallet(null);
  // An order is handed over once, however often the server lists it. Something unknown gives nothing.
  const orders = [{ id: 'a', deal: 'starter' }, { id: 'a', deal: 'starter' }, { id: 'b', deal: DEALS[4].id }, { id: 'c', deal: DEALS[4].id }, { id: 'b', deal: DEALS[4].id }, { id: 'd', deal: 'nope' }];
  expect(w.offers(DEALS[0])).toBe(true);
  expect(orders.map((o) => w.deliver(o)?.id ?? null)).toEqual([DEALS[0].id, null, DEALS[4].id, DEALS[4].id, null, null]);
  expect(w.offers(DEALS[0])).toBe(false);
  expect(w.data).toMatchObject({ bolts: 29000, chests: { rare: 1, legendary: 12 }, starter: true });
  // Bought boxes open for nothing, then the price is back.
  expect(w.price('rare')).toBe(0);
  const d = w.open('rare', () => 0)!;
  expect(w.data).toMatchObject({ bolts: 29000 + d.refund, chests: { rare: 0 } });
  expect(w.price('rare')).toBe(150);
  // It is all still there after closing the game.
  expect(new Wallet(structuredClone(w.data)).data).toMatchObject({ starter: true, chests: { rare: 0, legendary: 12 } });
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
