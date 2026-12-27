import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Api, cleanName, openStore } from '../server/api';
import { findMap, type Found } from '../src/gen/find';
import { dailySpec, today } from '../src/gen/spec';
import { InputLog, replay } from '../src/replay';
import { BikeSim } from '../src/sim/bike';
import { quantise } from '../src/sim/input';
import { Pilot } from '../src/sim/pilot';

const spec = { seed: 77, difficulty: 'normal' as const };
const paint = { bike: '#ffc224', trim: '#ff6a2b', kit: '#1d9a93', helmet: '#fff6e2' };
const rider = (c: string): string => c.repeat(32);
let found: Found;
let run: { log: string; ticks: number };
let server: Server;
let base = '';

/** The robot's ride, recorded the way the game records yours. `from` lets it dawdle first. */
function record(wait = 0): { log: string; ticks: number } {
  const sim = new BikeSim(found.world);
  const pilot = new Pilot(found.map);
  const log = new InputLog();
  log.reset();
  for (let k = 0; !sim.finished; k++) {
    if (k > 120 * 90) throw new Error('never finished');
    const i = { ...pilot.think(sim) };
    if (sim.clock > 0 && k < wait) i.throttle = 0;
    quantise(i);
    log.add(i);
    sim.step(i);
  }
  return { log: log.save(), ticks: sim.clock };
}
const post = async (path: string, body: unknown): Promise<{ status: number; out: Record<string, any> }> => {
  const r = await fetch(base + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, out: (await r.json()) as Record<string, any> };
};
const send = (who: string, inputs: string, name = 'Robot'): ReturnType<typeof post> => post('/api/run', { ...spec, rider: rider(who), name, paint, inputs });

beforeAll(async () => {
  await RAPIER.init();
  found = findMap(spec);
  run = record();
  const api = new Api(openStore(':memory:'));
  server = createServer((q, s) => void api.handle(q, s));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 30000);
afterAll(() => server.close());

it('replays a run to exactly the same time, every time', () => {
  expect(replay(found.world, run.log)).toBe(run.ticks);
  expect(replay(found.world, run.log)).toBe(run.ticks);
  console.log(`${(run.ticks / 120).toFixed(2)} s run is ${run.log.length} bytes`);
});
it('ranks honest runs and keeps only each rider’s best', async () => {
  const slow = record(200);
  expect(slow.ticks).toBeGreaterThan(run.ticks);
  expect((await send('a', slow.log, 'Slow one')).out).toMatchObject({ ticks: slow.ticks, rank: 1, count: 1 });
  expect((await send('b', run.log, 'Quick <b>one</b>')).out).toMatchObject({ ticks: run.ticks, rank: 1, count: 2 });
  expect((await send('b', slow.log, 'Quick one')).out).toMatchObject({ best: run.ticks, rank: 1, count: 2 });
  const { out } = await post('/api/board', { ...spec, rider: rider('a') });
  expect(out.rows.map((r: { name: string; me?: boolean }) => [r.name, !!r.me])).toEqual([['Quick one', false], ['Slow one', true]]);
  expect(out.mine).toEqual({ rank: 2, ticks: slow.ticks });
  expect(JSON.stringify(out)).not.toContain(rider('b'));
  const g = (await (await fetch(`${base}/api/ghost?id=${out.rows[0].id}`)).json()) as { ghost: string; name: string };
  expect(g.name).toBe('Quick one');
  expect(g.ghost.length).toBeGreaterThan(500);
}, 30000);
it('turns away anything that isn’t a real run', async () => {
  const cut = run.log.slice(0, Math.floor(run.log.length / 8) * 4);
  for (const bad of [cut, '', 'not base64!!', btoa('\xff'.repeat(40)), btoa('\x7f\x0f\xf8\xff'.repeat(9))]) expect((await send('c', bad)).status, bad.slice(0, 20)).toBe(422);
  expect((await post('/api/run', { ...spec, seed: 78, rider: rider('c'), name: 'x', paint, inputs: run.log })).status).toBe(422);
  expect((await post('/api/run', { ...spec, rider: 'nope', name: 'x', inputs: run.log })).status).toBe(400);
  expect((await post('/api/run', { day: today() + 1, rider: rider('c'), name: 'x', inputs: run.log })).status).toBe(400);
  expect((await post('/api/board', '{oops')).status).toBe(400);
  expect((await post('/api/board', { ...spec })).out.count).toBe(2);
}, 30000);
it('accepts daily maps by number, and names stay tidy', async () => {
  expect((await post('/api/board', { day: 1 })).out).toEqual({ rows: [], count: 0, mine: null });
  expect(dailySpec(1).day).toBe(1);
  expect(cleanName('  <script>Omg   wow"</script> and much more ')).toBe('scriptOmg wowscr');
  expect(cleanName('Łukasz_99')).toBe('Łukasz_99');
});
