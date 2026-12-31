import { mapKey, type MapSpec } from './gen/spec';
import type { Order } from './deals';
import type { Winnings } from './prizes';
import { packWorn, type Slot } from './items';
import type { Paint } from './settings';
import { forgetLog, markPosted, resultOf } from './store';

/** Talks to the leaderboard. Everything still works without it; you just ride against yourself. */
export interface Row { id: number; name: string; ticks: number; at: number; paint: string; me?: boolean }
export interface Board { rows: Row[]; count: number; mine: { rank: number; ticks: number } | null }
export interface Placed { ticks: number; rank: number; best: number; count: number }

const KEY = 'bikle.rider';
/** Who you are, as far as the leaderboard knows: a random number that never leaves this browser except to prove it's you. */
function secret(): string {
  try {
    const known = localStorage.getItem(KEY);
    if (known && /^[0-9a-f]{32}$/.test(known)) return known;
  } catch {
    // Storage refused: a new rider every visit
  }
  const s = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    localStorage.setItem(KEY, s);
  } catch {
    // as above
  }
  return s;
}
const rider = secret();
const boards = new Map<string, { at: number; board: Board }>();

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`./api${path}`, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, headers: body ? { 'content-type': 'application/json' } : {}, signal: AbortSignal.timeout(20000) });
  if (!r.headers.get('content-type')?.includes('json')) throw new Error('The leaderboard isn’t running here.');
  const out = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new (r.status === 422 ? Refused : Error)(out.error ?? 'The leaderboard hit a problem.');
  return out;
}
const where = (s: MapSpec): object => (s.day ? { day: s.day } : { seed: s.seed });

export async function board(spec: MapSpec, fresh = false): Promise<Board> {
  const key = mapKey(spec);
  const known = boards.get(key);
  if (known && !fresh && Date.now() - known.at < 20000) return known.board;
  // It also says what you wear now, so that your hologram looks like you.
  const me = sender.who();
  const ask = (): Promise<Board> => call<Board>('/board', { ...where(spec), rider, ...(me && { paint: me.paint, worn: packWorn(me.worn) }) });
  let b = await ask();
  if (await sendAgain(spec, b)) b = await ask();
  boards.set(key, { at: Date.now(), board: b });
  return b;
}
export interface Sender { name: string; paint: Paint; worn: Record<Slot, string> }
export async function submit(spec: MapSpec, who: Sender, inputs: string): Promise<Placed> {
  const p = await call<Placed>('/run', { ...where(spec), rider, name: who.name, paint: who.paint, worn: packWorn(who.worn), inputs });
  boards.delete(mapKey(spec));
  return p;
}
/** Who a run that is sent again belongs to. */
export const sender = { who: (): Sender | null => null };
const tried = new Set<string>();
/** Your best time should be on the board. If it isn't (no connection back then, or a server that started over), send it now. Once a visit is enough. */
async function sendAgain(spec: MapSpec, b: Board): Promise<boolean> {
  const best = resultOf(spec);
  const who = sender.who();
  const key = `${mapKey(spec)} ${best?.times[0]}`;
  if (!who || !best?.log || (b.mine && b.mine.ticks <= best.times[0]) || tried.has(key)) return false;
  tried.add(key);
  try {
    markPosted(spec, (await submit(spec, who, best.log)).best);
    return true;
  } catch (e) {
    if (e instanceof Refused) forgetLog(spec);
    return false;
  }
}
class Refused extends Error {}
/** Can anything be bought here, and is it only a test? */
export const shopState = (): Promise<{ open: boolean; test: boolean }> => call('/shop');
export const buy = (deal: string, lang: string): Promise<{ id: string; url: string }> => call('/buy', { rider, deal, lang });
/** Everything this rider has paid for so far. */
export const orders = async (): Promise<Order[]> => (await call<{ paid: Order[] }>('/orders', { rider })).paid;
/** Leaderboard prizes of every day that is over. */
export const winnings = (): Promise<Winnings> => call('/prizes', { rider });
export const ghostOf = (id: number): Promise<{ name: string; ticks: number; ghost: string; keys?: string; paint?: string; worn?: string }> => call(`/ghost?id=${id}`);
