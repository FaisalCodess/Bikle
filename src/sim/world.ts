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

export interface WorldData {
  /** Terrain is a square of `cells` x `cells`, centred on the origin. */
  cells: number;
  cellSize: number;
  heights: Float32Array; // (cells+1)^2, row by z then x
  surface: Uint8Array; // per cell: 0 grass, 1 dirt, 2 rock, 3 sand
  obstacles: Obstacle[];
  water: WaterZone[];
  spawn: { x: number; z: number; heading: number };
  /** Finish line, crossed in the direction of `heading` (default +Z). */
  goal?: { x: number; z: number; half: number; heading?: number };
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
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const row = cells + 1;
    const i = iz * row + ix;
    const h00 = heights[i];
    const h10 = heights[i + 1];
    const h01 = heights[i + row];
    const h11 = heights[i + row + 1];
    // Same diagonal as the rendered mesh, so wheels sit exactly on the visible ground.
    return fx + fz <= 1
      ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
      : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  /**
   * Ground under a point, counting solid obstacles from the last `gather` whose top is
   * no higher than `maxY`.
   */
  groundHeight(x: number, z: number, maxY: number): number {
    let h = this.terrainHeight(x, z);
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
