import * as THREE from 'three';
import { Shapes, type P3 } from '../gen/shape/shapes';
import { FACES, boulder } from '../sim/ball';

const M = new THREE.Matrix4();
const V = new THREE.Vector3();
const C = new THREE.Color();
const E = new THREE.Euler();
type Corner = [number, number, number];

/** Builds one big flat-shaded mesh out of simple solids. Much faster than merging hundreds of geometries. */
export class Mesher extends Shapes {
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

  frame(x: number, y: number, z: number, yaw = 0, scale = 1): this {
    this.at.makeRotationY(yaw).scale(V.setScalar(scale)).setPosition(x, y, z);
    return this;
  }
  world(): this {
    this.at.identity();
    return this;
  }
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
  quad(a: P3, b: P3, c: P3, d: P3): void {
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
  /** The wall under a pitched roof. */
  gableEnd(y: number, w: number, d: number, h: number): this {
    for (const s of [1, -1]) {
      const x = (s * w) / 2;
      if (s > 0) this.tri(x, y, d / 2, x, y, -d / 2, x, y + h, 0);
      else this.tri(x, y, -d / 2, x, y, d / 2, x, y + h, 0);
    }
    return this;
  }
  rock(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, seed: number, square = 0.6): this {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const p = boulder(hx, hy, hz, seed, square).map(([a, b, d]): Corner => [x + a * c + d * s, y + b, z - a * s + d * c]);
    for (const [i, j, k] of FACES) this.tri(...p[i], ...p[j], ...p[k]);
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
