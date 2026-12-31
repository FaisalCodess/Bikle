import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { build, paintMap, type Built } from './build';
import { findMap } from './find';
import { lookOf, type Look } from './look';
import type { MapData } from './map';
import { mapKey, type MapSpec } from './spec';

/** `lookOnly` finds the map and stops there; asked for the rest later, it goes on from that. */
export interface Ask { id: number; spec: MapSpec; pictureOnly?: boolean; lookOnly?: boolean }
export type Answer = { id: number } & ({ map: MapData; built: Built; roadTicks: number } | { look: Look } | { picture: Uint8ClampedArray } | { failed: string });

const reply = (a: Answer, move: Transferable[] = []): void => (self as unknown as Worker).postMessage(a, move);
const ready = RAPIER.init();
/** The last map that was looked at but not built yet. */
let held: { key: string; map: MapData; roadTicks: number } | null = null;

self.onmessage = async ({ data: { id, spec, pictureOnly, lookOnly } }: MessageEvent<Ask>): Promise<void> => {
  await ready;
  try {
    const key = mapKey(spec);
    let known = held?.key === key ? held : null;
    if (!known) {
      const { map, roadTicks, world } = findMap(spec);
      world.dispose();
      known = { key, map, roadTicks };
    }
    const { map, roadTicks } = known;
    if (pictureOnly) {
      const picture = paintMap(map);
      return reply({ id, picture }, [picture.buffer]);
    }
    reply({ id, look: lookOf(map, roadTicks) });
    held = lookOnly ? known : null;
    if (lookOnly) return;
    const built = build(map);
    const move: Transferable[] = [map.heights.buffer, map.surface.buffer, map.road.buffer, map.roadY.buffer, map.edge.buffer, map.paved.buffer, map.roof!.top.buffer, map.roof!.cell.buffer, map.roof!.mouths.buffer, built.roof.pos.buffer, built.roof.nor.buffer, built.preview.buffer, built.depth.buffer, built.paint.buffer];
    for (const c of built.chunks) for (const l of c.levels) move.push(l.pos.buffer, l.nor.buffer);
    reply({ id, map, built, roadTicks }, move);
  } catch (e) {
    reply({ id, failed: String(e) });
  }
};
