import * as THREE from 'three';
import type { V3 } from './rig';

const TAU = Math.PI * 2;

export interface Spring {
  x: number;
  v: number;
}
export function spring(s: Spring, target: number, freq: number, damp: number, dt: number): number {
  const w = freq * TAU;
  const n = dt > 0.009 ? Math.ceil(dt / 0.009) : 1;
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += ((target - s.x) * w * w - 2 * damp * w * s.v) * h;
    s.x += s.v * h;
  }
  return s.x;
}
export const approach = (a: number, b: number, rate: number, dt: number): number => a + (b - a) * (1 - Math.exp(-rate * dt));

export class Limb {
  readonly la: number;
  readonly lb: number;
  private readonly dirA = new THREE.Vector3();
  private readonly dirB = new THREE.Vector3();
  constructor(rest: V3[], readonly a: number, readonly b: number, end: readonly number[]) {
    const pa = new THREE.Vector3(...rest[a]);
    const pb = new THREE.Vector3(...rest[b]);
    const pc = new THREE.Vector3(end[0], end[1], end[2]);
    this.dirA.subVectors(pb, pa);
    this.la = this.dirA.length();
    this.dirA.normalize();
    this.dirB.subVectors(pc, pb);
    this.lb = this.dirB.length();
    this.dirB.normalize();
  }
  get reach(): number {
    return (this.la + this.lb) * 0.998;
  }
  /** Two-bone IK. Pulls `target` in if it is out of reach. */
  solve(root: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, P: THREE.Vector3[], Q: THREE.Quaternion[]): void {
    d.subVectors(target, root);
    let len = d.length();
    if (len > this.reach) {
      d.multiplyScalar(this.reach / len);
      target.copy(root).add(d);
      len = this.reach;
    }
    len = Math.max(len, Math.abs(this.la - this.lb) + 0.02);
    d.normalize();
    const along = (this.la * this.la - this.lb * this.lb + len * len) / (2 * len);
    const off = Math.sqrt(Math.max(0, this.la * this.la - along * along));
    e.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    P[this.a].copy(root);
    const joint = P[this.b].copy(root).addScaledVector(d, along).addScaledVector(e, off);
    e.subVectors(joint, root).normalize();
    Q[this.a].setFromUnitVectors(this.dirA, e);
    e.subVectors(target, joint).normalize();
    Q[this.b].setFromUnitVectors(this.dirB, e);
  }
}
const d = new THREE.Vector3();
const e = new THREE.Vector3();
