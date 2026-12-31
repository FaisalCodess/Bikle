import { mapHash, mapKey, parseHash, type MapSpec } from './gen/spec';

/** Your results on one map. */
export interface Result {
  times: number[]; // ticks, best first, at most ten
  tries: number;
  ghost: string;
  at: number; // when it was last ridden
  posted?: number; // best time the leaderboard has
  by?: string; // whose best run it is and who it is posted for; nobody's yet if a guest rode it
  log?: string; // every press of the best run, so it can be sent again
}
const PREFIX = 'bikle.map.';
const cache = new Map<string, Result | null>();

export function resultOf(spec: MapSpec): Result | null {
  const key = PREFIX + mapKey(spec);
  if (cache.has(key)) return cache.get(key)!;
  let r: Result | null = null;
  try {
    r = JSON.parse(localStorage.getItem(key) ?? 'null') as Result | null;
  } catch {
    // Unreadable: treat it as never ridden.
  }
  cache.set(key, r);
  return r;
}

/** Adds a finished run. Returns the previous best, or 0 if this is the first. */
export function addRun(spec: MapSpec, ticks: number, ghost: () => string, log: () => string = () => '', by = ''): number {
  const old = resultOf(spec);
  const before = old?.times[0] ?? 0;
  const r: Result = { times: [...(old?.times ?? []), ticks].sort((a, b) => a - b).slice(0, 10), tries: (old?.tries ?? 0) + 1, ghost: old?.ghost ?? '', at: Date.now(), posted: old?.posted, by: old?.by, log: old?.log };
  if (!before || ticks < before) (r.ghost = ghost()), (r.log = log()), (r.by = by || undefined);
  write(PREFIX + mapKey(spec), r);
  return before;
}

// --- Maps you kept, newest first, stored as the end of their links ---
const SAVED = 'bikle.saved';
let saved: string[] | null = null;
function kept(): string[] {
  if (saved) return saved;
  try {
    const l = JSON.parse(localStorage.getItem(SAVED) ?? '[]') as unknown;
    saved = Array.isArray(l) ? l.filter((h): h is string => typeof h === 'string' && parseHash(h) !== null) : [];
  } catch {
    saved = [];
  }
  return saved;
}
export const savedMaps = (): MapSpec[] => kept().map((h) => parseHash(h)!);
export const isSaved = (spec: MapSpec): boolean => kept().includes(mapHash(spec));
/** Keeps a map, or lets it go. Returns whether it is kept now. */
export function toggleSaved(spec: MapSpec): boolean {
  const h = mapHash(spec);
  const had = isSaved(spec);
  saved = had ? kept().filter((x) => x !== h) : [h, ...kept()];
  try {
    localStorage.setItem(SAVED, JSON.stringify(saved));
  } catch {
    // Kept until the page closes.
  }
  return !had;
}

/** Remember what the leaderboard has, so slower runs aren't sent. */
export function markPosted(spec: MapSpec, ticks: number, by: string): void {
  const r = resultOf(spec);
  if (r) write(PREFIX + mapKey(spec), { ...r, posted: ticks, by });
}

/** The leaderboard doesn't take that run: no use sending it again. */
export function forgetLog(spec: MapSpec): void {
  const r = resultOf(spec);
  if (r) write(PREFIX + mapKey(spec), { ...r, log: undefined });
}

function write(key: string, r: Result): void {
  cache.set(key, r);
  for (let i = 0; i < 6; i++) {
    try {
      localStorage.setItem(key, JSON.stringify(r));
      return;
    } catch {
      if (!dropOldestGhost(key)) return;
    }
  }
}

/** Storage is full: forget the ghost of the map you haven't ridden for longest, but keep its times. */
function dropOldestGhost(except: string): boolean {
  let oldest = '';
  let at = Infinity;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (!k.startsWith(PREFIX) || k === except) continue;
    try {
      const r = JSON.parse(localStorage.getItem(k)!) as Result;
      if (r.ghost && r.at < at) (at = r.at), (oldest = k);
    } catch {
      localStorage.removeItem(k);
      return true;
    }
  }
  if (!oldest) return false;
  const r = JSON.parse(localStorage.getItem(oldest)!) as Result;
  r.ghost = '';
  delete r.log;
  localStorage.setItem(oldest, JSON.stringify(r));
  cache.delete(oldest);
  return true;
}
