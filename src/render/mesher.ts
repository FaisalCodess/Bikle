import * as THREE from 'three';
import { noise2 } from '../sim/rng';

const M = new THREE.Matrix4();
const V = new THREE.Vector3();
const C = new THREE.Color();
const E = new THREE.Euler();

/** Builds one big flat-shaded mesh out of simple solids. Much faster than merging hundreds of geometries. */
export class Mesher {
  private pos = new Float32Array(9000);
  private col = new Uint8Array(9000);
  private n = 0;
  private readonly at = new THREE.Matrix4();
  private r = 1;
  private g = 1;
  private b = 1;
  private shade = 0.05;
  private seed = 1;

  /** Numbers written so far, three to a corner. */
  get size(): number {
    return this.n;
  }
  get empty(): boolean {
    return this.n === 0;
  }

  /** Everything after this is placed in the frame of something standing at (x, y, z). */
  frame(x: number, y: number, z: number, yaw = 0, scale = 1): this {
    this.at.makeRotationY(yaw).scale(V.setScalar(scale)).setPosition(x, y, z);
    return this;
  }
  world(): this {
    this.at.identity();
    return this;
  }
  /** Colour of the next solids, with `shade` of variation from face to face. */
  paint(hex: string, shade = 0.05): this {
    C.set(hex);
    this.r = C.r;
    this.g = C.g;
    this.b = C.b;
    this.shade = shade;
    return this;
  }

  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, keep = false): void {
    if (this.n + 9 > this.pos.length) {
      const p = new Float32Array(this.pos.length * 2);
      p.set(this.pos);
      this.pos = p;
      const q = new Uint8Array(this.col.length * 2);
      q.set(this.col);
      this.col = q;
    }
    const e = this.at.elements;
    const put = (x: number, y: number, z: number): void => {
      this.pos[this.n] = e[0] * x + e[4] * y + e[8] * z + e[12];
      this.pos[this.n + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      this.pos[this.n + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      this.n += 3;
    };
    if (!keep) this.seed = (Math.imul(this.seed, 48271) + 11) >>> 0;
    const k = (1 - this.shade + ((this.seed % 1000) / 1000) * this.shade * 2) * 255;
    for (let i = 0; i < 9; i += 3) {
      this.col[this.n + i] = Math.min(255, this.r * k);
      this.col[this.n + i + 1] = Math.min(255, this.g * k);
      this.col[this.n + i + 2] = Math.min(255, this.b * k);
    }
    put(ax, ay, az);
    put(bx, by, bz);
    put(cx, cy, cz);
  }
  /** Corners in order, seen from outside anticlockwise. */
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]): void {
    this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], true);
  }

  /** A box by its centre and full size, turned about its own centre. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, pitch = 0, roll = 0): this {
    M.makeRotationFromEuler(E.set(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
    const p: number[][] = [];
    for (let i = 0; i < 8; i++) p.push(V.set((i & 1 ? 0.5 : -0.5) * w, (i & 2 ? 0.5 : -0.5) * h, (i & 4 ? 0.5 : -0.5) * d).applyMatrix4(M).toArray());
    this.quad(p[4], p[5], p[7], p[6]);
    this.quad(p[1], p[0], p[2], p[3]);
    this.quad(p[5], p[1], p[3], p[7]);
    this.quad(p[0], p[4], p[6], p[2]);
    this.quad(p[6], p[7], p[3], p[2]);
    this.quad(p[0], p[1], p[5], p[4]);
    return this;
  }
  /** A stick between two points. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, thick: number): this {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const l = Math.hypot(dx, dy, dz);
    return this.box((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, thick, thick, l, Math.atan2(dx, dz), -Math.asin(dy / l));
  }
  /** A round, tapering column standing on (x, y, z). Zero radius at either end makes a cone. */
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, sides = 8, cap = true, turn = 0): this {
    for (let i = 0; i < sides; i++) {
      const a = turn + (i / sides) * Math.PI * 2;
      const b = turn + ((i + 1) / sides) * Math.PI * 2;
      const [sa, ca, sb, cb] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b)];
      const A = [x + sa * r0, y, z + ca * r0];
      const B = [x + sb * r0, y, z + cb * r0];
      const D = [x + sa * r1, y + h, z + ca * r1];
      const Cc = [x + sb * r1, y + h, z + cb * r1];
      if (r1 > 0 && r0 > 0) this.quad(A, B, Cc, D);
      else if (r1 > 0) this.tri(x, y, z, Cc[0], Cc[1], Cc[2], D[0], D[1], D[2]);
      else this.tri(A[0], A[1], A[2], B[0], B[1], B[2], x, y + h, z);
      if (cap && r1 > 0) this.tri(D[0], D[1], D[2], Cc[0], Cc[1], Cc[2], x, y + h, z, true);
      if (cap && r0 > r1) this.tri(B[0], B[1], B[2], A[0], A[1], A[2], x, y, z, true);
    }
    return this;
  }
  /** A pitched roof, ridge along x, standing on (0, y, 0). */
  gable(y: number, w: number, d: number, h: number, over = 0.45, thick = 0.22): this {
    const l = Math.hypot(d / 2 + over, h * (1 + over / (d / 2)));
    const pitch = Math.atan2(h, d / 2);
    for (const s of [1, -1]) this.box(0, y + h - (Math.sin(pitch) * l) / 2 + thick * 0.4, (s * Math.cos(pitch) * l) / 2, w + over * 2, thick, l + thick * 0.4, 0, s * pitch);
    return this;
  }
  /** The wall under a pitched roof. */
  gableEnd(y: number, w: number, d: number, h: number): this {
    for (const s of [1, -1]) {
      const x = (s * w) / 2;
      if (s > 0) this.tri(x, y, d / 2, x, y, -d / 2, x, y + h, 0);
      else this.tri(x, y, -d / 2, x, y, d / 2, x, y + h, 0);
    }
    return this;
  }
  /** A rough boulder, box-like enough that what you see is what you hit. */
  rock(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, seed: number, square = 0.6): this {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const p = BALL.map(([a, b, d]) => {
      const box = 1 / Math.max(Math.abs(a), Math.abs(b), Math.abs(d));
      const k = (1 + (box - 1) * square) * (0.86 + noise2(a * 2.1 + seed * 7.3, b * 2.1 + d * 3.7, 77) * 0.26);
      const u = a * k * hx;
      const w = d * k * hz;
      return [x + u * c + w * s, y + b * k * hy, z - u * s + w * c];
    });
    for (const [i, j, k] of FACES) this.tri(...(p[i] as [number, number, number]), ...(p[j] as [number, number, number]), ...(p[k] as [number, number, number]));
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.n), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, this.n), 3, true));
    g.computeBoundingSphere();
    return g;
  }
}

// A ball of 80 faces, as shared corners.
const BALL: number[][] = [];
const FACES: [number, number, number][] = [];
{
  const g = new THREE.IcosahedronGeometry(1, 1).getAttribute('position');
  const seen = new Map<string, number>();
  for (let i = 0; i < g.count; i += 3) {
    const f = [0, 1, 2].map((k) => {
      const v = [g.getX(i + k), g.getY(i + k), g.getZ(i + k)];
      const key = v.map((q) => q.toFixed(3)).join();
      if (!seen.has(key)) {
        seen.set(key, BALL.length);
        BALL.push(v);
      }
      return seen.get(key)!;
    });
    FACES.push(f as [number, number, number]);
  }
}
