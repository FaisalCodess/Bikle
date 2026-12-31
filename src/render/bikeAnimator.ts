import * as THREE from 'three';
import type { BikeState } from '../sim/bike';
import { clamp } from '../sim/dmath';
import { pedal } from './bikes';
import { B, BONE_COUNT, FOOT, FRONT, HAND, REAR, REST, WHEEL } from './skeleton';
import { Limb, approach, spring, type Spring } from './ik';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const mirror = (p: readonly number[]): number[] => [-p[0], p[1], p[2]];

/** Turns a simulation state into a pose, once per drawn frame. Purely visual. */
export class BikeAnimator {
  readonly P: THREE.Vector3[] = REST.map((p) => new THREE.Vector3(...p));
  readonly Q: THREE.Quaternion[] = REST.map(() => new THREE.Quaternion());
  rootY = 0;
  lean = 0;
  /** This bike has pedals, and how far they have gone round. */
  pedals = false;
  crank = 0;
  /** Where the back tyre meets the ground, relative to the bike's position. */
  readonly rear = new THREE.Vector3();

  private readonly arms = [new Limb(REST, B.armLU, B.armLF, HAND), new Limb(REST, B.armRU, B.armRF, mirror(HAND))];
  private readonly legs = [new Limb(REST, B.legLU, B.legLF, FOOT), new Limb(REST, B.legRU, B.legRF, mirror(FOOT))];
  private rollF = 0;
  private rollR = 0;
  private bar = 0;
  private slide = 0;
  private wheelie: Spring = { x: 0, v: 0 };
  private squat: Spring = { x: 0, v: 0 };
  private stand: Spring = { x: 0, v: 0 };
  private crouch: Spring = { x: 0, v: 0 };
  private lastSpeed = 0;
  private accel = 0;
  private fresh = true;
  private readonly boot = [0, 0];
  private fly = 0; // seconds since the crash
  private readonly throwV = new THREE.Vector3();
  private readonly throwP = new THREE.Vector3();
  private tumble = 0;

  constructor(private readonly ground: (x: number, z: number) => number) {}

  reset(): void {
    this.fresh = true;
    this.fly = 0;
  }
  landed(impact: number): void {
    this.squat.v -= Math.min(impact, 30) * 0.1;
    this.crouch.v += Math.min(impact, 30) * 0.12;
  }
  jumped(): void {
    this.squat.v += 1.1;
    this.stand.v += 1.6;
  }
  crashed(s: BikeState): void {
    this.fly = 0.0001;
    this.throwV.set(s.vx * 0.55, Math.max(4, s.vy * 0.3 + 6), s.vz * 0.55);
    this.throwP.set(0, 0, 0);
    this.tumble = 0;
  }

  private follow(i: number, parent: number, turn: THREE.Quaternion | null = null): void {
    v1.set(REST[i][0] - REST[parent][0], REST[i][1] - REST[parent][1], REST[i][2] - REST[parent][2]).applyQuaternion(this.Q[parent]);
    this.P[i].copy(this.P[parent]).add(v1);
    this.Q[i].copy(this.Q[parent]);
    if (turn) this.Q[i].multiply(turn);
  }
  private carried(out: THREE.Vector3, bone: number, x: number, y: number, z: number): THREE.Vector3 {
    return out.set(x - REST[bone][0], y - REST[bone][1], z - REST[bone][2]).applyQuaternion(this.Q[bone]).add(this.P[bone]);
  }

  update(s: BikeState, dt: number): void {
    dt = Math.min(dt, 0.05);
    const { P, Q } = this;
    if (this.fresh) {
      this.fresh = false;
      this.rootY = s.y;
      this.lastSpeed = s.speed;
      this.lean = this.bar = this.slide = 0;
    }
    const air = s.grounded ? 0 : 1;
    if (dt > 0) this.accel = approach(this.accel, clamp((s.speed - this.lastSpeed) / dt, -30, 30), 10, dt);
    this.lastSpeed = s.speed;
    this.rootY = air ? s.y : approach(this.rootY + s.vy * dt, s.y, 40, dt);

    const sideG = clamp((s.speed * s.yawVel) / 9.8, -4, 4);
    this.lean = approach(this.lean, air ? s.yawVel * 0.5 : clamp(Math.atan(sideG * 0.55), -0.85, 0.85), air ? 4 : 10, dt);
    this.slide = approach(this.slide, s.drift * clamp(s.yawVel * 0.16, -0.3, 0.3), 10, dt);
    this.bar = approach(this.bar, air ? s.steer * -0.35 : clamp(s.yawVel * 1.6, -1, 1) * clamp(1.1 - Math.abs(s.speed) / 34, 0.12, 0.6) - s.drift * clamp(s.yawVel * 0.5, -0.75, 0.75), 12, dt);
    const lift = spring(this.wheelie, air ? 0 : clamp(this.accel * 0.011, 0, 0.26) + (s.boosting ? 0.2 : 0), 2.4, 0.6, dt);
    const squat = clamp(spring(this.squat, air * 0.05, 4, 0.42, dt), -0.2, 0.08);

    // Whole bike: lean pivots on the tyres, flips pivot on the middle of the bike.
    const pitch = s.pitch + Math.max(0, lift);
    const wheelieUp = air ? 0 : Math.sin(Math.max(0, lift)) * 0.72;
    const spinY = air ? 0.62 : 0;
    // A crashed bike goes over the front once and ends up on its side.
    const tip = this.fly > 0 ? Math.min(1, this.fly / 0.65) : 0;
    Q[B.frame].setFromAxisAngle(Z, -this.lean - tip * 1.35).multiply(q1.setFromAxisAngle(Y, this.slide)).multiply(q1.setFromAxisAngle(X, -pitch + tip * Math.PI * 2));
    P[B.frame].set(REST[B.frame][0], REST[B.frame][1] - spinY + squat, REST[B.frame][2]).applyQuaternion(Q[B.frame]);
    P[B.frame].y += spinY + wheelieUp + Math.sin(tip * Math.PI) * 1.5 + tip * 0.15;

    q1.setFromAxisAngle(X, squat * 1.6);
    this.follow(B.swing, B.frame, q1);
    q1.setFromAxisAngle(FORK_AXIS, this.bar);
    this.follow(B.fork, B.frame, q1);

    const roll = (s.speed / WHEEL) * dt;
    this.rollF += roll;
    // Legs can't go as fast as an engine.
    if (this.pedals) this.crank += clamp(roll * 0.4, -14 * dt, 14 * dt);
    this.rollR += (s.boosting || (s.grounded && this.accel > 9) ? Math.max(roll, 60 * dt) : roll) * (1 + s.drift * 0.7);
    // Wheels stay on the ground while the body moves on its springs.
    const travel = air ? -0.05 : squat;
    this.carried(P[B.wheelR], B.frame, REAR[0], REAR[1] - travel, REAR[2]);
    Q[B.wheelR].copy(Q[B.frame]).multiply(q1.setFromAxisAngle(X, this.rollR));
    this.carried(P[B.wheelF], B.fork, FRONT[0], FRONT[1] - travel, FRONT[2]);
    Q[B.wheelF].copy(Q[B.fork]).multiply(q1.setFromAxisAngle(X, this.rollF));
    this.carried(this.rear, B.frame, 0, -travel, REAR[2]);

    if (this.fly > 0) this.thrown(s, dt);
    else this.rider(s, dt, air);
  }

  private rider(s: BikeState, dt: number, air: number): void {
    const { P, Q } = this;
    const fast = clamp(s.speed / 36, 0, 1.3);
    const tuck = air * clamp(Math.abs(s.spin) / 8, 0, 1);
    const up = spring(this.stand, air * 0.16 * (1 - tuck) + (s.grounded ? 0.05 * fast : 0), 4, 0.7, dt);
    const crouch = clamp(spring(this.crouch, 0, 3, 0.5, dt), -0.2, 0.5);
    // Forward at speed, back over the rear wheel for a backflip, over the bars for a front flip.
    const lean = 0.12 * fast + (s.boosting ? 0.12 : 0) + tuck * 0.35 * -Math.sign(s.spin) + crouch * 0.5;
    this.carried(P[B.pelvis], B.frame, 0, 1.12 + up - crouch * 0.12, -0.22 - air * 0.05 - (s.spin > 1 ? tuck * 0.12 : 0));
    // Hang off the inside of a turn a little.
    v1.set(this.lean * 0.14, 0, 0).applyQuaternion(Q[B.frame]);
    P[B.pelvis].add(v1);
    Q[B.pelvis].copy(Q[B.frame]).multiply(q1.setFromAxisAngle(X, lean * 0.5));
    P[B.torso].copy(P[B.pelvis]).add(v1.set(0, 0.08, 0.02).applyQuaternion(Q[B.pelvis]));
    Q[B.torso].copy(Q[B.frame]).multiply(q1.setFromAxisAngle(Z, this.lean * 0.3)).multiply(q1.setFromAxisAngle(X, lean));
    this.follow(B.head, B.torso, q1.setFromAxisAngle(X, -lean * 0.8 - 0.1).multiply(q2.setFromAxisAngle(Y, clamp(s.yawVel * 0.3, -0.5, 0.5))));
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const arm = this.arms[k];
      this.carried(v3, B.torso, REST[arm.a][0], REST[arm.a][1], REST[arm.a][2]);
      this.carried(v2, B.fork, HAND[0] * side, HAND[1], HAND[2]);
      arm.solve(v3, v2, v1.set(side, 0.42, -0.34).applyQuaternion(Q[B.frame]), P, Q);
      const leg = this.legs[k];
      this.carried(v3, B.pelvis, REST[leg.a][0], REST[leg.a][1], REST[leg.a][2]);
      // Inside boot comes off the peg and skims the ground in a drift.
      const out = s.drift * (this.lean * side > 0.05 ? 1 : 0);
      this.boot[k] = approach(this.boot[k], out, 9, dt);
      const b = this.boot[k];
      const [up, on] = this.pedals ? pedal(this.crank, k) : [0, 0];
      this.carried(v2, B.frame, FOOT[0] * side + b * 0.3 * side, FOOT[1] - b * 0.02 + up * (1 - b), FOOT[2] + b * 0.5 + on * (1 - b));
      leg.solve(v3, v2, v1.set(side * 0.55, 0.3, 1).applyQuaternion(Q[B.frame]), P, Q);
    }
  }

  /** The rider leaves the bike: a flailing arc, a bounce, a slide. */
  private thrown(s: BikeState, dt: number): void {
    const { P, Q } = this;
    this.fly += dt;
    this.throwV.y -= 22 * dt;
    this.throwP.addScaledVector(this.throwV, dt);
    const floor = this.ground(s.x + this.throwP.x, s.z + this.throwP.z) - this.rootY - 0.75;
    if (this.throwP.y < floor) {
      this.throwP.y = floor;
      this.throwV.y = Math.abs(this.throwV.y) * 0.35;
      this.throwV.x *= 0.6;
      this.throwV.z *= 0.6;
    }
    this.tumble += dt * (2 + this.throwV.length() * 0.45);
    const c = Math.cos(s.heading);
    const n = Math.sin(s.heading);
    P[B.pelvis].set(this.throwP.x * c - this.throwP.z * n, 1.1 + this.throwP.y, this.throwP.x * n + this.throwP.z * c);
    Q[B.pelvis].setFromAxisAngle(X, this.tumble).multiply(q1.setFromAxisAngle(Z, this.tumble * 0.35));
    this.follow(B.torso, B.pelvis, q1.setFromAxisAngle(X, Math.sin(this.fly * 11) * 0.4));
    this.follow(B.head, B.torso, q1.setFromAxisAngle(X, Math.sin(this.fly * 13) * 0.5));
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const w = Math.sin(this.fly * 17 + k * 2);
      const arm = this.arms[k];
      this.carried(v3, B.torso, REST[arm.a][0], REST[arm.a][1], REST[arm.a][2]);
      this.carried(v2, B.torso, 0.6 * side, 1.75 + w * 0.35, 0.1 - w * 0.3);
      arm.solve(v3, v2, v1.set(0, -0.3, -1).applyQuaternion(Q[B.torso]), P, Q);
      const leg = this.legs[k];
      this.carried(v3, B.pelvis, REST[leg.a][0], REST[leg.a][1], REST[leg.a][2]);
      this.carried(v2, B.pelvis, 0.32 * side, 0.45, -0.2 + w * 0.4 * side);
      leg.solve(v3, v2, v1.set(0, 0, 1).applyQuaternion(Q[B.pelvis]), P, Q);
    }
  }

  apply(bones: THREE.Bone[]): void {
    for (let i = 0; i < BONE_COUNT; i++) {
      bones[i].position.copy(this.P[i]);
      bones[i].quaternion.copy(this.Q[i]);
    }
  }
}
const q2 = new THREE.Quaternion();
const FORK_AXIS = new THREE.Vector3(0, 0.9, -0.42).normalize();
