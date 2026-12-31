import { createHmac, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DEALS, type Deal, type Order } from '../src/deals';

/**
 * Real money. Players pay on Stripe's own page, so card numbers never come near this server. An order counts once
 * Stripe says that the money is there: we are told (webhook) or we ask. Without a key the shop is closed.
 *
 * Stripe: https://docs.stripe.com/checkout/fulfillment
 */
const API = 'https://api.stripe.com/v1/checkout/sessions';
const VERSION = '2026-12-16.endive';
const HOUR = 3600_000;
/** Languages of the game, the way Stripe calls them. */
const LOCALE: Record<string, string> = { en: 'en', es: 'es', fr: 'fr', de: 'de', pt: 'pt-BR', ar: 'ar' };

interface Session { id: string; url: string | null; status: 'open' | 'complete' | 'expired'; payment_status: 'paid' | 'unpaid' | 'no_payment_required' }
interface Row { id: string; rider: string; deal: string; at: number; state: number; url: string }
const [OPEN, PAID, GONE] = [0, 1, 2];

export class Till {
  private readonly asked = new Map<string, number>();

  constructor(private readonly db: DatabaseSync, private readonly key: string, private readonly hookSecret = '', private readonly now: () => number = Date.now, private readonly web: typeof fetch = fetch) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, rider TEXT NOT NULL, deal TEXT NOT NULL, cents INTEGER NOT NULL, at INTEGER NOT NULL, state INTEGER NOT NULL DEFAULT 0, url TEXT NOT NULL DEFAULT '');
      CREATE INDEX IF NOT EXISTS by_buyer ON orders (rider, state);`);
  }

  get open(): boolean {
    return /^(sk|rk)_(test|live)_/.test(this.key);
  }
  /** With a test key everything works, but no money moves. */
  get test(): boolean {
    return /^(sk|rk)_test_/.test(this.key);
  }

  private async ask(path: string, form?: Record<string, string>): Promise<Session> {
    const r = await this.web(API + path, {
      method: form ? 'POST' : 'GET',
      headers: { authorization: `Basic ${Buffer.from(`${this.key}:`).toString('base64')}`, 'stripe-version': VERSION, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: form ? new URLSearchParams(form).toString() : undefined,
      signal: AbortSignal.timeout(12000),
    });
    const out = (await r.json()) as Session & { error?: { type?: string; code?: string; message?: string } };
    // What went wrong is for whoever runs the server, never for the player. Stripe's messages can hold part of a key.
    if (!r.ok) throw new Error(`Stripe answered ${r.status} ${out.error?.type ?? ''} ${out.error?.code ?? ''}`.trim());
    return out;
  }

  private had(rider: string, deal: Deal): boolean {
    return !!this.db.prepare('SELECT 1 FROM orders WHERE rider = ? AND deal = ? AND state = ?').get(rider, deal.id, PAID);
  }

  /** Starts a purchase, or goes on with the one that was left open. `site` is where the game lives. */
  async start(rider: string, id: unknown, site: string, lang: unknown): Promise<{ status: number; out: unknown }> {
    if (!this.open) return { status: 503, out: { error: 'Buying isn’t open yet. No money was taken.' } };
    const deal = DEALS.find((d) => d.id === id);
    if (!deal) return { status: 400, out: { error: 'No such deal.' } };
    // Whatever was paid since the last look counts too, or the starter pack could be bought twice.
    await this.look(rider, deal.once === true);
    if (deal.once && this.had(rider, deal)) return { status: 409, out: { error: 'The starter pack can only be bought once.' } };
    const left = this.db.prepare('SELECT * FROM orders WHERE rider = ? AND deal = ? AND state = ? AND at > ? ORDER BY at DESC').get(rider, deal.id, OPEN, this.now() - 22 * HOUR) as unknown as Row | undefined;
    if (left?.url) return { status: 200, out: { id: left.id, url: left.url } };
    const boxes = `${deal.chests} ${deal.chest} ${deal.chests > 1 ? 'boxes' : 'box'}`;
    const s = await this.ask('', {
      mode: 'payment',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(deal.cents),
      'line_items[0][price_data][product_data][name]': `Bikle: ${deal.name}`,
      'line_items[0][price_data][product_data][description]': `${deal.bikles.toLocaleString('en')} Bikles and ${boxes}. Looks only, nothing makes you faster.`,
      // Stripe fetches the picture itself, so it has to be on the internet.
      ...(site.startsWith('https://') ? { 'line_items[0][price_data][product_data][images][0]': `${site}/icon-512.png` } : {}),
      success_url: `${site}/paid.html?ok=1`,
      cancel_url: `${site}/paid.html`,
      client_reference_id: rider,
      'metadata[deal]': deal.id,
      submit_type: 'pay',
      locale: LOCALE[String(lang)] ?? 'auto',
    });
    if (!s.url) throw new Error('Stripe sent no page');
    this.db.prepare('INSERT INTO orders (id, rider, deal, cents, at, url) VALUES (?, ?, ?, ?, ?, ?)').run(s.id, rider, deal.id, deal.cents, this.now(), s.url);
    return { status: 200, out: { id: s.id, url: s.url } };
  }

  /** Asks Stripe how one order stands. The answer comes from Stripe itself, so a made-up message can't fool it. */
  private async check(id: string): Promise<void> {
    const s = await this.ask(`/${encodeURIComponent(id)}`);
    const state = s.payment_status === 'paid' ? PAID : s.status === 'expired' ? GONE : OPEN;
    this.db.prepare('UPDATE orders SET state = ? WHERE id = ? AND state <> ?').run(state, id, PAID);
  }
  /** Looks at the open orders of a rider, each at most every two seconds unless it matters right now. */
  private async look(rider: string, now = false): Promise<void> {
    if (!this.open) return;
    const open = this.db.prepare('SELECT id FROM orders WHERE rider = ? AND state = ? AND at > ? ORDER BY at DESC LIMIT 5').all(rider, OPEN, this.now() - 14 * 24 * HOUR) as { id: string }[];
    await Promise.all(open.map(async ({ id }) => {
      if (!now && this.now() - (this.asked.get(id) ?? 0) < 2000) return;
      if (this.asked.size > 5000) this.asked.clear();
      this.asked.set(id, this.now());
      await this.check(id);
    }));
  }

  /** Everything this rider has paid for. Their browser knows which of it has been handed over. */
  async orders(rider: string): Promise<Order[]> {
    await this.look(rider).catch((e: unknown) => console.error(e));
    return this.db.prepare('SELECT id, deal FROM orders WHERE rider = ? AND state = ? ORDER BY at').all(rider, PAID) as unknown as Order[];
  }

  /** Stripe tells us that something happened. Returns the status to answer with. */
  async hook(raw: Buffer, signature: string): Promise<number> {
    if (!this.hookSecret || !signed(raw, signature, this.hookSecret, this.now())) return 400;
    const e = JSON.parse(raw.toString('utf8')) as { type?: string; data?: { object?: { id?: string } } };
    const id = e.data?.object?.id;
    if (!e.type?.startsWith('checkout.session.') || !id) return 200;
    if (this.db.prepare('SELECT 1 FROM orders WHERE id = ?').get(id)) await this.check(id);
    return 200;
  }
}

/** Was this really sent by Stripe, in the last five minutes? https://docs.stripe.com/webhooks/signatures */
export function signed(raw: Buffer, header: string, secret: string, now: number): boolean {
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const want = createHmac('sha256', secret).update(`${t}.`).update(raw).digest();
  return parts.some(([k, v]) => {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v ?? '')) return false;
    return timingSafeEqual(Buffer.from(v, 'hex'), want);
  });
}
