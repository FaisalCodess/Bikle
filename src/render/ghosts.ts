import { say } from '../lang/lang';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import type { Ghost } from '../ghost';
import { packWorn, type Slot } from '../items';
import { BikeState } from '../sim/bike';
import { clamp, lerp } from '../sim/dmath';
import type { World } from '../sim/world';
import { BikeAnimator } from './bikeAnimator';
import { makeBike } from './bikeRig';
import { HAT_LOOKS } from './hats';
import { edges, hologram } from './hologram';
import { Outfit } from './outfit';
import { wind } from './plants';

export interface Rival { name: string; ghost: Ghost; /** What they wear. The boost and the trail don't show on a hologram. */ worn: Record<Slot, string>; /** Your own best run. */ mine: boolean }

const NEAR = 42; // names are clear up to here...
const FAR = 68; // ...and gone from here
const GAP = 3; // pixels between names on top of each other

const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
/** Nothing solid between two points: no hill, wall, house or rock. Thin things such as trees and fences don't count. */
export function sees(world: World, a: THREE.Vector3, b: THREE.Vector3): boolean {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const long = Math.hypot(dx, dy, dz);
  if (long < 0.5) return true;
  Object.assign(ray.origin, { x: a.x, y: a.y, z: a.z });
  Object.assign(ray.dir, { x: dx / long, y: dy / long, z: dz / long });
  const n = Math.ceil(long / 1.5);
  for (let i = 1; i < n; i++) {
    const [x, y, z] = [a.x + (dx * i) / n, a.y + (dy * i) / n, a.z + (dz * i) / n];
    if (world.landHeight(x, z, y + 0.5) > y) return false;
    if (i % 3 !== 1) continue;
    world.gather(x, z, 3);
    for (let k = 0; k < world.nearCount; k++) {
      const o = world.data.obstacles[world.near[k]];
      if (o.breakable || o.kind === 'tree' || o.kind === 'post') continue;
      if (world.collider(world.near[k]).castRay(ray, long, true) >= 0) return false;
    }
  }
  return true;
}

/** A label on the screen: its middle, its bottom and its size. */
export interface Label { x: number; y: number; w: number; h: number }
/** How far up each label has to go so that none covers another. The first keeps its place, the next ones stack on top. */
export function stack(labels: readonly Label[]): number[] {
  const put: Label[] = [];
  return labels.map((l) => {
    let y = l.y;
    for (let moved = true; moved; ) {
      moved = false;
      for (const p of put) {
        if (Math.abs(p.x - l.x) >= (p.w + l.w) / 2 + GAP || y - l.h >= p.y + GAP || y <= p.y - p.h - GAP) continue;
        y = p.y - p.h - GAP;
        moved = true;
      }
    }
    put.push({ ...l, y });
    return l.y - y;
  });
}

/** A name over somebody. It is part of the page, not of the scene: always the same size, always sharp, whatever the camera does. */
class Tag {
  readonly el = document.createElement('div');
  readonly at: Label = { x: 0, y: 0, w: 0, h: 0 };
  seen = 0; // 0..1
  lift = 0; // pixels it stands higher to make room
  private text = '';
  private faded = '';

  constructor(parent: HTMLElement) {
    this.el.className = 'ghost-name';
    parent.append(this.el);
  }
  write(text: string, mine: boolean): void {
    if (this.text === text + mine) return;
    this.text = text + mine;
    this.el.textContent = text;
    this.el.classList.toggle('mine', mine);
    this.at.w = 0; // measure again
  }
  /** Reading a size makes the browser work the page out, so only once a name. */
  measure(): void {
    if (this.at.w) return;
    this.at.w = this.el.offsetWidth;
    this.at.h = this.el.offsetHeight;
  }
  draw(): void {
    const faded = this.seen.toFixed(2);
    if (faded !== this.faded) this.el.style.opacity = this.faded = faded;
    if (this.seen > 0) this.el.style.transform = `translate3d(${(this.at.x - this.at.w / 2).toFixed(2)}px, ${(this.at.y - this.at.h - this.lift).toFixed(2)}px, 0)`;
  }
}

/** One drawn ghost, used again for whoever comes next. */
class Rider {
  readonly bike = makeBike();
  readonly look = { value: 1 };
  readonly outfit = new Outfit(this.bike, this.look);
  private worn = '';
  readonly state = new BikeState();
  readonly anim: BikeAnimator;
  readonly tag: Tag;
  /** Nothing drawn since it was last hidden, so there is nothing to change smoothly from. */
  fresh = true;
  height = 0; // of the name, following the bike without its bumps
  blocked = 0; // seconds since something came in between
  wait = 0; // seconds until the next look

  constructor(ground: (x: number, z: number) => number, group: THREE.Group, names: HTMLElement) {
    this.anim = new BikeAnimator(ground);
    this.tag = new Tag(names);
    group.add(this.bike.mesh);
    this.hide();
  }
  wear(worn: Record<Slot, string>): void {
    const all = packWorn(worn);
    if (all === this.worn) return;
    this.worn = all;
    this.outfit.wear(worn);
    this.anim.pedals = this.outfit.pedals;
  }
  hide(): void {
    this.bike.mesh.visible = false;
    this.fresh = true;
    this.tag.seen = 0;
    this.tag.draw();
  }
}

/** Everyone you ride against. They set off from exactly where you do, the moment you do. */
export class Ghosts {
  readonly group = new THREE.Group();
  /** Where the ghosts in view are, for the little map. */
  readonly spots: THREE.Vector3[] = [];
  private list: Rival[] = [];
  private readonly riders: Rider[];
  private readonly head = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();

  constructor(private readonly ground: (x: number, z: number) => number, private readonly names: HTMLElement) {
    // One from the start, and a speck of everything a hat can be made of, so that all shaders are ready before the first ride.
    this.riders = [new Rider(ground, this.group, names)];
    const speck = new THREE.BoxGeometry(0.01, 0.01, 0.01).toNonIndexed();
    speck.setAttribute('color', speck.getAttribute('normal'));
    edges(speck);
    for (const m of HAT_LOOKS) {
      const s = new THREE.Mesh(speck, hologram(m, { value: 0 }));
      s.visible = false;
      this.group.add(s);
    }
  }

  set(list: Rival[]): void {
    this.list = list;
    while (this.riders.length < list.length) this.riders.push(new Rider(this.ground, this.group, this.names));
    list.forEach((r, i) => {
      this.riders[i].wear(r.worn);
      this.riders[i].tag.write(r.mine ? say('Your Best') : r.name, r.mine);
    });
    for (const r of this.riders) r.anim.reset();
    this.hide();
  }
  get count(): number {
    return this.list.length;
  }

  /** `ticks` is the clock of the run. */
  update(ticks: number, dt: number, me: BikeState, camera: THREE.Camera, world: World): void {
    this.spots.length = 0;
    camera.updateMatrixWorld();
    const ease = (rate: number): number => 1 - Math.exp(-rate * dt);
    const shown: Tag[] = [];
    const fresh: boolean[] = [];
    this.list.forEach(({ ghost }, i) => {
      const r = this.riders[i];
      const { state: s, bike, tag } = r;
      if (ticks > ghost.length * 6 + 90) return r.hide();
      ghost.sample(ticks, s);
      const d = Math.hypot(s.x - me.x, s.y - me.y, s.z - me.z);
      this.head.set(s.x, s.y + 1.6, s.z);
      const far = this.head.distanceTo(camera.position);
      // Fainter where you ride yourself, and faintest right in front of the camera, but never gone.
      r.look.value = 0.92 * clamp((far - 1.5) / 3, 0.16, 1) * lerp(0.45, 1, clamp((d - 0.6) / 3, 0, 1));
      r.anim.update(s, dt);
      r.anim.apply(bike.bones);
      r.outfit.update({ time: wind.value, dt, speed: s.speed, air: !s.grounded, boosting: s.boosting === 1, show: false, crank: r.anim.crank });
      bike.mesh.position.set(s.x, r.anim.rootY, s.z);
      bike.mesh.rotation.y = s.heading;
      bike.mesh.visible = true;
      this.spots.push(bike.mesh.position);

      // Is there anything in between? Not asked every frame, and not in the same frame for everyone.
      if ((r.wait -= dt) <= 0 || r.fresh) {
        r.wait = 0.1 + i * 0.004;
        r.blocked = far < FAR && sees(world, camera.position, this.head) ? 0 : r.blocked + r.wait;
      }
      r.height = r.fresh ? s.y : clamp(r.height + s.vy * dt + (s.y - r.height) * ease(7), s.y - 0.3, s.y + 0.3);
      const at = this.spot.set(s.x, r.height + 2.25 + Math.min(0.5, r.outfit.tall), s.z).project(camera);
      const inView = at.z < 1 && Math.abs(at.x) < 1.1 && Math.abs(at.y) < 1.1 && far > 2;
      // A post you fly past shouldn't make the name blink.
      const want = inView && r.blocked < 0.2 ? clamp((FAR - far) / (FAR - NEAR), 0, 1) : 0;
      tag.seen = r.fresh ? want : tag.seen + (want - tag.seen) * ease(want > tag.seen ? 12 : 9);
      if (tag.seen < 0.01 && want === 0) tag.seen = 0;
      if (at.z < 1) {
        tag.at.x = (at.x * 0.5 + 0.5) * innerWidth;
        tag.at.y = (0.5 - at.y * 0.5) * innerHeight;
      } else tag.seen = 0;
      if (tag.seen > 0) {
        tag.measure();
        shown.push(tag);
        fresh.push(r.fresh);
      } else tag.draw();
      r.fresh = false;
    });
    const up = stack(shown.map((t) => t.at));
    shown.forEach((t, i) => {
      t.lift = fresh[i] ? up[i] : t.lift + (up[i] - t.lift) * ease(14);
      t.draw();
    });
    for (let i = this.list.length; i < this.riders.length; i++) this.riders[i].hide();
  }

  hide(): void {
    this.spots.length = 0;
    for (const r of this.riders) if (!r.fresh) r.hide();
  }
}
