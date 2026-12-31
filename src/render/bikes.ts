import * as THREE from 'three';
import type { Builder, Pt, V3 } from './rig';
import { B, BONE_COUNT, FOOT, FRONT, HAND, REAR, REST, WHEEL } from './skeleton';

/** How the bike is being ridden right now, for the parts of it that move. */
export interface Riding {
  time: number;
  dt: number;
  speed: number;
  air: boolean;
  boosting: boolean;
  /** Parked in the menu. */
  show: boolean;
  /** How far the pedals have gone round. */
  crank: number;
}
export interface Model {
  build(b: Builder): void;
  /** Where its own bones are at rest. */
  rest?: V3[];
  live?(r: Riding, bones: THREE.Bone[], mem: Record<string, number>): void;
  /** The rider's feet go round. */
  pedals?: true;
  /** Something comes out here: always, or only while boosting. Which bone it is on, and where. */
  puff?: { bone: number; at: V3; kind: 'smoke' | 'fire' };
}
/** The bike's own bones come after the ones everybody has. */
const X = BONE_COUNT;

// --- Simple shapes, stuck to one bone ---
const UP = new THREE.Vector3(0, 1, 0);
/** A round stick through all these points, `r` thick at each of them. */
function tube(b: Builder, bone: number, slot: string, pts: V3[], r: number | number[], sides = 6): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const [p, q] = [new THREE.Vector3(...pts[i]), new THREE.Vector3(...pts[i + 1])];
    const [r0, r1] = Array.isArray(r) ? [r[i], r[i + 1]] : [r, r];
    const d = q.clone().sub(p);
    const g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    b.shape(g, bone, slot);
  }
}
/** A disc or drum lying across the bike. */
function drum(b: Builder, bone: number, slot: string, c: V3, r: number, half: number, sides = 12): void {
  b.shape(new THREE.CylinderGeometry(r, r, half * 2, sides).rotateZ(Math.PI / 2).translate(...c), bone, slot);
}
/** A round thing facing forward, `r0` at the back and `r1` at the front. */
function bell(b: Builder, bone: number, slot: string, c: V3, r0: number, r1: number, long: number, sides = 12, tilt = 0): void {
  b.shape(new THREE.CylinderGeometry(r1, r0, long, sides).rotateX(Math.PI / 2 + tilt).translate(...c), bone, slot);
}
function ball(b: Builder, bone: number, slot: string, c: V3, r: V3, detail = 1): void {
  b.shape(new THREE.IcosahedronGeometry(1, detail).scale(...r).translate(...c), bone, slot);
}
function hoop(b: Builder, bone: number, slot: string, c: V3, r: number, thick: number, sides = 16, turn = Math.PI / 2, tilt = 0): void {
  b.shape(new THREE.TorusGeometry(r, thick, 5, sides).rotateY(turn).rotateX(tilt).translate(...c), bone, slot);
}
/** A flat piece with these corners. `bones` may be one for all, or one list for each corner. */
function fin(b: Builder, slot: string, pts: V3[], thick: number, bones: number | number[][]): void {
  const v = pts.map((p) => new THREE.Vector3(...p));
  const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize().multiplyScalar(thick / 2);
  const mid = v.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / v.length);
  const on = (i: number): number[] => (typeof bones === 'number' ? [bones, 1] : bones[i]);
  const side = (k: number): Pt[] => v.map((p, i) => ({ p: p.clone().addScaledVector(n, k), bones: on(i) }));
  const [f, g] = [side(1), side(-1)];
  for (let i = 1; i < v.length - 1; i++) {
    b.tri(f[0], f[i], f[i + 1], mid, slot);
    b.tri(g[0], g[i], g[i + 1], mid, slot);
  }
  for (let i = 0; i < v.length; i++) {
    const j = (i + 1) % v.length;
    b.tri(f[i], f[j], g[j], mid, slot);
    b.tri(f[i], g[j], g[i], mid, slot);
  }
}
/** Once on the left, once on the right. */
const both = (f: (s: 1 | -1) => void): void => (f(1), f(-1));

/** A mudguard: a strip along a circle round an axle, from one angle to another. Zero is ahead, a quarter turn is up. */
function guard(b: Builder, bone: number, slot: string, axle: V3, r: number, from: number, to: number, w: number, thick: number, steps = 6): void {
  b.loft(Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return { c: [0, axle[1] + Math.sin(a) * r, axle[2] + Math.cos(a) * r] as V3, w, u: thick, bones: [bone, 1] };
  }), 6, slot);
}
interface WheelLook {
  /** Half as wide as the tyre. */
  w: number;
  tread?: 'knobs' | 'none';
  tyre?: string;
  spokes?: number;
  /** Half as thick as a spoke, across and along. */
  spoke?: [number, number];
  hub?: number;
  rim?: number;
  round?: number;
}
function wheel(b: Builder, bone: number, { w, tread = 'knobs', tyre = 'tyre', spokes = 5, spoke = [0.009, 0.009], hub = 0.05, rim = 0.022, round = 16 }: WheelLook): void {
  const c = bone === B.wheelR ? REAR : FRONT;
  hoop(b, bone, tyre, c, WHEEL - w, w, round);
  if (tread === 'knobs') for (let k = 0; k < 16; k++) {
    // Knobbly tread, so you can see the wheel turn.
    b.shape(new THREE.BoxGeometry(w * 1.7, 0.035, 0.05).translate(0, WHEEL - 0.005, 0).rotateX((k / 16) * Math.PI * 2).translate(...c), bone, 'tyre');
  }
  const inner = WHEEL - w * 2;
  if (rim > 0) hoop(b, bone, 'rim', c, inner, rim, round);
  for (let k = 0; k < spokes; k++) {
    // An odd number would show twice as many, so each one only goes out from the hub.
    b.shape(new THREE.BoxGeometry(spoke[0] * 2, inner, spoke[1] * 2).translate(0, inner / 2, 0).rotateX((k / spokes) * Math.PI * 2).translate(...c), bone, 'spoke');
  }
  if (hub > 0) drum(b, bone, 'metal', c, hub, 0.08, 8);
}
/** From the middle of the bars out to the hands, with grips and levers. */
function bars(b: Builder, slot = 'dark', stem: V3 = [0, 1.08, 0.42]): void {
  both((s) => {
    tube(b, B.fork, slot, [stem, [0.16 * s, 1.15, 0.41], [0.26 * s, HAND[1], HAND[2]]], 0.016);
    tube(b, B.fork, 'dark', [[0.26 * s, HAND[1], HAND[2]], [0.46 * s, HAND[1], HAND[2] - 0.01]], 0.022);
    b.box([0.4 * s, HAND[1] - 0.01, HAND[2] + 0.06], [0.05, 0.007, 0.01], B.fork, 'metal');
  });
}
const pegs = (b: Builder): void => both((s) => b.box([0.22 * s, 0.44, -0.06], [0.07, 0.018, 0.04], B.frame, 'metal'));
/** A cylinder with cooling fins, standing on `p` and pointing at `q`. */
function pot(b: Builder, p: V3, q: V3, r: number, slot = 'metal', n = 5): void {
  tube(b, B.frame, 'dark', [p, q], r * 0.72, 8);
  const at = (t: number): V3 => [0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * t) as V3;
  for (let i = 0; i < n; i++) tube(b, B.frame, slot, [at((i + 0.15) / n), at((i + 0.6) / n)], r, 8);
}

// --- Common ---
function dirt(b: Builder): void {
  wheel(b, B.wheelR, { w: 0.085 });
  wheel(b, B.wheelF, { w: 0.065 });
  // Swingarm and chain guard
  for (const s of [1, -1]) {
    b.loft([{ c: [0.1 * s, 0.5, -0.12], w: 0.022, u: 0.04, bones: [B.swing, 1] }, { c: [0.11 * s, WHEEL, -0.76], w: 0.02, u: 0.03, bones: [B.swing, 1] }], 5, 'metal');
    // Fork legs, with plastic guards
    b.loft([{ c: [0.1 * s, 1.0, 0.44], w: 0.03, u: 0.03, bones: [B.fork, 1] }, { c: [0.1 * s, 0.66, 0.6], w: 0.028, u: 0.028, bones: [B.fork, 1] }, { c: [0.1 * s, WHEEL - 0.02, 0.75], w: 0.022, u: 0.022, bones: [B.fork, 1] }], 6, 'metal');
    b.loft([{ c: [0.115 * s, 0.68, 0.61], w: 0.024, u: 0.05, bones: [B.fork, 1] }, { c: [0.115 * s, 0.4, 0.755], w: 0.02, u: 0.045, bones: [B.fork, 1] }], 5, 'body');
    // Radiator shrouds, side panels
    b.loft([{ c: [0.13 * s, 0.94, 0.0], w: 0.03, u: 0.07, bones: [B.frame, 1] }, { c: [0.17 * s, 0.9, 0.22], w: 0.03, u: 0.15, bones: [B.frame, 1] }, { c: [0.15 * s, 0.86, 0.4], w: 0.02, u: 0.05, bones: [B.frame, 1] }], 6, 'body');
    b.loft([{ c: [0.11 * s, 0.84, -0.14], w: 0.02, u: 0.09, bones: [B.frame, 1] }, { c: [0.12 * s, 0.86, -0.36], w: 0.025, u: 0.12, bones: [B.frame, 1] }, { c: [0.09 * s, 0.9, -0.6], w: 0.02, u: 0.05, bones: [B.frame, 1] }], 6, 'accent');
    // Handlebar halves and grips
    b.loft([{ c: [0, 1.08, 0.42], w: 0.02, u: 0.02, bones: [B.fork, 1] }, { c: [0.2 * s, 1.16, 0.4], w: 0.02, u: 0.02, bones: [B.fork, 1] }], 5, 'dark');
    b.box([0.33 * s, 1.17, 0.37], [0.13, 0.02, 0.02], B.fork, 'dark');
    b.box([0.22 * s, 0.44, -0.06], [0.07, 0.018, 0.04], B.frame, 'metal');
  }
  // Fenders
  b.loft([{ c: [0, 0.83, 0.42], w: 0.08, u: 0.025, bones: [B.fork, 1] }, { c: [0, 0.86, 0.72], w: 0.09, u: 0.022, bones: [B.fork, 1] }, { c: [0, 0.78, 1.08], w: 0.055, u: 0.015, bones: [B.fork, 1] }], 6, 'body');
  b.loft([{ c: [0, 0.94, -0.5], w: 0.1, u: 0.035, bones: [B.frame, 1] }, { c: [0, 1.0, -0.82], w: 0.085, u: 0.025, bones: [B.frame, 1] }, { c: [0, 1.05, -1.1], w: 0.05, u: 0.015, bones: [B.frame, 1] }], 6, 'body');
  b.box([0, 1.02, 0.56], [0.11, 0.12, 0.015], B.fork, 'plate', -0.42);
  // Engine, frame, exhaust, tank, seat
  b.box([0, 0.5, 0.04], [0.11, 0.14, 0.17], B.frame, 'dark');
  b.box([0, 0.72, 0.08], [0.075, 0.12, 0.08], B.frame, 'metal', 0.25);
  b.loft([{ c: [0, 0.98, 0.42], w: 0.045, u: 0.05, bones: [B.frame, 1] }, { c: [0, 0.66, 0.34], w: 0.04, u: 0.04, bones: [B.frame, 1] }, { c: [0, 0.38, 0.2], w: 0.04, u: 0.035, bones: [B.frame, 1] }], 6, 'accent');
  b.loft([{ c: [0, 0.38, 0.22], w: 0.06, u: 0.03, bones: [B.frame, 1] }, { c: [0, 0.35, -0.16], w: 0.06, u: 0.03, bones: [B.frame, 1] }], 5, 'metal');
  b.loft([{ c: [-0.13, 0.7, 0.2], w: 0.03, u: 0.03, bones: [B.frame, 1] }, { c: [-0.15, 0.72, -0.2], w: 0.035, u: 0.035, bones: [B.frame, 1] }], 6, 'metal');
  b.loft([{ c: [-0.16, 0.74, -0.24], w: 0.05, u: 0.055, bones: [B.frame, 1] }, { c: [-0.16, 0.86, -0.72], w: 0.055, u: 0.06, bones: [B.frame, 1] }], 7, 'metal');
  b.loft([{ c: [0, 1.0, 0.38], w: 0.07, u: 0.05, bones: [B.frame, 1] }, { c: [0, 1.02, 0.2], w: 0.12, u: 0.08, bones: [B.frame, 1] }, { c: [0, 0.98, -0.02], w: 0.1, u: 0.06, bones: [B.frame, 1] }], 7, 'body');
  b.loft([{ c: [0, 1.01, 0.02], w: 0.085, u: 0.045, bones: [B.frame, 1] }, { c: [0, 1.0, -0.3], w: 0.1, u: 0.045, bones: [B.frame, 1] }, { c: [0, 1.02, -0.66], w: 0.08, u: 0.035, bones: [B.frame, 1] }], 6, 'seat');
}

function scooter(b: Builder): void {
  for (const w of [B.wheelR, B.wheelF]) {
    wheel(b, w, { w: 0.075, tread: 'none', spokes: 0, hub: 0, round: 18 });
    const c = w === B.wheelR ? REAR : FRONT;
    drum(b, w, 'rim', c, 0.2, 0.035, 14);
    drum(b, w, 'chrome', c, 0.075, 0.06, 8);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      drum(b, w, 'dark', [0, c[1] + Math.sin(a) * 0.135, c[2] + Math.cos(a) * 0.135], 0.026, 0.045, 6);
    }
  }
  const f = [B.frame, 1];
  // The shield in front of your legs, the board under your feet, and the round behind
  b.loft([{ c: [0, 1.0, 0.44], w: 0.09, u: 0.05, bones: f }, { c: [0, 0.86, 0.41], w: 0.21, u: 0.035, bones: f }, { c: [0, 0.6, 0.34], w: 0.225, u: 0.03, bones: f }, { c: [0, 0.42, 0.25], w: 0.17, u: 0.03, bones: f }], 8, 'body');
  b.loft([{ c: [0, 0.97, 0.475], w: 0.03, u: 0.02, bones: f }, { c: [0, 0.72, 0.415], w: 0.055, u: 0.02, bones: f }, { c: [0, 0.5, 0.335], w: 0.02, u: 0.02, bones: f }], 6, 'accent');
  b.box([0, 0.405, 0.03], [0.17, 0.028, 0.25], B.frame, 'dark');
  both((s) => b.box([0.06 * s, 0.437, 0.03], [0.02, 0.007, 0.22], B.frame, 'accent'));
  b.loft([{ c: [0, 0.62, -0.1], w: 0.1, u: 0.2, bones: f }, { c: [0, 0.7, -0.26], w: 0.17, u: 0.24, bones: f }, { c: [0, 0.73, -0.55], w: 0.215, u: 0.24, bones: f }, { c: [0, 0.76, -0.84], w: 0.17, u: 0.18, bones: f }, { c: [0, 0.79, -1.03], w: 0.06, u: 0.08, bones: f }], 10, 'body');
  both((s) => b.loft([{ c: [0.2 * s, 0.7, -0.36], w: 0.018, u: 0.05, bones: f }, { c: [0.222 * s, 0.7, -0.58], w: 0.018, u: 0.085, bones: f }, { c: [0.18 * s, 0.73, -0.84], w: 0.018, u: 0.03, bones: f }], 6, 'accent'));
  b.loft([{ c: [0, 0.97, 0.0], w: 0.09, u: 0.05, bones: f }, { c: [0, 1.0, -0.3], w: 0.135, u: 0.05, bones: f }, { c: [0, 1.01, -0.66], w: 0.11, u: 0.045, bones: f }], 8, 'seat');
  // A box for the pizzas
  tube(b, B.frame, 'chrome', [[0, 0.93, -0.8], [0, 1.0, -0.9]], 0.05);
  b.box([0, 1.14, -0.9], [0.165, 0.13, 0.15], B.frame, 'own1');
  b.box([0, 1.285, -0.9], [0.175, 0.02, 0.16], B.frame, 'accent');
  b.box([0, 1.15, -1.055], [0.06, 0.035, 0.006], B.frame, 'accent');
  b.box([0, 0.86, -1.035], [0.055, 0.03, 0.02], B.frame, 'tail');
  // Steering: a leg to the wheel, the guard over it, a round lamp in a round head, and mirrors
  tube(b, B.fork, 'chrome', [[0, 0.98, 0.45], [0, 0.72, 0.6]], 0.04);
  both((s) => tube(b, B.fork, 'chrome', [[0.095 * s, 0.68, 0.62], [0.1 * s, 0.37, 0.76]], 0.024));
  guard(b, B.fork, 'body', FRONT, WHEEL + 0.045, -0.25, 2.35, 0.11, 0.022, 7);
  ball(b, B.fork, 'body', [0, 1.12, 0.47], [0.1, 0.085, 0.1]);
  bell(b, B.fork, 'chrome', [0, 1.12, 0.565], 0.075, 0.075, 0.03);
  bell(b, B.fork, 'lamp', [0, 1.12, 0.582], 0.06, 0.055, 0.02);
  bars(b, 'body', [0, 1.13, 0.45]);
  both((s) => {
    tube(b, B.fork, 'chrome', [[0.27 * s, 1.18, 0.38], [0.33 * s, 1.4, 0.42]], 0.008, 4);
    b.shape(new THREE.CylinderGeometry(0.055, 0.055, 0.018, 10).rotateX(Math.PI / 2).translate(0.33 * s, 1.43, 0.42), B.fork, 'chrome');
  });
}

function pushbike(b: Builder): void {
  for (const w of [B.wheelR, B.wheelF]) wheel(b, w, { w: 0.03, tread: 'none', spokes: 14, spoke: [0.004, 0.004], hub: 0.028, rim: 0.013, round: 22 });
  const crank: V3 = [0, 0.46, -0.04];
  const pipe = (pts: V3[], r = 0.021, slot = 'body'): void => tube(b, B.frame, slot, pts, r, 7);
  pipe([[0, 1.0, 0.42], [0, 0.84, 0.48]], 0.028);
  pipe([[0, 0.95, 0.43], [0, 0.82, -0.17]]);
  pipe([[0, 0.86, 0.46], crank], 0.025);
  pipe([crank, [0, 0.84, -0.18]]);
  pipe([[0, 0.84, -0.18], [0, 1.0, -0.24]], 0.014, 'chrome');
  both((s) => {
    pipe([[0.03 * s, 0.46, -0.06], [0.055 * s, 0.36, -0.72]], 0.011);
    pipe([[0.02 * s, 0.82, -0.18], [0.055 * s, 0.36, -0.72]], 0.01);
    tube(b, B.fork, 'body', [[0.045 * s, 0.82, 0.5], [0.05 * s, 0.6, 0.62], [0.05 * s, 0.36, 0.76]], [0.018, 0.016, 0.011]);
    // Stays of the mudguards and the rack
    pipe([[0.05 * s, 0.86, -0.9], [0.055 * s, 0.36, -0.72]], 0.007, 'chrome');
    pipe([[0.06 * s, 0.87, -0.35], [0.06 * s, 0.87, -0.98]], 0.008, 'chrome');
  });
  for (let i = 0; i < 4; i++) b.box([0, 0.875, -0.45 - i * 0.16], [0.075, 0.006, 0.012], B.frame, 'chrome');
  guard(b, B.frame, 'accent', REAR, WHEEL + 0.025, 0.75, 3.0, 0.035, 0.01, 8);
  guard(b, B.fork, 'accent', FRONT, WHEEL + 0.025, 0.35, 2.3, 0.035, 0.01, 7);
  b.box([0, 0.78, -1.02], [0.025, 0.025, 0.012], B.frame, 'tail');
  // Saddle with springs
  b.loft([{ c: [0, 1.02, 0.0], w: 0.025, u: 0.022, bones: [B.frame, 1] }, { c: [0, 1.025, -0.16], w: 0.05, u: 0.028, bones: [B.frame, 1] }, { c: [0, 1.03, -0.34], w: 0.12, u: 0.034, bones: [B.frame, 1] }, { c: [0, 1.035, -0.43], w: 0.09, u: 0.025, bones: [B.frame, 1] }], 8, 'own2');
  both((s) => hoop(b, B.frame, 'chrome', [0.06 * s, 0.965, -0.34], 0.028, 0.009, 8, 0, Math.PI / 2));
  // Chain and pedals
  const c = X;
  hoop(b, c, 'chrome', crank, 0.075, 0.012, 14);
  for (let k = 0; k < 3; k++) b.shape(new THREE.BoxGeometry(0.01, 0.15, 0.018).rotateX((k / 3) * Math.PI).translate(...crank), c, 'chrome');
  both((s) => {
    b.box([0.085 * s, 0.46, -0.04 + 0.05 * s], [0.01, 0.012, 0.06], c, 'chrome');
    b.box([0.185 * s, 0.46, -0.04 + 0.1 * s], [0.1, 0.01, 0.012], c, 'dark');
  });
  b.box([0.03, 0.525, -0.38], [0.005, 0.007, 0.34], B.frame, 'dark', -0.08);
  b.box([0.03, 0.37, -0.38], [0.005, 0.007, 0.34], B.frame, 'dark', 0.05);
  // Basket with the shopping
  const [bx, by, bz, w, h, d] = [0, 1.04, 0.72, 0.15, 0.1, 0.12];
  for (const y of [-1, 0, 1]) {
    both((s) => {
      b.box([bx, by + y * h, bz + d * s], [w, 0.011, 0.007], B.fork, 'own1');
      b.box([bx + w * s, by + y * h, bz], [0.007, 0.011, d], B.fork, 'own1');
    });
  }
  for (let i = 0; i < 6; i++) both((s) => b.box([bx - w + (i * w * 2) / 5, by, bz + d * s], [0.011, h, 0.004], B.fork, 'own1'));
  for (let i = 0; i < 4; i++) both((s) => b.box([bx + w * s, by, bz - d + ((i + 0.5) * d) / 2], [0.004, h, 0.011], B.fork, 'own1'));
  b.box([bx, by - h, bz], [w, 0.008, d], B.fork, 'own1');
  tube(b, B.fork, 'own2', [[-0.06, 0.98, 0.69], [-0.02, 1.32, 0.76]], [0.032, 0.026], 7);
  ball(b, B.fork, 'own3', [0.06, 1.02, 0.7], [0.055, 0.055, 0.055]);
  ball(b, B.fork, 'accent', [0.07, 1.03, 0.79], [0.05, 0.05, 0.05]);
  tube(b, B.fork, 'chrome', [[0, 0.98, 0.43], [0, 1.1, 0.41]], 0.016);
  bars(b, 'chrome', [0, 1.1, 0.41]);
  ball(b, B.fork, 'chrome', [0.2, 1.19, 0.38], [0.028, 0.022, 0.028]);
  bell(b, B.fork, 'chrome', [0, 0.86, 0.6], 0.035, 0.045, 0.06, 8);
  bell(b, B.fork, 'lamp', [0, 0.86, 0.633], 0.038, 0.034, 0.012, 8);
}

// --- Rare ---
function cafe(b: Builder): void {
  wheel(b, B.wheelR, { w: 0.075, tread: 'none', spokes: 16, spoke: [0.005, 0.005], hub: 0.06, round: 22 });
  wheel(b, B.wheelF, { w: 0.06, tread: 'none', spokes: 16, spoke: [0.005, 0.005], hub: 0.05, round: 22 });
  const f = [B.frame, 1];
  both((s) => {
    tube(b, B.swing, 'dark', [[0.09 * s, 0.5, -0.14], [0.1 * s, WHEEL, -0.72]], 0.024);
    tube(b, B.frame, 'chrome', [[0.115 * s, 0.86, -0.5], [0.115 * s, 0.72, -0.57]], 0.018);
    for (let i = 0; i < 6; i++) hoop(b, B.frame, 'own1', [0.115 * s, 0.82 - i * 0.047, -0.52 - i * 0.025], 0.03, 0.009, 8, 0, Math.PI / 2);
    tube(b, B.fork, 'chrome', [[0.085 * s, 1.03, 0.42], [0.085 * s, 0.7, 0.58]], 0.026, 8);
    tube(b, B.fork, 'dark', [[0.085 * s, 0.7, 0.58], [0.085 * s, WHEEL, 0.76]], 0.032, 8);
    // Long pipes with a wide mouth
    tube(b, B.frame, 'chrome', [[0.07 * s, 0.7, 0.2], [0.12 * s, 0.6, 0.3], [0.14 * s, 0.4, 0.22], [0.145 * s, 0.33, 0.06], [0.145 * s, 0.335, -0.35]], 0.027, 8);
    tube(b, B.frame, 'chrome', [[0.145 * s, 0.335, -0.35], [0.15 * s, 0.35, -0.85]], [0.036, 0.055], 10);
    // The number on the hump
    drum(b, B.frame, 'plate', [0.118 * s, 1.0, -0.62], 0.085, 0.008, 14);
  });
  // A long tank with a stripe, a thin seat, and a hump
  b.loft([{ c: [0, 0.96, 0.44], w: 0.08, u: 0.05, bones: f }, { c: [0, 0.98, 0.34], w: 0.135, u: 0.085, d: 0.1, bones: f }, { c: [0, 0.97, 0.12], w: 0.135, u: 0.09, d: 0.1, bones: f }, { c: [0, 0.94, -0.06], w: 0.08, u: 0.05, bones: f }], 10, 'body');
  b.loft([{ c: [0, 1.035, 0.4], w: 0.03, u: 0.008, bones: f }, { c: [0, 1.064, 0.33], w: 0.036, u: 0.008, bones: f }, { c: [0, 1.06, 0.12], w: 0.036, u: 0.008, bones: f }, { c: [0, 0.995, -0.05], w: 0.026, u: 0.008, bones: f }], 4, 'accent');
  drum(b, B.frame, 'chrome', [0, 0.98, 0.24], 0.034, 0.139, 10);
  b.loft([{ c: [0, 0.965, -0.02], w: 0.08, u: 0.035, bones: f }, { c: [0, 0.985, -0.26], w: 0.11, u: 0.04, bones: f }, { c: [0, 1.0, -0.48], w: 0.105, u: 0.045, bones: f }], 8, 'seat');
  b.loft([{ c: [0, 0.98, -0.44], w: 0.105, u: 0.06, bones: f }, { c: [0, 1.02, -0.56], w: 0.115, u: 0.095, bones: f }, { c: [0, 1.0, -0.74], w: 0.095, u: 0.08, bones: f }, { c: [0, 0.96, -0.9], w: 0.045, u: 0.035, bones: f }], 10, 'body');
  b.loft([{ c: [0, 1.105, -0.52], w: 0.03, u: 0.012, bones: f }, { c: [0, 1.115, -0.58], w: 0.034, u: 0.012, bones: f }, { c: [0, 1.075, -0.74], w: 0.028, u: 0.012, bones: f }, { c: [0, 0.99, -0.9], w: 0.012, u: 0.012, bones: f }], 4, 'accent');
  drum(b, B.frame, 'tail', [0, 0.95, -0.92], 0.035, 0.03, 8);
  // Two cylinders side by side in a cradle of tubes
  both((s) => {
    pot(b, [0.055 * s, 0.55, 0.05], [0.055 * s, 0.83, 0.13], 0.062);
    tube(b, B.frame, 'dark', [[0.06 * s, 0.94, 0.42], [0.09 * s, 0.4, 0.26], [0.09 * s, 0.34, -0.1], [0.08 * s, 0.86, -0.3]], 0.018);
    drum(b, B.frame, 'chrome', [0.13 * s, 0.46, 0.06], 0.085, 0.012, 14);
  });
  b.box([0, 0.46, 0.0], [0.115, 0.1, 0.17], B.frame, 'metal');
  tube(b, B.frame, 'dark', [[0, 0.94, 0.42], [0, 0.92, -0.6]], 0.026);
  guard(b, B.fork, 'body', FRONT, WHEEL + 0.03, 0.7, 2.2, 0.062, 0.012);
  guard(b, B.frame, 'dark', REAR, WHEEL + 0.03, 1.1, 2.5, 0.07, 0.012);
  // The big round lamp, clocks, and low bars
  bell(b, B.fork, 'dark', [0, 0.97, 0.55], 0.055, 0.105, 0.1, 14);
  bell(b, B.fork, 'chrome', [0, 0.97, 0.608], 0.11, 0.11, 0.022, 14);
  bell(b, B.fork, 'lamp', [0, 0.97, 0.624], 0.095, 0.085, 0.02, 14);
  both((s) => bell(b, B.fork, 'chrome', [0.045 * s, 1.09, 0.47], 0.035, 0.04, 0.04, 10, -0.9));
  bars(b, 'chrome', [0, 1.06, 0.45]);
  pegs(b);
}

function chopper(b: Builder): void {
  wheel(b, B.wheelR, { w: 0.13, tread: 'none', spokes: 10, spoke: [0.02, 0.012], hub: 0.07, rim: 0.026, round: 20 });
  wheel(b, B.wheelF, { w: 0.045, tread: 'none', spokes: 20, spoke: [0.004, 0.004], hub: 0.045, round: 24 });
  const f = [B.frame, 1];
  // The fork runs far past the bike, up to bars like arms in the air
  both((s) => {
    tube(b, B.fork, 'chrome', [[0.08 * s, 1.16, 0.32], [0.08 * s, 0.34, 0.8]], 0.024, 8);
    tube(b, B.fork, 'chrome', [[0.05 * s, 1.12, 0.35], [0.15 * s, 1.36, 0.42], [0.27 * s, 1.44, 0.43], [0.36 * s, 1.36, 0.42], [0.33 * s, HAND[1], HAND[2]]], 0.017, 7);
    tube(b, B.fork, 'dark', [[0.3 * s, HAND[1], HAND[2]], [0.47 * s, HAND[1], HAND[2] - 0.01]], 0.024);
    // Leather strips off the grips
    for (let i = 0; i < 4; i++) fin(b, 'accent', [[0.475 * s, HAND[1], 0.35 + i * 0.008], [(0.51 + i * 0.012) * s, 0.98 - i * 0.02, 0.2 - i * 0.05], [(0.49 + i * 0.012) * s, 0.96 - i * 0.02, 0.19 - i * 0.05]], 0.006, B.fork);
    tube(b, B.swing, 'chrome', [[0.13 * s, 0.42, -0.1], [0.17 * s, WHEEL, -0.72]], 0.026);
    // Backrest
    tube(b, B.frame, 'chrome', [[0.12 * s, 0.72, -0.62], [0.105 * s, 1.1, -0.72], [0.07 * s, 1.52, -0.84], [0, 1.62, -0.87]], 0.015);
    tube(b, B.frame, 'dark', [[0.05 * s, 0.98, 0.36], [0.09 * s, 0.4, 0.3], [0.1 * s, 0.32, -0.1], [0.1 * s, 0.5, -0.3]], 0.022);
  });
  for (const y of [1.12, 0.94]) b.box([0, y, 0.34 + (1.12 - y) * 0.58], [0.11, 0.02, 0.035], B.fork, 'chrome', -0.55);
  b.loft([{ c: [0, 1.22, -0.735], w: 0.075, u: 0.03, bones: f }, { c: [0, 1.36, -0.775], w: 0.09, u: 0.035, bones: f }, { c: [0, 1.48, -0.81], w: 0.055, u: 0.025, bones: f }], 8, 'seat');
  // A tank like a drop, with a flame along it
  b.loft([{ c: [0, 1.0, 0.36], w: 0.05, u: 0.04, bones: f }, { c: [0, 1.0, 0.27], w: 0.13, u: 0.085, bones: f }, { c: [0, 0.99, 0.12], w: 0.135, u: 0.085, bones: f }, { c: [0, 0.95, -0.04], w: 0.075, u: 0.05, bones: f }, { c: [0, 0.92, -0.14], w: 0.02, u: 0.02, bones: f }], 10, 'body');
  both((s) => {
    fin(b, 'accent', [[0.128 * s, 1.03, 0.29], [0.142 * s, 0.98, 0.29], [0.147 * s, 0.98, 0.1], [0.098 * s, 0.97, -0.02], [0.142 * s, 1.0, 0.08]], 0.02, B.frame);
    drum(b, B.frame, 'chrome', [0.1 * s, 0.5, -0.02], 0.1, 0.03, 14);
  });
  b.loft([{ c: [0, 0.9, 0.0], w: 0.09, u: 0.03, bones: f }, { c: [0, 0.94, -0.2], w: 0.14, u: 0.05, bones: f }, { c: [0, 1.0, -0.42], w: 0.13, u: 0.05, bones: f }, { c: [0, 1.05, -0.5], w: 0.1, u: 0.035, bones: f }], 8, 'seat');
  guard(b, B.frame, 'body', REAR, WHEEL + 0.06, 0.95, 3.35, 0.15, 0.018, 8);
  guard(b, B.frame, 'accent', REAR, WHEEL + 0.078, 1.05, 3.3, 0.03, 0.01, 8);
  b.box([0, 0.55, -1.13], [0.05, 0.03, 0.02], B.frame, 'tail');
  // Two big cylinders in a V, and three pipes one above the other
  pot(b, [0, 0.52, 0.06], [0, 0.86, 0.22], 0.088, 'chrome', 6);
  pot(b, [0, 0.52, -0.02], [0, 0.84, -0.16], 0.088, 'chrome', 6);
  b.box([0, 0.45, 0.0], [0.09, 0.1, 0.19], B.frame, 'dark');
  drum(b, B.frame, 'accent', [0.13, 0.72, 0.02], 0.07, 0.03, 12);
  drum(b, B.frame, 'chrome', [0.165, 0.72, 0.02], 0.035, 0.008, 10);
  for (const [i, y] of [[0, 0.3], [1, 0.4]] as const) {
    tube(b, B.frame, 'chrome', [[-0.08, 0.8, 0.24 - i * 0.36], [-0.17, 0.72, 0.28 - i * 0.34], [-0.18, y + 0.04, 0.16 - i * 0.2], [-0.19, y, 0.0 - i * 0.12], [-0.2, y, -0.7]], 0.03, 8);
    tube(b, B.frame, 'chrome', [[-0.2, y, -0.7], [-0.2, y + 0.1, -1.12]], [0.032, 0.055], 8);
  }
  bell(b, B.fork, 'chrome', [0, 0.92, 0.55], 0.03, 0.07, 0.11, 10, 0.1);
  bell(b, B.fork, 'lamp', [0, 0.915, 0.612], 0.062, 0.055, 0.014, 10, 0.1);
  pegs(b);
}

// --- Epic ---
function superbike(b: Builder): void {
  for (const [w, wide] of [[B.wheelR, 0.1], [B.wheelF, 0.075]] as const) {
    wheel(b, w, { w: wide, tread: 'none', spokes: 6, spoke: [0.022, 0.02], hub: 0.06, rim: 0.03, round: 22 });
    const c = w === B.wheelR ? REAR : FRONT;
    both((s) => drum(b, w, 'metal', [0.05 * s, c[1], c[2]], 0.125, 0.004, 16));
  }
  const f = [B.frame, 1];
  both((s) => {
    b.loft([{ c: [0.1 * s, 0.52, -0.1], w: 0.025, u: 0.06, bones: [B.swing, 1] }, { c: [0.125 * s, 0.44, -0.46], w: 0.022, u: 0.045, bones: [B.swing, 1] }, { c: [0.125 * s, WHEEL, -0.76], w: 0.022, u: 0.032, bones: [B.swing, 1] }], 6, 'metal');
    tube(b, B.fork, 'brass', [[0.095 * s, 1.02, 0.43], [0.095 * s, 0.68, 0.6]], 0.03, 8);
    tube(b, B.fork, 'dark', [[0.095 * s, 0.68, 0.6], [0.095 * s, 0.35, 0.765]], 0.024, 8);
    // Side fairings: a big swoop, a slash of the second colour, and gills
    b.loft([{ c: [0.115 * s, 0.86, 0.62], w: 0.03, u: 0.09, bones: f }, { c: [0.155 * s, 0.76, 0.44], w: 0.032, u: 0.19, bones: f }, { c: [0.165 * s, 0.66, 0.22], w: 0.03, u: 0.22, bones: f }, { c: [0.14 * s, 0.5, -0.04], w: 0.03, u: 0.13, bones: f }, { c: [0.1 * s, 0.4, -0.24], w: 0.02, u: 0.05, bones: f }], 6, 'body');
    b.loft([{ c: [0.183 * s, 0.6, 0.42], w: 0.014, u: 0.025, bones: f }, { c: [0.193 * s, 0.6, 0.2], w: 0.014, u: 0.075, bones: f }, { c: [0.172 * s, 0.52, -0.04], w: 0.014, u: 0.06, bones: f }, { c: [0.12 * s, 0.42, -0.23], w: 0.01, u: 0.02, bones: f }], 4, 'accent');
    for (let i = 0; i < 3; i++) b.box([0.186 * s, 0.8 - i * 0.045, 0.34 - i * 0.045], [0.008, 0.012, 0.06], B.frame, 'dark', 0.35);
    // Wings that press the front down
    fin(b, 'accent', [[0.12 * s, 0.9, 0.66], [0.3 * s, 0.86, 0.56], [0.31 * s, 0.85, 0.46], [0.14 * s, 0.88, 0.5]], 0.012, B.frame);
    fin(b, 'accent', [[0.3 * s, 0.9, 0.58], [0.3 * s, 0.9, 0.44], [0.305 * s, 0.78, 0.42], [0.305 * s, 0.8, 0.54]], 0.012, B.frame);
    // Narrow eyes
    fin(b, 'lamp', [[0.03 * s, 0.925, 0.86], [0.1 * s, 0.965, 0.77], [0.112 * s, 0.94, 0.755], [0.04 * s, 0.895, 0.862]], 0.02, B.frame);
  });
  b.loft([{ c: [0, 0.86, 0.92], w: 0.025, u: 0.03, bones: f }, { c: [0, 0.91, 0.8], w: 0.095, u: 0.07, bones: f }, { c: [0, 0.95, 0.64], w: 0.135, u: 0.095, bones: f }, { c: [0, 0.94, 0.48], w: 0.158, u: 0.09, bones: f }, { c: [0, 0.9, 0.3], w: 0.165, u: 0.11, bones: f }], 8, 'body');
  b.box([0, 0.85, 0.845], [0.045, 0.022, 0.03], B.frame, 'dark');
  b.loft([{ c: [0, 1.0, 0.74], w: 0.07, u: 0.012, bones: f }, { c: [0, 1.09, 0.6], w: 0.105, u: 0.016, bones: f }, { c: [0, 1.15, 0.47], w: 0.09, u: 0.012, bones: f }], 8, 'dark');
  b.loft([{ c: [0, 0.37, 0.32], w: 0.09, u: 0.05, bones: f }, { c: [0, 0.34, 0.05], w: 0.12, u: 0.07, bones: f }, { c: [0, 0.37, -0.3], w: 0.06, u: 0.045, bones: f }], 6, 'body');
  b.box([0, 0.58, 0.05], [0.12, 0.17, 0.2], B.frame, 'dark');
  b.loft([{ c: [0, 1.0, 0.4], w: 0.1, u: 0.05, bones: f }, { c: [0, 1.02, 0.26], w: 0.145, u: 0.085, bones: f }, { c: [0, 1.0, 0.08], w: 0.12, u: 0.075, bones: f }, { c: [0, 0.95, -0.06], w: 0.075, u: 0.04, bones: f }], 8, 'body');
  b.loft([{ c: [0, 0.95, -0.02], w: 0.09, u: 0.035, bones: f }, { c: [0, 0.98, -0.28], w: 0.12, u: 0.04, bones: f }, { c: [0, 1.04, -0.46], w: 0.1, u: 0.035, bones: f }], 7, 'seat');
  // A tail that points at the sky, with the exhausts under it
  b.loft([{ c: [0, 0.99, -0.42], w: 0.12, u: 0.06, bones: f }, { c: [0, 1.08, -0.66], w: 0.11, u: 0.065, bones: f }, { c: [0, 1.17, -0.9], w: 0.065, u: 0.04, bones: f }, { c: [0, 1.23, -1.04], w: 0.02, u: 0.015, bones: f }], 6, 'body');
  both((s) => {
    fin(b, 'accent', [[0.1 * s, 1.03, -0.5], [0.118 * s, 1.1, -0.66], [0.06 * s, 1.21, -0.96], [0.075 * s, 1.13, -0.8]], 0.016, B.frame);
    tube(b, B.frame, 'own1', [[0.06 * s, 0.9, -0.45], [0.065 * s, 1.0, -0.86]], 0.042, 8);
    tube(b, B.frame, 'own2', [[0.065 * s, 1.0, -0.86], [0.066 * s, 1.025, -0.95]], [0.044, 0.05], 8);
    tube(b, B.frame, 'dark', [[0.066 * s, 1.025, -0.945], [0.066 * s, 1.027, -0.955]], 0.036, 8);
  });
  b.box([0, 1.135, -0.955], [0.045, 0.012, 0.02], B.frame, 'tail', -0.4);
  guard(b, B.fork, 'body', FRONT, WHEEL + 0.03, 0.55, 2.1, 0.09, 0.014);
  guard(b, B.swing, 'dark', REAR, WHEEL + 0.03, 1.1, 2.3, 0.1, 0.012);
  bars(b, 'metal', [0, 1.07, 0.42]);
  pegs(b);
}

function moon(b: Builder): void {
  for (const w of [B.wheelR, B.wheelF]) {
    const c = w === B.wheelR ? REAR : FRONT;
    // Woven wire instead of rubber, with plates riveted on: the way it was done on the moon
    both((s) => {
      hoop(b, w, 'tyre', [0.085 * s, c[1], c[2]], WHEEL - 0.035, 0.022, 20);
      hoop(b, w, 'rim', [0.05 * s, c[1], c[2]], 0.21, 0.016, 16);
      b.shape(new THREE.ConeGeometry(0.2, 0.1, 12, 1).rotateZ(-s * (Math.PI / 2)).translate(0.085 * s, c[1], c[2]), w, 'rim');
    });
    for (let k = 0; k < 16; k++) for (const s of [1, -1]) {
      const a = ((k + (s > 0 ? 0 : 0.5)) / 16) * Math.PI * 2;
      b.shape(new THREE.BoxGeometry(0.115, 0.014, 0.05).rotateY(0.6 * s).translate(0.045 * s, WHEEL - 0.016, 0).rotateX(a).translate(...c), w, 'own3');
    }
    for (let k = 0; k < 10; k++) b.shape(new THREE.BoxGeometry(0.03, 0.13, 0.01).translate(0, 0.27, 0).rotateX((k / 10) * Math.PI * 2).translate(...c), w, 'metal');
  }
  const f = [B.frame, 1];
  both((s) => {
    tube(b, B.swing, 'metal', [[0.12 * s, 0.5, -0.14], [0.15 * s, WHEEL, -0.72]], 0.022);
    tube(b, B.fork, 'metal', [[0.13 * s, 0.98, 0.45], [0.15 * s, 0.7, 0.62], [0.145 * s, WHEEL, 0.76]], 0.022);
    tube(b, B.frame, 'metal', [[0.1 * s, 0.98, 0.4], [0.14 * s, 0.4, 0.28], [0.14 * s, 0.38, -0.2], [0.12 * s, 0.94, -0.5]], 0.017);
    tube(b, B.frame, 'metal', [[0.14 * s, 0.38, -0.2], [0.1 * s, 0.98, 0.0], [0.14 * s, 0.4, 0.28]], 0.013);
    // Tanks, white with a band
    b.loft([{ c: [0.15 * s, 0.76, -0.38], w: 0.03, u: 0.03, bones: f }, { c: [0.15 * s, 0.77, -0.46], w: 0.085, u: 0.085, bones: f }, { c: [0.15 * s, 0.8, -0.74], w: 0.085, u: 0.085, bones: f }, { c: [0.15 * s, 0.81, -0.82], w: 0.03, u: 0.03, bones: f }], 9, 'body');
    b.loft([{ c: [0.15 * s, 0.783, -0.57], w: 0.09, u: 0.09, bones: f }, { c: [0.15 * s, 0.79, -0.63], w: 0.09, u: 0.09, bones: f }], 9, 'accent');
    // Panels that drink the sun
    const at = (x: number, z: number): V3 => [x * s, 1.02 + (x - 0.2) * 0.22, z];
    fin(b, 'own2', [at(0.2, -0.56), at(0.62, -0.56), at(0.62, -0.98), at(0.2, -0.98)], 0.014, B.frame);
    for (const x of [0.2, 0.34, 0.48, 0.62]) tube(b, B.frame, 'own3', [at(x, -0.555), at(x, -0.985)], 0.009, 4);
    for (const z of [-0.56, -0.7, -0.84, -0.98]) tube(b, B.frame, 'own3', [at(0.195, z), at(0.625, z)], 0.009, 4);
    tube(b, B.frame, 'metal', [[0.05 * s, 0.96, -0.77], at(0.2, -0.77)], 0.014);
  });
  // Crumpled gold foil round everything that mustn't freeze
  b.shape(crumpled(0.125, 0.15, 0.2).translate(0, 0.57, 0.04), B.frame, 'brass');
  b.shape(crumpled(0.11, 0.09, 0.12).translate(0, 0.86, -0.62), B.frame, 'brass');
  b.loft([{ c: [0, 1.0, 0.4], w: 0.08, u: 0.05, bones: f }, { c: [0, 1.0, 0.22], w: 0.125, u: 0.075, bones: f }, { c: [0, 0.97, 0.0], w: 0.1, u: 0.06, bones: f }], 6, 'body');
  b.loft([{ c: [0, 1.055, 0.36], w: 0.04, u: 0.012, bones: f }, { c: [0, 1.082, 0.22], w: 0.05, u: 0.012, bones: f }, { c: [0, 1.04, 0.02], w: 0.04, u: 0.012, bones: f }], 4, 'accent');
  b.loft([{ c: [0, 0.99, 0.02], w: 0.09, u: 0.04, bones: f }, { c: [0, 0.99, -0.3], w: 0.115, u: 0.045, bones: f }, { c: [0, 1.0, -0.52], w: 0.1, u: 0.04, bones: f }], 6, 'seat');
  // It looks where it is going: a box with two big eyes
  tube(b, B.fork, 'metal', [[0, 0.98, 0.45], [0, 1.02, 0.6]], 0.025);
  b.box([0, 1.06, 0.64], [0.14, 0.065, 0.06], B.fork, 'body');
  b.box([0, 1.135, 0.63], [0.15, 0.012, 0.075], B.fork, 'accent');
  both((s) => {
    bell(b, B.fork, 'dark', [0.066 * s, 1.06, 0.715], 0.058, 0.058, 0.04, 12);
    bell(b, B.fork, 'lamp', [0.066 * s, 1.06, 0.738], 0.042, 0.038, 0.012, 12);
    tube(b, B.fork, 'metal', [[0.1 * s, 1.14, 0.62], [0.14 * s, 1.28, 0.58]], 0.006, 4);
    ball(b, B.fork, 'tail', [0.14 * s, 1.29, 0.58], [0.018, 0.018, 0.018], 0);
  });
  guard(b, B.fork, 'body', FRONT, WHEEL + 0.05, 0.6, 2.2, 0.13, 0.014);
  guard(b, B.frame, 'body', REAR, WHEEL + 0.05, 1.0, 2.7, 0.13, 0.014);
  bell(b, B.frame, 'metal', [0, 0.84, -0.86], 0.075, 0.03, 0.15, 10);
  bell(b, B.frame, 'neon', [0, 0.84, -0.94], 0.06, 0.06, 0.01, 10);
  // The dish that phones home turns slowly
  tube(b, B.frame, 'metal', [[0, 0.95, -0.72], [0, 1.36, -0.8]], 0.016);
  const dish = new THREE.SphereGeometry(0.2, 12, 4, 0, Math.PI * 2, 0, 0.95);
  const back = dish.clone();
  back.index!.array.reverse();
  for (const g of [dish, back]) b.shape(g.rotateX(Math.PI).translate(0, 0.2, 0).rotateX(0.75).translate(0, 1.38, -0.8), X, 'plate');
  tube(b, X, 'metal', [[0, 1.39, -0.79], [0, 1.52, -0.655]], 0.008, 4);
  ball(b, X, 'tail', [0, 1.525, -0.65], [0.024, 0.024, 0.024], 0);
  bars(b, 'metal');
  pegs(b);
}
/** A box that somebody wrapped in foil. */
function crumpled(x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x * 2, y * 2, z * 2, 3, 3, 3);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // The same corner of two faces has to move the same way.
    const [a, c, d] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = (k: number): number => (Math.sin(a * 91.7 + c * 47.3 * k + d * 73.1 + k * 5.1) * 0.5) * 0.045;
    p.setXYZ(i, a + n(1), c + n(2), d + n(3));
  }
  return g;
}

// --- Legendary ---
function volt(b: Builder): void {
  for (const w of [B.wheelR, B.wheelF]) {
    const c = w === B.wheelR ? REAR : FRONT;
    const wide = w === B.wheelR ? 0.095 : 0.08;
    // Nothing in the middle: the tyre runs round a ring of light
    hoop(b, w, 'tyre', c, WHEEL - wide, wide, 26);
    both((s) => hoop(b, w, 'neon', [wide * 0.92 * s, c[1], c[2]], WHEEL - wide * 1.05, 0.011, 28));
    hoop(b, w, 'rim', c, WHEEL - wide * 2 - 0.005, 0.026, 26);
    for (let k = 0; k < 12; k++) b.shape(new THREE.BoxGeometry(wide * 0.7, 0.014, 0.022).translate(0, WHEEL - 0.006, 0).rotateX((k / 12) * Math.PI * 2).translate(...c), w, 'neon');
  }
  const f = [B.frame, 1];
  // One sweep from the front wheel to the back one
  b.loft([
    { c: [0, 0.72, 0.6], w: 0.055, u: 0.06, bones: f }, { c: [0, 0.86, 0.46], w: 0.125, u: 0.115, bones: f }, { c: [0, 0.92, 0.26], w: 0.155, u: 0.13, d: 0.17, bones: f },
    { c: [0, 0.86, 0.02], w: 0.13, u: 0.1, d: 0.2, bones: f }, { c: [0, 0.84, -0.26], w: 0.15, u: 0.1, d: 0.17, bones: f }, { c: [0, 0.9, -0.52], w: 0.14, u: 0.1, d: 0.1, bones: f },
    { c: [0, 0.98, -0.78], w: 0.09, u: 0.055, bones: f }, { c: [0, 1.05, -1.0], w: 0.03, u: 0.02, bones: f },
  ], 10, 'body');
  b.loft([{ c: [0, 0.95, 0.0], w: 0.09, u: 0.03, bones: f }, { c: [0, 0.965, -0.28], w: 0.12, u: 0.045, bones: f }, { c: [0, 1.03, -0.52], w: 0.09, u: 0.03, bones: f }], 8, 'seat');
  both((s) => {
    // Lines of light in the shell
    const line = (pts: V3[], r = 0.011): void => tube(b, B.frame, 'neon', pts, r, 5);
    line([[0.075 * s, 0.76, 0.555], [0.137 * s, 0.86, 0.44], [0.162 * s, 0.93, 0.27], [0.137 * s, 0.85, 0.03], [0.158 * s, 0.85, -0.26], [0.146 * s, 0.92, -0.52], [0.09 * s, 0.995, -0.79], [0.03 * s, 1.06, -1.0]]);
    line([[0.135 * s, 0.72, 0.24], [0.128 * s, 0.66, 0.02], [0.13 * s, 0.7, -0.24]], 0.008);
    b.loft([{ c: [0.15 * s, 0.83, 0.38], w: 0.018, u: 0.05, bones: f }, { c: [0.17 * s, 0.76, 0.22], w: 0.02, u: 0.1, bones: f }, { c: [0.15 * s, 0.68, 0.03], w: 0.018, u: 0.04, bones: f }], 5, 'accent');
    // Arms that hold the rims from the side
    b.loft([{ c: [0.12 * s, 0.78, 0.44], w: 0.022, u: 0.045, bones: [B.fork, 1] }, { c: [0.125 * s, 0.62, 0.5], w: 0.022, u: 0.04, bones: [B.fork, 1] }, { c: [0.115 * s, 0.36, 0.55], w: 0.02, u: 0.05, bones: [B.fork, 1] }, { c: [0.112 * s, 0.2, 0.62], w: 0.018, u: 0.025, bones: [B.fork, 1] }], 6, 'dark');
    b.loft([{ c: [0.12 * s, 0.56, -0.12], w: 0.022, u: 0.05, bones: [B.swing, 1] }, { c: [0.135 * s, 0.44, -0.34], w: 0.022, u: 0.05, bones: [B.swing, 1] }, { c: [0.13 * s, 0.3, -0.52], w: 0.02, u: 0.045, bones: [B.swing, 1] }, { c: [0.125 * s, 0.17, -0.62], w: 0.018, u: 0.02, bones: [B.swing, 1] }], 6, 'dark');
    b.box([0.2 * s, 0.445, -0.06], [0.08, 0.014, 0.045], B.frame, 'dark');
    tube(b, B.frame, 'neon', [[0.27 * s, 0.462, -0.1], [0.27 * s, 0.462, -0.02]], 0.008, 4);
  });
  // The battery hangs in the open, breathing
  b.box([0, 0.52, 0.02], [0.105, 0.115, 0.19], B.frame, 'dark');
  for (let i = 0; i < 5; i++) b.box([0, 0.44 + i * 0.04, 0.02], [0.109, 0.008, 0.15], B.frame, 'neon');
  guard(b, B.fork, 'body', FRONT, WHEEL + 0.035, 0.5, 2.5, 0.1, 0.016, 8);
  guard(b, B.fork, 'neon', FRONT, WHEEL + 0.053, 0.6, 2.4, 0.014, 0.007, 8);
  guard(b, B.swing, 'body', REAR, WHEEL + 0.035, 0.7, 2.2, 0.115, 0.016, 8);
  // One bar of light in front, one behind
  b.loft([{ c: [0, 1.0, 0.44], w: 0.07, u: 0.05, bones: [B.fork, 1] }, { c: [0, 0.99, 0.56], w: 0.13, u: 0.045, bones: [B.fork, 1] }, { c: [0, 0.95, 0.66], w: 0.1, u: 0.02, bones: [B.fork, 1] }], 8, 'body');
  b.box([0, 0.965, 0.655], [0.105, 0.011, 0.02], B.fork, 'lamp');
  b.box([0, 1.045, -0.985], [0.06, 0.01, 0.02], B.frame, 'tail');
  bars(b, 'dark', [0, 1.03, 0.45]);
}

const ROD = 0.125; // how far out the rods run
const PIN = 0.13; // how far from the axle they hold the wheel
const VALVE: V3 = [0, 0.47, 0.2]; // where the piston comes out
function steam(b: Builder): void {
  for (const w of [B.wheelR, B.wheelF]) {
    const c = w === B.wheelR ? REAR : FRONT;
    hoop(b, w, 'tyre', c, WHEEL - 0.03, 0.03, 24);
    b.shape(new THREE.CylinderGeometry(WHEEL - 0.045, WHEEL - 0.045, 0.075, 24, 1, true).rotateZ(Math.PI / 2).translate(...c), w, 'rim');
    both((s) => hoop(b, w, 'rim', [0.035 * s, c[1], c[2]], WHEEL - 0.065, 0.018, 24));
    for (let k = 0; k < 10; k++) b.shape(new THREE.BoxGeometry(0.03, 0.28, 0.022).translate(0, 0.15, 0).rotateX((k / 10) * Math.PI * 2).translate(...c), w, 'spoke');
    drum(b, w, 'brass', c, 0.06, 0.075, 10);
    if (w === B.wheelF) continue;
    // Weights opposite the pins
    both((s) => {
      const a = s > 0 ? 0 : Math.PI / 2;
      drum(b, w, 'chrome', [ROD * s, c[1] + Math.sin(a) * PIN, c[2] + Math.cos(a) * PIN], 0.024, 0.035, 8);
      b.shape(new THREE.BoxGeometry(0.03, 0.2, 0.09).translate(0.055 * s, -0.2, 0).rotateX(Math.PI / 2 - a).rotateX(0).translate(...c), w, 'rim');
    });
  }
  const f = [B.frame, 1];
  // Boiler with brass bands, chimney, dome and whistle
  bell(b, B.frame, 'body', [0, 0.85, 0.24], 0.145, 0.145, 0.56, 14);
  bell(b, B.frame, 'dark', [0, 0.85, 0.57], 0.152, 0.152, 0.12, 14);
  bell(b, B.frame, 'dark', [0, 0.85, 0.645], 0.135, 0.105, 0.035, 14);
  bell(b, B.frame, 'brass', [0, 0.85, 0.67], 0.03, 0.03, 0.03, 8);
  for (const z of [0.0, 0.16, 0.32, 0.5]) hoop(b, B.frame, 'brass', [0, 0.85, z], 0.147, 0.011, 16, 0);
  tube(b, B.frame, 'dark', [[0, 0.98, 0.57], [0, 1.2, 0.57]], [0.05, 0.045], 10);
  tube(b, B.frame, 'dark', [[0, 1.2, 0.57], [0, 1.31, 0.57]], [0.045, 0.085], 10);
  hoop(b, B.frame, 'brass', [0, 1.315, 0.57], 0.082, 0.014, 12, 0, Math.PI / 2);
  ball(b, B.frame, 'brass', [0, 0.99, 0.27], [0.062, 0.085, 0.062]);
  tube(b, B.frame, 'brass', [[0.03, 0.98, 0.12], [0.03, 1.08, 0.12]], [0.014, 0.018]);
  // The fire under you, and coal behind
  b.box([0, 0.72, -0.12], [0.13, 0.2, 0.12], B.frame, 'dark');
  both((s) => {
    b.box([0.131 * s, 0.72, -0.12], [0.004, 0.06, 0.07], B.frame, 'fire');
    for (let i = 0; i < 3; i++) b.box([0.136 * s, 0.68 + i * 0.04, -0.12], [0.004, 0.006, 0.074], B.frame, 'dark');
    tube(b, B.frame, 'brass', [[0.15 * s, 0.93, 0.52], [0.155 * s, 0.93, 0.02], [0.14 * s, 0.8, -0.06]], 0.011, 5);
    // Cylinders, and the slides the pistons run in
    bell(b, B.frame, 'body', [ROD * s, VALVE[1], 0.3], 0.062, 0.062, 0.2, 10);
    bell(b, B.frame, 'brass', [ROD * s, VALVE[1], 0.405], 0.05, 0.045, 0.02, 10);
    bell(b, B.frame, 'brass', [ROD * s, VALVE[1], 0.19], 0.066, 0.066, 0.02, 10);
    tube(b, B.frame, 'dark', [[0.09 * s, 0.6, 0.4], [0.09 * s, 0.6, -0.4], [0.1 * s, 0.4, -0.74]], 0.022);
    tube(b, B.frame, 'dark', [[ROD * s, 0.56, 0.3], [0.12 * s, 0.74, 0.32]], 0.03);
    tube(b, B.fork, 'chrome', [[0.075 * s, 0.98, 0.45], [0.08 * s, 0.72, 0.68]], 0.02);
    tube(b, B.fork, 'dark', [[0.08 * s, 0.72, 0.68], [0.085 * s, WHEEL, 0.76]], 0.03);
  });
  b.loft([{ c: [0, 0.97, -0.02], w: 0.09, u: 0.035, bones: f }, { c: [0, 0.98, -0.28], w: 0.12, u: 0.045, bones: f }, { c: [0, 1.01, -0.46], w: 0.1, u: 0.035, bones: f }], 7, 'seat');
  b.box([0, 0.9, -0.76], [0.17, 0.12, 0.22], B.frame, 'body');
  b.box([0, 0.9, -0.76], [0.174, 0.022, 0.224], B.frame, 'accent');
  b.box([0, 1.02, -0.76], [0.182, 0.014, 0.232], B.frame, 'brass');
  for (let i = 0; i < 16; i++) {
    const [x, z] = [((i * 0.618) % 1) * 0.28 - 0.14, -0.76 + (((i * 0.383) % 1) - 0.5) * 0.36];
    const r = 0.045 + ((i * 0.77) % 1) * 0.025;
    ball(b, B.frame, i % 5 === 0 ? 'fire' : 'own1', [x, 1.045 + (0.02 - (x * x + (z + 0.76) ** 2)) * 1.6, z], [r, r, r], 0);
  }
  both((s) => ball(b, B.frame, 'tail', [0.13 * s, 0.9, -0.99], [0.03, 0.03, 0.02], 0));
  // The lamp up front, and the shovel that clears the track
  bell(b, B.fork, 'brass', [0, 1.06, 0.74], 0.06, 0.08, 0.1, 10);
  bell(b, B.fork, 'lamp', [0, 1.06, 0.796], 0.066, 0.06, 0.014, 10);
  tube(b, B.fork, 'brass', [[0, 1.02, 0.44], [0, 1.0, 0.72]], 0.016);
  guard(b, B.fork, 'accent', FRONT, WHEEL + 0.03, 0.3, 2.3, 0.06, 0.012, 7);
  for (let i = -3; i <= 3; i++) tube(b, B.fork, 'accent', [[i * 0.02, 0.46, 1.16], [i * 0.062, 0.16, 1.26 - Math.abs(i) * 0.035]], 0.014, 5);
  tube(b, B.fork, 'accent', [[-0.19, 0.16, 1.155], [0, 0.16, 1.27], [0.19, 0.16, 1.155]], 0.016, 5);
  both((s) => tube(b, B.fork, 'dark', [[0.085 * s, WHEEL, 0.76], [0.09 * s, 0.4, 1.12], [0.03 * s, 0.46, 1.16]], 0.013, 5));
  // The rods lie on bones of their own, pointing ahead
  both((s) => {
    const bone = s > 0 ? X : X + 1;
    const p = steamRest[s > 0 ? 0 : 1];
    b.box([p[0], p[1], p[2] + 0.31], [0.012, 0.022, 0.31], bone, 'chrome');
    drum(b, bone, 'brass', p, 0.036, 0.018, 10);
    drum(b, bone, 'brass', [p[0], p[1], p[2] + 0.62], 0.03, 0.018, 8);
    const q = steamRest[s > 0 ? 2 : 3];
    tube(b, s > 0 ? X + 2 : X + 3, 'chrome', [[q[0], q[1], q[2]], [q[0], q[1], q[2] + 0.3]], 0.014);
    b.box([q[0], q[1], q[2]], [0.022, 0.032, 0.03], s > 0 ? X + 2 : X + 3, 'chrome');
  });
  bars(b, 'brass', [0, 1.05, 0.45]);
  pegs(b);
}
const LONG = 0.62; // a rod from one end to the other
const steamRest: V3[] = [[ROD, 0.36, -0.59], [-ROD, 0.49, -0.72], [ROD, 0.47, 0.02], [-ROD, 0.47, -0.1]];

// --- Mythic ---
/** Where the dragon's own bones are: jaw, both halves of each wing, three pieces of tail. */
const dragonRest: V3[] = [[0, 1.155, 0.9], [0.13, 1.0, -0.42], [0.55, 1.34, -0.62], [-0.13, 1.0, -0.42], [-0.55, 1.34, -0.62], [0, 0.95, -0.84], [0, 1.04, -1.16], [0, 1.2, -1.45]];
const JAW = X;
const WING = (s: 1 | -1): [number, number] => (s > 0 ? [X + 1, X + 2] : [X + 3, X + 4]);
const TAIL = [X + 5, X + 6, X + 7];
function dragon(b: Builder): void {
  // Wheels with claws for spokes, thorns for tread, and a fire inside
  for (const w of [B.wheelR, B.wheelF]) {
    const c = w === B.wheelR ? REAR : FRONT;
    const wide = w === B.wheelR ? 0.085 : 0.07;
    hoop(b, w, 'tyre', c, WHEEL - wide, wide, 18);
    hoop(b, w, 'rim', c, WHEEL - wide * 2, 0.026, 18);
    hoop(b, w, 'fire', c, 0.1, 0.014, 12);
    drum(b, w, 'own2', c, 0.055, 0.075, 8);
    for (let k = 0; k < 14; k++) for (const s of [1, -1]) b.shape(new THREE.ConeGeometry(0.026, 0.06, 4).rotateZ(-0.45 * s).translate(wide * 0.42 * s, WHEEL - 0.004, 0).rotateX(((k + (s > 0 ? 0 : 0.5)) / 14) * Math.PI * 2).translate(...c), w, 'tyre');
    for (let k = 0; k < 6; k++) {
      const p = (a: number, r: number): V3 => [0, c[1] + Math.sin(a) * r, c[2] + Math.cos(a) * r];
      const a = (k / 6) * Math.PI * 2;
      tube(b, w, 'spoke', [p(a, 0.04), p(a + 0.18, 0.11), p(a + 0.55, 0.17), p(a + 0.95, 0.205)], [0.028, 0.026, 0.018, 0.004], 5);
    }
  }
  const f = [B.frame, 1];
  const n = [B.fork, 1];
  // Body: a deep chest, a waist where your legs go, hips, and the root of the tail
  b.loft([
    { c: [0, 0.94, 0.5], w: 0.085, u: 0.08, bones: f }, { c: [0, 0.86, 0.38], w: 0.15, u: 0.14, d: 0.17, bones: f }, { c: [0, 0.8, 0.18], w: 0.155, u: 0.17, d: 0.22, bones: f }, { c: [0, 0.78, -0.06], w: 0.13, u: 0.17, d: 0.22, bones: f },
    { c: [0, 0.8, -0.32], w: 0.15, u: 0.17, d: 0.18, bones: f }, { c: [0, 0.86, -0.58], w: 0.13, u: 0.13, bones: f }, { c: [0, 0.94, -0.84], w: 0.08, u: 0.08, bones: [B.frame, 0.5, TAIL[0], 0.5] },
  ], 9, 'body');
  // Belly plates, one over the other
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const z = 0.44 - t * 0.72;
    const y = 0.72 - Math.sin(t * Math.PI) * 0.155;
    b.box([0, y, z], [0.1 + Math.sin(t * Math.PI) * 0.015, 0.018, 0.075], B.frame, 'accent', i < 3 ? 0.75 - i * 0.3 : -0.1 - (i - 3) * 0.13);
  }
  // Scales on the flanks
  both((s) => {
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      const z = 0.3 - i * 0.13 - (j % 2) * 0.065;
      const y = 0.9 - j * 0.09;
      const x = 0.128 + Math.sin(((0.44 - z) / 0.9) * Math.PI) * 0.014 + (j === 1 ? 0.018 : 0);
      fin(b, (i + j) % 3 ? 'body' : 'accent', [[x * s, y + 0.045, z + 0.02], [(x + 0.012) * s, y, z + 0.055], [(x + 0.03) * s, y - 0.045, z - 0.03], [(x + 0.012) * s, y, z - 0.05]], 0.012, B.frame);
    }
    // Front legs hold the wheel, hind legs push the other one
    b.loft([{ c: [0.12 * s, 0.93, 0.42], w: 0.05, u: 0.075, bones: n }, { c: [0.15 * s, 0.74, 0.47], w: 0.05, u: 0.06, bones: n }, { c: [0.15 * s, 0.6, 0.55], w: 0.036, u: 0.045, bones: n }, { c: [0.125 * s, 0.42, 0.71], w: 0.03, u: 0.036, bones: n }], 7, 'body');
    b.loft([{ c: [0.13 * s, 0.76, -0.26], w: 0.05, u: 0.12, bones: f }, { c: [0.155 * s, 0.58, -0.28], w: 0.052, u: 0.085, bones: f }, { c: [0.15 * s, 0.5, -0.42], w: 0.036, u: 0.05, bones: [B.swing, 1] }, { c: [0.13 * s, 0.4, -0.66], w: 0.03, u: 0.036, bones: [B.swing, 1] }], 7, 'body');
    for (const [bone, c] of [[B.fork, FRONT], [B.swing, REAR]] as const) for (let k = -1; k <= 1; k++) {
      tube(b, bone, 'own1', [[0.125 * s, c[1] + 0.04 + k * 0.02, c[2] - 0.03 + k * 0.045], [0.15 * s, c[1] - 0.01, c[2] + 0.035 + k * 0.055], [0.12 * s, c[1] - 0.06, c[2] + 0.05 + k * 0.06]], [0.02, 0.016, 0.003], 5);
    }
    tube(b, B.fork, 'own1', [[0.17 * s, 0.6, 0.52], [0.2 * s, 0.6, 0.44], [0.205 * s, 0.63, 0.36]], [0.02, 0.013, 0.002], 5);
  });
  // Neck and head turn with the bars
  b.loft([{ c: [0, 0.94, 0.44], w: 0.1, u: 0.12, bones: n }, { c: [0, 1.05, 0.58], w: 0.082, u: 0.095, bones: n }, { c: [0, 1.17, 0.7], w: 0.07, u: 0.08, bones: n }, { c: [0, 1.25, 0.8], w: 0.075, u: 0.075, bones: n }], 8, 'body');
  b.loft([{ c: [0, 1.245, 0.76], w: 0.07, u: 0.07, bones: n }, { c: [0, 1.255, 0.87], w: 0.112, u: 0.083, d: 0.07, bones: n }, { c: [0, 1.225, 0.99], w: 0.092, u: 0.066, d: 0.05, bones: n }, { c: [0, 1.195, 1.12], w: 0.06, u: 0.042, d: 0.034, bones: n }, { c: [0, 1.19, 1.24], w: 0.052, u: 0.044, d: 0.03, bones: n }, { c: [0, 1.175, 1.29], w: 0.026, u: 0.022, bones: n }], 8, 'body');
  b.loft([{ c: [0, 1.15, 0.86], w: 0.082, u: 0.034, bones: [JAW, 1] }, { c: [0, 1.135, 1.0], w: 0.07, u: 0.028, bones: [JAW, 1] }, { c: [0, 1.135, 1.14], w: 0.048, u: 0.02, bones: [JAW, 1] }, { c: [0, 1.14, 1.25], w: 0.026, u: 0.014, bones: [JAW, 1] }], 6, 'body');
  b.loft([{ c: [0, 1.166, 0.92], w: 0.04, u: 0.01, bones: [JAW, 1] }, { c: [0, 1.166, 1.08], w: 0.032, u: 0.01, bones: [JAW, 1] }, { c: [0, 1.172, 1.2], w: 0.012, u: 0.006, bones: [JAW, 1] }], 5, 'tail');
  tube(b, JAW, 'accent', [[0, 1.12, 1.18], [0, 1.05, 1.2], [0, 1.0, 1.17]], [0.022, 0.014, 0.002], 5);
  both((s) => {
    // Eyes that shine from under a heavy brow
    fin(b, 'fire', [[0.09 * s, 1.262, 0.99], [0.112 * s, 1.292, 0.925], [0.116 * s, 1.262, 0.905], [0.103 * s, 1.24, 0.95]], 0.022, B.fork);
    fin(b, 'dark', [[0.1 * s, 1.284, 0.952], [0.118 * s, 1.284, 0.938], [0.116 * s, 1.246, 0.93], [0.104 * s, 1.246, 0.944]], 0.026, B.fork);
    fin(b, 'accent', [[0.05 * s, 1.27, 1.05], [0.122 * s, 1.322, 0.9], [0.132 * s, 1.345, 0.82], [0.08 * s, 1.33, 0.86], [0.05 * s, 1.3, 0.96]], 0.022, B.fork);
    ball(b, B.fork, 'dark', [0.028 * s, 1.222, 1.262], [0.014, 0.01, 0.016], 0);
    // Horns, cheek thorns, and a frill
    tube(b, B.fork, 'own1', [[0.06 * s, 1.31, 0.83], [0.1 * s, 1.41, 0.74], [0.135 * s, 1.47, 0.6], [0.14 * s, 1.55, 0.48]], [0.034, 0.028, 0.019, 0.003], 7);
    tube(b, B.fork, 'own1', [[0.1 * s, 1.2, 0.83], [0.15 * s, 1.2, 0.74], [0.17 * s, 1.24, 0.65]], [0.022, 0.014, 0.002], 5);
    fin(b, 'accent', [[0.085 * s, 1.27, 0.78], [0.2 * s, 1.36, 0.64], [0.175 * s, 1.27, 0.66], [0.2 * s, 1.2, 0.62], [0.09 * s, 1.17, 0.76]], 0.01, B.fork);
    for (let i = 0; i < 5; i++) {
      const [z, y, x] = [1.24 - i * 0.062, 1.158 - (i > 2 ? 0 : 0.002 * i), 0.034 + i * 0.0115];
      b.shape(new THREE.ConeGeometry(0.0115, i === 0 ? 0.06 : 0.038, 4).rotateX(Math.PI).translate(x * s, y, z), B.fork, 'own1');
      if (i < 4) b.shape(new THREE.ConeGeometry(0.01, 0.034, 4).translate((x - 0.004) * s, 1.162, z - 0.03), JAW, 'own1');
    }
  });
  // Thorns down the neck
  for (let i = 0; i < 4; i++) {
    const [y, z] = [1.33 - i * 0.075, 0.72 - i * 0.075];
    fin(b, 'accent', [[0, y, z + 0.05], [0, y + 0.1 - i * 0.01, z - 0.06], [0, y - 0.05, z - 0.03]], 0.018, B.fork);
  }
  // The tail sways in three pieces and ends in a blade
  const [t1, t2, t3] = TAIL;
  b.loft([{ c: [0, 0.94, -0.82], w: 0.085, u: 0.085, bones: [B.frame, 0.4, t1, 0.6] }, { c: [0, 0.99, -1.0], w: 0.066, u: 0.066, bones: [t1, 1] }, { c: [0, 1.04, -1.16], w: 0.052, u: 0.052, bones: [t1, 0.5, t2, 0.5] }, { c: [0, 1.11, -1.32], w: 0.041, u: 0.041, bones: [t2, 1] }, { c: [0, 1.2, -1.45], w: 0.032, u: 0.032, bones: [t2, 0.5, t3, 0.5] }, { c: [0, 1.32, -1.58], w: 0.022, u: 0.022, bones: [t3, 1] }, { c: [0, 1.42, -1.65], w: 0.008, u: 0.008, bones: [t3, 1] }], 7, 'body');
  for (const [bone, y, z, h] of [[B.frame, 0.99, -0.66, 0.1], [t1, 1.03, -0.88, 0.1], [t1, 1.055, -1.04, 0.09], [t2, 1.1, -1.21, 0.08], [t2, 1.16, -1.36, 0.07]] as const) fin(b, 'accent', [[0, y - 0.02, z + 0.06], [0, y + h, z - 0.05], [0, y + 0.01, z - 0.07]], 0.016, bone);
  fin(b, 'accent', [[0, 1.33, -1.56], [0.1, 1.47, -1.64], [0, 1.66, -1.78], [-0.1, 1.47, -1.64]], 0.02, t3);
  // Wings: an arm, a hand of long fingers, and skin in between
  both((s) => {
    const [arm, hand] = WING(s);
    const at = (x: number, y: number, z: number): V3 => [x * s, y, z];
    const [root, elbow] = [at(0.13, 1.0, -0.42), at(0.55, 1.34, -0.62)];
    const tips = [at(1.22, 1.5, -0.5), at(1.18, 1.2, -0.98), at(0.86, 0.98, -1.22), at(0.5, 0.92, -1.2)];
    const heel = at(0.12, 0.9, -0.82);
    tube(b, arm, 'body', [root, at(0.33, 1.23, -0.46), elbow], [0.045, 0.038, 0.03], 6);
    tube(b, hand, 'own1', [elbow, at(0.58, 1.43, -0.52), at(0.6, 1.49, -0.45)], [0.018, 0.012, 0.002], 5);
    for (const t of tips.slice(0, 3)) {
      const bend = at(((elbow[0] + t[0]) / 2) * s, (elbow[1] + t[1]) / 2 + 0.07, (elbow[2] + t[2]) / 2);
      tube(b, hand, 'body', [elbow, bend, t], [0.022, 0.016, 0.004], 5);
    }
    const dip = (p: V3, q: V3): V3 => [(p[0] + q[0]) * 0.46 + elbow[0] * 0.08, (p[1] + q[1]) * 0.46 + elbow[1] * 0.08, (p[2] + q[2]) * 0.46 + elbow[2] * 0.08];
    const h = [hand, 1];
    for (let i = 0; i < 2; i++) fin(b, 'accent', [elbow, tips[i], dip(tips[i], tips[i + 1])], 0.009, [h, h, h]), fin(b, 'accent', [elbow, dip(tips[i], tips[i + 1]), tips[i + 1]], 0.009, [h, h, h]);
    const [half, a] = [[arm, 0.5, hand, 0.5], [arm, 1]];
    fin(b, 'accent', [elbow, tips[2], tips[3]], 0.009, [half, h, half]);
    fin(b, 'accent', [elbow, tips[3], heel], 0.009, [half, half, a]);
    fin(b, 'accent', [elbow, heel, root], 0.009, [half, a, a]);
  });
  // A saddle strapped on, and bars of bone
  b.loft([{ c: [0, 0.97, 0.06], w: 0.09, u: 0.045, bones: f }, { c: [0, 0.98, -0.12], w: 0.12, u: 0.04, bones: f }, { c: [0, 0.99, -0.38], w: 0.125, u: 0.05, bones: f }, { c: [0, 1.06, -0.52], w: 0.09, u: 0.035, bones: f }], 8, 'seat');
  hoop(b, B.frame, 'own3', [0, 0.79, 0.04], 0.178, 0.014, 14, 0);
  drum(b, B.frame, 'brass', [0.17, 0.72, 0.04], 0.022, 0.012, 8);
  drum(b, B.frame, 'brass', [-0.17, 0.72, 0.04], 0.022, 0.012, 8);
  both((s) => {
    tube(b, B.fork, 'own1', [[0.03 * s, 1.08, 0.5], [0.16 * s, 1.17, 0.45], [0.27 * s, HAND[1], HAND[2] + 0.01]], [0.026, 0.022, 0.018], 6);
    tube(b, B.fork, 'own3', [[0.27 * s, HAND[1], HAND[2]], [0.45 * s, HAND[1], HAND[2] - 0.01]], 0.023, 6);
    tube(b, B.fork, 'own1', [[0.45 * s, HAND[1], HAND[2] - 0.01], [0.52 * s, 1.2, 0.33], [0.55 * s, 1.27, 0.31]], [0.02, 0.014, 0.002], 5);
  });
  pegs(b);
}

// --- What moves ---
const [q1, q2] = [new THREE.Quaternion(), new THREE.Quaternion()];
const [v1, v2] = [new THREE.Vector3(), new THREE.Vector3()];
const E = new THREE.Euler();
/** Carries one of the bike's own bones along with another bone, turned a little. */
function carry(bones: THREE.Bone[], rest: V3[], i: number, parent: number, turn: THREE.Quaternion): void {
  const from = parent < X ? REST[parent] : rest[parent - X];
  const to = rest[i - X];
  bones[i].position.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).applyQuaternion(bones[parent].quaternion).add(bones[parent].position);
  bones[i].quaternion.copy(bones[parent].quaternion).multiply(turn);
}
const spin = (x: number, y = 0, z = 0): THREE.Quaternion => q2.setFromEuler(E.set(x, y, z, 'YXZ'));
const ease = (mem: Record<string, number>, key: string, want: number, rate: number, dt: number): number => (mem[key] = (mem[key] ?? want) + (want - (mem[key] ?? want)) * (1 - Math.exp(-rate * dt)));

export const MODELS: Record<string, Model> = {
  dirt: { build: dirt },
  scooter: { build: scooter },
  pushbike: {
    build: pushbike,
    rest: [[0, 0.46, -0.04]],
    pedals: true,
    live: (r, bones) => carry(bones, [[0, 0.46, -0.04]], X, B.frame, spin(r.crank)),
  },
  cafe: { build: cafe },
  chopper: { build: chopper },
  super: { build: superbike },
  moon: {
    build: moon,
    rest: [[0, 1.38, -0.8]],
    live: (r, bones) => carry(bones, [[0, 1.38, -0.8]], X, B.frame, spin(0, r.time * 0.9)),
  },
  volt: { build: volt },
  steam: {
    build: steam,
    rest: steamRest,
    puff: { bone: B.frame, at: [0, 1.34, 0.57], kind: 'smoke' },
    live: (_, bones) => {
      const frame = bones[B.frame];
      const wheel = bones[B.wheelR];
      q1.copy(frame.quaternion).invert();
      for (const s of [0, 1]) {
        const p = steamRest[s];
        // Where the wheel has the pin now, seen from the frame
        v1.set(p[0] - REAR[0], p[1] - REAR[1], p[2] - REAR[2]).applyQuaternion(wheel.quaternion).add(wheel.position);
        bones[X + s].position.copy(v1);
        v2.copy(v1).sub(frame.position).applyQuaternion(q1);
        const rise = VALVE[1] - REST[B.frame][1] - v2.y;
        const run = Math.sqrt(Math.max(0.01, LONG * LONG - rise * rise));
        bones[X + s].quaternion.copy(frame.quaternion).multiply(spin(-Math.atan2(rise, run)));
        // The slide only goes to and fro.
        bones[X + 2 + s].position.set(p[0], VALVE[1] - REST[B.frame][1], v2.z + run).applyQuaternion(frame.quaternion).add(frame.position);
        bones[X + 2 + s].quaternion.copy(frame.quaternion);
      }
    },
  },
  dragon: {
    build: dragon,
    rest: dragonRest,
    puff: { bone: B.fork, at: [0, 1.17, 1.32], kind: 'fire' },
    live: (r, bones, mem) => {
      const { dt, time } = r;
      const bite = ease(mem, 'jaw', r.boosting ? 0.62 : r.show ? 0.14 + Math.max(0, Math.sin(time * 0.7)) * 0.2 : r.air ? 0.3 : 0.06, 10, dt);
      carry(bones, dragonRest, JAW, B.fork, spin(bite));
      // On the ground the wings are folded back; in the air they open and beat.
      const open = ease(mem, 'open', r.show ? 0.85 : r.air ? 1 : r.boosting ? 0.45 : 0.08, r.air ? 9 : 6, dt);
      mem.beat = (mem.beat ?? 0) + dt * (r.show ? 1.7 : r.air ? 11 : 3);
      const beat = Math.sin(mem.beat) * (r.show ? 0.12 : 0.42) * open;
      const late = Math.sin(mem.beat - 0.9) * (r.show ? 0.14 : 0.45) * open;
      const shut = 1 - open;
      for (const s of [1, -1] as const) {
        const [arm, hand] = WING(s);
        carry(bones, dragonRest, arm, B.frame, spin(0, s * shut * 0.95, s * (beat + shut * 0.42)));
        carry(bones, dragonRest, hand, arm, spin(0, s * shut * 1.25, s * (late - shut * 0.25)));
      }
      const wag = 0.12 + Math.min(0.16, r.speed * 0.006);
      const pace = 1.6 + Math.min(4, r.speed * 0.12);
      mem.wag = (mem.wag ?? 0) + dt * pace;
      const lift = r.air ? -0.12 : 0;
      TAIL.forEach((t, i) => carry(bones, dragonRest, t, i ? TAIL[i - 1] : B.frame, spin(lift + Math.sin(mem.wag * 0.7 - i) * 0.06, Math.sin(mem.wag - i * 0.8) * wag, 0)));
    },
  },
};
/** How far a foot on the pedals is from where it rests, up and ahead: `k` is 0 for the left one. */
export const pedal = (crank: number, k: number): [number, number] => [-Math.sin(crank + k * Math.PI) * 0.1, Math.cos(crank + k * Math.PI) * 0.1 - 0.04 - FOOT[2]];
