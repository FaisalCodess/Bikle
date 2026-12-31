import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { mkdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { findMap, type Found } from '../src/gen/find';
import { dailySpec, mapKey, today, type MapSpec } from '../src/gen/spec';
import { Recorder } from '../src/ghost';
import { BOXES, packWorn, readWorn, type BoxKind, type Slot } from '../src/items';
import { KeyLog } from '../src/keylog';
import { wares } from '../src/market';
import { PRIZES, type Prize, type Winnings } from '../src/prizes';
import { questsOf } from '../src/quests';
import { replay } from '../src/replay';
import { Accounts, type Answer, type Person } from './accounts';
import { mailer } from './mail';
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
export class Api {
  private readonly maps = new Map<string, Found>();
  private readonly ready = RAPIER.init();
  private readonly hits = new Map<string, { n: number; until: number }>();
  private queue: Promise<unknown> = Promise.resolve();

  /** `now` is the clock; tests bring their own. */
  constructor(private readonly db: DatabaseSync, private readonly now: () => number = Date.now, private readonly till = new Till(db, process.env.STRIPE_KEY ?? '', process.env.STRIPE_WEBHOOK_SECRET ?? ''), private readonly accounts = openAccounts(db, now)) {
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
  submit(body: Record<string, unknown>, me: Person): { status: number; out: unknown } {
    const spec = this.spec(body);
    if (!spec || typeof body.inputs !== 'string') return { status: 400, out: { error: 'That run is missing something.' } };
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
    const [paint, worn] = this.looks(me);
    this.db.prepare('INSERT INTO riders (id, name, paint, worn) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, paint = excluded.paint, worn = excluded.worn').run(me.id, me.name, paint, worn);
    this.db
      .prepare('INSERT INTO runs (map, rider, ticks, at, ghost, keys) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (map, rider) DO UPDATE SET ticks = excluded.ticks, at = excluded.at, ghost = excluded.ghost, keys = excluded.keys WHERE excluded.ticks < runs.ticks')
      .run(mapKey(spec), me.id, ticks, this.now(), rec.save(), keys.save());
    const { mine, count } = this.board(spec, me.id);
    return { status: 200, out: { ticks, rank: mine!.rank, best: mine!.ticks, count } };
  }

  /** What somebody wears, as other riders see it: only things they own. */
  private looks(me: Person): [paint: string, worn: string] {
    const w = this.accounts.wallet(me);
    const { bike, trim, kit, helmet } = w.paint();
    return [[bike, trim, kit, helmet].join(), packWorn(w.data.worn)];
  }

  /** While making the game: Bikles for whoever is logged in here. */
  give(req: IncomingMessage, n: number): void {
    const me = this.accounts.dev && this.accounts.who(cookie(req, STAY));
    if (me) this.accounts.wallet(me).gain(n);
  }

  /** Everything the game wants to know about whoever is logged in. */
  private about(me: Person | null, more: object = {}): object {
    const { accounts: a } = this;
    const day = today(this.now());
    return { google: a.google !== null, mail: a.mails, test: a.dev, me: me && { id: me.id, name: me.name, email: me.email, fresh: !me.claimed }, ...(me && { wallet: a.wallet(me).data, quests: { day, got: a.deeds(me, day) } }), ...more };
  }

  /** Bikles and items. They change here and nowhere else; the game shows what comes back. */
  private async change(path: string, body: Record<string, unknown>, me: Person): Promise<Answer> {
    const { accounts } = this;
    const no = (error: string): Answer => ({ status: 409, out: { error } });
    const ok = (more: object = {}): Answer => ({ status: 200, out: this.about(me, more) });
    if (path === '/sync') {
      const paid = await this.till.orders(me.id);
      const w = accounts.wallet(me);
      const came = paid.filter((o) => w.deliver(o) !== null);
      return ok({ came, won: w.prize(this.prizes(me.id)) });
    }
    const w = accounts.wallet(me);
    if (path === '/open') {
      if (!BOXES.includes(body.kind as BoxKind)) return no('No such box.');
      const d = w.open(body.kind as BoxKind);
      return d ? ok({ drop: { id: d.item.id, fresh: d.fresh, refund: d.refund } }) : no('You don’t have enough Bikles for that.');
    }
    if (path === '/take') return wares(today(this.now())).some((i) => i.id === body.id) && w.take(String(body.id)) ? ok() : no('That can’t be bought right now.');
    if (path === '/wear') {
      const worn = readWorn(body.worn);
      for (const id of Object.values(worn ?? {})) w.wear(id);
      const [paint, all] = this.looks(me);
      this.db.prepare('UPDATE riders SET paint = ?, worn = ? WHERE id = ?').run(paint, all, me.id);
      return ok();
    }
    if (path === '/seen') return w.seen(String(body.slot) as Slot), ok();
    // The browser says that a quest is done. Each is paid once, on its day or the one after, so there is little to gain from lying.
    const [day, i] = [Number(body.day), Number(body.quest)];
    const now = today(this.now());
    const quest = (day === now || day === now - 1) && day > 0 ? questsOf(day)[i] : undefined;
    if (quest && accounts.deed(me, day, i)) w.gain(quest.pay);
    return ok();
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
      // Logging in costs more than anything else, and is what somebody would try over and over.
      if (!this.allowed(who, req.method !== 'POST' ? 1 : DOORS.has(path) ? 12 : CHANGES.has(path) ? 1 : 4)) return send(429, { error: 'Too many requests. Wait a minute.' });
      const q = Object.fromEntries(url.searchParams);
      const { accounts } = this;
      // Another website may not press buttons in here for the player.
      if (req.method === 'POST' && !own(req)) return send(403, { error: 'That came from another website.' });
      const me = accounts.who(cookie(req, STAY));
      const safe = site(req).startsWith('https://');
      const enter = (p: Person): void => void res.setHeader('set-cookie', bake(STAY, accounts.enter(p), 90 * 24 * 3600, safe));

      if (req.method === 'GET' && path === '/me') return send(200, this.about(me));
      if (req.method === 'POST' && DOORS.has(path)) {
        const body = await read(req);
        const { status, out, person } = await (path === '/login' ? accounts.login(body, who) : path === '/code' ? accounts.code(body, who) : path === '/join' ? accounts.join(body) : accounts.reset(body));
        if (!person) return send(status, out);
        enter(person);
        return send(200, this.about(person));
      }
      if (req.method === 'POST' && path === '/logout') {
        accounts.leave(cookie(req, STAY));
        res.setHeader('set-cookie', bake(STAY, '', 0, safe));
        return send(200, this.about(null));
      }
      if (req.method === 'GET' && (path === '/google' || path === '/google/back')) {
        const go = (to: string, keep = ''): void => {
          // What was remembered for the way back is of no use afterwards.
          res.setHeader('set-cookie', [bake(TRIP, keep, keep ? 600 : 0, safe), ...[res.getHeader('set-cookie') ?? []].flat().map(String)]);
          res.writeHead(302, { location: to, 'cache-control': 'no-store' });
          res.end();
        };
        if (!accounts.google) return go(`${site(req)}/?login=off`);
        if (path === '/google') {
          const { url: to, keep } = accounts.ask(site(req), String(q.to ?? ''));
          return go(to, keep);
        }
        // Pressed cancel over there
        if (q.error) return go(`${site(req)}/`);
        const back = await accounts.back(q, cookie(req, TRIP), site(req)).catch((e: unknown) => (console.error('Google login:', (e as Error).message), null));
        if (!back || back === 'password') return go(`${site(req)}/?login=${back ?? 'failed'}`);
        enter(back.person);
        return go(`${site(req)}/${back.to}`);
      }
      if (req.method === 'POST' && path === '/board') {
        const spec = this.spec(await read(req));
        return spec ? send(200, this.board(spec, me?.id ?? null)) : send(400, { error: 'No such map.' });
      }
      if (req.method === 'GET' && path === '/shop') return send(200, { open: this.till.open, test: this.till.test });
      if (req.method === 'POST' && (MEMBERS.has(path) || CHANGES.has(path))) {
        const body = await read(req);
        if (!me) return send(401, { error: 'Log in first.' });
        if (CHANGES.has(path)) {
          const { status, out } = await this.change(path, body, me);
          return send(status, out);
        }
        if (path === '/claim' || path === '/rename') {
          const name = cleanName(body.name);
          if (path === '/claim') accounts.claim(me, body, name);
          else if (name) accounts.rename(me, name);
          return send(200, this.about(accounts.who(cookie(req, STAY))));
        }
        if (path === '/run') {
          await this.ready;
          // One at a time: checking a run keeps the processor busy.
          const job = this.queue.then(() => this.submit(body, me));
          this.queue = job.catch(() => {});
          const { status, out } = await job;
          return send(status, out);
        }
        try {
          const { status, out } = await this.till.start(me.id, body.deal, site(req), body.lang);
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
      send(404, { error: 'Not found' });
    } catch (e) {
      if (!(e instanceof Bad)) console.error(e);
      send(e instanceof Bad ? 400 : 500, { error: e instanceof Bad ? e.message : 'The leaderboard hit a problem.' });
    }
  }
}
class Bad extends Error {}

const [STAY, TRIP] = ['bikle', 'bikle_google']; // the cookies
/** Ways in; what needs somebody to be logged in; and what changes their Bikles and items. */
const DOORS = new Set(['/login', '/code', '/join', '/reset']);
const MEMBERS = new Set(['/run', '/buy', '/claim', '/rename']);
const CHANGES = new Set(['/sync', '/open', '/take', '/wear', '/seen', '/quest']);

function openAccounts(db: DatabaseSync, now: () => number): Accounts {
  const { GOOGLE_ID: id, GOOGLE_SECRET: secret, BIKLE_DEV } = process.env;
  return new Accounts(db, now, mailer(), id && secret ? { id, secret } : null, BIKLE_DEV === '1');
}
const cookie = (req: IncomingMessage, name: string): string => (req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === name)?.[1] ?? '';
const bake = (name: string, value: string, secs: number, safe: boolean): string => `${name}=${value}; Path=/; Max-Age=${secs}; HttpOnly; SameSite=Lax${safe ? '; Secure' : ''}`;
/** Browsers say which page a request comes from. Programs that aren't browsers don't, and have nobody's cookies. */
function own(req: IncomingMessage): boolean {
  const from = req.headers.origin;
  if (from === undefined) return true;
  return [`http://${req.headers.host}`, `https://${req.headers.host}`, process.env.PUBLIC_URL?.replace(/\/+$/, '')].includes(from);
}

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
