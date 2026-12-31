import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { SQUARE, boulder } from './ball';
import { dcos, dsin } from './dmath';

export type ObstacleKind = 'fence' | 'log' | 'rock' | 'wall' | 'tree' | 'deck' | 'post' | 'crate' | 'barrel' | 'bale' | 'sign' | 'hull';

export interface Obstacle {
  kind: ObstacleKind;
  x: number;
  y: number; // centre
  z: number;
  hx: number; // half extents before rotation
  hy: number;
  hz: number;
  yaw: number;
  pitch: number;
  roll?: number;
  /** Corners of a hull, from its centre, as x, y, z. */
  points?: number[];
  /** Fences and crates give way; everything else is solid. */
  breakable: boolean;
  /** Which version to draw. 'none' is drawn by something else. */
  look?: string;
}

export interface WaterZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  level: number;
  /** Only the circle inside the box. */
  round?: boolean;
}

/** Land over a cave: the hill the way it was before anybody dug through it. */
export interface Roof {
  /** Per grid point: height of the land up there, or NO_ROOF. */
  top: Float32Array;
  /** Per cell: 0, or 1 + which cave it covers. */
  cell: Uint8Array;
  /** Per cave, the plane of either mouth: x, z and the way in, as x and z. */
  mouths: Float32Array;
}
export const NO_ROOF = -1000;

export interface WorldData {
  /** Terrain is a square of `cells` x `cells`, centred on the origin. */
  cells: number;
  cellSize: number;
  heights: Float32Array; // (cells+1)^2, row by z then x
  surface: Uint8Array; // per cell: 0 grass, 1 dirt, 2 rock, 3 sand
  roof?: Roof;
  obstacles: Obstacle[];
  water: WaterZone[];
  /** `y` where you don't start on the ground itself. */
  spawn: { x: number; z: number; heading: number; y?: number };
  /** The finish arch, facing `heading`. It is drawn at exactly this size, and only riding through it counts: `half` is from its middle to the outside of a post, `high` from the ground at `y` to its top. */
  goal?: { x: number; z: number; heading: number; y: number; half: number; high: number };
}

const GRID = 6; // metres per bucket

/** Collision world. Static: it is only queried, never stepped, so it stays deterministic. */
export class World {
  readonly half: number;
  readonly broken: Uint8Array;
  /** Results of the last `gather` call. */
  readonly near = new Int32Array(512);
  nearCount = 0;

  private readonly rapier: RAPIER.World;
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly buckets: Int32Array[];
  private readonly bucketDim: number;
  private readonly stamp: Int32Array;
  private stampId = 0;
  /** Middle and half size of the upright box round each obstacle: x, y, z, then the same again. */
  private readonly bounds: Float64Array;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(readonly data: WorldData) {
    this.half = (data.cells * data.cellSize) / 2;
    this.broken = new Uint8Array(data.obstacles.length);
    this.stamp = new Int32Array(data.obstacles.length);
    this.bounds = new Float64Array(data.obstacles.length * 6);
    this.rapier = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.bucketDim = Math.ceil((this.half * 2) / GRID);
    const lists: number[][] = Array.from({ length: this.bucketDim * this.bucketDim }, () => []);

    data.obstacles.forEach((o, i) => {
      const points = o.points ?? (o.kind === 'rock' ? boulder(o.hx, o.hy, o.hz, i, SQUARE).flat() : null);
      const desc =
        (points && RAPIER.ColliderDesc.convexHull(Float32Array.from(points))) ??
        (o.kind === 'log'
          ? RAPIER.ColliderDesc.cylinder(o.hx, o.hy)
          : o.kind === 'tree' || o.kind === 'post'
            ? RAPIER.ColliderDesc.cylinder(o.hy, o.hx)
            : RAPIER.ColliderDesc.cuboid(o.hx, o.hy, o.hz));
      const q = obstacleQuat(o);
      desc.setTranslation(o.x, o.y, o.z).setRotation(q);
      this.colliders.push(this.rapier.createCollider(desc));

      const [mx, my, mz, ex, ey, ez] = boxRound(o, q, points);
      this.bounds.set([mx, my, mz, ex, ey, ez], i * 6);
      const x0 = this.bucket(mx - ex - 0.1);
      const x1 = this.bucket(mx + ex + 0.1);
      const z0 = this.bucket(mz - ez - 0.1);
      const z1 = this.bucket(mz + ez + 0.1);
      for (let bz = z0; bz <= z1; bz++) for (let bx = x0; bx <= x1; bx++) lists[bz * this.bucketDim + bx].push(i);
    });
    this.buckets = lists.map((l) => Int32Array.from(l));
  }

  reset(): void {
    this.broken.fill(0);
  }

  dispose(): void {
    this.rapier.free();
  }

  collider(i: number): RAPIER.Collider {
    return this.colliders[i];
  }

  /** Highest point of an obstacle. */
  topOf(i: number): number {
    return this.bounds[i * 6 + 1] + this.bounds[i * 6 + 4];
  }
  /** False if an obstacle is certainly out of reach of something `r` metres round (x, z) and between y0 and y1. */
  close(i: number, x: number, z: number, r: number, y0: number, y1: number): boolean {
    const b = this.bounds;
    const k = i * 6;
    const dx = x - b[k];
    const dz = z - b[k + 2];
    return (dx < 0 ? -dx : dx) < b[k + 3] + r && (dz < 0 ? -dz : dz) < b[k + 5] + r && y0 < b[k + 1] + b[k + 4] && y1 > b[k + 1] - b[k + 4];
  }
  /** Where something falling at (x, z) from a height of `y` comes down on an obstacle. Null if it misses it, or is inside it. */
  topAt(i: number, x: number, z: number, y: number): number | null {
    const { ray } = this;
    ray.origin.x = x;
    ray.origin.y = y;
    ray.origin.z = z;
    const t = this.colliders[i].castRay(ray, 60, true);
    return t > 0 ? y - t : null;
  }

  private bucket(v: number): number {
    const b = Math.floor((v + this.half) / GRID);
    return b < 0 ? 0 : b >= this.bucketDim ? this.bucketDim - 1 : b;
  }

  /** Collect obstacles within reach of a point into `near`. */
  gather(x: number, z: number, r: number): void {
    this.nearCount = 0;
    const id = ++this.stampId;
    const x0 = this.bucket(x - r);
    const x1 = this.bucket(x + r);
    const z0 = this.bucket(z - r);
    const z1 = this.bucket(z + r);
    for (let bz = z0; bz <= z1; bz++) {
      for (let bx = x0; bx <= x1; bx++) {
        const list = this.buckets[bz * this.bucketDim + bx];
        for (let k = 0; k < list.length; k++) {
          const i = list[k];
          if (this.stamp[i] === id || this.broken[i] || this.nearCount >= this.near.length) continue;
          this.stamp[i] = id;
          this.near[this.nearCount++] = i;
        }
      }
    }
  }

  terrainHeight(x: number, z: number): number {
    return terrainAt(this.data, x, z);
  }

  /** The land under somebody at a height of `maxY` or less: the hilltop if they are up there, the floor of the cave if not. */
  landHeight(x: number, z: number, maxY: number): number {
    const y = this.terrainHeight(x, z);
    const { roof, cells, cellSize } = this.data;
    if (!roof) return y;
    const gx = (x + this.half) / cellSize;
    const gz = (z + this.half) / cellSize;
    if (gx < 0 || gz < 0 || gx >= cells || gz >= cells) return y;
    const id = roof.cell[Math.floor(gz) * cells + Math.floor(gx)];
    if (id === 0) return y;
    const m = (id - 1) * 8;
    const { mouths, top } = roof;
    if ((x - mouths[m]) * mouths[m + 2] + (z - mouths[m + 1]) * mouths[m + 3] < 0 || (x - mouths[m + 4]) * mouths[m + 6] + (z - mouths[m + 5]) * mouths[m + 7] < 0) return y;
    const up = across(top, cells, gx, gz);
    return up > y && up <= maxY ? up : y;
  }

  /**
   * Ground under a point, counting solid obstacles from the last `gather` whose top is
   * no higher than `maxY`.
   */
  groundHeight(x: number, z: number, maxY: number): number {
    let h = this.landHeight(x, z, maxY);
    const { obstacles } = this.data;
    for (let k = 0; k < this.nearCount; k++) {
      const i = this.near[k];
      const o = obstacles[i];
      if (o.breakable || o.kind === 'tree' || o.kind === 'post') continue;
      if (!this.close(i, x, z, 0.01, h, maxY)) continue;
      const y = this.topAt(i, x, z, maxY + 0.01);
      if (y !== null && y > h && y <= maxY) h = y;
    }
    return h;
  }

  waterDepth(x: number, z: number, y: number): number {
    const { water } = this.data;
    let depth = 0;
    for (let i = 0; i < water.length; i++) {
      const w = water[i];
      if (w.level - y <= depth || x <= w.minX || x >= w.maxX || z <= w.minZ || z >= w.maxZ) continue;
      if (w.round) {
        const r = (w.maxX - w.minX) / 2;
        const dx = x - w.minX - r;
        const dz = z - w.minZ - r;
        if (dx * dx + dz * dz > r * r) continue;
      }
      depth = w.level - y;
    }
    return depth;
  }

  surfaceAt(x: number, z: number): number {
    const { cells, cellSize, surface } = this.data;
    const ix = Math.floor((x + this.half) / cellSize);
    const iz = Math.floor((z + this.half) / cellSize);
    if (ix < 0 || iz < 0 || ix >= cells || iz >= cells) return 0;
    return surface[iz * cells + ix];
  }
}

/** Height of the bare land. */
export function terrainAt({ cells, cellSize, heights }: WorldData, x: number, z: number): number {
  const half = (cells * cellSize) / 2;
  let gx = (x + half) / cellSize;
  let gz = (z + half) / cellSize;
  gx = gx < 0 ? 0 : gx > cells - 0.0001 ? cells - 0.0001 : gx;
  gz = gz < 0 ? 0 : gz > cells - 0.0001 ? cells - 0.0001 : gz;
  return across(heights, cells, gx, gz);
}

/** Middle and half size of the upright box round an obstacle. */
function boxRound(o: Obstacle, q: { x: number; y: number; z: number; w: number }, points: number[] | null): number[] {
  // Rows of the turning matrix
  const m = [
    [1 - 2 * (q.y * q.y + q.z * q.z), 2 * (q.x * q.y - q.z * q.w), 2 * (q.x * q.z + q.y * q.w)],
    [2 * (q.x * q.y + q.z * q.w), 1 - 2 * (q.x * q.x + q.z * q.z), 2 * (q.y * q.z - q.x * q.w)],
    [2 * (q.x * q.z - q.y * q.w), 2 * (q.y * q.z + q.x * q.w), 1 - 2 * (q.x * q.x + q.y * q.y)],
  ];
  const at = [o.x, o.y, o.z];
  if (!points) return [...at, ...m.map((r) => (o.kind === 'log' ? Math.abs(r[0]) * o.hy + Math.abs(r[1]) * o.hx + Math.abs(r[2]) * o.hy : Math.abs(r[0]) * o.hx + Math.abs(r[1]) * o.hy + Math.abs(r[2]) * o.hz))];
  const ends = m.map((r) => {
    let [lo, hi] = [1e9, -1e9];
    for (let i = 0; i < points.length; i += 3) {
      const v = r[0] * points[i] + r[1] * points[i + 1] + r[2] * points[i + 2];
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return [lo, hi];
  });
  return [...ends.map(([lo, hi], k) => at[k] + (lo + hi) / 2), ...ends.map(([lo, hi]) => (hi - lo) / 2)];
}

/** Height between grid points. Same diagonal as the rendered mesh, so wheels sit exactly on the visible ground. */
function across(h: Float32Array, cells: number, gx: number, gz: number): number {
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const row = cells + 1;
  const i = iz * row + ix;
  const h00 = h[i];
  const h10 = h[i + 1];
  const h01 = h[i + row];
  const h11 = h[i + row + 1];
  return fx + fz <= 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

/** Yaw about Y, then pitch about local X, then roll about local Z. Logs lie along local X. */
export function obstacleQuat(o: Obstacle): { x: number; y: number; z: number; w: number } {
  const cy = dcos(o.yaw / 2);
  const sy = dsin(o.yaw / 2);
  if (o.kind === 'log') {
    const k = 0.7071067811865476;
    return { x: sy * k, y: sy * k, z: cy * k, w: cy * k };
  }
  const cx = dcos(o.pitch / 2);
  const sx = dsin(o.pitch / 2);
  const [a, b, c, w] = [cy * sx, sy * cx, -sy * sx, cy * cx];
  if (!o.roll) return { x: a, y: b, z: c, w };
  const cz = dcos(o.roll / 2);
  const sz = dsin(o.roll / 2);
  return { x: a * cz + b * sz, y: b * cz - a * sz, z: c * cz + w * sz, w: w * cz - c * sz };
}
