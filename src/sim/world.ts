import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { dcos, dsin } from './dmath';

export type ObstacleKind = 'fence' | 'log' | 'rock' | 'wall' | 'tree' | 'deck' | 'post' | 'crate' | 'barrel' | 'bale' | 'sign';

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
  readonly near = new Int32Array(64);
  nearCount = 0;

  private readonly rapier: RAPIER.World;
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly buckets: Int32Array[];
  private readonly bucketDim: number;
  private readonly stamp: Int32Array;
  private stampId = 0;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(readonly data: WorldData) {
    this.half = (data.cells * data.cellSize) / 2;
    this.broken = new Uint8Array(data.obstacles.length);
    this.stamp = new Int32Array(data.obstacles.length);
    this.rapier = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.bucketDim = Math.ceil((this.half * 2) / GRID);
    const lists: number[][] = Array.from({ length: this.bucketDim * this.bucketDim }, () => []);

    data.obstacles.forEach((o, i) => {
      const desc =
        o.kind === 'log'
          ? RAPIER.ColliderDesc.cylinder(o.hx, o.hy)
          : o.kind === 'tree' || o.kind === 'post'
            ? RAPIER.ColliderDesc.cylinder(o.hy, o.hx)
            : RAPIER.ColliderDesc.cuboid(o.hx, o.hy, o.hz);
      desc.setTranslation(o.x, o.y, o.z).setRotation(obstacleQuat(o));
      this.colliders.push(this.rapier.createCollider(desc));

      const r = Math.sqrt(o.hx * o.hx + o.hz * o.hz) + 0.1;
      const x0 = this.bucket(o.x - r);
      const x1 = this.bucket(o.x + r);
      const z0 = this.bucket(o.z - r);
      const z1 = this.bucket(o.z + r);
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
          if (this.stamp[i] === id || this.broken[i] || this.nearCount >= 64) continue;
          this.stamp[i] = id;
          this.near[this.nearCount++] = i;
        }
      }
    }
  }

  terrainHeight(x: number, z: number): number {
    const { cells, cellSize, heights } = this.data;
    let gx = (x + this.half) / cellSize;
    let gz = (z + this.half) / cellSize;
    gx = gx < 0 ? 0 : gx > cells - 0.0001 ? cells - 0.0001 : gx;
    gz = gz < 0 ? 0 : gz > cells - 0.0001 ? cells - 0.0001 : gz;
    return across(heights, cells, gx, gz);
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
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz > o.hx * o.hx + o.hz * o.hz + 0.01) continue;
      const ray = this.ray;
      ray.origin.x = x;
      ray.origin.y = maxY + 0.01;
      ray.origin.z = z;
      const t = this.colliders[i].castRay(ray, 60, false);
      if (t >= 0) {
        const y = ray.origin.y - t;
        if (y > h && y <= maxY) h = y;
      }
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

/** Yaw about Y, then pitch about local X. Logs lie along local X. */
export function obstacleQuat(o: Obstacle): { x: number; y: number; z: number; w: number } {
  const cy = dcos(o.yaw / 2);
  const sy = dsin(o.yaw / 2);
  if (o.kind === 'log') {
    const k = 0.7071067811865476;
    return { x: sy * k, y: sy * k, z: cy * k, w: cy * k };
  }
  const cx = dcos(o.pitch / 2);
  const sx = dsin(o.pitch / 2);
  return { x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx };
}
