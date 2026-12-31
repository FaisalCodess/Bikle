import { expect, it } from 'vitest';
import { CELL, CELLS, HALF, generateMap, heading, type MapData } from '../src/gen/map';
import { GOALS, LAYOUTS, ROUTES, SKIES, STARTS, THEMES, dailySpec, goalsOf, layoutOf, roadless, startsOf, mapHash, nextMapIn, parseHash, today, routeOf, skyOf, themeOf } from '../src/gen/spec';
import { LOOKS } from '../src/gen/looks';
import { makePond } from '../src/render/water';
import { BikeSim } from '../src/sim/bike';
import { World } from '../src/sim/world';
import { make, ride } from './helpers';

it('headings match atan2', () => {
  for (let a = -3.1; a < 3.14; a += 0.05) expect(heading(Math.sin(a) * 7, Math.cos(a) * 7)).toBeCloseTo(a, 5);
});
it('links come back as the same map', () => {
  for (const s of [dailySpec(3), { seed: 4294967295 }]) expect(parseHash(mapHash(s))).toEqual(s);
  // Links from when maps had a difficulty
  expect(parseHash('#map=5-hard')).toEqual({ seed: 5 });
  expect(parseHash('#map=99999999999')).toBeNull();
  expect(parseHash('#map=5-silly')).toBeNull();
});
it('builds exactly the same map from the same seed', () => {
  const hash = (m: MapData | null): string => { let h = 0; for (const v of new Uint32Array(m!.heights.buffer)) h = Math.imul(h ^ v, 0x01000193); return h + JSON.stringify(m!.obstacles).slice(0, 5000); };
  let a = 0;
  while (!generateMap(dailySpec(1), a)) a++;
  expect(hash(generateMap(dailySpec(1), a))).toBe(hash(generateMap(dailySpec(1), a)));
});
it('never brings back what you saw a few days ago', () => {
  const seeds = Array.from({ length: 400 }, (_, d) => dailySpec(d + 1).seed);
  for (const [of, last, all] of [[layoutOf, 9, LAYOUTS.length], [themeOf, 5, THEMES.length], [routeOf, 4, ROUTES.length], [skyOf, 1, SKIES.length], [(s: number) => goalsOf(s)[0], 5, GOALS.length], [(s: number) => startsOf(s)[0], 4, STARTS.length]] as const) {
    const seen = seeds.map((s) => of(s) as string);
    for (let d = 1; d < seen.length; d++) expect(seen.slice(Math.max(0, d - last), d), `day ${d + 1}`).not.toContain(seen[d]);
    // And everything does get its turn.
    for (let d = 0; d + 80 <= seen.length; d += 80) expect(new Set(seen.slice(d, d + 80)).size).toBe(all);
  }
  expect(dailySpec(25)).toEqual(dailySpec(25));
});
it('puts lakes, buildings, and hills on the maps', () => {
  let ponds = 0;
  for (let i = 0; i < LAYOUTS.length; i++) {
    const { map } = make(dailySpec(i + 1));
    ponds += map.ponds.length;
    // Islands without a road have no room for villages.
    if (roadless(map.layout)) continue;
    const built = map.props.filter((p) => ['house', 'hut', 'tower', 'windmill', 'lookout', 'lighthouse'].includes(p.kind)).length;
    expect(built, map.layout).toBeGreaterThan(15);
    expect(map.stretches.length, map.layout).toBeGreaterThan(1);
    expect(Math.max(...map.roadY) - Math.min(...map.roadY), map.layout).toBeGreaterThan(8);
  }
  expect(ponds).toBeGreaterThan(8);
}, 60000);
it('draws lakes only where they are wet, never down the far side of the bank', () => {
  let lakes = 0;
  for (const day of [21, 23, 24, 25, 27, 29]) {
    const map = generateMap(dailySpec(day))!;
    if (!map) continue;
    // A crater's lake may reach its walls
    if (map.layout === 'volcano') continue;
    for (const p of map.ponds.filter((q) => !q.fire)) {
      const g = makePond(p, map, LOOKS[map.theme], { low: '#ffffff', glow: '#ffffff' }).geometry;
      const [pos, depth] = [g.getAttribute('position'), g.getAttribute('depth')];
      let wet = 0;
      for (let i = 0; i < pos.count; i++) if (depth.getX(i) > 0) {
        wet++;
        expect((pos.getX(i) - p.x) ** 2 + (pos.getZ(i) - p.z) ** 2, `day ${day}`).toBeLessThan(p.r * p.r);
      }
      expect(wet).toBeGreaterThan(30);
      lakes++;
    }
  }
  expect(lakes).toBeGreaterThan(8);
}, 60000);
it('gives every island its own shape, shortcuts and sights', () => {
  const sights = ['rampart', 'temple', 'field', 'tent', 'ribs', 'mushroom', 'crystal', 'aqueduct', 'ship', 'totem', 'bigtree', 'pyramid', 'obelisk', 'igloo', 'mast'];
  const days = Array.from({ length: 10 }, (_, d) => make(dailySpec(20 + d)).map);
  const seen = days.map((m) => [...new Set(m.props.map((p) => p.kind))].filter((k) => sights.includes(k)).sort().join());
  for (let d = 0; d < days.length; d++) {
    expect(seen[d].split(',').length, `day ${20 + d}`).toBeGreaterThan(1);
    if (d > 0) expect(seen[d], `day ${20 + d}`).not.toBe(seen[d - 1]);
  }
  expect(new Set(days.map((m) => m.route)).size).toBeGreaterThan(4);
  expect(new Set(days.flatMap((m) => m.cuts.map((c) => c.kind))).size).toBeGreaterThan(4);
  expect(new Set(days.map((m) => m.ends.start)).size).toBeGreaterThan(5);
  expect(new Set(days.map((m) => m.ends.goal)).size).toBeGreaterThan(5);
  // Land under different squares of the map: no two outlines alike.
  const dry = (m: MapData): boolean[] => Array.from({ length: 400 }, (_, i) => m.heights[(10 + Math.floor(i / 20) * 20) * 417 + 10 + (i % 20) * 20] > 0);
  for (let d = 1; d < days.length; d++) {
    const [a, b] = [dry(days[d - 1]), dry(days[d])];
    const both = a.filter((v, i) => v && b[i]).length;
    const any = a.filter((v, i) => v || b[i]).length;
    expect(both / any, `days ${19 + d} and ${20 + d}`).toBeLessThan(0.85);
  }
}, 60000);
it('never points at a shortcut', () => {
  for (const seed of [300, 5555, 77777]) {
    const { map } = make({ seed });
    const [road, near] = [map.road, (x: number, z: number): number => Math.min(...Array.from({ length: map.road.length / 2 }, (_, i) => Math.hypot(map.road[i * 2] - x, map.road[i * 2 + 1] - z)))];
    expect(road.length).toBeGreaterThan(400);
    for (const c of map.cuts) for (let k = 0; k < c.path.length / 2; k++) {
      const [x, z] = [c.path[k * 2], c.path[k * 2 + 1]];
      // The forecourt of a start or a finish fades out 16 m from the road.
      if (near(x, z) < map.roadHalf + 16) continue;
      // No dirt, no paving, no signs.
      const i = Math.round((z + HALF) / CELL) * (CELLS + 1) + Math.round((x + HALF) / CELL);
      expect(map.edge[i], c.kind).toBeGreaterThan(2);
      expect(map.paved[i], c.kind).toBe(0);
      expect(map.obstacles.some((o) => o.kind === 'sign' && Math.hypot(o.x - x, o.z - z) < 6)).toBe(false);
    }
  }
}, 60000);

it('has hills over its caves that you can ride on, and room to ride underneath', () => {
  let caves = 0;
  for (const seed of [300, 5555, 77777, 469366688]) {
    const { map } = make({ seed });
    const world = new World(map);
    const list = [...map.stretches.filter((s) => s.kind === 'cave').map((s) => ({ path: map.road, y: map.roadY, from: s.from, to: s.to })), ...map.cuts.flatMap((c) => (c.roof ? [{ path: c.path, y: c.y, from: c.roof[0], to: c.roof[1] }] : []))];
    for (const { path, y, from, to } of list) {
      caves++;
      for (let i = from; i <= to; i++) {
        const [x, z] = [path[i * 2], path[i * 2 + 1]];
        world.gather(x, z, 3);
        expect(Math.abs(world.groundHeight(x, z, y[i] + 1) - y[i])).toBeLessThan(1.5);
        expect(world.landHeight(x, z, 1e9)).toBeGreaterThan(y[i] + 10);
      }
      // Dropped on top in the middle, a bike stays on top.
      const k = (from + to) >> 1;
      const [x, z] = [path[k * 2], path[k * 2 + 1]];
      const top = world.landHeight(x, z, 1e9);
      const sim = new BikeSim(world);
      Object.assign(sim.s, { x, z, y: top + 2, grounded: 0, vx: 0, vy: 0, vz: 0, speed: 0, heading: 0 });
      ride(sim, 1.5, { brake: 1 });
      expect(Math.abs(sim.s.y - world.landHeight(sim.s.x, sim.s.z, 1e9))).toBeLessThan(0.6);
    }
    world.dispose();
  }
  expect(caves).toBeGreaterThan(3);
}, 60000);

it('brings a new map at 23:00 Central European time, summer and winter', () => {
  const day = 86400000;
  for (const [before, utc] of [['2026-12-29', 22], ['2027-03-27', 22], ['2027-03-28', 21], ['2027-07-01', 21], ['2027-10-30', 21], ['2027-10-31', 22]] as const) {
    const at = Date.parse(`${before}T${utc}:00:00Z`);
    expect(today(at)).toBe(today(at - 1) + 1);
    expect(nextMapIn(at - 5000)).toBe(5000);
    // The map is named after the day that is about to begin there.
    expect(today(at)).toBe((Date.parse(`${before}T00:00:00Z`) + day - Date.UTC(2026, 11, 1)) / day + 1);
  }
  expect(today(Date.UTC(2026, 11, 1, 12))).toBe(1);
});
it('brings it at the same moment in every country, whatever the clocks there say', () => {
  const was = process.env.TZ;
  try {
    // In Jordan that is one at night in winter, and midnight in summer.
    for (const [utc, jordan] of [['2026-12-31T22:00Z', 1], ['2027-07-01T21:00Z', 0]] as const) {
      const at = Date.parse(utc);
      const days = ['Asia/Amman', 'Asia/Tokyo', 'America/New_York', 'Pacific/Kiritimati'].map((zone) => {
        process.env.TZ = zone;
        if (zone === 'Asia/Amman') expect(new Date(at).getHours()).toBe(jordan);
        expect(nextMapIn(at - 5000), zone).toBe(5000);
        return [today(at - 1), today(at)].join();
      });
      expect(new Set(days).size).toBe(1);
    }
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});
