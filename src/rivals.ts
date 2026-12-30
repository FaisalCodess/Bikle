import { mapKey, type MapSpec } from './gen/spec';

/** Somebody's run from the leaderboard to ride against. The run itself is fetched when it is needed. */
export interface Pick { id: number; name: string; /** Your own run. */ me?: boolean }

/** Ghosts from the leaderboard on one map, besides your own best. */
export const MOST = 10;
const KEY = 'bikle.ghosts';
const MAPS = 40; // maps to remember ghosts for

let all: Record<string, Pick[]> | null = null;
function load(): Record<string, Pick[]> {
  if (all) return all;
  all = {};
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const [k, l] of Object.entries(saved)) if (Array.isArray(l)) all[k] = l.filter((p): p is Pick => Number.isInteger(p?.id) && typeof p.name === 'string').slice(0, MOST);
  } catch {
    // Unreadable: nobody picked.
  }
  return all;
}

export const picksOn = (spec: MapSpec): readonly Pick[] => load()[mapKey(spec)] ?? [];
export const isPicked = (spec: MapSpec, id: number): boolean => picksOn(spec).some((p) => p.id === id);

/** Puts a ghost on a map or takes it away again. 'full' if there are already as many as fit. */
export function togglePick(spec: MapSpec, pick: Pick): 'on' | 'off' | 'full' {
  const list = picksOn(spec);
  const had = isPicked(spec, pick.id);
  if (!had && list.length >= MOST) return 'full';
  const maps = load();
  const key = mapKey(spec);
  delete maps[key]; // to the end: most recently used
  const next = had ? list.filter((p) => p.id !== pick.id) : [...list, pick];
  if (next.length) maps[key] = next;
  for (const old of Object.keys(maps).slice(0, -MAPS)) delete maps[old];
  try {
    localStorage.setItem(KEY, JSON.stringify(maps));
  } catch {
    // Kept until the page closes.
  }
  return had ? 'off' : 'on';
}
