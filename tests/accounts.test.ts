import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { Accounts, cleanEmail, sha, type Answer, type Google } from '../server/accounts';
import { Api, openStore } from '../server/api';
import { letter } from '../server/mail';
import { Till } from '../server/till';
import { BOX, STARTER } from '../src/items';
import { PRICE, wares } from '../src/market';
import { today } from '../src/gen/spec';
import { Quests, questsOf } from '../src/quests';
import { Wallet } from '../src/wallet';

const MIN = 60_000;
const [ANN, PASS] = ['ann@bikle.test', 'correct horse'];
let clock = Date.now();
let box: { to: string; text: string }[] = [];
const mail = async (to: string, _: string, text: string): Promise<void> => void box.push({ to, text });
const fresh = (dev = false, google: Google | null = null, web?: typeof fetch): Accounts => {
  const db = openStore(':memory:');
  new Till(db, '', '');
  return new Accounts(db, () => clock, dev ? null : mail, google, dev, web);
};
const codeIn = (): string => /\b\d{6}\b/.exec(box.at(-1)!.text)?.[0] ?? '';
async function join(a: Accounts, email = ANN, password = PASS): Promise<Answer> {
  await a.code({ kind: 'new', email }, 'here');
  return a.join({ email, password, code: codeIn() });
}
beforeEach(() => {
  box = [];
  clock = Date.now();
});

it('makes an account with a code from an email, and lets only the right password in', async () => {
  const a = fresh();
  const { person } = await join(a, ' Ann@Bikle.test ');
  expect(person).toMatchObject({ email: ANN, claimed: 0 });
  expect(box[0].to).toBe(ANN);
  expect((await a.login({ email: 'ANN@bikle.test', password: PASS }, 'here')).person?.id).toBe(person!.id);
  for (const [email, password] of [[ANN, 'wrong horse'], [ANN, ''], ['bob@bikle.test', PASS]]) expect(await a.login({ email, password }, 'here')).toEqual({ status: 401, out: { error: 'The email or the password is wrong.' } });
  const kept = JSON.stringify(a['db'].prepare('SELECT * FROM accounts').all());
  expect(kept).not.toContain(PASS);
});
it('takes a code once, for a while, and not after five wrong guesses', async () => {
  const a = fresh();
  const tryIt = async (code: string): Promise<number> => (await a.join({ email: ANN, password: PASS, code })).status;
  await a.code({ kind: 'new', email: ANN }, 'here');
  const code = codeIn();
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) expect(await tryIt(wrong)).toBe(400);
  expect(await tryIt(code)).toBe(400);
  await a.code({ kind: 'new', email: ANN }, 'here');
  const late = codeIn();
  clock += 16 * MIN;
  expect(await tryIt(late)).toBe(400);
  await a.code({ kind: 'new', email: ANN }, 'here');
  // For somebody else's address, for a new password, or with one that is too short it is of no use.
  expect((await a.join({ email: 'bob@bikle.test', password: PASS, code: codeIn() })).status).toBe(400);
  expect((await a.reset({ email: ANN, password: PASS, code: codeIn() })).status).toBe(400);
  expect((await a.join({ email: ANN, password: 'short', code: codeIn() })).status).toBe(400);
  expect(await tryIt(codeIn())).toBe(200);
  expect(await tryIt(codeIn())).toBe(400);
});
it('never tells a stranger who has an account', async () => {
  const a = fresh();
  await join(a);
  for (const kind of ['new', 'reset']) {
    const [has, hasnt] = [await a.code({ kind, email: ANN }, 'x'), await a.code({ kind, email: 'bob@bikle.test' }, 'x')];
    expect(has).toEqual(hasnt);
  }
  // The letter says it, to whoever owns the address.
  expect(box.map((l) => /\d{6}/.test(l.text))).toEqual([true, false, true, true, false]);
});
it('sets a new password and throws everybody out who knew the old one', async () => {
  const a = fresh();
  const { person } = await join(a);
  const t = a.enter(person!);
  expect(a.who(t)?.email).toBe(ANN);
  await a.code({ kind: 'reset', email: ANN }, 'here');
  expect((await a.reset({ email: ANN, password: 'a better one', code: codeIn() })).person?.id).toBe(person!.id);
  expect(a.who(t)).toBeNull();
  expect((await a.login({ email: ANN, password: PASS }, 'here')).status).toBe(401);
  expect((await a.login({ email: ANN, password: 'a better one' }, 'here')).status).toBe(200);
});
it('stays logged in for 90 days, and until you log out', async () => {
  const a = fresh();
  const { person } = await join(a);
  const [one, two] = [a.enter(person!), a.enter(person!)];
  expect(JSON.stringify(a['db'].prepare('SELECT * FROM sessions').all())).not.toContain(one);
  a.leave(one);
  expect([a.who(one), a.who('nonsense'), a.who('')]).toEqual([null, null, null]);
  clock += 89 * 24 * 60 * MIN;
  expect(a.who(two)?.id).toBe(person!.id);
  clock += 2 * 24 * 60 * MIN;
  expect(a.who(two)).toBeNull();
});
it('slows down whoever keeps guessing', async () => {
  const a = fresh();
  const seen: number[] = [];
  for (let i = 0; i < 10; i++) seen.push((await a.login({ email: ANN, password: 'x' }, 'there')).status);
  expect(seen).toEqual([...Array(8).fill(401), 429, 429]);
  for (let i = 0; i < 6; i++) seen.push((await a.code({ kind: 'new', email: ANN }, `from ${i}`)).status);
  expect(seen.slice(10)).toEqual([200, 200, 200, 200, 200, 429]);
  clock += 61 * MIN;
  expect((await a.login({ email: ANN, password: 'x' }, 'there')).status).toBe(401);
}, 20000);
it('knows an email address when it sees one', () => {
  expect(cleanEmail(' Some.One+x@Mail.Example.com ')).toBe('some.one+x@mail.example.com');
  for (const bad of ['', 'x', 'a@b', 'a b@c.de', 'a@c.de,b@c.de', 'a@c.de\nBcc: x@y.z', '<a@c.de>', `${'a'.repeat(250)}@c.de`, null, {}]) expect(cleanEmail(bad)).toBe('');
});
it('writes its letters in every language, with nothing in them but the code', () => {
  const all = ['en', 'es', 'fr', 'de', 'pt', 'ar'].map((l) => letter('new', '123456', l));
  expect(new Set(all.map((l) => l.text)).size).toBe(6);
  for (const l of all) expect([l.subject, l.text, l.html].every((t) => t.includes('123456'))).toBe(true);
  expect(letter('have', '', 'constructor')).toEqual(letter('have', '', 'en'));
});
it('shows codes in the game only where the game is made', async () => {
  expect((await fresh(true).code({ kind: 'new', email: ANN }, 'x')).out).toEqual({ test: expect.stringMatching(/^\d{6}$/) });
  expect((await fresh().code({ kind: 'new', email: ANN }, 'x')).out).toEqual({});
  const none = new Accounts(openStore(':memory:'));
  expect([none.mails, (await none.code({ kind: 'new', email: ANN }, 'x')).status]).toEqual([false, 503]);
});

// --- Google. Nothing in here goes out to the internet. ---
const GOOGLE = { id: 'game.apps.test', secret: 'made-up' };
interface Claims { [k: string]: unknown }
function google(claims: (nonce: string) => Claims, ok = true): { a: Accounts; sent: URLSearchParams[]; go: (more?: Record<string, string>) => ReturnType<Accounts['back']> } {
  const sent: URLSearchParams[] = [];
  let nonce = '';
  const a = fresh(false, GOOGLE, (async (_: string, init: RequestInit) => {
    sent.push(new URLSearchParams(String(init.body)));
    const t = { iss: 'https://accounts.google.com', aud: GOOGLE.id, exp: clock / 1000 + 60, nonce, sub: '42', email: 'ann@gmail.com', email_verified: true, ...claims(nonce) };
    return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(t)).toString('base64url')}.x` }, { status: ok ? 200 : 400 });
  }) as typeof fetch);
  return { a, sent, go: (more = {}) => {
    const { url, keep } = a.ask('https://bikle.test', '#day=3');
    const q = new URL(url).searchParams;
    nonce = q.get('nonce')!;
    expect(q.get('redirect_uri')).toBe('https://bikle.test/api/google/back');
    return a.back({ code: 'c', state: q.get('state')!, ...more }, keep, 'https://bikle.test');
  } };
}
it('logs in with Google: the first time makes the account, the next one finds it', async () => {
  const g = google(() => ({}));
  const one = await g.go();
  expect(one).toMatchObject({ person: { email: 'ann@gmail.com' }, to: '#day=3' });
  expect(await g.go()).toMatchObject({ person: { id: (one as { person: { id: string } }).person.id } });
  expect(g.sent[0].get('code_verifier')).toMatch(/^[\w-]{43}$/);
  // There is no password to guess
  expect((await g.a.login({ email: 'ann@gmail.com', password: '' }, 'x')).status).toBe(401);
});
it('believes nothing from Google that wasn’t asked for here', async () => {
  expect(await google(() => ({})).go({ state: 'other' })).toBeNull();
  expect(await google(() => ({})).go({ code: '' })).toBeNull();
  for (const bad of [{ nonce: 'x' }, { aud: 'another.app' }, { iss: 'https://evil.test' }, { exp: 1 }, { email_verified: false }, { email: 'x' }, { sub: '' }]) expect(await google(() => bad).go(), JSON.stringify(bad)).toBeNull();
  await expect(google(() => ({}), false).go()).rejects.toThrow('400');
  const { a } = google(() => ({}));
  expect(await a.back({ code: 'c', state: '' }, '', 'https://bikle.test')).toBeNull();
});
it('joins Google to an account with a password only where Google hands out the address', async () => {
  const g = google(() => ({}));
  const { person } = await join(g.a, 'ann@gmail.com');
  expect(await g.go()).toMatchObject({ person: { id: person!.id } });
  const other = google(() => ({ email: ANN }));
  await join(other.a);
  expect(await other.go()).toBe('password');
});
it('goes back only to a map', () => {
  const { a } = google(() => ({}));
  for (const to of ['//evil.test', 'https://evil.test', '#day=1\r\nx: y', '#x']) expect(a.ask('https://bikle.test', to).keep.split('.')[3]).toBe('');
});

// --- What a guest brings along ---
it('moves in what the guest had, once, and believes only so much of it', async () => {
  const a = fresh();
  const { person } = await join(a);
  const guest = 'a'.repeat(32);
  const old = sha(guest).slice(0, 32);
  a['db'].prepare("INSERT INTO riders (id, name, paint, worn) VALUES (?, 'Old', '', '')").run(old);
  a['db'].prepare("INSERT INTO runs (map, rider, ticks, at, ghost) VALUES ('m', ?, 5, 6, 'g')").run(old);
  a.claim(person!, { guest, wallet: { bolts: 1e9, owned: ['hat.crown'], chests: { legendary: 99 } } }, 'Annie');
  const w = a.wallet(person!);
  expect([w.data.bolts, w.owned.has('hat.crown'), w.chests('legendary')]).toEqual([500, false, 0]);
  expect(a['db'].prepare('SELECT rider FROM runs').get()).toEqual({ rider: person!.id });
  expect(a['db'].prepare('SELECT id, name FROM riders').all()).toEqual([{ id: person!.id, name: 'Annie' }]);
  w.open('rare');
  a.claim(person!, { wallet: { bolts: 500 } }, 'Again');
  expect(a.wallet(person!).data.bolts).toBeLessThan(500);
  expect(a.who(a.enter(person!))?.name).toBe('Annie');
});

// --- Over the wire ---
let server: Server;
let base = '';
let api: Api;
let accounts: Accounts;
beforeAll(async () => {
  accounts = fresh();
  api = new Api(accounts['db'], () => clock, new Till(accounts['db'], '', ''), accounts);
  server = createServer((q, s) => void api.handle(q, s));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());
const post = async (path: string, body: object, cookie = '', more: Record<string, string> = {}): Promise<{ status: number; out: any; cookie: string }> => {
  const r = await fetch(`${base}/api${path}`, { method: 'POST', body: JSON.stringify(body), headers: { cookie, ...more } });
  return { status: r.status, out: await r.json(), cookie: r.headers.get('set-cookie') ?? '' };
};
const enter = (email: string): string => `bikle=${accounts.enter(accounts['find']('email', email) ?? accounts['add'](email, '', null))}`;

it('logs in with a cookie that scripts can’t read, and out again', async () => {
  await post('/code', { kind: 'new', email: 'wire@bikle.test' });
  const { out, cookie } = await post('/join', { email: 'wire@bikle.test', password: PASS, code: codeIn() });
  expect(out.me).toMatchObject({ email: 'wire@bikle.test', fresh: true });
  expect(cookie).toMatch(/^bikle=[\w-]{43}; Path=\/; Max-Age=7776000; HttpOnly; SameSite=Lax$/);
  const mine = cookie.split(';')[0];
  const me = async (c: string): Promise<any> => ((await (await fetch(`${base}/api/me`, { headers: { cookie: c } })).json()) as any).me;
  expect((await me(mine)).email).toBe('wire@bikle.test');
  expect((await post('/logout', {}, mine)).out.me).toBeNull();
  expect(await me(mine)).toBeNull();
});
it('turns guests and other websites away', async () => {
  for (const path of ['/run', '/buy', '/open', '/take', '/wear', '/quest', '/sync', '/claim', '/rename', '/seen']) expect((await post(path, { kind: 'daily' })).status, path).toBe(401);
  const mine = enter('own@bikle.test');
  expect((await post('/open', { kind: 'daily' }, mine, { origin: 'https://evil.test' })).status).toBe(403);
  expect((await post('/open', { kind: 'daily' }, mine, { origin: base })).status).toBe(200);
});
it('draws boxes itself and never lets anybody spend what they don’t have', async () => {
  const mine = enter('box@bikle.test');
  const first = await post('/open', { kind: 'daily' }, mine);
  expect(first.out.drop).toEqual({ id: expect.any(String), fresh: expect.any(Boolean), refund: expect.any(Number) });
  expect(first.out.wallet.owned.includes(first.out.drop.id)).toBe(true);
  const { bolts } = first.out.wallet;
  expect(bolts).toBeLessThan(BOX.legendary.price);
  expect((await post('/open', { kind: 'legendary' }, mine)).status).toBe(409);
  expect((await post('/open', { kind: 'golden' }, mine)).status).toBe(409);
  const person = accounts['find']('email', 'box@bikle.test')!;
  accounts.wallet(person).gain(100_000);
  const [today1, other] = [wares(today(clock)).find((i) => !accounts.wallet(person).owned.has(i.id))!, 'hat.crown'];
  const before = accounts.wallet(person).data.bolts;
  const { status, out } = await post('/take', { id: today1.id }, mine);
  expect([status, out.wallet.bolts]).toEqual([200, before - PRICE[today1.rarity]]);
  expect((await post('/take', { id: today1.id }, mine)).status).toBe(409);
  if (!wares(today(clock)).some((i) => i.id === other)) expect((await post('/take', { id: other }, mine)).status).toBe(409);
});
it('pays a quest once, and only one of these days', async () => {
  const mine = enter('quest@bikle.test');
  const day = today(clock);
  const start = 100;
  const pay = async (d: number, quest: unknown): Promise<number> => (await post('/quest', { day: d, quest }, mine)).out.wallet.bolts - start;
  const each = questsOf(day)[0].pay;
  expect(await pay(day, 0)).toBe(each);
  expect(await pay(day, 0)).toBe(each);
  expect(await pay(day - 1, 2)).toBe(each * 2);
  for (const [d, q] of [[day - 2, 0], [day + 1, 0], [day, 3], [day, -1], [day, 'x'], [day, 'length']]) expect(await pay(d as number, q)).toBe(each * 2);
  expect((await post('/sync', {}, mine)).out.quests).toEqual({ day, got: [0] });
});

// --- In the browser ---
it('shows what the server has and keeps no second copy of it', () => {
  let kept = 0;
  const w = new Wallet({ bolts: 7 }, null, () => kept++);
  const worn: string[] = [];
  w.far = { wear: () => worn.push(w.data.worn.hat), seen: () => {} };
  w.adopt({ bolts: 50, owned: ['hat.crown'], worn: { ...STARTER, hat: 'hat.crown' } });
  expect([w.data.bolts, w.owned.has('hat.crown'), w.data.worn.hat]).toEqual([50, true, 'hat.crown']);
  w.wear('hat.none');
  expect([worn, kept]).toEqual([['hat.none'], 0]);
  w.adopt({ bolts: 1 });
  expect([w.data.bolts, w.owned.has('hat.crown')]).toEqual([1, false]);
});
it('doesn’t offer a reward again that was collected on another computer', () => {
  let got = 0;
  const day = 12;
  const q = new Quests({ day, done: questsOf(day).map((k) => k.goal), got: [] }, (n) => (got += n), () => {}, () => day);
  expect(q.waiting).toBe(3);
  q.paid(day - 1, [0, 1, 2]);
  expect(q.waiting).toBe(3);
  q.paid(day, [1]);
  expect([q.waiting, q.collect(1), got]).toEqual([2, 0, 0]);
});
