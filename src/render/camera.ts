import * as THREE from 'three';
import { clamp, lerp } from '../sim/dmath';
import type { BikeState } from '../sim/bike';

const damp = (a: number, b: number, rate: number, dt: number): number => a + (b - a) * (1 - Math.exp(-rate * dt));

const [from, to] = [new THREE.Vector3(), new THREE.Vector3()];

export const CAMERA = { distance: 5.2, height: 2.4, fov: 64, fovGain: 26, follow: 6, shake: 1 };

/** Chase stays right behind the bike, whatever you do with the mouse or the stick. Free is turned by you and stays where you point it. */
export type CameraMode = 'chase' | 'free';

/** Trails the bike, and pulls back and widens with speed. */
export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.25, 1200);
  private yaw = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private mode: CameraMode = 'chase';
  /** On its way back behind the bike because you asked. */
  private homing = false;
  /** 0 is the chase camera and 1 the free one, so that switching glides. */
  private loose = 0;
  /** How much of the distance to the bike is free of walls. */
  private room = 1;
  private y = 0;
  private lead = 0;
  private pace = 0;
  private roll = 0;
  private shake = 0;
  private time = 0;
  private push = 0;
  private fresh = true;

  reset(): void {
    this.fresh = true;
    this.lookYaw = this.lookPitch = this.shake = 0;
    this.homing = false;
    this.room = 1;
  }
  kick(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }
  look(dYaw: number, dPitch: number): void {
    if (this.mode === 'chase' || (dYaw === 0 && dPitch === 0)) return;
    this.homing = false;
    this.lookYaw += dYaw;
    this.lookPitch = clamp(this.lookPitch + dPitch, -0.45, 1.2);
  }
  recentre(): void {
    this.homing = true;
    this.lookYaw -= Math.round(this.lookYaw / (Math.PI * 2)) * Math.PI * 2;
  }

  /** `clear` says how far the camera can get from the bike before something is in the way. */
  update(s: BikeState, dt: number, ground: (x: number, z: number) => number, mode: CameraMode, clear: (from: THREE.Vector3, to: THREE.Vector3) => number): void {
    if (mode !== this.mode) {
      this.mode = mode;
      if (mode === 'chase') this.recentre();
    }
    const free = mode === 'free';
    this.loose = damp(this.loose, free ? 1 : 0, 5, dt);
    this.time += dt;
    const speed = Math.max(0, s.speed);
    const fast = clamp(speed / 40, 0, 1.2);
    if (this.fresh) {
      this.fresh = false;
      this.yaw = s.heading;
      this.y = s.y;
      this.pace = fast;
      this.lead = 0;
    }
    // Follow where the bike is travelling, leaning towards where it is turning.
    const want = s.heading + clamp(s.yawVel * 0.12, -0.22, 0.22);
    const before = this.yaw;
    this.yaw = damp(this.yaw, want, CAMERA.follow * lerp(0.8, 1.15, fast), dt);
    // The free camera doesn't turn with the bike.
    if (free && !this.homing) this.lookYaw -= this.yaw - before;
    this.y = damp(this.y, s.y, s.grounded ? 14 : s.vy > 0 ? 9 : 14, dt);
    this.pace = damp(this.pace, fast, 2.4, dt);
    this.lead = damp(this.lead, s.yawVel, 3, dt);
    this.roll = damp(this.roll, free ? 0 : clamp(s.yawVel * fast * 0.045, -0.04, 0.04), 4, dt);
    this.shake = damp(this.shake, 0, 7, dt);

    if (this.homing || !free) {
      if (Math.abs(this.lookYaw) > Math.PI) this.recentre();
      this.lookYaw = damp(this.lookYaw, 0, 7, dt);
      this.lookPitch = damp(this.lookPitch, 0, 7, dt);
      if (Math.abs(this.lookYaw) + Math.abs(this.lookPitch) < 0.01) this.homing = false;
    }

    const dist = CAMERA.distance + this.pace * 0.9 + (s.boosting ? 0.5 : 0);
    const yaw = this.yaw + this.lookYaw;
    const pitch = 0.2 + this.lookPitch - this.pace * 0.03;
    const cp = Math.cos(pitch);
    const cam = this.camera;
    const tx = s.x;
    const tz = s.z;
    const ty = this.y + 1.25;
    let px = tx - Math.sin(yaw) * cp * dist;
    let pz = tz - Math.cos(yaw) * cp * dist;
    let py = ty + Math.sin(pitch) * dist + (CAMERA.height - 2.4);
    py = Math.max(py, ground(px, pz) + 0.55, ground((px + tx) / 2, (pz + tz) / 2) + 0.7);
    if (this.loose > 0.01) {
      // Where you point it can be inside a wall or a hill: come closer instead.
      from.set(tx, ty, tz);
      to.set(px, py, pz);
      const far = from.distanceTo(to);
      const room = lerp(1, clamp((clear(from, to) - 0.35) / far, 0.18, 1), this.loose);
      this.room = room < this.room ? damp(this.room, room, 30, dt) : damp(this.room, room, 3, dt);
    } else this.room = 1;
    px = tx + (px - tx) * this.room;
    py = ty + (py - ty) * this.room;
    pz = tz + (pz - tz) * this.room;
    const j = this.shake * this.shake * 0.22 * CAMERA.shake;
    cam.position.set(px + Math.sin(this.time * 61) * j, py + Math.sin(this.time * 53 + 2) * j, pz + Math.sin(this.time * 47 + 4) * j);

    const ahead = lerp(2.2 + this.pace * 4, 0.6, this.loose);
    cam.up.set(0, 1, 0);
    cam.lookAt(tx + Math.sin(yaw) * ahead, ty + 0.1 - this.lookPitch * 0.6, tz + Math.cos(yaw) * ahead);
    cam.rotateZ(this.roll);
    this.push = damp(this.push, s.boosting, 6, dt);
    const fov = CAMERA.fov + CAMERA.fovGain * this.pace * this.pace + this.push * 7;
    // Keep the bike a sensible size on tall phone screens.
    const fitted = cam.aspect < 1 ? fov + (1 - cam.aspect) * 22 : fov;
    if (Math.abs(fitted - cam.fov) > 0.01) {
      cam.fov = fitted;
      cam.updateProjectionMatrix();
    }
  }
}
