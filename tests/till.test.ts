import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';
import { Till, signed } from '../server/till';
import { DEALS } from '../src/deals';

const KEY = 'rk_test_made-up-for-this-test';
const SECRET = 'whsec_made-up';
const [starter, second] = DEALS;
let clock = 1_800_000_000_000;
let calls: { url: string; init: RequestInit; form: URLSearchParams }[] = [];
let pages: Map<string, { id: string; url: string | null; status: string; payment_status: string }>;
let broken = false;
/** Stands in for Stripe. Nothing in here goes out to the internet. */
const web = (async (url: string, init: RequestInit) => {
  calls.push({ url, init, form: new URLSearchParams(String(init.body ?? '')) });
  if (broken) return new Response(JSON.stringify({ error: { type: 'api_error', message: `bad key ${KEY}` } }), { status: 500 });
  if (init.method === 'POST') {
    const id = `cs_test_${pages.size + 1}`;
    pages.set(id, { id, url: `https://pay.test/${id}`, status: 'open', payment_status: 'unpaid' });
    return Response.json(pages.get(id));
  }
  return Response.json(pages.get(url.split('/').at(-1)!));
}) as typeof fetch;
const paid = (id: string): void => void Object.assign(pages.get(id)!, { status: 'complete', payment_status: 'paid', url: null });
const till = (key = KEY): Till => new Till(new DatabaseSync(':memory:'), key, SECRET, () => clock, web);
const site = 'https://bikle.test';

beforeEach(() => {
  calls = [];
  pages = new Map();
  broken = false;
});

test('without a key nothing can be bought, and Stripe is never asked', async () => {
  for (const key of ['', 'hello', 'pk_test_123']) {
    const t = till(key);
    expect([t.open, t.test, (await t.start('ann', starter.id, site, 'en')).status]).toEqual([false, false, 503]);
  }
  expect(calls).toEqual([]);
  expect([till('sk_live_x').test, till('rk_live_x').open, till().test]).toEqual([false, true, true]);
});

test('a purchase opens a page for the right amount, set by the server', async () => {
  const t = till();
  const { status, out } = await t.start('ann', second.id, site, 'pt');
  expect([status, out]).toEqual([200, { id: 'cs_test_1', url: 'https://pay.test/cs_test_1' }]);
  const { form, init } = calls[0];
  expect(Object.fromEntries(form)).toMatchObject({ mode: 'payment', locale: 'pt-BR', success_url: `${site}/paid.html?ok=1`, client_reference_id: 'ann', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(second.cents) });
  expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from(`${KEY}:`).toString('base64')}`);
  expect((await t.start('ann', 'free money', site, 'en')).status).toBe(400);
});

test('going on with a purchase opens the same page, until it is too old', async () => {
  const t = till();
  const a = await t.start('ann', second.id, site, 'en');
  expect((await t.start('ann', second.id, site, 'en')).out).toEqual(a.out);
  expect((await t.start('bob', second.id, site, 'en')).out).not.toEqual(a.out);
  clock += 23 * 3600_000;
  expect((await t.start('ann', second.id, site, 'en')).out).not.toEqual(a.out);
});

test('an order counts only once Stripe says it is paid, and only for who paid', async () => {
  const t = till();
  await t.start('ann', second.id, site, 'en');
  expect(await t.orders('ann')).toEqual([]);
  paid('cs_test_1');
  clock += 1000;
  expect(await t.orders('ann')).toEqual([]); // asked a second ago
  clock += 2000;
  expect(await t.orders('ann')).toEqual([{ id: 'cs_test_1', deal: second.id }]);
  expect(await t.orders('bob')).toEqual([]);
  const n = calls.length;
  clock += 5000;
  expect(await t.orders('ann')).toHaveLength(1);
  expect(calls).toHaveLength(n); // paid is paid: no need to ask again
});

test('the starter pack is sold once, even right after paying', async () => {
  const t = till();
  await t.start('ann', starter.id, site, 'en');
  paid('cs_test_1');
  expect((await t.start('ann', starter.id, site, 'en')).status).toBe(409);
  expect((await t.start('bob', starter.id, site, 'en')).status).toBe(200);
});

test('trouble at Stripe hands nothing out and gives no secrets away', async () => {
  const t = till();
  await t.start('ann', second.id, site, 'en');
  broken = true;
  clock += 5000;
  expect(await t.orders('ann')).toEqual([]);
  const error = await t.start('bob', second.id, site, 'en').catch((e: Error) => e.message);
  expect(error).toContain('500');
  expect(error).not.toContain(KEY);
});

test('messages from Stripe count only with the right signature, and are checked with Stripe', async () => {
  const t = till();
  await t.start('ann', second.id, site, 'en');
  const raw = Buffer.from(JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_1', payment_status: 'paid' } } }));
  const at = Math.floor(clock / 1000);
  const sign = (secret: string, s = at): string => `t=${s},v1=${createHmac('sha256', secret).update(`${s}.${raw}`).digest('hex')}`;
  expect(signed(raw, sign(SECRET), SECRET, clock)).toBe(true);
  for (const bad of ['', 'nonsense', sign('whsec_other'), sign(SECRET, at - 301), sign(SECRET).replace('v1', 'v0')]) expect(await t.hook(raw, bad)).toBe(400);
  // Well signed, but Stripe itself says it is still unpaid
  expect(await t.hook(raw, sign(SECRET))).toBe(200);
  expect(await t.orders('ann')).toEqual([]);
  paid('cs_test_1');
  expect(await t.hook(raw, sign(SECRET))).toBe(200);
  expect(await t.orders('ann')).toEqual([{ id: 'cs_test_1', deal: second.id }]);
});
