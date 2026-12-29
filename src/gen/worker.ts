import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { build, paintMap, type Built } from './build';
import { findMap } from './find';
import type { MapData } from './map';
import type { MapSpec } from './spec';

export interface Ask { id: number; spec: MapSpec; pictureOnly?: boolean }
export type Answer = { id: number } & ({ map: MapData; built: Built; roadTicks: number } | { picture: Uint8ClampedArray } | { failed: string });

const reply = (a: Answer, move: Transferable[] = []): void => (self as unknown as Worker).postMessage(a, move);
const ready = RAPIER.init();

self.onmessage = async ({ data: { id, spec, pictureOnly } }: MessageEvent<Ask>): Promise<void> => {
  await ready;
  try {
    const { map, roadTicks, world } = findMap(spec);
    world.dispose();
    if (pictureOnly) {
      const picture = paintMap(map);
      return reply({ id, picture }, [picture.buffer]);
    }
    const built = build(map);
    const move: Transferable[] = [map.heights.buffer, map.surface.buffer, map.road.buffer, map.roadY.buffer, map.edge.buffer, map.paved.buffer, map.roof!.top.buffer, map.roof!.cell.buffer, map.roof!.mouths.buffer, built.roof.pos.buffer, built.roof.nor.buffer, built.preview.buffer, built.depth.buffer, built.paint.buffer];
    for (const c of built.chunks) for (const l of c.levels) move.push(l.pos.buffer, l.nor.buffer);
    reply({ id, map, built, roadTicks }, move);
  } catch (e) {
    reply({ id, failed: String(e) });
  }
};
