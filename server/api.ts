import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { findMap, type Found } from '../src/gen/find';
import { DIFFICULTIES, dailySpec, mapKey, today, type Difficulty, type MapSpec } from '../src/gen/spec';
import { Recorder } from '../src/ghost';
import { replay } from '../src/replay';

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
    CREATE INDEX IF NOT EXISTS by_time ON runs (map, ticks, at);`);
  return db;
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

export class Api {
  private readonly maps = new Map<string, Found>();
  private readonly ready = RAPIER.init();
  private readonly hits = new Map<string, { n: number; until: number }>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly db: DatabaseSync) {}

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

  private spec(q: { seed?: unknown; difficulty?: unknown; day?: unknown }): MapSpec | null {
    if (q.day !== undefined && q.day !== null && q.day !== '') {
      const day = Number(q.day);
      return Number.isInteger(day) && day >= 1 && day <= today() ? dailySpec(day) : null;
    }
    const seed = Number(q.seed);
    if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295 || !DIFFICULTIES.includes(q.difficulty as Difficulty)) return null;
    return { seed, difficulty: q.difficulty as Difficulty };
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

  /** Checks a run and stores it if it beats the rider's best. */
  submit(body: Record<string, unknown>): { status: number; out: unknown } {
    const spec = this.spec(body);
    const rider = Api.rider(body.rider);
    const name = cleanName(body.name);
    if (!spec || !rider || !name || typeof body.inputs !== 'string') return { status: 400, out: { error: 'That run is missing something.' } };
    const found = this.map(spec);
    const rec = new Recorder();
    rec.reset();
    let ticks: number | null = null;
    try {
      ticks = replay(found.world, body.inputs, (sim) => rec.tick(sim.clock, sim.s));
    } catch {
      // Not a recording at all
    }
    if (ticks === null) return { status: 422, out: { error: 'That run doesn’t reach the goal when it is ridden again.' } };
    this.db.prepare('INSERT INTO riders (id, name, paint) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, paint = excluded.paint').run(rider, name, cleanPaint(body.paint));
    this.db
      .prepare('INSERT INTO runs (map, rider, ticks, at, ghost) VALUES (?, ?, ?, ?, ?) ON CONFLICT (map, rider) DO UPDATE SET ticks = excluded.ticks, at = excluded.at, ghost = excluded.ghost WHERE excluded.ticks < runs.ticks')
      .run(mapKey(spec), rider, ticks, Date.now(), rec.save());
    const { mine, count } = this.board(spec, rider);
    return { status: 200, out: { ticks, rank: mine!.rank, best: mine!.ticks, count } };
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
      if (!this.allowed(who, req.method === 'POST' ? 4 : 1)) return send(429, { error: 'Too many requests. Wait a minute.' });
      const q = Object.fromEntries(url.searchParams);
      if (req.method === 'POST' && path === '/board') {
        const body = await read(req);
        const spec = this.spec(body);
        return spec ? send(200, this.board(spec, Api.rider(body.rider))) : send(400, { error: 'No such map.' });
      }
      if (req.method === 'GET' && path === '/ghost') {
        const r = this.db.prepare('SELECT name, ticks, ghost, map FROM runs JOIN riders ON riders.id = rider WHERE runs.id = ?').get(Number(q.id) || 0);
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

async function read(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    parts.push(c as Buffer);
    if ((size += (c as Buffer).length) > MAX_BODY) throw new Bad('Too large');
  }
  try {
    const v = JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
    if (v && typeof v === 'object') return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new Bad('Unreadable request');
}
