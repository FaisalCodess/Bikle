import { DEALS, type Deal } from './deals';
import { langNow } from './lang/lang';
import { buy, orders, shopState } from './online';
import type { Wallet } from './wallet';

/**
 * Buying Bikles. You pay on Stripe's page in a tab of its own; this only starts it and then asks the server whether the
 * money has arrived. Nothing is ever handed over because the browser says so.
 */
export interface Pending { id: string; deal: string; url: string; at: number; /** The reminder was closed. */ quiet?: boolean }
const KEY = 'bikle.order';
const DAY = 22 * 3600_000; // Stripe's page stays open for a day

let left: Pending | null = null;
try {
  left = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pending | null;
} catch {
  // Unreadable: nothing to go on with
}
function keep(p: Pending | null): void {
  left = p;
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
    else localStorage.removeItem(KEY);
  } catch {
    // Kept until the page closes.
  }
}
/** A purchase that was started and not paid yet. */
export function pending(): { deal: Deal; quiet: boolean } | null {
  if (!left || Date.now() - left.at > DAY || !/^https:/.test(left.url)) return null;
  const deal = DEALS.find((d) => d.id === left!.deal);
  return deal ? { deal, quiet: left.quiet === true } : null;
}
export function hush(): void {
  if (left) keep({ ...left, quiet: true });
}

const TRIED = 'bikle.bought';
/** Was anything bought in the last two weeks? Then it is worth asking, even if this browser forgot which order it was. */
function lately(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(TRIED)) < 14 * 24 * 3600_000;
  } catch {
    return left !== null;
  }
}
let watching = 0; // until when to keep asking
/** Opens the payment page. Has to be called straight from a click, or the browser blocks the new tab. */
export async function pay(deal: Deal): Promise<{ ok: true; opened: boolean; test: boolean } | { ok: false; why: string }> {
  const tab = window.open('', '_blank');
  if (tab) {
    tab.document.title = 'Bikle';
    tab.document.body.style.cssText = 'margin:0;height:100vh;display:grid;place-items:center;background:#241a2a;color:#ffb534;font:800 26px system-ui';
    tab.document.body.textContent = 'Bikle…';
  }
  try {
    const state = await shopState();
    if (!state.open) throw new Error('Buying isn’t open yet. No money was taken.');
    const { id, url } = await buy(deal.id, langNow());
    if (!/^https:/.test(url)) throw new Error('Nothing was bought.');
    keep({ id, deal: deal.id, url, at: Date.now() });
    watching = Date.now() + 40 * 60_000;
    localStorage.setItem(TRIED, String(Date.now()));
    if (tab) {
      tab.opener = null;
      tab.location.replace(url);
    }
    return { ok: true, opened: tab !== null, test: state.test };
  } catch (e) {
    tab?.close();
    const { name, message } = e as Error;
    return { ok: false, why: e instanceof TypeError || name === 'TimeoutError' ? 'The shop can’t be reached. No money was taken.' : message };
  }
}

/** Asks for what has been paid, hands it over once, and says what came. */
export async function collect(wallet: Wallet): Promise<Deal[]> {
  const came: Deal[] = [];
  for (const o of await orders()) {
    const d = wallet.deliver(o);
    if (d) came.push(d);
    if (left?.id === o.id) keep(null);
  }
  return came;
}

/** Keeps looking while a purchase is on its way: every few seconds, and at once when you come back to this tab. */
export function follow(wallet: Wallet, arrived: (deals: Deal[]) => void): void {
  let busy = false;
  const look = async (): Promise<void> => {
    if (busy || !lately()) return;
    busy = true;
    try {
      const came = await collect(wallet);
      if (came.length) arrived(came);
    } catch {
      // No connection: the order waits on the server.
    }
    busy = false;
  };
  setInterval(() => Date.now() < watching && !document.hidden && void look(), 5000);
  document.addEventListener('visibilitychange', () => !document.hidden && void look());
  addEventListener('focus', () => void look());
  // The page Stripe sends you back to calls out to this one.
  if ('BroadcastChannel' in window) new BroadcastChannel('bikle').onmessage = () => void look();
  void look();
}
