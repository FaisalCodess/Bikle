import * as THREE from 'three';
import { LOD_STEPS, chunkIndex, type Built } from '../gen/build';
import { LOOSE } from '../gen/furnish';
import { LOOKS, SKY_LOOKS, type Look, type SkyLook } from '../gen/looks';
import { HALF, type MapData } from '../gen/map';
import { roadless, skyOf } from '../gen/spec';
import { Rng, noise2 } from '../sim/rng';
import type { World } from '../sim/world';
import { makeBackdrop } from './backdrop';
import { Afloat, fillWaters } from './afloat';
import { groundMaterial } from './ground';
import { drawProp } from './kitMesh';
import { landmarkGeometry } from './landmark';
import { Mesher } from './mesher';
import { bitsGeometry, grassGeometry, sway, treeGeometry, wind } from './plants';
import { makePond, makeWater } from './water';

export { wind };

/**
 * Three shares one shadow material between plain, instanced and skinned meshes, and re-derives its
 * shader settings every time the kind changes, every frame. One per mesh avoids that.
 */
export function ownShadow(mesh: THREE.Mesh): void {
  mesh.customDepthMaterial ??= new THREE.MeshDepthMaterial();
}

const REGION = 260; // metres; scenery is grouped so what is off screen costs nothing
const PATCH = 38; // metres of grass per patch
const RING = 5; // patches across
const PER_PATCH = 400;
const BITS = 34;

interface Patch { mesh: THREE.InstancedMesh; at: number; cx: number; cz: number; full: number }
type Loose = 'fence' | keyof typeof LOOSE;

/** Everything you see of one map. */
export class WorldView {
  readonly group = new THREE.Group();
  readonly look: Look;
  private readonly ground: { x: number; z: number; levels: THREE.Mesh[] }[] = [];
  private readonly trees: { x: number; z: number; near: THREE.InstancedMesh; far: THREE.InstancedMesh }[] = [];
  private readonly grass: Patch[] = [];
  /** Flowers and pebbles, for the whole ring at once. */
  private bits: THREE.InstancedMesh[] = [];
  /** Breakable things: which mesh and slot each obstacle is drawn by. */
  private readonly loose = new Map<number, { mesh: THREE.InstancedMesh; slot: number; matrix: THREE.Matrix4 }>();
  private readonly casters: THREE.Mesh[] = [];
  private readonly parts = new Map<number, Mesher>();
  private readonly lit = new Mesher();
  private readonly solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private sails: THREE.InstancedMesh | null = null;
  private readonly mills: THREE.Matrix4[] = [];
  readonly sky: SkyLook;
  /** Where along the horizon the sun sets. */
  readonly sunTurn: number;

  constructor(private readonly map: MapData, built: Built, private readonly world: World) {
    this.look = LOOKS[map.theme];
    this.sky = SKY_LOOKS[skyOf(map.spec.seed)];
    // Always somewhere ahead of you, a little to one side.
    const r = new Rng(map.spec.seed ^ 0x50b).next();
    this.sunTurn = map.spawn.heading + (r < 0.5 ? -1 : 1) * (0.16 + r * 0.42);
    this.buildGround(built);
    this.group.add(makeWater(built.depth, this.look, this.sky));
    for (const p of map.ponds) this.group.add(makePond(p, map, this.look, this.sky));
    const sea = new Afloat();
    this.group.add(...fillWaters(map, this.look, (x, z) => world.terrainHeight(x, z), sea), ...makeBackdrop(map, this.look, this.sunTurn, this.sky.high, sea));
    this.buildObstacles();
    this.buildRoadside();
    this.buildLandmark();
    const ground = (x: number, z: number): number => this.world.terrainHeight(x, z);
    for (const p of map.props) {
      drawProp(p, this.look, map, this.part(p.x, p.z), this.lit, ground);
    }
    for (const m of this.parts.values()) {
      if (m.empty) continue;
      const mesh = new THREE.Mesh(m.geometry(), this.solid);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (!this.lit.empty) this.group.add(new THREE.Mesh(this.lit.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true })));
    this.parts.clear();
    this.buildSails();
    this.buildTrees();
    this.buildGrass();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.castShadow) this.casters.push(o);
      o.updateMatrixWorld();
      o.matrixAutoUpdate = false;
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const mat = o.material as THREE.Material & { uniforms?: Record<string, THREE.IUniform> };
      (mat.uniforms?.depths?.value as THREE.Texture | undefined)?.dispose();
      (mat.userData.dispose as (() => void) | undefined)?.();
      mat.dispose();
      o.customDepthMaterial?.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  }

  /** Static scenery at a place is drawn together with whatever else is nearby. */
  private part(x: number, z: number): Mesher {
    const key = Math.floor((x + HALF) / REGION) * 100 + Math.floor((z + HALF) / REGION);
    let p = this.parts.get(key);
    if (!p) this.parts.set(key, (p = new Mesher()));
    return p;
  }

  private buildGround(built: Built): void {
    if (built.roof.pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(built.roof.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(built.roof.nor, 4, true));
      const m = new THREE.Mesh(g, groundMaterial(this.map, built.paint, true));
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
    const mat = groundMaterial(this.map, built.paint);
    const index = LOD_STEPS.map((s) => new THREE.BufferAttribute(chunkIndex(s), 1));
    for (const c of built.chunks) {
      const sphere = new THREE.Sphere(new THREE.Vector3(c.x, (c.y0 + c.y1) / 2, c.z), Math.hypot(93, (c.y1 - c.y0) / 2 + 10));
      const levels = c.levels.map(({ pos, nor }, i) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
        g.setIndex(index[i]);
        g.boundingSphere = sphere;
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = true;
        // Hills throw long shadows at sunset.
        m.castShadow = i === 0;
        m.visible = false;
        this.group.add(m);
        return m;
      });
      this.ground.push({ x: c.x, z: c.z, levels });
    }
  }

  private buildObstacles(): void {
    const { look } = this;
    const groups = new Map<Loose, number[]>();
    this.map.obstacles.forEach((o, i) => {
      if (o.breakable) {
        const list = groups.get(o.kind as Loose);
        if (list) list.push(i);
        else groups.set(o.kind as Loose, [i]);
        return;
      }
      if (o.look === 'none' || o.kind === 'tree') return;
      const m = this.part(o.x, o.z);
      if (o.kind === 'rock') {
        m.world().paint(look.rock[i % 3], 0.1).rock(o.x, o.y, o.z, o.hx, o.hy, o.hz, o.yaw, i, 0.68);
        // Moss, or snow, on the big ones
        if (o.hy > 1.6 && !look.lava) m.paint(look.grass[2], 0.06).rock(o.x, o.y + o.hy * 0.62, o.z, o.hx * 0.72, o.hy * 0.42, o.hz * 0.72, o.yaw, i, 0.5);
      } else if (o.kind === 'wall') {
        m.frame(o.x, o.y, o.z, o.yaw);
        if (o.look === 'block') {
          // Road block: orange and white
          for (let k = 0; k < 5; k++) m.paint(k % 2 ? '#fff3dc' : '#ff6a2b', 0.03).box(-o.hx + ((k + 0.5) * o.hx * 2) / 5, 0.1, 0, (o.hx * 2) / 5, o.hy * 1.7, 0.34);
          m.paint('#463d50', 0.05).box(0, -o.hy + 0.15, 0, o.hx * 2 + 0.2, 0.45, 0.75);
          return;
        }
        for (let r = 0; r < 3; r++) {
          let x = -o.hx - (r % 2) * 0.35;
          for (let k = 0; x < o.hx; k++) {
            const w = 0.7 + noise2(k * 1.7, r * 3.3, i) * 0.5;
            const a = Math.max(x, -o.hx);
            const b = Math.min(x + w, o.hx);
            if (b - a > 0.08) m.paint(look.rock[r === 2 ? 1 : 0], 0.08).box((a + b) / 2, -o.hy + ((r + 0.5) * o.hy * 2) / 3, 0, b - a - 0.03, (o.hy * 2) / 3 - 0.03, o.hz * 2);
            x += w;
          }
        }
      } else if (o.kind === 'deck') {
        // Tip the frame with the deck by working in its own axes.
        const up = Math.sin(-o.pitch);
        const run = Math.cos(o.pitch);
        m.frame(o.x, o.y, o.z, o.yaw);
        const plank = (x: number, y: number, f: number, w: number, h: number, d: number, yaw = 0): void => void m.box(x, y * run + f * up, f * run, w, h, d, yaw, o.pitch);
        const long = o.hz * 2;
        const count = Math.max(3, Math.round(long / (o.look === 'bridge' ? 0.62 : 0.85)));
        const tones = o.look === 'bridge' ? ['#b07e55', '#a4734c', '#bb895e', '#9a6b47'] : ['#c98a55', '#bd7f4c'];
        for (let k = 0; k < count; k++) {
          const last = o.look !== 'bridge' && k === count - 1;
          const odd = o.look === 'bridge' ? (noise2(k * 1.9, i, 6) - 0.5) * 0.35 : 0;
          m.paint(last ? '#ff6a2b' : tones[(k + i) % tones.length], 0.06);
          plank(odd, o.hy - 0.09, -o.hz + ((k + 0.5) * long) / count, o.hx * 2, 0.18, long / count - 0.05);
        }
        if (o.look === 'bridge') return;
        m.paint('#fff3dc', 0.02);
        const big = o.look === 'ramp';
        for (let k = 0; k < (big ? 2 : 1); k++) for (const s of [1, -1]) plank(s * o.hx * 0.29, o.hy + 0.02, big ? -o.hz * 0.45 + k * o.hz * 0.62 : 0, o.hx * 0.72, 0.04, big ? 0.75 : 0.4, s * 0.6);
        m.paint('#80563d', 0.05);
        for (const s of [1, -1]) {
          plank(s * (o.hx + 0.05), 0, 0, 0.2, 0.45, long);
          if (!big) continue;
          for (const f of [o.hz - 0.4, 0]) m.box(s * (o.hx - 0.4), f * up - 3.7, f * run, 0.35, 7, 0.35);
          // Pennants on the ones the road needs. The others you have to notice yourself.
          if (!this.map.gaps.some((g) => !g.plain && (g.x - o.x) ** 2 + (g.z - o.z) ** 2 < 150)) continue;
          m.paint('#fff3dc', 0.02).box(s * (o.hx + 0.5), 3, o.hz - 0.4, 0.16, 7, 0.16);
          m.paint('#ff6a2b', 0.03).box(s * (o.hx + 1.5), 5.9, o.hz - 0.4, 1.9, 1.1, 0.08);
          m.paint('#80563d', 0.05);
        }
      }
    });
    for (const [kind, list] of groups) for (const look of kind === 'sign' ? ['left', 'right'] : [undefined]) this.buildLoose(kind, look === undefined ? list : list.filter((i) => this.map.obstacles[i].look === look), look);
  }

  private buildLoose(kind: Loose, list: number[], turn?: string): void {
    if (list.length === 0) return;
    const { obstacles } = this.map;
    const m = new Mesher();
    if (kind === 'fence') {
      // White top rail so height reads at speed. Built 3 wide and 1 high, scaled to fit.
      for (const x of [-1.44, 1.44]) m.paint('#8a5a3c').box(x, 0.51, 0, 0.13, 1.02, 0.16);
      m.paint('#fff3da').box(0, 0.93, 0, 2.9, 0.13, 0.1);
      m.paint('#c98a55').box(0, 0.6, 0, 2.9, 0.1, 0.07).box(0, 0.28, 0, 2.9, 0.1, 0.07);
    } else {
      const [hx, hy, hz] = LOOSE[kind];
      if (kind === 'crate') {
        m.paint('#c58d58', 0.07).box(0, hy, 0, hx * 1.86, hy * 1.86, hz * 1.86);
        m.paint('#8a5a3c');
        for (const a of [-1, 1]) for (const b of [-1, 1]) {
          m.box(a * hx * 0.93, hy, b * hz * 0.93, 0.16, hy * 2, 0.16);
          m.box(a * hx * 0.93, hy + b * hy * 0.92, 0, 0.16, 0.16, hz * 2);
          m.box(0, hy + b * hy * 0.92, a * hz * 0.93, hx * 2, 0.16, 0.16);
        }
      } else if (kind === 'barrel') {
        m.paint('#c25a38', 0.05).cyl(0, 0, 0, hx * 0.86, hx, hy, 9).cyl(0, hy, 0, hx, hx * 0.86, hy, 9);
        m.paint('#fff3dc').cyl(0, hy * 0.86, 0, hx * 1.03, hx * 1.03, hy * 0.28, 9);
      } else if (kind === 'bale') {
        m.paint('#e2bd62', 0.09).box(0, hy, 0, hx * 2, hy * 2, hz * 2);
        m.paint('#b8863c').box(-hx * 0.45, hy, 0, 0.08, hy * 2.03, hz * 2.04).box(hx * 0.45, hy, 0, 0.08, hy * 2.03, hz * 2.04);
      } else {
        // Corner board: arrows pointing round the bend
        for (const s of [-1, 1]) m.paint('#5a4538').box(s * hx * 0.7, 0.05, -0.08, 0.14, hy * 2 + 0.7, 0.12);
        m.paint('#241a2a', 0.02).box(0, hy * 1.05, 0, hx * 2, hy * 1.35, 0.1);
        const d = turn === 'left' ? 1 : -1;
        m.paint('#ffb534', 0.03);
        for (const side of [-1, 1]) for (let k = -1; k <= 1; k++) for (const v of [-1, 1]) m.box(k * 0.52 + d * 0.02, hy * 1.05 + v * 0.17, side * 0.07, 0.16, 0.46, 0.05, 0, 0, v * d * 0.75);
      }
    }
    const mesh = new THREE.InstancedMesh(m.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), list.length);
    mesh.castShadow = mesh.receiveShadow = true;
    ownShadow(mesh);
    list.forEach((id, slot) => {
      const o = obstacles[id];
      const size = kind === 'fence' ? S.set(o.hx / 1.5, o.hy * 2, 1) : S.set(1, 1, 1);
      const matrix = new THREE.Matrix4().compose(V.set(o.x, o.y - o.hy, o.z), Q.setFromAxisAngle(UP, o.yaw), size);
      mesh.setMatrixAt(slot, matrix);
      this.loose.set(id, { mesh, slot, matrix });
    });
    mesh.computeBoundingSphere();
    this.group.add(mesh);
  }

  /** Turning sails for every windmill. */
  private buildSails(): void {
    const mills = this.map.props.filter((p) => p.kind === 'windmill');
    if (mills.length === 0) return;
    const m = new Mesher();
    m.paint('#6b4634').cyl(0, 0, -0.3, 0.45, 0.45, 0.1, 6);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const [s, c] = [Math.sin(a), Math.cos(a)];
      m.paint('#6b4634').beam(0, 0, 0, s * 6.6, c * 6.6, 0, 0.22);
      m.paint('#fbf0dc', 0.04).box(s * 4.2 + c * 0.75, c * 4.2 - s * 0.75, 0.04, 1.35, 4.4, 0.06, 0, 0, -a);
      m.paint('#6b4634');
      for (let k = 0; k < 4; k++) m.box(s * (2.4 + k * 1.2) + c * 0.7, c * (2.4 + k * 1.2) - s * 0.7, 0.1, 1.5, 0.09, 0.05, 0, 0, -a);
    }
    const mesh = new THREE.InstancedMesh(m.geometry(), flat(), mills.length);
    ownShadow(mesh);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    for (const p of mills) this.mills.push(new THREE.Matrix4().makeRotationY(p.yaw).setPosition(p.x + Math.sin(p.yaw) * (p.w * 0.375 + 1), p.y + p.h - 0.6, p.z + Math.cos(p.yaw) * (p.w * 0.375 + 1)));
    this.sails = mesh;
    this.group.add(mesh);
  }

  /** Start line, goal arch and the posts along the road. */
  private buildRoadside(): void {
    const { map, world } = this;
    const { spawn, goal, road, roadHalf } = map;
    type At = { x: number; z: number; heading: number };
    /** Adds a box in the frame of a line across the road: `a` metres to its left, `f` metres further on. */
    const box = (at: At, w: number, h: number, d: number, a: number, y: number, f: number, hex: string): void => {
      const m = this.part(at.x, at.z);
      m.frame(at.x, 0, at.z, at.heading).paint(hex, 0.03).box(a, y, f, w, h, d);
    };
    /** What you ride on there: the ground, or a deck about `near` high. */
    const top = (x: number, z: number, near: number): number => {
      world.gather(x, z, 2);
      return world.groundHeight(x, z, near + 1.2);
    };
    const line = (at: At, half: number, f0: number, near: number): void => {
      const n = Math.round(half / 0.75) * 2;
      const w = (half * 2) / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
        const a = -half + (i + 0.5) * w;
        const f = f0 + j * w;
        const x = at.x + Math.cos(at.heading) * a + Math.sin(at.heading) * f;
        const z = at.z - Math.sin(at.heading) * a + Math.cos(at.heading) * f;
        box(at, w, 0.05, w, a, top(x, z, near) + 0.02, f, (i + j) % 2 ? '#fff3dc' : '#2c2433');
      }
    };
    line(spawn, roadHalf, 3, spawn.y ?? 0);
    line(goal, roadHalf, 0, goal.y);
    const { ends } = map;
    const y = top(goal.x, goal.z, goal.y);
    const gate = (at: At, half: number, high: number, thick: number, a: string, b: string): void => {
      const base = y;
      for (const s of [-1, 1]) for (let k = -1; k < 6; k++) box(at, thick, high / 6, thick, s * half, base + ((k + 0.5) * high) / 6, 0, k % 2 ? a : b);
      for (let k = -6; k <= 6; k++) box(at, half / 6.4, high * 0.16, thick * 0.75, (k * half) / 6.5, base + high * 1.05, 0, k % 2 ? a : b);
    };
    // The outside of the arch is exactly what counts as the finish: `goal.half` and `goal.high`.
    const big = ends.goal === 'gate';
    const thick = big ? 1.6 : 0.8;
    const [wide, high] = [goal.half - thick / 2, goal.high / 1.13];
    gate(goal, wide, high, thick, '#fff3dc', '#ff6a2b');
    // A chequered band under the arch
    for (let k = -10; k <= 10; k++) for (let r = 0; r < 2; r++) box(goal, wide / 10.8, 0.95, big ? 0.5 : 0.3, (k * wide) / 10.8, y + high - 1.6 - r * 0.95, 0, (k + r) % 2 ? '#fff3dc' : '#2c2433');
    // Chequered flags on poles at the start, where there is ground to put them in
    if (!['barn', 'ship'].includes(ends.start)) for (const s of [-1, 1]) {
      const a = s * (roadHalf + (ends.decks[0]?.from <= 6 ? 1.1 : 1.6));
      const b = top(spawn.x + Math.cos(spawn.heading) * a, spawn.z - Math.sin(spawn.heading) * a, spawn.y ?? 0);
      for (let k = 0; k < 6; k++) box(spawn, 0.2, 1.05, 0.2, a, b + k, 3, k % 2 ? '#fff3dc' : '#ff6a2b');
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) box(spawn, 0.42, 0.42, 0.06, a + s * (0.34 + i * 0.42), b + 5.2 - j * 0.42, 3, (i + j) % 2 ? '#fff3dc' : '#2c2433');
    }

    // Posts on both sides, close together so speed shows
    const n = road.length / 2;
    const [i0, i1] = [ends.start === 'gate' ? 8 : ends.free[0], ends.goal === 'gate' ? n - 8 : ends.free[1] + 8];
    if (!roadless(map.layout)) for (let i = i0; i < i1; i += 5) {
      if (map.gaps.some((g) => i > g.at - 5 && i < g.at + g.length / 4 + 3)) continue;
      if (map.stretches.some((s) => (s.kind === 'bridge' || s.kind === 'cave') && i > s.from - 2 && i < s.to + 2)) continue;
      const dx = road[i * 2 + 2] - road[i * 2 - 2];
      const dz = road[i * 2 + 3] - road[i * 2 - 1];
      const l = Math.hypot(dx, dz);
      for (const s of [-1, 1]) {
        const x = road[i * 2] + (dz / l) * (roadHalf + 1.1) * s;
        const z = road[i * 2 + 1] - (dx / l) * (roadHalf + 1.1) * s;
        const h = world.terrainHeight(x, z);
        if (h < 1.5) continue;
        this.part(x, z).world().paint('#fff3dc', 0.02).box(x, h + 0.42, z, 0.18, 1, 0.18).paint(s > 0 ? '#1d9a93' : '#ff6a2b', 0.02).box(x, h + 0.76, z, 0.21, 0.26, 0.21);
      }
    }
  }

  private buildLandmark(): void {
    const l = this.map.landmark;
    const mesh = new THREE.Mesh(landmarkGeometry(l.kind, this.look), this.solid);
    mesh.position.set(l.x, l.y - 2, l.z);
    mesh.rotation.y = l.yaw;
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildTrees(): void {
    const groups = new Map<string, MapData['trees']>();
    for (const t of this.map.trees) {
      const key = `${t.kind},${Math.floor((t.x + HALF) / REGION)},${Math.floor((t.z + HALF) / REGION)}`;
      const list = groups.get(key);
      if (list) list.push(t);
      else groups.set(key, [t]);
    }
    const mat = sway(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.0045);
    const depth = sway(new THREE.MeshDepthMaterial(), 0.0045);
    const shapes = new Map<number, THREE.BufferGeometry[]>();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (const [key, list] of groups) {
      const [kind, cx, cz] = key.split(',').map(Number);
      if (!shapes.has(kind)) shapes.set(kind, [false, true].map((far) => treeGeometry(kind, this.look, far)));
      const [near, far] = shapes.get(kind)!.map((g) => new THREE.InstancedMesh(g, mat, list.length));
      list.forEach((t, i) => near.setMatrixAt(i, m.compose(V.set(t.x, this.world.terrainHeight(t.x, t.z), t.z), q.setFromAxisAngle(UP, t.yaw), S.setScalar(t.scale))));
      far.instanceMatrix = near.instanceMatrix;
      near.castShadow = true;
      near.customDepthMaterial = depth;
      near.computeBoundingSphere();
      far.boundingSphere = near.boundingSphere;
      far.visible = false;
      this.group.add(near, far);
      this.trees.push({ x: (cx + 0.5) * REGION - HALF, z: (cz + 0.5) * REGION - HALF, near, far });
    }
  }

  private buildGrass(): void {
    const geo = grassGeometry(this.look);
    const mat = sway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.35);
    this.bits = [false, true].map((stones) => {
      const b = new THREE.InstancedMesh(bitsGeometry(this.look, stones), stones ? flat() : sway(flat(), 0.3), BITS * RING * RING);
      b.receiveShadow = true;
      b.frustumCulled = false;
      for (let i = 0; i < b.count; i++) b.setMatrixAt(i, HIDDEN);
      this.group.add(b);
      return b;
    });
    for (let i = 0; i < RING * RING; i++) {
      const mesh = new THREE.InstancedMesh(geo, mat, PER_PATCH);
      mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), PATCH);
      this.group.add(mesh);
      this.grass.push({ mesh, at: i * BITS, cx: 1e6, cz: 1e6, full: 0 });
    }
  }

  /** Fill a patch of grass for one square of the map. The same square always grows the same grass. */
  private grow(p: Patch, cx: number, cz: number): void {
    p.cx = cx;
    p.cz = cz;
    seeded.reseed(Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663));
    const { world, look } = this;
    let n = 0;
    let y = 0;
    for (let i = 0; i < PER_PATCH; i++) {
      const x = (cx + seeded.next()) * PATCH;
      const z = (cz + seeded.next()) * PATCH;
      const turn = seeded.next() * 6.28;
      const tall = 0.8 + seeded.next() * 0.5;
      const rich = noise2(x / 9, z / 9, 41);
      if (Math.abs(x) > HALF - 3 || Math.abs(z) > HALF - 3 || rich < 0.62 - look.blades * 0.3) continue;
      const h = world.landHeight(x, z, 1e9);
      if (h === world.terrainHeight(x, z) ? world.surfaceAt(x, z) !== 0 : Math.abs(world.landHeight(x + 1, z + 1, 1e9) - h) > 0.9) continue;
      const k = 0.75 + rich * 0.95;
      M.compose(V.set(x, h - 0.02, z), Q.setFromAxisAngle(UP, turn), S.set(k, k * tall, k));
      p.mesh.setMatrixAt(n++, M);
      y = h;
    }
    for (let k = 0; k < 2; k++) {
      const mesh = this.bits[k];
      for (let i = 0; i < BITS; i++) {
        mesh.setMatrixAt(p.at + i, HIDDEN);
        const x = (cx + seeded.next()) * PATCH;
        const z = (cz + seeded.next()) * PATCH;
        const turn = seeded.next() * 6.28;
        const size = 0.7 + seeded.next() * 1.1;
        const on = world.surfaceAt(x, z);
        // Flowers grow in drifts; stones lie anywhere, road included.
        if (Math.abs(x) > HALF - 3 || Math.abs(z) > HALF - 3 || (k === 0 ? on !== 0 || noise2(x / 17, z / 17, 52) < 0.5 : on === 2)) continue;
        const h = world.terrainHeight(x, z);
        if (h < 0.4) continue;
        mesh.setMatrixAt(p.at + i, M.compose(V.set(x, h - 0.01, z), Q.setFromAxisAngle(UP, turn), S.setScalar(k && on === 1 ? size * 0.7 : size)));
      }
      mesh.instanceMatrix.addUpdateRange(p.at * 16, BITS * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    p.full = n;
    p.mesh.boundingSphere!.center.set((cx + 0.5) * PATCH, y, (cz + 0.5) * PATCH);
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  /** On weak machines only the bike keeps its shadow. */
  shadows(on: boolean): void {
    for (const m of this.casters) m.castShadow = on;
  }

  hideLoose(obstacle: number): void {
    const l = this.loose.get(obstacle);
    if (!l) return;
    l.mesh.setMatrixAt(l.slot, HIDDEN);
    l.mesh.instanceMatrix.needsUpdate = true;
    this.broken.push(obstacle);
  }

  restoreLoose(): void {
    for (const id of this.broken) {
      const l = this.loose.get(id)!;
      l.mesh.setMatrixAt(l.slot, l.matrix);
      l.mesh.instanceMatrix.needsUpdate = true;
    }
    this.broken.length = 0;
  }
  private readonly broken: number[] = [];

  /** Pick detail by distance. `reach` scales how far full detail goes; `density` thins the grass. */
  update(x: number, z: number, density: number, reach: number): void {
    if (this.sails) {
      for (let i = 0; i < this.mills.length; i++) this.sails.setMatrixAt(i, M.multiplyMatrices(this.mills[i], SPIN.makeRotationZ(wind.value * 0.55 + i * 1.3)));
      this.sails.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < this.ground.length; i++) {
      const c = this.ground[i];
      const d = Math.max(Math.abs(c.x - x), Math.abs(c.z - z));
      const want = d < 190 * reach ? 0 : d < 400 * reach ? 1 : 2;
      for (let k = 0; k < 3; k++) c.levels[k].visible = k === want;
    }
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i];
      const d = Math.max(Math.abs(t.x - x), Math.abs(t.z - z));
      const near = d < 130 + 130 * reach;
      t.near.visible = near;
      // Lost in the fog anyway
      t.far.visible = !near && d - REGION / 2 < 200 + 900 * reach;
    }
    this.bits[0].visible = this.bits[1].visible = density > 0.3;
    // Grass follows you in a ring of patches. Each patch owns the squares with its remainder.
    const px = Math.floor(x / PATCH) - (RING - 1) / 2;
    const pz = Math.floor(z / PATCH) - (RING - 1) / 2;
    // Riding along, one new patch a frame is plenty. After a jump back to the start, plant them all at once.
    let missing = 0;
    for (let j = 0; j < RING; j++) for (let i = 0; i < RING; i++) {
      const p = this.grass[j * RING + i];
      if (p.cx !== px + mod(i - px, RING) || p.cz !== pz + mod(j - pz, RING)) missing++;
    }
    let budget = missing > RING * 2 ? RING * RING : 1;
    for (let j = 0; j < RING; j++) {
      for (let i = 0; i < RING; i++) {
        const cx = px + mod(i - px, RING);
        const cz = pz + mod(j - pz, RING);
        const p = this.grass[j * RING + i];
        if ((p.cx !== cx || p.cz !== cz) && density > 0 && budget > 0) {
          this.grow(p, cx, cz);
          budget--;
        }
        const dx = (p.cx + 0.5) * PATCH - x;
        const dz = (p.cz + 0.5) * PATCH - z;
        const close = dx * dx + dz * dz < 48 * 48;
        // The weakest machines get fuller grass, but only close by.
        p.mesh.count = Math.floor(density < 0.3 ? (close ? p.full * density * 2.4 : 0) : p.full * density * (close ? 1 : 0.6));
        p.mesh.visible = p.mesh.count > 0;
      }
    }
  }
}
const flat = (): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const V = new THREE.Vector3();
const S = new THREE.Vector3();
const Q = new THREE.Quaternion();
const M = new THREE.Matrix4();
const SPIN = new THREE.Matrix4();
const seeded = new Rng(1);
