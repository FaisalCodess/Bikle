import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { expect, it } from 'vitest';
import { landmarkSolids } from '../src/gen/shape/landmark';
import { drawProp } from '../src/gen/shape/props';
import { drawArch, drawRampLegs, drawStart } from '../src/gen/shape/roadside';
import { NOTHING, type Shapes } from '../src/gen/shape/shapes';
import { Solids } from '../src/gen/shape/solids';
import { LOOKS } from '../src/gen/looks';
import type { MapData } from '../src/gen/map';
import { dailySpec } from '../src/gen/spec';
import { landmarkGeometry } from '../src/render/landmark';
import { Mesher } from '../src/render/mesher';
import { BikeSim } from '../src/sim/bike';
import { World, terrainAt, type Obstacle } from '../src/sim/world';
import { flat, make } from './helpers';

/** Draws, and remembers which triangles are meant to be hit. */
class Recorder extends Mesher {
  private on = true;
  readonly solid: boolean[] = [];
  override soft(): this { this.on = false; return this; }
  override hard(): this { this.on = true; return this; }
  override box(...a: Parameters<Mesher['box']>): this {
    const [, mid, long] = [a[3], a[4], a[5]].sort((x, y) => x - y);
    const was = this.on;
    if (mid < 0.16 || long < 0.35) this.on = false;
    super.box(...a);
    this.on = was;
    return this;
  }
  override cyl(...a: Parameters<Mesher['cyl']>): this {
    const wide = Math.max(a[3], a[4]) * 2;
    const was = this.on;
    if (wide < 0.16 || Math.max(wide, a[5]) < 0.35) this.on = false;
    super.cyl(...a);
    this.on = was;
    return this;
  }
  override tri(...a: Parameters<Mesher['tri']>): void {
    this.solid.push(this.on);
    super.tri(...a);
  }
}

type P = [number, number, number];
interface Gap { of: string; worst: number; share: number }

/** How far what is drawn lies from the nearest thing you can hit, and the other way round. */
function compare(of: string, corners: ArrayLike<number>, solid: (i: number) => boolean, obstacles: Obstacle[], floor: (x: number, z: number) => number): { missing: Gap; ghost: Gap } {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const real = new World({ ...flat().data, cells: 4, cellSize: 400, heights: new Float32Array(25), surface: new Uint8Array(16), obstacles });
  const tris: { a: P; b: P; c: P }[] = [];
  let [far, bad, n] = [0, 0, 0];
  for (let i = 0; i * 9 < corners.length; i++) {
    const [a, b, c] = [0, 3, 6].map((k): P => [corners[i * 9 + k], corners[i * 9 + k + 1], corners[i * 9 + k + 2]]);
    tris.push({ a, b, c });
    if (!solid(i)) continue;
    for (const [u, v] of [[0.33, 0.33], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8]]) {
      const p = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * v);
      if (p[1] < floor(p[0], p[2])) continue;
      let near = 9;
      for (let k = 0; k < obstacles.length && near > 0.05; k++) {
        const q = real.collider(k).projectPoint({ x: p[0], y: p[1], z: p[2] }, true);
        if (q) near = Math.min(near, Math.hypot(q.point.x - p[0], q.point.y - p[1], q.point.z - p[2]));
      }
      n++;
      if (near > 0.3) bad++;
      far = Math.max(far, near);
    }
  }
  // Rays from all round: whatever stops one has to be drawn there.
  const hull = RAPIER.ColliderDesc.trimesh(Float32Array.from(tris.flatMap((t) => [...t.a, ...t.b, ...t.c])), Uint32Array.from({ length: tris.length * 3 }, (_, i) => i));
  const mesh = world.createCollider(hull);
  let [gfar, gbad, gn] = [0, 0, 0];
  obstacles.forEach((o, k) => {
    for (let i = 0; i < 26; i++) {
      const d = [(i % 3) - 1, (Math.floor(i / 3) % 3) - 1, Math.floor(i / 9) - 1];
      const l = Math.hypot(...d);
      if (l === 0) continue;
      const r = Math.hypot(o.hx, o.hy, o.hz) + 1;
      const [x, y, z] = [o.x + (d[0] / l) * r, o.y + (d[1] / l) * r, o.z + (d[2] / l) * r];
      const ray = new RAPIER.Ray({ x, y, z }, { x: -d[0] / l, y: -d[1] / l, z: -d[2] / l });
      const t = real.collider(k).castRay(ray, r, true);
      if (t < 0) continue;
      const p = ray.pointAt(t);
      if (p.y < floor(p.x, p.z)) continue;
      // Where two solids meet, what lies between them is nothing to see.
      if (obstacles.some((_, j) => j !== k && real.close(j, p.x, p.z, 0.1, p.y - 0.1, p.y + 0.1) && Math.hypot(...(({ point: q }) => [q.x - p.x, q.y - p.y, q.z - p.z])(real.collider(j).projectPoint(p, true)!)) < 0.08)) continue;
      const q = mesh.projectPoint(p, false)!;
      const off = Math.hypot(q.point.x - p.x, q.point.y - p.y, q.point.z - p.z);
      gn++;
      if (off > 0.6) gbad++;
      gfar = Math.max(gfar, off);
    }
  });
  world.free();
  real.dispose();
  return { missing: { of, worst: far, share: bad / Math.max(1, n) }, ghost: { of, worst: gfar, share: gbad / Math.max(1, gn) } };
}

const SEEN = new Map<string, number>();
function check(map: MapData): string[] {
  const out: string[] = [];
  const look = LOOKS[map.theme];
  const ground = (x: number, z: number): number => terrainAt(map, x, z);
  const both = (of: string, draw: (m: Shapes) => void): void => {
    if ((SEEN.get(of) ?? 0) >= 2) return;
    SEEN.set(of, (SEEN.get(of) ?? 0) + 1);
    const m = new Recorder();
    draw(m);
    const s = new Solids([]);
    draw(s);
    if (m.empty) return;
    const p0 = of.split(' ')[0];
    const { missing, ghost } = compare(of, m.geometry().getAttribute('position').array, (i) => m.solid[i], s.out, ground);
    // Her deck is laid by the map, like every other deck.
    if (missing.share > (p0 === 'galleon' ? 0.08 : 0.02)) out.push(`${of}: ${(missing.share * 100).toFixed(0)} % of what is drawn can't be hit, up to ${missing.worst.toFixed(1)} m`);
    // The back of a cave's walls lies inside the hill, a trunk goes on in the next piece, and here and there somebody is missing from a stand.
    if (ghost.share > 0.03 && !['cave', 'trunk', 'stand'].includes(p0)) out.push(`${of}: ${(ghost.share * 100).toFixed(0)} % of what can be hit isn't drawn, up to ${ghost.worst.toFixed(1)} m`);
  };
  for (const p of map.props) both(`${p.kind} ${look.homes.shape}`, (m) => drawProp(p, look, map, m, NOTHING, ground));
  both('arch at the goal', (m) => drawArch(m, map));
  both('flags at the start', (m) => drawStart(m, map, ground));
  for (const o of map.obstacles.slice(0, map.placed)) if (o.look === 'ramp') both('ramp legs', (m) => drawRampLegs(m, o, map.gaps));
  return out;
}

const PARTS = 6;
for (let part = 0; part < PARTS; part++) {
  it(`lets you hit what you see, and nothing you don't, part ${part + 1}`, () => {
    const bad: string[] = [];
    for (let d = 1; d <= 2; d++) bad.push(...check(make(dailySpec(part * 2 + d)).map));
    expect(bad).toEqual([]);
  }, 90000);
}

it('makes the giants beside the goal solid', () => {
  for (let kind = 0; kind < 4; kind++) {
    const s = new Solids([]);
    landmarkSolids(s, { x: 0, y: 2, z: 0, yaw: 0, kind });
    const g = landmarkGeometry(kind, LOOKS.meadow).getAttribute('position').array;
    // The flag on the arch is cloth.
    const { missing, ghost } = compare(`${kind}`, g, (i) => kind !== 3 || g[i * 9 + 1] < 44, s.out, () => 0);
    expect(missing.share, `giant ${kind}: drawn but not solid, up to ${missing.worst}`).toBeLessThan(0.02);
    expect(ghost.share, `giant ${kind}: solid but not drawn, up to ${ghost.worst}`).toBeLessThan(0.03);
  }
}, 60000);

it('carries a bike on a roof instead of letting it fall through', () => {
  const { map } = make(dailySpec(7));
  const world = new World(map);
  let tried = 0;
  for (const p of map.props.filter((q) => ['house', 'pyramid', 'barn', 'rampart', 'tower'].includes(q.kind)).slice(0, 12)) {
    const sim = new BikeSim(world);
    Object.assign(sim.s, { x: p.x, z: p.z, y: p.y + p.h + 14, grounded: 0, vx: 0, vy: 0, vz: 0, speed: 0, heading: p.yaw });
    let lowest = 1e9;
    for (let k = 0; k < 150; k++) {
      sim.step({ steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 });
      if (Math.abs(sim.s.x - p.x) < p.w / 4 && Math.abs(sim.s.z - p.z) < p.d / 4) lowest = Math.min(lowest, sim.s.y);
    }
    expect(lowest, `${p.kind} at ${p.x.toFixed()},${p.z.toFixed()}`).toBeGreaterThan(p.y + p.h - 1);
    tried++;
  }
  expect(tried).toBeGreaterThan(4);
}, 60000);

it('stops a helmet at a ceiling without a crash', () => {
  const under = 4;
  const sim = new BikeSim(flat([{ kind: 'deck', x: 0, y: under + 0.5, z: 0, hx: 20, hy: 0.5, hz: 20, yaw: 0, pitch: 0, breakable: false }]));
  Object.assign(sim.s, { x: 0, y: 0.5, z: 0, vx: 0, vy: 14, vz: 0, speed: 0, heading: 0, grounded: 0 });
  let top = 0;
  for (let k = 0; k < 240; k++) {
    sim.step({ steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 });
    top = Math.max(top, sim.s.y + 2.08);
  }
  expect(top).toBeGreaterThan(under - 0.3);
  expect(top).toBeLessThan(under + 0.05);
  expect(sim.wrecked).toBe(false);
  expect(sim.s.grounded).toBe(1);
});
