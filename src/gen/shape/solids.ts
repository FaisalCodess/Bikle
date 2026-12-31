import { boulder } from '../../sim/ball';
import { dcos, dsin } from '../../sim/dmath';
import type { Obstacle } from '../../sim/world';
import { Shapes, type P3 } from './shapes';

/** Thinner than this and you ride straight through: ropes, rungs, window sills. */
const THIN = 0.16;
const SHORT = 0.35;

/** Turns shapes into things you can hit. */
export class Solids extends Shapes {
  private on = true;
  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;
  private c = 1;
  private s = 0;
  private k = 1;

  constructor(readonly out: Obstacle[]) {
    super();
  }

  frame(x: number, y: number, z: number, yaw = 0, scale = 1): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.c = dcos(yaw);
    this.s = dsin(yaw);
    this.k = scale;
    return this;
  }
  world(): this {
    return this.frame(0, 0, 0);
  }
  paint(): this {
    return this;
  }
  override soft(): this {
    this.on = false;
    return this;
  }
  override hard(): this {
    this.on = true;
    return this;
  }
  tri(): void {}
  quad(): void {}

  box(x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, pitch = 0, roll = 0): this {
    const [, mid, long] = [w, h, d].sort((a, b) => a - b);
    return this.on && mid * this.k >= THIN && long * this.k >= SHORT ? this.block(x, y, z, w, h, d, yaw, pitch, roll) : this;
  }
  override block(x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, pitch = 0, roll = 0): this {
    const { c, s, k } = this;
    this.out.push({
      kind: 'wall', look: 'none', breakable: false, yaw: this.yaw + yaw, pitch, roll,
      x: this.x + (c * x + s * z) * k, y: this.y + y * k, z: this.z + (c * z - s * x) * k,
      hx: (w * k) / 2, hy: (h * k) / 2, hz: (d * k) / 2,
    });
    return this;
  }
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, sides = 8, _cap = true, turn = 0): this {
    const wide = Math.max(r0, r1) * 2 * this.k;
    if (!this.on || wide < THIN || Math.max(wide, h * this.k) < SHORT) return this;
    const p: P3[] = [];
    for (const [r, up] of [[r0, y], [r1, y + h]]) {
      if (r === 0) p.push([x, up, z]);
      else for (let i = 0; i < sides; i++) {
        const a = turn + (i / sides) * 6.283185307179586;
        p.push([x + dsin(a) * r, up, z + dcos(a) * r]);
      }
    }
    return this.hull(p);
  }
  rock(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, seed: number, square = 0.6): this {
    if (!this.on || Math.max(hx, hy, hz) * 2 * this.k < SHORT) return this;
    const [c, s] = [dcos(yaw), dsin(yaw)];
    return this.hull(boulder(hx, hy, hz, seed, square).map(([a, b, d]) => [x + a * c + d * s, y + b, z - a * s + d * c]));
  }
  gableEnd(y: number, w: number, d: number, h: number): this {
    return this.on ? this.hull([-1, 1].flatMap((s) => [[(s * w) / 2, y, d / 2], [(s * w) / 2, y, -d / 2], [(s * w) / 2, y + h, 0]])) : this;
  }
  override plate(a: P3, b: P3, c: P3, d: P3, thick: number): this {
    const [u, v] = [[c[0] - a[0], c[1] - a[1], c[2] - a[2]], [d[0] - b[0], d[1] - b[1], d[2] - b[2]]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    if (l < 1e-6) return this;
    const t = thick / 2 / l;
    return this.hull([a, b, c, d].flatMap((p) => [-t, t].map((q) => [p[0] + n[0] * q, p[1] + n[1] * q, p[2] + n[2] * q])));
  }
  override hull(points: P3[]): this {
    const { c, s, k } = this;
    const lo = [1e9, 1e9, 1e9];
    const hi = [-1e9, -1e9, -1e9];
    const p = points.map(([x, y, z]) => {
      const q = [this.x + (c * x + s * z) * k, this.y + y * k, this.z + (c * z - s * x) * k];
      for (let i = 0; i < 3; i++) (lo[i] = Math.min(lo[i], q[i])), (hi[i] = Math.max(hi[i], q[i]));
      return q;
    });
    const at = lo.map((v, i) => (v + hi[i]) / 2);
    this.out.push({
      kind: 'hull', look: 'none', breakable: false, yaw: 0, pitch: 0, x: at[0], y: at[1], z: at[2],
      hx: (hi[0] - lo[0]) / 2, hy: (hi[1] - lo[1]) / 2, hz: (hi[2] - lo[2]) / 2,
      // Millimetres are enough, and a third of the size.
      points: p.flatMap((q) => q.map((v, i) => Math.round((v - at[i]) * 1000) / 1000)),
    });
    return this;
  }
}
