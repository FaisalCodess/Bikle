import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Saved } from '../src/wallet';
import { Wallet } from '../src/wallet';
import { letter, type Letter, type Mailer } from './mail';

/**
 * Who is who. People log in with Google, or with their email address and a password. A code sent to that address proves that it
 * is theirs. The browser keeps a long random number in a cookie no script can read; here only its hash is stored, and of a
 * password only a slow, salted one. Bikles and items of an account are kept here too, where nobody can edit them.
 */
export interface Person { id: string; email: string; name: string; claimed: number }
export interface Answer { status: number; out: unknown; /** Log this account in. */ person?: Person }
export interface Google { id: string; secret: string }

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const STAY = 90 * DAY; // how long you stay logged in
const CODE = 15 * MINUTE;
const TRIES = 5;
/** Bikles a guest has collected from quests move into a new account, up to this many: that number comes from the browser. */
const BRING = 500;
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const token = (): string => randomBytes(32).toString('base64url');
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const slow = (pass: string, salt: Buffer): Promise<Buffer> => new Promise((done, fail) => scrypt(pass.normalize('NFKC'), salt, 32, COST, (e, k) => (e ? fail(e) : done(k))));
async function lock(pass: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await slow(pass, salt)).toString('hex')}`;
}
async function fits(pass: string, kept: string): Promise<boolean> {
  // Without an account it takes just as long, so that the time doesn't give away who has one.
  const [salt, key] = (kept || `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':');
  return timingSafeEqual(await slow(pass, Buffer.from(salt, 'hex')), Buffer.from(key, 'hex')) && kept !== '';
}
export const cleanEmail = (v: unknown): string => {
  const e = String(v ?? '').trim().toLowerCase();
  return e.length <= 254 && /^[^\s@<>"',;:\\()[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e) ? e : '';
};
const passOf = (v: unknown): string => (typeof v === 'string' && v.length >= 8 && v.length <= 200 ? v : '');
const no = (status: number, error: string): Answer => ({ status, out: { error } });
const [BAD_EMAIL, BAD_PASS, BAD_CODE, SLOW] = [no(400, 'That doesn’t look like an email address.'), no(400, 'The password needs at least 8 characters.'), no(400, 'That code is wrong or too old.'), no(429, 'Too many tries. Wait a few minutes.')];

export class Accounts {
  private readonly counts = new Map<string, { n: number; until: number }>();

  constructor(private readonly db: DatabaseSync, private readonly now: () => number = Date.now, private readonly mail: Mailer | null = null, readonly google: Google | null = null, /** On your own computer, while making the game. */ readonly dev = false, private readonly web: typeof fetch = fetch) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, pass TEXT NOT NULL DEFAULT '', google TEXT UNIQUE, name TEXT NOT NULL, made INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, account TEXT NOT NULL, until INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS by_account ON sessions (account);
      CREATE TABLE IF NOT EXISTS codes (email TEXT NOT NULL, kind TEXT NOT NULL, hash TEXT NOT NULL, until INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, kind));
      CREATE TABLE IF NOT EXISTS wallets (account TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS deeds (account TEXT NOT NULL, day INTEGER NOT NULL, quest INTEGER NOT NULL, PRIMARY KEY (account, day, quest));`);
  }

  get mails(): boolean {
    return this.mail !== null || this.dev;
  }

  /** Counts something. False once there was too much of it. */
  private few(key: string, most: number, ms: number): boolean {
    const now = this.now();
    let c = this.counts.get(key);
    if (!c || c.until <= now) {
      if (this.counts.size > 20_000) for (const [k, v] of this.counts) if (v.until <= now) this.counts.delete(k);
      this.counts.set(key, (c = { n: 0, until: now + ms }));
    }
    return ++c.n <= most;
  }

  private find(where: 'id' | 'email' | 'google', v: string): (Person & { pass: string; google: string | null }) | null {
    return (this.db.prepare(`SELECT id, email, name, claimed, pass, google FROM accounts WHERE ${where} = ?`).get(v) as unknown as (Person & { pass: string; google: string | null }) | undefined) ?? null;
  }
  private add(email: string, pass: string, google: string | null): Person {
    const id = randomBytes(16).toString('hex');
    this.db.prepare('INSERT INTO accounts (id, email, pass, google, name, made) VALUES (?, ?, ?, ?, ?, ?)').run(id, email, pass, google, `Rider ${randomInt(1000, 10000)}`, this.now());
    return this.find('id', id)!;
  }

  // --- Staying logged in ---
  /** Returns what goes into the cookie. */
  enter(p: Person): string {
    const t = token();
    this.db.prepare('DELETE FROM sessions WHERE until < ?').run(this.now());
    this.db.prepare('INSERT INTO sessions (hash, account, until) VALUES (?, ?, ?)').run(sha(t), p.id, this.now() + STAY);
    return t;
  }
  who(t: string): Person | null {
    if (!t) return null;
    const s = this.db.prepare('SELECT account FROM sessions WHERE hash = ? AND until > ?').get(sha(t), this.now()) as { account: string } | undefined;
    if (!s) return null;
    const a = this.find('id', s.account);
    return a && { id: a.id, email: a.email, name: a.name, claimed: a.claimed };
  }
  leave(t: string): void {
    this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(sha(t));
  }

  // --- Email and password ---
  async login(body: Record<string, unknown>, from: string): Promise<Answer> {
    const email = cleanEmail(body.email);
    if (!email) return BAD_EMAIL;
    if (!this.few(`login ${email} ${from}`, 8, 15 * MINUTE) || !this.few(`login ${email}`, 60, 60 * MINUTE)) return SLOW;
    const a = this.find('email', email);
    if (!(await fits(String(body.password ?? '').slice(0, 200), a?.pass ?? ''))) return no(401, 'The email or the password is wrong.');
    return { status: 200, out: {}, person: a! };
  }

  /** Sends a code. The answer never says whether there is an account: only the owner of the address gets to read that. */
  async code(body: Record<string, unknown>, from: string): Promise<Answer> {
    if (!this.mails) return no(503, 'Email isn’t set up here yet.');
    const email = cleanEmail(body.email);
    const kind = body.kind === 'reset' ? 'reset' : 'new';
    if (!email) return BAD_EMAIL;
    if (!this.few(`code ${email}`, 5, 60 * MINUTE) || !this.few(`code from ${from}`, 15, 60 * MINUTE)) return SLOW;
    const have = this.find('email', email) !== null;
    const about: Letter = kind === 'new' ? (have ? 'have' : 'new') : have ? 'reset' : 'none';
    const code = about === kind ? String(randomInt(0, 1_000_000)).padStart(6, '0') : '';
    if (code) this.db.prepare('INSERT INTO codes (email, kind, hash, until) VALUES (?, ?, ?, ?) ON CONFLICT (email, kind) DO UPDATE SET hash = excluded.hash, until = excluded.until, tries = 0').run(email, kind, sha(`${email} ${code}`), this.now() + CODE);
    const { subject, text, html } = letter(about, code, body.lang);
    // Without an email account the game can still be tried out at home: the code is shown right there.
    if (!this.mail) return { status: 200, out: { test: code || text } };
    try {
      await this.mail(email, subject, text, html);
    } catch (e) {
      console.error('The email could not be sent:', (e as Error).message);
      return no(502, 'The email couldn’t be sent. Try again in a moment.');
    }
    return { status: 200, out: {} };
  }
  /** Is it the right one? Every guess counts, and it works once. */
  private spend(email: string, kind: string, code: unknown): boolean {
    const c = this.db.prepare('SELECT hash, until, tries FROM codes WHERE email = ? AND kind = ?').get(email, kind) as { hash: string; until: number; tries: number } | undefined;
    if (!c || c.until < this.now() || c.tries >= TRIES) return false;
    const right = same(c.hash, sha(`${email} ${String(code ?? '').replace(/\s/g, '')}`));
    if (right) this.db.prepare('DELETE FROM codes WHERE email = ? AND kind = ?').run(email, kind);
    else this.db.prepare('UPDATE codes SET tries = tries + 1 WHERE email = ? AND kind = ?').run(email, kind);
    return right;
  }
  /** The code and the password come together, so nobody can slip a password of theirs into somebody else's new account. */
  async join(body: Record<string, unknown>): Promise<Answer> {
    const [email, pass] = [cleanEmail(body.email), passOf(body.password)];
    if (!email) return BAD_EMAIL;
    if (!pass) return BAD_PASS;
    if (!this.spend(email, 'new', body.code)) return BAD_CODE;
    const kept = await lock(pass);
    if (this.find('email', email)) return no(409, 'There is an account with this address already. Log in instead.');
    return { status: 200, out: {}, person: this.add(email, kept, null) };
  }
  async reset(body: Record<string, unknown>): Promise<Answer> {
    const [email, pass] = [cleanEmail(body.email), passOf(body.password)];
    if (!email) return BAD_EMAIL;
    if (!pass) return BAD_PASS;
    if (!this.spend(email, 'reset', body.code)) return BAD_CODE;
    const a = this.find('email', email);
    if (!a) return BAD_CODE;
    this.db.prepare('UPDATE accounts SET pass = ? WHERE id = ?').run(await lock(pass), a.id);
    // Whoever knew the old one is out.
    this.db.prepare('DELETE FROM sessions WHERE account = ?').run(a.id);
    return { status: 200, out: {}, person: a };
  }

  // --- Google: https://developers.google.com/identity/protocols/oauth2/web-server ---
  /** Where to send the player, and what to remember until they are back. `to` is the map they were looking at. */
  ask(site: string, to: string): { url: string; keep: string } {
    const [state, nonce, proof] = [token(), token(), token()];
    const q = new URLSearchParams({
      client_id: this.google!.id, redirect_uri: `${site}/api/google/back`, response_type: 'code', scope: 'openid email', state, nonce,
      code_challenge: createHash('sha256').update(proof).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account',
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, keep: [state, nonce, proof, /^#(day|map)=[\w-]{1,40}$/.test(to) ? Buffer.from(to).toString('base64url') : ''].join('.') };
  }
  /** They are back. Null if anything about it isn't right. */
  async back(q: Record<string, string>, kept: string, site: string): Promise<{ person: Person; to: string } | 'password' | null> {
    const [state = '', nonce = '', proof = '', to = ''] = kept.split('.');
    if (!this.google || !state || !same(state, String(q.state ?? '')) || !q.code) return null;
    const r = await this.web('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(12_000),
      body: new URLSearchParams({ code: q.code, client_id: this.google.id, client_secret: this.google.secret, redirect_uri: `${site}/api/google/back`, grant_type: 'authorization_code', code_verifier: proof }).toString(),
    });
    if (!r.ok) throw new Error(`Google answered ${r.status}`);
    // It comes straight from Google over https, which is why its signature need not be checked again.
    const { id_token } = (await r.json()) as { id_token?: string };
    const t = JSON.parse(Buffer.from(id_token?.split('.')[1] ?? '', 'base64url').toString('utf8')) as { iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean; hd?: string };
    const email = cleanEmail(t.email);
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(t.iss ?? '') || t.aud !== this.google.id || !(Number(t.exp) * 1000 > this.now()) || t.nonce !== nonce || !t.sub || !email || t.email_verified !== true) return null;
    const home = { to: Buffer.from(to, 'base64url').toString('utf8') };
    const known = this.find('google', t.sub);
    if (known) return { person: known, ...home };
    const a = this.find('email', email);
    if (!a) return { person: this.add(email, '', t.sub), ...home };
    // Only for addresses that Google itself hands out does it know that they still belong to the same person.
    if (a.google || !(email.endsWith('@gmail.com') || t.hd)) return 'password';
    this.db.prepare('UPDATE accounts SET google = ? WHERE id = ?').run(t.sub, a.id);
    return { person: a, ...home };
  }

  // --- What belongs to an account ---
  rename(p: Person, name: string): void {
    this.db.prepare('UPDATE accounts SET name = ? WHERE id = ?').run(name, p.id);
    this.db.prepare('UPDATE riders SET name = ? WHERE id = ?').run(name, p.id);
  }
  /** Saves itself whenever something about it changes. */
  wallet(p: Person): Wallet {
    const row = this.db.prepare('SELECT data FROM wallets WHERE account = ?').get(p.id) as { data: string } | undefined;
    return new Wallet(row ? (JSON.parse(row.data) as Saved) : null, null, (s) => void this.db.prepare('INSERT INTO wallets (account, data) VALUES (?, ?) ON CONFLICT (account) DO UPDATE SET data = excluded.data').run(p.id, JSON.stringify(s)));
  }
  /** What the guest in this browser had moves in, once, right after the account was made. */
  claim(p: Person, body: Record<string, unknown>, name: string): void {
    if (this.db.prepare('UPDATE accounts SET claimed = 1 WHERE id = ? AND claimed = 0').run(p.id).changes === 0) return;
    if (name) this.rename(p, name);
    const brought = new Wallet(body.wallet && typeof body.wallet === 'object' ? (body.wallet as Partial<Saved>) : null);
    const data = this.dev ? brought.data : { bolts: Math.min(BRING, brought.data.bolts) };
    this.db.prepare('INSERT OR IGNORE INTO wallets (account, data) VALUES (?, ?)').run(p.id, JSON.stringify(data));
    // Times from before there were accounts. Only that browser knows the number they are under.
    if (typeof body.guest !== 'string' || !/^[0-9a-f]{32}$/.test(body.guest)) return;
    const old = sha(body.guest).slice(0, 32);
    if (this.find('id', old)) return;
    for (const table of ['runs', 'prizes', 'orders']) this.db.prepare(`UPDATE OR IGNORE ${table} SET rider = ? WHERE rider = ?`).run(p.id, old);
    this.db.prepare('INSERT OR IGNORE INTO riders (id, name, paint, worn) SELECT ?, ?, paint, worn FROM riders WHERE id = ?').run(p.id, name || p.name, old);
    this.db.prepare('DELETE FROM riders WHERE id = ?').run(old);
  }
  /** Notes that a quest was paid. False if it was before. */
  deed(p: Person, day: number, quest: number): boolean {
    return this.db.prepare('INSERT OR IGNORE INTO deeds (account, day, quest) VALUES (?, ?, ?)').run(p.id, day, quest).changes > 0;
  }
  deeds(p: Person, day: number): number[] {
    return (this.db.prepare('SELECT quest FROM deeds WHERE account = ? AND day = ? ORDER BY quest').all(p.id, day) as { quest: number }[]).map((d) => d.quest);
  }
}
