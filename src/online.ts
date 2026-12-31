import { mapKey, type MapSpec } from './gen/spec';
import { forgetLog, markPosted, resultOf } from './store';

/** Talks to the leaderboard. Everything still works without it; you just ride against yourself. */
export interface Row { id: number; name: string; ticks: number; at: number; paint: string; me?: boolean }
export interface Board { rows: Row[]; count: number; mine: { rank: number; ticks: number } | null }
export interface Placed { ticks: number; rank: number; best: number; count: number }

const KEY = 'bikle.rider';
/** A random number for a guest. Times from before there were accounts are under it, and move into your account with it. */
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
export const guest = secret();
/** Whoever is logged in, or nobody. */
export const member = { id: '' };
const boards = new Map<string, { at: number; board: Board }>();
/** Somebody else is looking at them now. */
export function forgetBoards(): void {
  boards.clear();
  tried.clear();
}

export async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`./api${path}`, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, headers: body ? { 'content-type': 'application/json' } : {}, signal: AbortSignal.timeout(20000) });
  if (!r.headers.get('content-type')?.includes('json')) throw new Error('The leaderboard isn’t running here.');
  const out = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new (r.status === 422 ? Refused : r.status === 401 && out.error === 'Log in first.' ? LoggedOut : Error)(out.error ?? 'The leaderboard hit a problem.');
  return out;
}
const where = (s: MapSpec): object => (s.day ? { day: s.day } : { seed: s.seed });

export async function board(spec: MapSpec, fresh = false): Promise<Board> {
  const key = mapKey(spec);
  const known = boards.get(key);
  if (known && !fresh && Date.now() - known.at < 20000) return known.board;
  const ask = (): Promise<Board> => call<Board>('/board', where(spec));
  let b = await ask();
  if (await sendAgain(spec, b)) b = await ask();
  boards.set(key, { at: Date.now(), board: b });
  return b;
}
export async function submit(spec: MapSpec, inputs: string): Promise<Placed> {
  const p = await call<Placed>('/run', { ...where(spec), inputs });
  boards.delete(mapKey(spec));
  return p;
}
const tried = new Set<string>();
/** Your best time should be on the board. If it isn't (no connection back then, or a server that started over), send it now. The same goes for a run from before you logged in, but not for
    one of somebody else who uses this browser. Once a visit is enough. */
async function sendAgain(spec: MapSpec, b: Board): Promise<boolean> {
  const best = resultOf(spec);
  const key = `${mapKey(spec)} ${best?.times[0]}`;
  if (!member.id || !best?.log || (best.by && best.by !== member.id) || (b.mine && b.mine.ticks <= best.times[0]) || tried.has(key)) return false;
  tried.add(key);
  try {
    markPosted(spec, (await submit(spec, best.log)).best, member.id);
    return true;
  } catch (e) {
    if (e instanceof Refused) forgetLog(spec);
    return false;
  }
}
class Refused extends Error {}
/** The server doesn't know you any more. */
export class LoggedOut extends Error {}
/** Can anything be bought here, and is it only a test? */
export const shopState = (): Promise<{ open: boolean; test: boolean }> => call('/shop');
export const buy = (deal: string, lang: string): Promise<{ id: string; url: string }> => call('/buy', { deal, lang });
export const ghostOf = (id: number): Promise<{ name: string; ticks: number; ghost: string; keys?: string; paint?: string; worn?: string }> => call(`/ghost?id=${id}`);
