import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type { World } from '../sim/world';

interface Point { x: number; y: number; z: number }
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

/** How far it is from `p` straight up to something solid, up to `reach` metres. Under open sky that is Infinity. */
export function roomAbove(world: World, p: Point, reach: number): number {
  Object.assign(ray.origin, { x: p.x, y: p.y, z: p.z });
  Object.assign(ray.dir, { x: 0, y: 1, z: 0 });
  const hill = world.landHeight(p.x, p.z, p.y + reach) - p.y;
  let free = hill > 0.5 ? hill : Infinity;
  world.gather(p.x, p.z, 1);
  for (let k = 0; k < world.nearCount; k++) {
    const i = world.near[k];
    const o = world.data.obstacles[i];
    if (o.breakable || o.kind === 'tree' || o.kind === 'post' || !world.close(i, p.x, p.z, 0.01, p.y, p.y + reach)) continue;
    const hit = world.collider(i).castRay(ray, Math.min(free, reach), true);
    if (hit >= 0) free = Math.min(free, hit);
  }
  return free;
}

/** How far you get from `a` towards `b` before land or something solid is in the way, in metres. */
export function clearTo(world: World, a: Point, b: Point): number {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const long = Math.hypot(dx, dy, dz);
  if (long < 0.01) return long;
  Object.assign(ray.origin, { x: a.x, y: a.y, z: a.z });
  Object.assign(ray.dir, { x: dx / long, y: dy / long, z: dz / long });
  let free = long;
  const n = Math.ceil(long / 0.5);
  for (let i = 1; i <= n; i++) {
    const y = a.y + (dy * i) / n;
    if (world.landHeight(a.x + (dx * i) / n, a.z + (dz * i) / n, y + 0.5) <= y) continue;
    free = (long * (i - 1)) / n;
    break;
  }
  world.gather(a.x + dx / 2, a.z + dz / 2, long / 2 + 1);
  for (let k = 0; k < world.nearCount; k++) {
    const o = world.data.obstacles[world.near[k]];
    if (o.breakable || o.kind === 'tree' || o.kind === 'post') continue;
    const hit = world.collider(world.near[k]).castRay(ray, free, true);
    if (hit >= 0) free = Math.min(free, hit);
  }
  return free;
}
