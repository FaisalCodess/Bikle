import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import type { Obstacle, WorldData } from '../sim/world';

const m = new THREE.Matrix4();
const p = new THREE.Vector3();
const q = new THREE.Quaternion();
const s = new THREE.Vector3();

/** Fixed pool of low-poly puffs, for dust, turf and water. Nothing is created while riding. */
export class Puffs {
  readonly mesh: THREE.InstancedMesh;
  private readonly data: Float32Array; // x y z vx vy vz life span size gravity grow spin
  private next = 0;
  private alive = 0;
  private static readonly F = 12;

  constructor(private readonly count: number) {
    this.data = new Float32Array(count * Puffs.F);
    const geo = new THREE.IcosahedronGeometry(1, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ flatShading: true }), count);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, gravity: number, grow: number, colour: THREE.Color): void {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    const d = this.data;
    const o = i * Puffs.F;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = vx;
    d[o + 4] = vy;
    d[o + 5] = vz;
    d[o + 6] = life;
    d[o + 7] = life;
    d[o + 8] = size;
    d[o + 9] = gravity;
    d[o + 10] = grow;
    d[o + 11] = Math.random() * 6;
    this.mesh.instanceColor!.setXYZ(i, colour.r, colour.g, colour.b);
    this.mesh.instanceColor!.needsUpdate = true;
    this.alive = 1;
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    this.alive = 0;
    const d = this.data;
    for (let i = 0; i < this.count; i++) {
      const o = i * Puffs.F;
      if (d[o + 6] <= 0) continue;
      this.alive++;
      d[o + 6] -= dt;
      const t = Math.max(0, d[o + 6] / d[o + 7]);
      d[o + 4] -= d[o + 9] * dt;
      const drag = Math.max(0, 1 - 1.6 * dt);
      d[o + 3] *= drag;
      d[o + 5] *= drag;
      d[o] += d[o + 3] * dt;
      d[o + 1] += d[o + 4] * dt;
      d[o + 2] += d[o + 5] * dt;
      const k = d[o + 8] * (1 + d[o + 10] * (1 - t)) * Math.min(1, t * 2.2) * Math.min(1, (1 - t) * 9 + 0.3);
      q.setFromAxisAngle(AXIS, d[o + 11] + (1 - t) * 1.5);
      m.compose(p.set(d[o], d[o + 1], d[o + 2]), q, s.set(k, k, k));
      this.mesh.setMatrixAt(i, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const AXIS = new THREE.Vector3(0.6, 0.64, 0.48).normalize();

/** Flying planks. A separate Rapier world, so it can never affect a run. */
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private readonly world: RAPIER.World;
  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly life: Float32Array;
  private next = 0;
  private acc = 0;
  private active = false;

  constructor(field: WorldData, private readonly count = 28) {
    this.world = new RAPIER.World({ x: 0, y: -16, z: 0 });
    this.world.timestep = 1 / 60;
    const n = field.cells;
    const row = n + 1;
    const h = new Float32Array(row * row);
    for (let i = 0; i < row; i++) for (let j = 0; j < row; j++) h[i * row + j] = field.heights[j * row + i];
    const size = n * field.cellSize;
    this.world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: size, y: 1, z: size }).setFriction(1));
    const geo = new THREE.BoxGeometry(2.8, 0.13, 0.11);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ flatShading: true }), count);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.life = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -50 - i, 0).setAngularDamping(0.6));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(1.4, 0.065, 0.055).setDensity(0.6).setRestitution(0.25), b);
      b.setEnabled(false);
      this.bodies.push(b);
      this.mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
    }
    // The first step sets up the whole field, which takes long enough to notice. Do it while loading.
    this.bodies[0].setEnabled(true);
    this.world.step();
    this.bodies[0].setEnabled(false);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.customDepthMaterial?.dispose();
    this.mesh.dispose();
    this.world.free();
  }

  private rail(o: Obstacle, y: number, vx: number, vy: number, vz: number, colour: THREE.Color): void {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    const b = this.bodies[i];
    b.setEnabled(true);
    b.setTranslation({ x: o.x, y, z: o.z }, true);
    b.setRotation({ x: 0, y: Math.sin(o.yaw / 2), z: 0, w: Math.cos(o.yaw / 2) }, true);
    b.setLinvel({ x: vx, y: vy, z: vz }, true);
    b.setAngvel({ x: (Math.random() - 0.3) * 9, y: (Math.random() - 0.5) * 7, z: (Math.random() - 0.5) * 5 }, true);
    this.life[i] = 6;
    this.mesh.instanceColor!.setXYZ(i, colour.r, colour.g, colour.b);
    this.mesh.instanceColor!.needsUpdate = true;
    this.active = true;
  }

  shatter(o: Obstacle, vx: number, vz: number): void {
    const base = o.y - o.hy;
    const h = o.hy * 2;
    for (let r = 0; r < 3; r++) {
      const k = 0.55 + Math.random() * 0.35;
      this.rail(o, base + h * (0.93 - r * 0.32), vx * k + (Math.random() - 0.5) * 3, 2.5 + Math.random() * 3.5, vz * k + (Math.random() - 0.5) * 3, o.kind === 'bale' ? STRAW : o.kind === 'barrel' ? RED : o.kind === 'sign' ? DARK : r === 0 && o.kind === 'fence' ? RAIL_TOP : RAIL);
    }
  }

  clear(): void {
    for (let i = 0; i < this.count; i++) {
      this.life[i] = 0;
      this.bodies[i].setEnabled(false);
      this.mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.active = false;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= 1 / 60) {
      this.world.step();
      this.acc -= 1 / 60;
    }
    this.active = false;
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const b = this.bodies[i];
      if (this.life[i] <= 0) {
        b.setEnabled(false);
        this.mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
      } else {
        this.active = true;
        const t = b.translation();
        const r = b.rotation();
        const k = Math.min(1, this.life[i] * 2);
        this.mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y, t.z), q.set(r.x, r.y, r.z, r.w), s.set(k, k, k)));
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const RAIL_TOP = new THREE.Color('#fff3da');
const RAIL = new THREE.Color('#c98a55');
const STRAW = new THREE.Color('#e2bd62');
const RED = new THREE.Color('#c25a38');
const DARK = new THREE.Color('#3a2f42');

/** The trail your tyres leave: a ring of short ground-hugging quads, long enough for a whole run. */
export class Skids {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly pos: THREE.BufferAttribute;
  private readonly fade: THREE.BufferAttribute;
  private next = 0;
  private on = false;
  private lx = 0;
  private ly = 0;
  private lz = 0;
  private sx = 0;
  private sz = 0;
  private was = 0;
  private colours: THREE.Color[] = [new THREE.Color(0)];
  private dashed = false;
  private melt = 5;
  private far = 0; // metres drawn, so colours repeat evenly

  /** `step` is the shortest piece of mark, in metres. */
  constructor(private readonly count = 6000, private readonly step = 0.45) {
    this.pos = new THREE.BufferAttribute(new Float32Array(count * 12), 3);
    this.fade = new THREE.BufferAttribute(new Uint8Array(count * 16), 4, true);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    const index = new Uint16Array(count * 6);
    for (let i = 0; i < count; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.fade);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      // Black darkens whatever is underneath, so plain marks look right in sun and in shade.
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexColors: true, transparent: true, depthWrite: false, forceSinglePass: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.mesh.frustumCulled = false;
    g.setDrawRange(0, 0);
  }
  /** Colours to run through along the way: melting into each other over `melt` metres, or one after the other. */
  dye(colours: THREE.Color[], dashed: boolean, melt = 5): void {
    this.colours = colours;
    this.melt = melt;
    this.dashed = dashed;
  }
  private tint(o: number, at: number): void {
    const list = this.colours;
    const f = this.fade.array;
    const u = at / (this.dashed ? 1.6 : this.melt);
    const i = Math.floor(u);
    const a = list[i % list.length];
    const b = this.dashed ? a : list[(i + 1) % list.length];
    const k = u - i;
    f[o] = (a.r + (b.r - a.r) * k) * 255;
    f[o + 1] = (a.g + (b.g - a.g) * k) * 255;
    f[o + 2] = (a.b + (b.b - a.b) * k) * 255;
  }
  lift(): void {
    this.on = false;
  }
  clear(): void {
    this.on = false;
    this.next = 0;
    this.far = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  /** Extend the mark to here. `dark` is 0..1. */
  draw(x: number, y: number, z: number, dark: number, wide: number): void {
    y += 0.035;
    if (!this.on) {
      this.on = true;
      this.lx = x;
      this.ly = y;
      this.lz = z;
      this.sx = this.sz = this.was = 0;
      return;
    }
    const dx = x - this.lx;
    const dz = z - this.lz;
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l < this.step) return;
    if (l > 4) {
      this.on = false;
      return;
    }
    const px = (-dz / l) * wide;
    const pz = (dx / l) * wide;
    if (this.sx === 0 && this.sz === 0) {
      this.sx = px;
      this.sz = pz;
    }
    const i = this.next;
    this.next = (i + 1) % this.count;
    this.pos.setXYZ(i * 4, this.lx - this.sx, this.ly, this.lz - this.sz);
    this.pos.setXYZ(i * 4 + 1, this.lx + this.sx, this.ly, this.lz + this.sz);
    this.pos.setXYZ(i * 4 + 2, x - px, y, z - pz);
    this.pos.setXYZ(i * 4 + 3, x + px, y, z + pz);
    // The near end takes the last mark's strength, so changes fade in.
    const f = this.fade.array;
    for (let k = 0; k < 4; k++) {
      const o = (i * 4 + k) * 4;
      this.tint(o, k < 2 || this.dashed ? this.far : this.far + l);
      f[o + 3] = (k < 2 ? this.was : dark) * 255;
    }
    this.was = dark;
    this.far += l;
    // Only send what changed.
    this.pos.addUpdateRange(i * 12, 12);
    this.fade.addUpdateRange(i * 16, 16);
    this.pos.needsUpdate = this.fade.needsUpdate = true;
    const geo = this.mesh.geometry;
    geo.setDrawRange(0, Math.max(geo.drawRange.count, (i + 1) * 6));
    this.lx = x;
    this.ly = y;
    this.lz = z;
    this.sx = px;
    this.sz = pz;
  }
}
