import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { clamp, dcos, dsin, lerp, sampleCurve } from './dmath';
import type { SimInput } from './input';
import { DT, TUNING, TURN_CURVE } from './tuning';
import type { World } from './world';

export const enum Ev {
  Jump = 0,
  Land = 1, // value: impact
  Flip = 2, // value: whole flips landed, negative for front flips
  Sloppy = 3,
  Crash = 4,
  Smash = 5, // index: obstacle
  Bump = 6,
  Finish = 8,
  Splash = 9,
  Start = 10,
  Drown = 11, // landed in deep water: the run is over
  Merge = 12, // front flips and backflips in one jump. value: all of them together, index: how many went forwards
}

const TAU = 6.283185307179586;
const AXLE = 0.72; // half wheelbase
const STEP_UP = 0.5;
/** Suspension travel: this close to the ground still counts as riding on it. */
const TRAVEL = 0.32;
/** Steeper than this and it is a wall, not a roof: how much a surface faces sideways, 0..1. */
const STEEP = 0.8;
const PIT = -9; // below this there is no riding out
const MAX_EVENTS = 16;

const PROBE_R = 0.32;
const PROBE_BOTTOM = 0.38;
const PROBE_TOP = 1.6;
const probe = new RAPIER.Capsule((PROBE_TOP - PROBE_BOTTOM) / 2 - PROBE_R, PROBE_R);
const PROBE_Z = [0.65, -0.45];
/** The helmet reaches above the probe. Only ceilings mind: riding under something low doesn't knock anybody off. */
const HEAD_R = 0.2;
const HEAD_TOP = 2.08;
const head = new RAPIER.Ball(HEAD_R);
const NO_ROT = { x: 0, y: 0, z: 0, w: 1 };

/** Angle of a slope. Close enough to atan, and identical in every browser. */
export function slopeAngle(s: number): number {
  const a = s < 0 ? -s : s;
  const r = a <= 1 ? a / (1 + 0.28 * a * a) : 1.5707963267948966 - a / (a * a + 0.28);
  return s < 0 ? -r : r;
}

/** The whole bike as plain numbers: easy to copy, interpolate, record and compare. */
export class BikeState {
  x = 0;
  y = 0;
  z = 0;
  vx = 0; // horizontal velocity
  vy = 0;
  vz = 0;
  heading = 0; // 0 faces +Z, positive turns left
  yawVel = 0;
  speed = 0; // along the ground, or horizontal in the air
  pitch = 0; // never wrapped: a landed backflip leaves it one turn higher
  spin = 0;
  slope = 0;
  grounded = 1;
  airTime = 0;
  boost = 0; // tank
  boosting = 0;
  sliding = 0; // drift button held and biting
  drift = 0; // 0 full grip .. 1 fully loose
  steer = 0;
  crash = 0; // seconds since the crash that ended the run
  water = 0;
  flips = 0; // turns so far in this jump

  copy(o: BikeState): void {
    this.x = o.x;
    this.y = o.y;
    this.z = o.z;
    this.vx = o.vx;
    this.vy = o.vy;
    this.vz = o.vz;
    this.heading = o.heading;
    this.yawVel = o.yawVel;
    this.speed = o.speed;
    this.pitch = o.pitch;
    this.spin = o.spin;
    this.slope = o.slope;
    this.grounded = o.grounded;
    this.airTime = o.airTime;
    this.boost = o.boost;
    this.boosting = o.boosting;
    this.sliding = o.sliding;
    this.drift = o.drift;
    this.steer = o.steer;
    this.crash = o.crash;
    this.water = o.water;
    this.flips = o.flips;
  }

  blend(a: BikeState, b: BikeState, t: number): void {
    this.copy(b);
    this.x = lerp(a.x, b.x, t);
    this.y = lerp(a.y, b.y, t);
    this.z = lerp(a.z, b.z, t);
    this.vx = lerp(a.vx, b.vx, t);
    this.vy = lerp(a.vy, b.vy, t);
    this.vz = lerp(a.vz, b.vz, t);
    this.heading = lerp(a.heading, b.heading, t);
    this.yawVel = lerp(a.yawVel, b.yawVel, t);
    this.speed = lerp(a.speed, b.speed, t);
    this.pitch = lerp(a.pitch, b.pitch, t);
    this.slope = lerp(a.slope, b.slope, t);
    this.drift = lerp(a.drift, b.drift, t);
    this.boost = lerp(a.boost, b.boost, t);
  }
}

export class BikeSim {
  readonly s = new BikeState();
  /** Ticks on the clock. It starts with the first input and stops at the goal. */
  clock = 0;
  running = false;
  finished = false;
  /** In deep water. Nothing moves until `reset`. */
  drowned = false;
  /** Crashed. The run is over; the next one starts with `reset`. */
  wrecked = false;

  readonly evType = new Uint8Array(MAX_EVENTS);
  readonly evValue = new Float32Array(MAX_EVENTS);
  readonly evIndex = new Int32Array(MAX_EVENTS);
  evCount = 0;

  private wasJump = false;
  /** This jump so far: whether you went for a flip, and how many whole turns were made each way. */
  private tried = false;
  private backs = 0;
  private fronts = 0;
  /** Pitch where the turn being made began, and the furthest it has got. */
  private from = 0;
  private far = 0;
  private buffered = 0;
  private coyote = 0;
  private takeoffPitch = 0;
  private reverseHold = 0;
  private readonly contact = new RAPIER.ShapeContact(0, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  private readonly probePos = { x: 0, y: 0, z: 0 };

  constructor(readonly world: World) {
    this.reset();
  }

  reset(): void {
    const { spawn } = this.world.data;
    this.world.reset();
    this.s.copy(new BikeState());
    this.place(spawn.x, spawn.z, spawn.heading, spawn.y);
    this.clock = 0;
    this.running = this.finished = this.drowned = this.wrecked = false;
    this.evCount = 0;
    this.wasJump = this.tried = false;
    this.backs = this.fronts = 0;
    this.buffered = this.coyote = this.reverseHold = 0;
    this.takeoffPitch = this.from = this.far = this.s.pitch;
  }

  private place(x: number, z: number, heading: number, y = 1e4): void {
    const s = this.s;
    s.x = x;
    s.z = z;
    s.heading = heading;
    this.world.gather(x, z, 3);
    s.y = this.world.groundHeight(x, z, y + 1);
    s.vx = s.vy = s.vz = s.speed = s.yawVel = s.spin = s.slope = s.pitch = 0;
    s.grounded = 1;
    s.airTime = s.crash = s.sliding = s.drift = s.flips = 0;
  }

  private readonly after: SimInput = { steer: 0, throttle: 0, brake: 1, boost: false, drift: false, jump: false, flip: 0 };

  private emit(type: Ev, value: number, index = -1): void {
    if (this.evCount >= MAX_EVENTS) return;
    this.evType[this.evCount] = type;
    this.evValue[this.evCount] = value;
    this.evIndex[this.evCount++] = index;
  }

  step(input: SimInput): void {
    const s = this.s;
    this.evCount = 0;
    if (this.drowned) return;
    if (!this.running && !this.finished && (input.throttle > 0 || input.brake > 0 || input.boost || input.jump)) {
      this.running = true;
      this.emit(Ev.Start, 0);
    }
    if (this.running && s.crash === 0) this.clock++;
    if (this.finished) {
      // The run is over: roll to a stop, whatever is held down.
      this.after.steer = input.steer;
      this.after.brake = s.grounded && s.speed > 1 ? 1 : 0;
      const slow = 1 - 1.6 * DT;
      s.vx *= slow;
      s.vz *= slow;
      s.speed *= slow;
      input = this.after;
    }
    if (s.crash > 0) {
      s.crash += DT;
      return;
    }
    const before = this.pastGoal();
    this.steer(input);
    this.power(input);
    this.jump(input);
    if (!s.grounded) this.flip(input);
    this.move();
    if (s.crash > 0) return;
    this.collide();
    if (s.crash > 0) return;
    this.goal(before);
  }

  private steer(input: SimInput): void {
    const s = this.s;
    const T = TUNING;
    const pace = Math.abs(s.speed);
    s.steer = input.steer;
    // Drift: needs a bit of steering to break loose, then lasts as long as the button is held.
    s.sliding = s.grounded && input.drift && s.speed > T.driftMin && (s.sliding || Math.abs(input.steer) > 0.2) ? 1 : 0;
    if (s.grounded) s.drift += (s.sliding - s.drift) * Math.min(1, (s.sliding ? 9 : 5) * DT);
    let rate = sampleCurve(TURN_CURVE, pace) * T.turnScale * Math.min(1, pace / 2);
    rate *= lerp(1, T.driftTurn, s.drift);
    if (!s.grounded) rate = T.airSteer;
    const target = -input.steer * rate * (s.speed < -0.2 ? -1 : 1);
    s.yawVel += (target - s.yawVel) * Math.min(1, T.turnResponse * DT);

    const fx = dsin(s.heading);
    const fz = dcos(s.heading);
    let u = s.vx * fx + s.vz * fz;
    let w = -s.vx * fz + s.vz * fx;
    const turn = s.yawVel * DT;
    s.heading += turn;
    if (s.grounded) {
      const before = u * u + w * w;
      w -= w * Math.min(1, lerp(T.grip, T.driftGrip, s.drift) * DT);
      // Plain tyres scrub sideways speed away. In a drift most of it goes into the new direction.
      const kept = Math.sqrt(Math.max(0, before - w * w));
      if (u > 0) u += (kept - u) * T.driftKeep * s.drift;
      s.vx = u * fx - w * fz;
      s.vz = u * fz + w * fx;
    } else {
      // A little say over where you land.
      const c = dcos(turn);
      const n = dsin(turn);
      const vx = s.vx * c + s.vz * n;
      s.vz = s.vz * c - s.vx * n;
      s.vx = vx;
    }
  }

  /** Engine, brakes, boost and hills, all along the direction the bike points. */
  private power(input: SimInput): void {
    const s = this.s;
    const T = TUNING;
    const fx = dsin(s.heading);
    const fz = dcos(s.heading);
    const c = s.grounded ? 1 / Math.sqrt(1 + s.slope * s.slope) : 1;
    const w = -s.vx * fz + s.vz * fx;
    let u = (s.vx * fx + s.vz * fz) / c;

    s.boosting = input.boost && s.boost > 0 ? 1 : 0;
    if (s.boosting) s.boost = Math.max(0, s.boost - T.boostUse * DT);

    if (s.grounded) {
      const rough = this.world.surfaceAt(s.x, s.z) === 1 ? 1 : T.offroad;
      let top = T.maxSpeed * rough;
      if (s.water > 0.15) top = lerp(20, 7, clamp(s.water, 0, 1));
      if (input.brake > 0) {
        if (u > 0.1) {
          this.reverseHold = 0;
          u = Math.max(0, u - T.brake * input.brake * DT);
        } else if ((this.reverseHold += DT) > 0.15) u = Math.max(-6 * input.brake, u - 12 * DT);
      } else {
        this.reverseHold = 0;
        const want = Math.max(input.throttle, s.boosting) * top;
        // Sliding sideways counts too, or a drift would be faster than a straight.
        const pace = s.drift > 0.05 ? Math.sqrt(u * u + w * w) : u;
        if (pace < want) u = Math.min(want, u + lerp(T.accelLow, T.accelHigh, clamp(u / T.maxSpeed, 0, 1)) * DT);
        else if (!s.boosting && u > 0) u -= Math.min(pace - want, (input.throttle > 0 ? 2.5 + (pace - want) * 0.25 : T.coast + u * 0.12) * DT);
      }
      u -= T.gravityDown * T.hills * s.slope * c * DT;
    } else if (input.throttle > 0 && u < 6) {
      u += 9 * DT; // a standing hop still carries you over
    }
    if (s.boosting && u < T.boostSpeed) u = Math.min(T.boostSpeed, u + T.boostAccel * DT);

    s.speed = u;
    s.vx = u * c * fx - w * fz;
    s.vz = u * c * fz + w * fx;
  }

  private jump(input: SimInput): void {
    const s = this.s;
    const T = TUNING;
    this.buffered = Math.max(0, this.buffered - DT);
    this.coyote = s.grounded ? T.coyoteTime : Math.max(0, this.coyote - DT);
    if (input.jump && !this.wasJump) this.buffered = T.jumpBuffer;
    this.wasJump = input.jump;

    // The whole jump, the moment you press. Pressing slightly early or late still counts.
    if (this.buffered > 0 && this.coyote > 0) {
      this.buffered = this.coyote = 0;
      const v2 = 2 * T.gravityUp * T.jumpHeight;
      const up = Math.max(0, s.vy);
      // Adding a jump to a ramp helps, without stacking into a moon launch.
      s.vy = Math.sqrt(v2 + up * up);
      if (s.grounded) this.leave();
      this.emit(Ev.Jump, 1);
    }
  }

  private leave(): void {
    const s = this.s;
    s.grounded = 0;
    s.airTime = 0;
    s.spin = 0;
    s.flips = 0;
    this.takeoffPitch = this.from = this.far = s.pitch;
    this.tried = false;
    this.backs = this.fronts = 0;
  }

  /** Spins for as long as a flip is held. Let go and the bike finishes the turn or settles back, whichever is nearer. */
  private flip(input: SimInput): void {
    const s = this.s;
    const T = TUNING;
    const dir = input.flip;
    if (dir !== 0) {
      this.tried = true;
      s.spin = clamp(s.spin + dir * T.spinAccel * DT, -T.spinMax, T.spinMax);
    } else {
      const flat = slopeAngle(clamp(s.vy / Math.max(24, Math.abs(s.speed)), -0.7, 0.7));
      const turns = Math.floor((s.pitch - flat) / TAU + 0.5);
      const err = flat + turns * TAU - s.pitch;
      const want = clamp(err * 5, -T.levelRate, T.levelRate);
      s.spin += (want - s.spin) * Math.min(1, 10 * DT);
    }
    s.pitch += s.spin * DT;
    s.flips = (s.pitch - this.takeoffPitch) / TAU;
    // Turning round for good, not just settling back a little: what was made so far is counted, and the other way starts from here.
    const way = this.far - this.from;
    if (way === 0 ? s.pitch !== this.far : way > 0 === s.pitch > this.far) this.far = s.pitch;
    else if (Math.abs(s.pitch - this.far) > 1.5) this.tally(this.far);
  }

  /** Counts the whole turns made since the bike last changed its mind. */
  private tally(to: number): void {
    const n = Math.floor((Math.abs(to - this.from) + 1.1) / TAU);
    if (to > this.from) this.backs += n;
    else this.fronts += n;
    this.from = to;
    this.far = this.s.pitch;
  }

  private move(): void {
    const s = this.s;
    const T = TUNING;
    const { world } = this;
    const fx = dsin(s.heading);
    const fz = dcos(s.heading);
    let nx = s.x + s.vx * DT;
    let nz = s.z + s.vz * DT;

    // Ground too steep to climb acts as a wall.
    const ahead = s.speed >= 0 ? 0.7 : -0.7;
    const up = s.y + 1.2;
    const here = world.landHeight(nx, nz, up);
    const front = world.landHeight(nx + fx * ahead, nz + fz * ahead, up);
    if (front - here > 0.7 * 1.5 && front > s.y + 0.7) {
      let gx = world.landHeight(nx + 0.7, nz, up) - world.landHeight(nx - 0.7, nz, up);
      let gz = world.landHeight(nx, nz + 0.7, up) - world.landHeight(nx, nz - 0.7, up);
      const len = Math.sqrt(gx * gx + gz * gz);
      if (len > 0.001) {
        gx /= len;
        gz /= len;
        this.hit(-gx, -gz);
        if (s.crash > 0) return;
        nx = s.x + s.vx * DT;
        nz = s.z + s.vz * DT;
      }
    }
    const edge = world.half - 4;
    if (nx > edge || nx < -edge) s.vx = 0;
    if (nz > edge || nz < -edge) s.vz = 0;
    s.x = clamp(nx, -edge, edge);
    s.z = clamp(nz, -edge, edge);

    world.gather(s.x, s.z, 2.5);
    const reach = s.y + STEP_UP;
    const hc = world.groundHeight(s.x, s.z, reach);
    const hf = world.groundHeight(s.x + fx * AXLE, s.z + fz * AXLE, reach + 0.4);
    const hr = world.groundHeight(s.x - fx * AXLE, s.z - fz * AXLE, reach + 0.4);
    const ground = Math.max(hc, (hf + hr) / 2);
    const slope = clamp((clamp(hf, hc - 1.1, hc + 1.1) - clamp(hr, hc - 1.1, hc + 1.1)) / (2 * AXLE), -1.5, 1.5);

    if (s.grounded) {
      s.slope += (slope - s.slope) * Math.min(1, 26 * DT);
      const along = s.speed * s.slope / Math.sqrt(1 + s.slope * s.slope);
      // Real ballistics with a bit of suspension: crests and ramps throw you, bumps don't.
      s.vy -= 34 * DT;
      s.y += s.vy * DT;
      if (s.y <= ground) {
        s.y = ground;
        s.vy = Math.max(s.vy, along);
      } else if (s.y - ground > TRAVEL) {
        this.leave();
        return;
      }
      const lie = slopeAngle(s.slope);
      const turns = Math.floor((s.pitch - lie) / TAU + 0.5);
      s.pitch += (lie + turns * TAU - s.pitch) * Math.min(1, 22 * DT);
      s.spin = 0;
    } else {
      s.airTime += DT;
      s.vy -= (s.vy > 0 ? T.gravityUp : T.gravityDown) * DT;
      s.y += s.vy * DT;
      if (s.y <= ground && s.vy <= s.speed * slope + 1) this.land(ground, slope);
    }
    if (s.crash > 0) return;
    const depth = world.waterDepth(s.x, s.z, s.y);
    if (depth > 0.15 && s.water <= 0.15) this.emit(Ev.Splash, clamp(Math.abs(s.speed) / 25, 0.2, 1));
    s.water = depth;
    if (depth > 0.6 && !this.drowned) {
      this.drowned = true;
      this.running = false;
      s.boosting = s.sliding = s.drift = 0;
      this.emit(Ev.Drown, 0);
    }
    if (s.y < PIT) this.wreck();
  }

  private land(ground: number, slope: number): void {
    const s = this.s;
    const T = TUNING;
    const lie = slopeAngle(slope);
    const turns = Math.floor((s.pitch - lie) / TAU + 0.5);
    const off = Math.abs(s.pitch - lie - turns * TAU);
    const c = 1 / Math.sqrt(1 + slope * slope);
    const impact = Math.max(0, s.speed * slope - s.vy) * c;
    const air = s.airTime;
    s.y = ground;
    // Coming down crooked only counts against you if you went for a flip.
    if (off > T.crashLanding && this.tried && !this.finished) {
      this.wreck();
      return;
    }
    // Landing on a downslope turns the fall into speed.
    const w = -s.vx * dcos(s.heading) + s.vz * dsin(s.heading);
    let u = s.speed * c + s.vy * slope * c;
    s.grounded = 1;
    s.slope = slope;
    s.spin = 0;
    s.airTime = 0;
    if (air > 0.15) this.emit(Ev.Land, impact);

    this.tally(s.pitch);
    // One of each doesn't cancel out: it is a merge flip, and pays like a double.
    const merged = this.backs > 0 && this.fronts > 0;
    const net = turns - Math.floor(this.takeoffPitch / TAU + 0.5);
    const count = merged ? this.backs + this.fronts : Math.abs(net);
    if (off > T.cleanLanding && this.tried) {
      u *= 0.7;
      this.emit(Ev.Sloppy, off);
    } else if (count > 0) {
      // Each extra flip in one jump is worth more than the last.
      const worth = count * (1 + (count - 1) * 0.5);
      s.boost = Math.min(1, s.boost + T.flipBoost * worth);
      u = Math.min(T.boostSpeed, u + T.flipKick * worth);
      if (merged) this.emit(Ev.Merge, count, this.fronts);
      else this.emit(Ev.Flip, net);
    }
    s.flips = 0;
    s.speed = u;
    s.vy = u * slope * c;
    const fx = dsin(s.heading);
    const fz = dcos(s.heading);
    s.vx = u * c * fx - w * fz;
    s.vz = u * c * fz + w * fx;
  }

  private hit(nx: number, nz: number): void {
    const s = this.s;
    const vn = s.vx * nx + s.vz * nz;
    if (vn >= 0) return;
    if (vn < -TUNING.crashSpeed && !this.finished) {
      this.wreck();
      return;
    }
    s.vx -= nx * vn * 1.2;
    s.vz -= nz * vn * 1.2;
    s.speed = s.vx * dsin(s.heading) + s.vz * dcos(s.heading);
    if (vn < -3) this.emit(Ev.Bump, -vn);
  }

  private wreck(): void {
    const s = this.s;
    s.crash = DT;
    this.wrecked = true;
    this.running = false;
    s.boosting = s.sliding = s.drift = 0;
    this.buffered = 0;
    this.emit(Ev.Crash, Math.sqrt(s.vx * s.vx + s.vz * s.vz + s.vy * s.vy));
  }

  private collide(): void {
    const s = this.s;
    const { world } = this;
    const { obstacles } = world.data;
    const fx = dsin(s.heading);
    const fz = dcos(s.heading);
    const bottom = s.y + PROBE_BOTTOM;
    for (let k = 0; k < world.nearCount; k++) {
      const i = world.near[k];
      if (world.broken[i]) continue;
      const o = obstacles[i];
      if (!world.close(i, s.x, s.z, PROBE_Z[0] + PROBE_R + 0.05, bottom, s.y + (s.grounded ? PROBE_TOP : HEAD_TOP))) continue;
      const tilted = o.pitch !== 0 || !!o.roll || o.kind === 'hull' || o.kind === 'rock';
      const pos = this.probePos;
      if (!s.grounded && !o.breakable && o.kind !== 'tree' && o.kind !== 'post') {
        pos.x = s.x;
        pos.y = s.y + HEAD_TOP - HEAD_R;
        pos.z = s.z;
        const c = world.collider(i).contactShape(head, pos, NO_ROT, 0, this.contact);
        if (c && c.distance < 0 && c.normal1.y < -0.7) {
          s.y += c.distance;
          s.vy = Math.min(s.vy, 0);
        }
      }
      for (let p = 0; p < 2; p++) {
        pos.x = s.x + fx * PROBE_Z[p];
        pos.y = s.y + (PROBE_BOTTOM + PROBE_TOP) / 2;
        pos.z = s.z + fz * PROBE_Z[p];
        const c = world.collider(i).contactShape(probe, pos, NO_ROT, 0, this.contact);
        if (!c || c.distance >= 0) continue;
        if (o.breakable) {
          world.broken[i] = 1;
          this.emit(Ev.Smash, Math.abs(s.speed), i);
          const keep = s.grounded ? 0.82 : 0.94;
          s.vx *= keep;
          s.vz *= keep;
          s.speed *= keep;
          break;
        }
        // Clipping the top of something solid: bounce over it rather than stop dead.
        if (!s.grounded && o.kind !== 'tree' && o.kind !== 'post') {
          const over = ((tilted ? world.topAt(i, pos.x, pos.z, s.y + PROBE_TOP) : null) ?? world.topOf(i)) - bottom;
          if (over > 0 && over < 0.35) {
            s.y += over + 0.01;
            s.vy = Math.max(s.vy, 1.5);
            break;
          }
        }
        let nx = c.normal1.x;
        let nz = c.normal1.z;
        const len = Math.sqrt(nx * nx + nz * nz);
        if (c.normal1.y < -0.7 && !(s.grounded && len > 0.3)) {
          // Head against a ceiling: the jump ends here.
          s.y += c.distance;
          s.vy = Math.min(s.vy, 0);
          break;
        }
        if (c.normal1.y > 0 && len < (tilted ? STEEP : 0.3)) continue; // resting on top
        nx /= len;
        nz /= len;
        s.x -= nx * c.distance;
        s.z -= nz * c.distance;
        this.hit(nx, nz);
        if (s.crash > 0) return;
      }
    }
  }

  /** Metres past the finish line, below zero before it. */
  private pastGoal(): number {
    const g = this.world.data.goal;
    return g ? (this.s.x - g.x) * dsin(g.heading) + (this.s.z - g.z) * dcos(g.heading) : -1;
  }

  /** Through the arch, from either side: not over it, not round it, and not just near it. `before` is `pastGoal` a tick ago. */
  private goal(before: number): void {
    const g = this.world.data.goal;
    if (!this.running || !g || before < 0 === this.pastGoal() < 0) return;
    const s = this.s;
    const side = (s.x - g.x) * dcos(g.heading) - (s.z - g.z) * dsin(g.heading);
    if (Math.abs(side) > g.half || s.y > g.y + g.high || s.y < g.y - 3) return;
    this.running = false;
    this.finished = true;
    this.emit(Ev.Finish, this.clock);
  }
}
