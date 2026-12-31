import type { Board, Row } from '../online';
import type { MapSpec } from '../gen/spec';
import type { Line } from './trace';

/** Everything the menu after a run shows. */
export interface Finished {
  spec: MapSpec;
  ticks: number;
  /** Your best before this run, or 0 if this was the first. */
  before: number;
  /** One line about how good it was. */
  note: string;
  /** The way you went. */
  line: Line;
  /** The other riders whose ghosts were out there. */
  ghosts: { name: string; ticks: number }[];
  /** Quests this run finished. */
  quests: string[];
  /** Done once the leaderboard has the time. Says what went wrong, if something did. */
  sent: Promise<string>;
}

/** The first three, and the riders around you. `rank` counts from one; a gap is where riders were left out. */
export function around(b: Board, near = 2): { rank: number; row: Row; gap: boolean }[] {
  const me = b.rows.findIndex((r) => r.me);
  const at = me < 0 ? 3 : me;
  let last = -1;
  const out: { rank: number; row: Row; gap: boolean }[] = [];
  b.rows.forEach((row, i) => {
    if (i > 2 && Math.abs(i - at) > near) return;
    out.push({ rank: i + 1, row, gap: i !== last + 1 });
    last = i;
  });
  return out;
}
