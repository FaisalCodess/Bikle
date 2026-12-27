import { mapKey, type MapSpec } from './gen/spec';
import type { Paint } from './settings';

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
  if (!r.ok) throw new Error(out.error ?? 'The leaderboard hit a problem.');
  return out;
}
const where = (s: MapSpec): object => (s.day ? { day: s.day } : { seed: s.seed, difficulty: s.difficulty });

export async function board(spec: MapSpec, fresh = false): Promise<Board> {
  const key = mapKey(spec);
  const known = boards.get(key);
  if (known && !fresh && Date.now() - known.at < 20000) return known.board;
  const b = await call<Board>('/board', { ...where(spec), rider });
  boards.set(key, { at: Date.now(), board: b });
  return b;
}
export async function submit(spec: MapSpec, name: string, paint: Paint, inputs: string): Promise<Placed> {
  const p = await call<Placed>('/run', { ...where(spec), rider, name, paint, inputs });
  boards.delete(mapKey(spec));
  return p;
}
export const ghostOf = (id: number): Promise<{ name: string; ticks: number; ghost: string }> => call(`/ghost?id=${id}`);
