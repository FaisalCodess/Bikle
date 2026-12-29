import type { MapData } from '../src/gen/map';
import type { World } from '../src/sim/world';

const SIZE = 5; // metres per square

/**
 * Metres from where the road leaves the start to where it reaches the goal, by the shortest way a bike could ride, over land and off the open ramps.
 * It proves there is more to find than the road and the shortcuts that were built: those count for nothing here,
 * `barred` keeps it off the latter.
 */
export function shortestWay(map: MapData, world: World, barred: (x: number, z: number) => boolean): { metres: number; ramps: number } {
  const half = world.half - 10;
  const dim = Math.floor((half * 2) / SIZE);
  const at = (x: number, z: number): number => Math.round((z + half) / SIZE) * dim + Math.round((x + half) / SIZE);
  const xOf = (i: number): number => (i % dim) * SIZE - half;
  const zOf = (i: number): number => Math.floor(i / dim) * SIZE - half;
  const y = Float32Array.from({ length: dim * dim }, (_, i) => world.terrainHeight(xOf(i), zOf(i)));
  const shut = Uint8Array.from(y, (h, i) => (h < 0.2 || barred(xOf(i), zOf(i)) ? 1 : 0));
  const jumps = new Map<number, [number, number][]>();
  for (const o of map.obstacles) {
    if (o.look === 'ramp') {
      const [dx, dz] = [Math.sin(o.yaw), Math.cos(o.yaw)];
      const from = at(o.x - dx * 25, o.z - dz * 25);
      jumps.set(from, [...(jumps.get(from) ?? []), [at(o.x + dx * 52, o.z + dz * 52), 80]]);
    } else if (o.look === 'bridge') {
      // Bridges carry you over water, unless they belong to a shortcut.
      if (!barred(o.x, o.z)) for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) shut[at(o.x + a * SIZE, o.z + b * SIZE)] = 2;
    } else if (!o.breakable && o.kind !== 'deck' && o.y - o.hy < world.terrainHeight(o.x, o.z) + 2) {
      const r = Math.max(1.5, Math.min(o.hx, o.hz) + 1);
      const long = Math.max(o.hx, o.hz);
      const [dx, dz] = o.hx > o.hz ? [Math.cos(o.yaw), -Math.sin(o.yaw)] : [Math.sin(o.yaw), Math.cos(o.yaw)];
      for (let k = -long; k <= long; k += 2) {
        const i = at(o.x + dx * k, o.z + dz * k);
        if (r > 1.8 && shut[i] === 0) shut[i] = 1;
      }
    }
  }
  const best = new Float32Array(dim * dim).fill(Infinity);
  const flown = new Uint8Array(dim * dim);
  const queue: number[][] = [];
  const reach = (i: number, d: number, n: number): void => {
    if (d >= best[i]) return;
    best[i] = d;
    flown[i] = n;
    (queue[Math.floor(d / SIZE)] ??= []).push(i);
  };
  // The start and the goal may hang in the air, so go from where the ground begins to where it ends.
  const [a, b] = map.ends.free;
  const goal = at(map.road[b * 2], map.road[b * 2 + 1]);
  reach(at(map.road[a * 2], map.road[a * 2 + 1]), 0, 0);
  for (let q = 0; q < queue.length; q++) {
    for (const i of queue[q] ?? []) {
      if (Math.floor(best[i] / SIZE) < q) continue;
      if (i === goal) return { metres: best[i], ramps: flown[i] };
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]) {
        const j = i + b * dim + a;
        const l = Math.sqrt(a * a + b * b) * SIZE;
        if (j < 0 || j >= best.length || shut[j] === 1) continue;
        // Not up a cliff. Down one is fine: nobody gets hurt falling.
        if (shut[j] !== 2 && shut[i] !== 2 && y[j] - y[i] > l * 0.7) continue;
        reach(j, best[i] + l, flown[i]);
      }
      for (const [j, l] of jumps.get(i) ?? []) if (shut[j] !== 1) reach(j, best[i] + l, flown[i] + 1);
    }
  }
  return { metres: Infinity, ramps: 0 };
}

/** Metres from the start to the goal of a map without a road, hopping from island to island by jumps of at most `far` metres. */
export function shortestHops(map: MapData, world: World, far: number): number {
  const dim = Math.floor((world.half * 2) / SIZE);
  const xy = (i: number): [number, number] => [(i % dim) * SIZE - world.half, Math.floor(i / dim) * SIZE - world.half];
  const y = Float32Array.from({ length: dim * dim }, (_, i) => world.terrainHeight(...xy(i)));
  const near = (x: number, z: number): number => Math.round((z + world.half) / SIZE) * dim + Math.round((x + world.half) / SIZE);
  const steps: [number, number][] = [];
  const r = Math.floor(far / SIZE);
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if ((a || b) && Math.hypot(a, b) * SIZE <= far) steps.push([a, b]);
  const [a, b] = map.ends.free;
  const goal = near(map.road[b * 2], map.road[b * 2 + 1]);
  const best = new Float32Array(dim * dim).fill(Infinity);
  const queue: number[][] = [];
  const reach = (i: number, d: number): void => {
    if (d < best[i]) (best[i] = d), (queue[Math.floor(d / SIZE)] ??= []).push(i);
  };
  reach(near(map.road[a * 2], map.road[a * 2 + 1]), 0);
  for (let q = 0; q < queue.length; q++) for (const i of queue[q] ?? []) {
    if (Math.floor(best[i] / SIZE) < q) continue;
    if (i === goal) return best[i];
    for (const [da, db] of steps) {
      const j = i + db * dim + da;
      if (j >= 0 && j < best.length && y[j] > 1.2 && y[j] - y[i] < 2.4) reach(j, best[i] + Math.hypot(da, db) * SIZE);
    }
  }
  return Infinity;
}
