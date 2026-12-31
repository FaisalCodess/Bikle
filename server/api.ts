import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { findMap, type Found } from '../src/gen/find';
import { dailySpec, mapKey, today, type MapSpec } from '../src/gen/spec';
import { Recorder } from '../src/ghost';
import { packWorn, readWorn } from '../src/items';
import { KeyLog } from '../src/keylog';
import { PRIZES, type Prize, type Winnings } from '../src/prizes';
import { replay } from '../src/replay';
import { Till } from './till';

/**
 * The leaderboard. It never trusts a time: it rides every submitted run again, press by press,
 * and stores the time it measured itself.
 */
export interface Row { id: number; name: string; ticks: number; at: number; paint: string; me?: boolean }
const MAX_BODY = 200_000;
const TOP = 100;

export function openStore(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(file.replace(/[\\/][^\\/]*$/, ''), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS riders (id TEXT PRIMARY KEY, name TEXT NOT NULL, paint TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, map TEXT NOT NULL, rider TEXT NOT NULL, ticks INTEGER NOT NULL, at INTEGER NOT NULL, ghost TEXT NOT NULL, UNIQUE (map, rider));
    CREATE INDEX IF NOT EXISTS by_time ON runs (map, ticks, at);
    CREATE TABLE IF NOT EXISTS prizes (day INTEGER NOT NULL, rank INTEGER NOT NULL, rider TEXT NOT NULL, PRIMARY KEY (day, rank));
    CREATE INDEX IF NOT EXISTS by_winner ON prizes (rider, day);
    CREATE TABLE IF NOT EXISTS closed (day INTEGER PRIMARY KEY);`);
  upgrade(db);
  return db;
}
/** Columns that are newer than the first leaderboards. Also asked for when only this file was loaded again and the store was already open. */
function upgrade(db: DatabaseSync): void {
  for (const [table, column] of [['runs', 'keys'], ['riders', 'worn']]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  }
}

export function cleanName(v: unknown): string {
  return String(v ?? '').normalize('NFKC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
}
const colour = /^#[0-9a-f]{6}$/;
const cleanPaint = (v: unknown): string => {
  const p = (v ?? {}) as Record<string, unknown>;
  const list = ['bike', 'trim', 'kit', 'helmet'].map((k) => String(p[k]));
  return list.every((c) => colour.test(c)) ? list.join(',') : '';
};

/** Only a whole outfit of things that exist is worth keeping. */
const cleanWorn = (v: unknown): string => {
  const worn = readWorn(v);
  return worn ? packWorn(worn) : '';
};

export class Api {
  private readonly maps = new Map<string, Found>();
  private readonly ready = RAPIER.init();
  private readonly hits = new Map<string, { n: number; until: number }>();
  private queue: Promise<unknown> = Promise.resolve();

  /** `now` is the clock; tests bring their own. */
  constructor(private readonly db: DatabaseSync, private readonly now: () => number = Date.now, private readonly till = new Till(db, process.env.STRIPE_KEY ?? '', process.env.STRIPE_WEBHOOK_SECRET ?? '')) {
    upgrade(db);
  }

  private map(spec: MapSpec): Found {
    const key = mapKey(spec);
    let f = this.maps.get(key);
    if (f) this.maps.delete(key); // move to the end: most recently used
    else f = findMap(spec);
    this.maps.set(key, f);
    if (this.maps.size > 12) {
      const [old, gone] = this.maps.entries().next().value!;
      gone.world.dispose();
      this.maps.delete(old);
    }
    return f;
  }

  private spec(q: { seed?: unknown; day?: unknown }): MapSpec | null {
    if (q.day !== undefined && q.day !== null && q.day !== '') {
      const day = Number(q.day);
      return Number.isInteger(day) && day >= 1 && day <= today(this.now()) ? dailySpec(day) : null;
    }
    const seed = Number(q.seed);
    return Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 ? { seed } : null;
  }

  private static rider(secret: unknown): string | null {
    return typeof secret === 'string' && /^[0-9a-f]{32}$/.test(secret) ? createHash('sha256').update(secret).digest('hex').slice(0, 32) : null;
  }

  board(spec: MapSpec, rider: string | null): { rows: Row[]; count: number; mine: { rank: number; ticks: number } | null } {
    const map = mapKey(spec);
    const rows = this.db.prepare('SELECT runs.id, name, ticks, at, paint, rider FROM runs JOIN riders ON riders.id = rider WHERE map = ? ORDER BY ticks, at LIMIT ?').all(map, TOP) as unknown as (Row & { rider: string })[];
    const count = (this.db.prepare('SELECT count(*) AS n FROM runs WHERE map = ?').get(map) as { n: number }).n;
    const me = rider ? (this.db.prepare('SELECT ticks, at FROM runs WHERE map = ? AND rider = ?').get(map, rider) as { ticks: number; at: number } | undefined) : undefined;
    const rank = me ? (this.db.prepare('SELECT count(*) AS n FROM runs WHERE map = ? AND (ticks < ? OR (ticks = ? AND at < ?))').get(map, me.ticks, me.ticks, me.at) as { n: number }).n + 1 : 0;
    return { rows: rows.map(({ rider: r, ...row }) => (r === rider ? { ...row, me: true } : row)), count, mine: me ? { rank, ticks: me.ticks } : null };
  }

  /** Settles every day that is over: whoever is in the top ten then has won, whatever happens on that map later. */
  private closeDays(): number {
    const yesterday = today(this.now()) - 1;
    const last = (this.db.prepare('SELECT max(day) AS d FROM closed').get() as { d: number | null }).d;
    if (last !== null && last >= yesterday) return last;
    const close = this.db.prepare('INSERT INTO closed (day) VALUES (?)');
    // The very first start: there is nothing to settle yet.
    if (last === null) return void close.run(yesterday), yesterday;
    const first = this.db.prepare('SELECT rider FROM runs WHERE map = ? ORDER BY ticks, at LIMIT ?');
    const win = this.db.prepare('INSERT INTO prizes (day, rank, rider) VALUES (?, ?, ?)');
    this.db.exec('BEGIN');
    try {
      for (let day = last + 1; day <= yesterday; day++) {
        (first.all(mapKey(dailySpec(day)), PRIZES.length) as { rider: string }[]).forEach((r, i) => win.run(day, i + 1, r.rider));
        close.run(day);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return yesterday;
  }

  /** Everything a rider has ever won. Their browser knows which days it has had. */
  prizes(rider: string): Winnings {
    const last = this.closeDays();
    const won = this.db.prepare('SELECT day, rank FROM prizes WHERE rider = ? ORDER BY day').all(rider) as unknown as Omit<Prize, 'pay'>[];
    return { last, won: won.map(({ day, rank }) => ({ day, rank, pay: PRIZES[rank - 1] ?? 0 })) };
  }

  /** Checks a run and stores it if it beats the rider's best. */
  submit(body: Record<string, unknown>): { status: number; out: unknown } {
    const spec = this.spec(body);
    const rider = Api.rider(body.rider);
    const name = cleanName(body.name);
    if (!spec || !rider || !name || typeof body.inputs !== 'string') return { status: 400, out: { error: 'That run is missing something.' } };
    const found = this.map(spec);
    const rec = new Recorder();
    rec.reset();
    const keys = new KeyLog();
    let ticks: number | null = null;
    try {
      ticks = replay(found.world, body.inputs, (sim, input) => {
        rec.tick(sim.clock, sim.s);
        keys.tick(sim.clock, input);
      });
    } catch {
      // Not a recording at all
    }
    if (ticks === null) return { status: 422, out: { error: 'That run doesn’t reach the goal when it is ridden again.' } };
    // A run that comes in after midnight must not change who won the day before.
    this.closeDays();
    this.db.prepare('INSERT INTO riders (id, name, paint, worn) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, paint = excluded.paint, worn = excluded.worn').run(rider, name, cleanPaint(body.paint), cleanWorn(body.worn));
    this.db
      .prepare('INSERT INTO runs (map, rider, ticks, at, ghost, keys) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (map, rider) DO UPDATE SET ticks = excluded.ticks, at = excluded.at, ghost = excluded.ghost, keys = excluded.keys WHERE excluded.ticks < runs.ticks')
      .run(mapKey(spec), rider, ticks, this.now(), rec.save(), keys.save());
    const { mine, count } = this.board(spec, rider);
    return { status: 200, out: { ticks, rank: mine!.rank, best: mine!.ticks, count } };
  }

  /** Somebody who is on a leaderboard has put on something else. */
  private dressed(rider: string | null, body: Record<string, unknown>): void {
    const [paint, worn] = [cleanPaint(body.paint), cleanWorn(body.worn)];
    if (rider && paint && worn) this.db.prepare('UPDATE riders SET paint = ?, worn = ? WHERE id = ? AND worn <> ?').run(paint, worn, rider, worn);
  }

  private allowed(who: string, cost: number): boolean {
    const now = Date.now();
    let h = this.hits.get(who);
    if (!h || h.until < now) {
      if (this.hits.size > 5000) this.hits.clear();
      this.hits.set(who, (h = { n: 0, until: now + 60000 }));
    }
    return (h.n += cost) <= 120;
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const send = (status: number, out: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(JSON.stringify(out));
    };
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      const path = url.pathname.replace(/^\/api/, '');
      // Behind a proxy every visitor has the proxy's address; it passes the real one along.
      const who = (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim()) || (req.socket.remoteAddress ?? '');
      if (req.method === 'POST' && path === '/stripe') {
        res.writeHead(await this.till.hook(await bytes(req), String(req.headers['stripe-signature'] ?? '')));
        return void res.end();
      }
      if (!this.allowed(who, req.method === 'POST' ? 4 : 1)) return send(429, { error: 'Too many requests. Wait a minute.' });
      const q = Object.fromEntries(url.searchParams);
      if (req.method === 'POST' && path === '/board') {
        const body = await read(req);
        const spec = this.spec(body);
        this.dressed(Api.rider(body.rider), body);
        return spec ? send(200, this.board(spec, Api.rider(body.rider))) : send(400, { error: 'No such map.' });
      }
      if (req.method === 'POST' && path === '/prizes') {
        const rider = Api.rider((await read(req)).rider);
        return rider ? send(200, this.prizes(rider)) : send(400, { error: 'Who is asking?' });
      }
      if (req.method === 'GET' && path === '/shop') return send(200, { open: this.till.open, test: this.till.test });
      if (req.method === 'POST' && (path === '/buy' || path === '/orders')) {
        const body = await read(req);
        const rider = Api.rider(body.rider);
        if (!rider) return send(400, { error: 'Who is asking?' });
        if (path === '/orders') return send(200, { paid: await this.till.orders(rider) });
        try {
          const { status, out } = await this.till.start(rider, body.deal, site(req), body.lang);
          return send(status, out);
        } catch (e) {
          console.error(e);
          return send(502, { error: 'The shop can’t be reached. No money was taken.' });
        }
      }
      if (req.method === 'GET' && path === '/ghost') {
        const r = this.db.prepare('SELECT name, ticks, ghost, keys, map, paint, worn FROM runs JOIN riders ON riders.id = rider WHERE runs.id = ?').get(Number(q.id) || 0);
        return r ? send(200, r) : send(404, { error: 'That run is gone.' });
      }
      if (req.method === 'POST' && path === '/run') {
        const body = await read(req);
        await this.ready;
        // One at a time: checking a run keeps the processor busy.
        const job = this.queue.then(() => this.submit(body));
        this.queue = job.catch(() => {});
        const { status, out } = await job;
        return send(status, out);
      }
      send(404, { error: 'Not found' });
    } catch (e) {
      if (!(e instanceof Bad)) console.error(e);
      send(e instanceof Bad ? 400 : 500, { error: e instanceof Bad ? e.message : 'The leaderboard hit a problem.' });
    }
  }
}
class Bad extends Error {}

/** Where the player's browser found the game. */
function site(req: IncomingMessage): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const safe = process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-proto'] === 'https';
  return `${safe ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`;
}

async function bytes(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    parts.push(c as Buffer);
    if ((size += (c as Buffer).length) > MAX_BODY) throw new Bad('Too large');
  }
  return Buffer.concat(parts);
}
async function read(req: IncomingMessage): Promise<Record<string, unknown>> {
  const all = await bytes(req);
  try {
    const v = JSON.parse(all.toString('utf8')) as unknown;
    if (v && typeof v === 'object') return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new Bad('Unreadable request');
}
