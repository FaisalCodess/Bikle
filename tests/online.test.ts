import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Accounts } from '../server/accounts';
import { Api, cleanName, openStore } from '../server/api';
import { findMap, type Found } from '../src/gen/find';
import { dailySpec, dayDate, mapKey, today } from '../src/gen/spec';
import { ITEMS, STARTER, itemOf, packWorn, readWorn } from '../src/items';
import { KeyLog, KeyTrack } from '../src/keylog';
import { InputLog, replay } from '../src/replay';
import { BikeSim } from '../src/sim/bike';
import { quantise } from '../src/sim/input';
import { Pilot } from '../src/sim/pilot';

const spec = { seed: 77 };
let found: Found;
let run: { log: string; ticks: number };
let server: Server;
let base = '';
let db: DatabaseSync;
let accounts: Accounts;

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
/** Everybody has an account, with their letter for a name until they change it. '' is a guest. */
const cookies = new Map<string, string>();
const person = (who: string) => {
  const p = accounts['find']('email', `${who}@bikle.test`) ?? accounts['add'](`${who}@bikle.test`, '', null);
  if (!cookies.has(who)) cookies.set(who, `bikle=${accounts.enter(p)}`);
  return p;
};
const post = async (who: string, path: string, body: unknown): Promise<{ status: number; out: Record<string, any> }> => {
  if (who) person(who);
  const r = await fetch(base + path, { method: 'POST', headers: who ? { cookie: cookies.get(who)! } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, out: (await r.json()) as Record<string, any> };
};
const send = (who: string, inputs: string): ReturnType<typeof post> => post(who, '/api/run', { ...spec, inputs });

beforeAll(async () => {
  await RAPIER.init();
  found = findMap(spec);
  run = record();
  db = openStore(':memory:');
  accounts = new Accounts(db);
  const api = new Api(db, Date.now, undefined, accounts);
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
it('keeps guests off the leaderboard, but lets them look at it', async () => {
  expect(await send('', run.log)).toEqual({ status: 401, out: { error: 'Log in first.' } });
  expect((await post('', '/api/run', { ...spec, inputs: run.log, rider: 'a'.repeat(32), name: 'Me' })).status).toBe(401);
  expect((await post('', '/api/board', spec)).out).toEqual({ rows: [], count: 0, mine: null });
}, 30000);
it('sends a rider’s outfit along with their ghost, and keeps it up to date', async () => {
  const crown = { ...STARTER, hat: 'hat.crown', model: 'model.dragon' };
  const ghost = async (): Promise<{ worn: string; paint: string }> => {
    const { out } = await post('d', '/api/board', spec);
    return (await (await fetch(`${base}/api/ghost?id=${out.rows.find((r: { me?: boolean }) => r.me).id}`)).json()) as { worn: string; paint: string };
  };
  const w = accounts.wallet(person('d'));
  for (const id of ['hat.crown', 'model.dragon']) w.owned.add(id);
  for (const id of Object.values(crown)) w.wear(id);
  await send('d', run.log);
  expect(readWorn((await ghost()).worn)).toEqual(crown);
  // Something else on, and it shows at once.
  const now = { ...crown, hat: 'hat.none' };
  expect((await post('d', '/api/wear', { worn: packWorn(now) })).out.wallet.worn).toEqual(now);
  expect(readWorn((await ghost()).worn)).toEqual(now);
  // Nonsense changes nothing, and neither does what you don't own.
  for (const worn of ['x', 7, packWorn({ ...now, hat: 'bike.sun' }), packWorn({ ...now, hat: 'hat.<b>' }), packWorn({ ...now, model: ITEMS.find((i) => i.rarity === 'mythic' && i.slot === 'model')!.id })]) await post('d', '/api/wear', { worn });
  expect(readWorn((await ghost()).worn)).toEqual(now);
  expect((await post('e', '/api/board', spec)).out.count).toBe(1);
  for (const id of Object.values(now)) expect(itemOf.has(id)).toBe(true);
  db.exec('DELETE FROM runs; DELETE FROM riders');
}, 30000);
it('gives a leaderboard from before outfits what it is missing', () => {
  const old = new DatabaseSync(':memory:');
  old.exec("CREATE TABLE riders (id TEXT PRIMARY KEY, name TEXT NOT NULL, paint TEXT NOT NULL DEFAULT ''); CREATE TABLE runs (id INTEGER PRIMARY KEY, map TEXT NOT NULL, rider TEXT NOT NULL, ticks INTEGER NOT NULL, at INTEGER NOT NULL, ghost TEXT NOT NULL, UNIQUE (map, rider))");
  const api = new Api(old);
  expect(api.board({ seed: 1 }, null).count).toBe(0);
  expect(old.prepare('PRAGMA table_info(riders)').all().map((c) => c.name)).toContain('worn');
});
it('ranks honest runs and keeps only each rider’s best', async () => {
  const slow = record(200);
  expect(slow.ticks).toBeGreaterThan(run.ticks);
  await post('a', '/api/rename', { name: 'Slow one' });
  await post('b', '/api/rename', { name: 'Quick <b>one</b>' });
  expect((await send('a', slow.log)).out).toMatchObject({ ticks: slow.ticks, rank: 1, count: 1 });
  expect((await send('b', run.log)).out).toMatchObject({ ticks: run.ticks, rank: 1, count: 2 });
  await post('b', '/api/rename', { name: 'Quick one' });
  expect((await send('b', slow.log)).out).toMatchObject({ best: run.ticks, rank: 1, count: 2 });
  const { out } = await post('a', '/api/board', spec);
  expect(out.rows.map((r: { name: string; me?: boolean }) => [r.name, !!r.me])).toEqual([['Quick one', false], ['Slow one', true]]);
  expect(out.mine).toEqual({ rank: 2, ticks: slow.ticks });
  for (const secret of [person('b').id, 'bikle.test', cookies.get('b')!]) expect(JSON.stringify(out)).not.toContain(secret);
  const g = (await (await fetch(`${base}/api/ghost?id=${out.rows[0].id}`)).json()) as { ghost: string; name: string; keys: string };
  expect(g.name).toBe('Quick one');
  expect(g.ghost.length).toBeGreaterThan(500);
  // What was pressed comes along to look at, but it is no run that anybody could hand in.
  const track = new KeyTrack(g.keys);
  const held = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
  let gas = 0;
  for (let t = 0; t < run.ticks; t += 6) track.at(t, held), (gas += held.throttle);
  expect(gas).toBeGreaterThan(run.ticks / 6 / 2);
  expect(JSON.stringify(g)).not.toContain(run.log.slice(0, 60));
  expect((await send('c', g.keys)).status).toBe(422);
}, 30000);
it('turns away anything that isn’t a real run', async () => {
  const cut = run.log.slice(0, Math.floor(run.log.length / 8) * 4);
  for (const bad of [cut, '', 'not base64!!', btoa('\xff'.repeat(40)), btoa('\x7f\x0f\xf8\xff'.repeat(9))]) expect((await send('c', bad)).status, bad.slice(0, 20)).toBe(422);
  expect((await post('c', '/api/run', { seed: 78, inputs: run.log })).status).toBe(422);
  expect((await post('c', '/api/run', spec)).status).toBe(400);
  expect((await post('c', '/api/run', { day: today() + 1, inputs: run.log })).status).toBe(400);
  expect((await post('', '/api/board', '{oops')).status).toBe(400);
  expect((await post('', '/api/board', spec)).out.count).toBe(2);
}, 30000);
it('accepts daily maps by number, and names stay tidy', async () => {
  expect((await post('', '/api/board', { day: 1 })).out).toEqual({ rows: [], count: 0, mine: null });
  expect(dailySpec(1).day).toBe(1);
  expect(cleanName('  <script>Omg   wow"</script> and much more ')).toBe('scriptOmg wowscr');
  expect(cleanName('Łukasz_99')).toBe('Łukasz_99');
});
it('adds what was pressed to a leaderboard from before it was kept', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bikle-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE runs (id INTEGER PRIMARY KEY, map TEXT NOT NULL, rider TEXT NOT NULL, ticks INTEGER NOT NULL, at INTEGER NOT NULL, ghost TEXT NOT NULL, UNIQUE (map, rider)); INSERT INTO runs VALUES (1, 'm', 'r', 5, 6, 'g')");
  old.close();
  for (let k = 0; k < 2; k++) {
    const db = openStore(file);
    expect(db.prepare('SELECT ticks, keys FROM runs').get()).toEqual({ ticks: 5, keys: '' });
    db.close();
  }
  expect(new KeyTrack('').empty).toBe(true);
});
it('keeps a tap that is shorter than one step of the key track', () => {
  const log = new KeyLog();
  for (let c = 0; c <= 24; c++) log.tick(c, { steer: 0.5, throttle: 1, brake: 0, boost: false, drift: false, jump: c === 9, flip: 0 });
  const track = new KeyTrack(log.save());
  const seen = [0, 6, 12, 18].map((t) => {
    const i = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
    track.at(t, i);
    return i.jump;
  });
  expect(seen).toEqual([false, true, false, false]);
});
it('pays the first ten of a day once that day is over, and nobody after', () => {
  const day = 30;
  let now = dayDate(day).getTime() + 12 * 3600e3;
  expect(today(now)).toBe(day);
  const db = openStore(':memory:');
  const api = new Api(db, () => now);
  const id = (c: string): string => c.repeat(32);
  const ride = (who: string, ticks: number, d = day): void => void db.prepare('INSERT INTO runs (map, rider, ticks, at, ghost) VALUES (?, ?, ?, ?, ?) ON CONFLICT (map, rider) DO UPDATE SET ticks = excluded.ticks').run(mapKey(dailySpec(d)), id(who), ticks, now, '');
  expect(api.prizes(id('a'))).toEqual({ last: day - 1, won: [] });
  [['a', 900], ['b', 800], ['c', 1000], ['d', 1100], ...[...'efghijk'].map((w, i) => [w, 1200 + i])].forEach(([w, t]) => ride(w as string, t as number));
  expect(api.prizes(id('b')).won).toEqual([]);
  now += 24 * 3600e3;
  const won = (w: string): number[] => api.prizes(id(w)).won.map((p) => p.pay);
  expect(['b', 'a', 'c', 'd'].map(won)).toEqual([[1100], [600], [300], [100]]);
  // Ten win something, the eleventh nothing.
  expect([...'efghijk'].map(won)).toEqual([[100], [100], [100], [100], [100], [100], []]);
  // Riding that map later is fine, but the prizes are gone.
  ride('d', 500);
  // Nobody asked for two days: every day still counts.
  ride('a', 700, day + 1);
  now += 48 * 3600e3;
  expect(['b', 'a', 'c', 'd'].map(won)).toEqual([[1100], [600, 1100], [300], [100]]);
  expect(api.prizes(id('a')).last).toBe(day + 2);
});
