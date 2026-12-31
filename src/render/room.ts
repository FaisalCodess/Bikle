import * as THREE from 'three';
import { DEALS } from '../deals';
import { RARITIES, RARITY_COLOUR, SLOTS, STARTER, itemOf, type BoxKind, type Item, type Slot } from '../items';
import { Rng } from '../sim/rng';
import { B, EXTRA, REST, makeBike } from './bikeRig';
import { BoostFx } from './boost';
import { Crate, LOOK } from './box';
import { Puffs } from './effects';
import { Mesher } from './mesher';
import { Outfit } from './outfit';
import type { RigMesh } from './rig';
import { picture } from './studio';

/**
 * The shop, the box store and the garage: one long building of their own, away from the map. From left to right: the vault with the
 * Bikles, the shop with the day's items on racks and on the counter, a stage where your bike tries one on, the store where boxes are
 * opened, and the garage, where your bike stands between the things it wears. The camera walks about in there.
 * Everything that is written or pressed lies on the page; `place` keeps it over the things it belongs to.
 */
export type Place = 'shop' | 'ware' | 'deals' | 'boxes' | 'garage' | 'rack';
const STAGE = 13;
const VAULT = -14;
const BOXES = 26.5;
const GARAGE = 40;
/** The walls between them. */
const WALLS = [-8, 7.5, 20, 33];
const GAP = 2.02; // between two deals
const TAN = Math.tan((34 / 2) * (Math.PI / 180));
const TOP = 0.56; // of the pedestal
const LONG = 6; // metres of trail
const SWIFT = 9.5; // how quickly the camera walks
const NARROW = 1.2; // screens taller than this ratio see one corner at a time
const CORNERS = [-2.95, 0, 2.95];
const SIDES = [-3.45, 0, 3.45]; // of the garage

/** Where the items stand, the best one first: on the pedestal, four on the rack, three on the counter. */
const SPOTS: [x: number, y: number, z: number, size: number][] = [
  [0, TOP, 0.25, 2.1], [-2.87, 1.78, 0, 1], [-1.85, 1.78, 0, 1], [-2.87, 0.64, 0, 1], [-1.85, 0.64, 0, 1], [1.62, 1.02, 0.05, 0.95], [2.46, 1.02, 0.05, 0.95], [3.24, 1.02, 0.05, 0.95],
];
/** Where what you wear hangs in the garage. The bike itself stands in the middle. */
const HOOKS: Record<Exclude<Slot, 'model'>, [x: number, y: number, z: number, size: number]> = {
  helmet: [-4.05, 1.86, 0, 0.98], hat: [-2.9, 1.86, 0, 0.98], wheels: [-4.05, 0.66, 0, 0.98], suit: [-2.9, 0.66, 0, 0.98], trail: [3.45, 2.1, -0.15, 0.92], bike: [2.9, 0.98, 0.05, 1], boost: [4.05, 0.98, 0.05, 1],
};
const RIDER = [B.pelvis, B.torso, B.head, B.armLU, B.armLF, B.armRU, B.armRF, B.legLU, B.legLF, B.legRU, B.legRF];
const ALL = Array.from({ length: REST.length + EXTRA }, (_, i) => i);
/** What of a rider on a bike is on show, how big, and which height of it stands on the board. */
const SHOW: Partial<Record<Slot, { bones: number[]; scale: number; foot: number; z?: number }>> = {
  model: { bones: ALL.filter((b) => !(RIDER as number[]).includes(b)), scale: 0.43, foot: 0 },
  bike: { bones: ALL.filter((b) => !(RIDER as number[]).includes(b)), scale: 0.43, foot: 0 },
  wheels: { bones: [B.wheelF], scale: 0.98, foot: 0, z: 0.76 },
  suit: { bones: [B.torso, B.armLU, B.armLF, B.armRU, B.armRF], scale: 0.95, foot: 1.02, z: 0.02 },
  helmet: { bones: [B.head], scale: 1.5, foot: 1.67, z: 0.1 },
  hat: { bones: [B.head], scale: 0.98, foot: 1.67, z: 0.1 },
};
const only = (rig: RigMesh, bones: number[]): void => rig.bones.forEach((b, i) => b.scale.setScalar(bones.includes(i) ? 1 : 0.0001));

const solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const light = new THREE.MeshBasicMaterial({ vertexColors: true });
const mesh = (m: Mesher, mat: THREE.Material = solid): THREE.Mesh => {
  const g = new THREE.Mesh(m.geometry(), mat);
  g.castShadow = g.receiveShadow = mat === solid;
  return g;
};

/** A bolt nut lying any way round: the money of this place. */
function nut(m: Mesher, x: number, y: number, z: number, r: number, turn: THREE.Euler): void {
  const p = (a: number, rad: number, h: number): number[] => new THREE.Vector3(Math.sin(a) * rad, h, Math.cos(a) * rad).applyEuler(turn).add(new THREE.Vector3(x, y, z)).toArray();
  const [T, h] = [Math.PI / 3, r * 0.34];
  for (let i = 0; i < 6; i++) {
    const [a, b] = [i * T, (i + 1) * T];
    m.paint(i & 1 ? '#ffc03c' : '#f5a81f');
    m.quad(p(a, r, -h), p(b, r, -h), p(b, r, h), p(a, r, h));
    m.paint('#ffd05e');
    m.quad(p(a, r, h), p(b, r, h), p(b, r * 0.5, h), p(a, r * 0.5, h));
    m.quad(p(b, r, -h), p(a, r, -h), p(a, r * 0.5, -h), p(b, r * 0.5, -h));
    m.paint('#a85f10');
    m.quad(p(b, r * 0.5, -h), p(a, r * 0.5, -h), p(a, r * 0.5, h), p(b, r * 0.5, h));
  }
}
/** A heap of them, `w` by `d` wide and `h` high in the middle. */
function heap(m: Mesher, x: number, y: number, z: number, w: number, h: number, d: number, n: number, rng: Rng, r = 0.1): void {
  for (let i = 0; i < n; i++) {
    const a = rng.next() * 6.283;
    const k = Math.sqrt((i + 0.5) / n);
    nut(m, x + Math.cos(a) * k * w * 0.5, y + r * 0.35 + h * (1 - k * k), z + Math.sin(a) * k * d * 0.5, r * (0.85 + rng.next() * 0.3), new THREE.Euler((rng.next() - 0.5) * 1.5, rng.next() * 6, (rng.next() - 0.5) * 1.5));
  }
}
/** A closed box, like the ones you open. */
function chest(m: Mesher, x: number, y: number, z: number, s: number, kind: BoxKind, yaw = 0): void {
  const c = LOOK[kind];
  m.frame(x, y, z, yaw, s);
  for (let i = 0; i < 4; i++) m.paint(c.side, 0.07).box(0, 0.14 + i * 0.245, 0, 1.6, 0.215, 1.6);
  m.paint(c.plank).box(0, 0.5, 0, 1.54, 0.98, 1.54);
  m.paint(c.side, 0.07).box(0, 1.1, 0, 1.76, 0.16, 1.76);
  const q = (r: number, h: number, i: number): number[] => [[-r, h, r], [r, h, r], [r, h, -r], [-r, h, -r]][i & 3];
  m.paint(c.plank, 0.08);
  for (let i = 0; i < 4; i++) m.quad(q(0.84, 1.18, i), q(0.84, 1.18, i + 1), q(0.5, 1.38, i + 1), q(0.5, 1.38, i));
  m.paint(c.side).quad(q(0.5, 1.38, 0), q(0.5, 1.38, 1), q(0.5, 1.38, 2), q(0.5, 1.38, 3));
  m.paint(c.strap, 0.06);
  for (const i of [-1, 1]) for (const k of [-1, 1]) m.box(i * 0.82, 0.59, k * 0.82, 0.17, 1.18, 0.17);
  m.box(0, 1.39, 0, 0.2, 0.05, 1.02).box(0, 0.075, 0.82, 1.64, 0.13, 0.13);
  m.paint(c.lock).box(0, 1, 0.9, 0.26, 0.3, 0.12);
  m.world();
}

/** A lamp from the ceiling, and its light. */
function lamp(m: Mesher, g: Mesher, x: number): void {
  m.paint('#241a2a').box(x, 5.6, 0.3, 0.025, 2.8, 0.025).paint('#ffb534').cyl(x, 4.02, 0.3, 0.42, 0.1, 0.26, 16, false).cyl(x, 4.02, 0.3, 0.42, 0.1, 0.262, 16);
  g.paint('#fff0b8', 0).cyl(x, 3.96, 0.3, 0.16, 0.2, 0.07, 12);
}

/** One thing for sale, turning on its own little plate. */
class Ware {
  readonly group = new THREE.Group();
  private readonly turn = new THREE.Group();
  private readonly outfit: Outfit | null = null;
  private lift = 0;
  constructor(readonly item: Item, x: number, y: number, z: number, private readonly size: number, public angle: number, worn: Record<Slot, string> = STARTER, plate = true) {
    const show = SHOW[item.slot];
    const base = new Mesher();
    const r = size > 1.5 ? 0.62 : 0.36;
    base.paint('#2f2338').cyl(0, 0, 0, r, r, 0.045, 24).paint('#fff3dc').cyl(0, 0.045, 0, r * 0.9, r * 0.9, 0.008, 24);
    const rim = new Mesher();
    rim.paint(RARITY_COLOUR[item.rarity], 0).cyl(0, 0.012, 0, r * 1.05, r * 1.05, 0.02, 24, false);
    if (plate) this.group.add(mesh(base), mesh(rim, light));
    this.group.add(this.turn);
    this.group.position.set(x, y, z);
    this.turn.position.y = 0.055;
    if (show) {
      const rig = makeBike();
      this.outfit = new Outfit(rig);
      this.outfit.wear({ ...worn, [item.slot]: item.id });
      only(rig, show.bones);
      // The dragon has wings, and needs more room than the others.
      const s = show.scale * size * (item.shape === 'dragon' ? 0.78 : size > 1.5 && item.slot !== 'model' && item.slot !== 'bike' ? 0.86 : 1);
      rig.mesh.scale.setScalar(s);
      rig.mesh.position.set(0, -show.foot * s, -(show.z ?? 0) * s);
      this.turn.add(rig.mesh);
      if (item.slot === 'suit') this.turn.add(mesh(new Mesher().paint('#b9834f').cyl(0, 0, 0, 0.04 * size, 0.04 * size, 0.62 * size, 8).cyl(0, 0.66 * size, 0.02, 0.075 * size, 0.05 * size, 0.09 * size, 8)));
    } else if (item.slot === 'trail') this.turn.add(this.spool(size));
    else this.turn.add(this.bottle(size));
  }

  /** Trails come on a spool, with a bit of it rolled out. */
  private spool(s: number): THREE.Object3D {
    const hues = this.item.colours.map((c) => (c === '#000000' ? '#5b4336' : c));
    const m = new Mesher();
    const R = 0.27 * s;
    const across = (x: number, r: number, w: number): void => {
      for (let i = 0; i < 20; i++) {
        const [a, b] = [(i / 20) * 6.2832, ((i + 1) / 20) * 6.2832];
        const p = (t: number, side: number, rad = r): number[] => [x + side * w * 0.5, R + Math.cos(t) * rad, Math.sin(t) * rad];
        m.quad(p(a, -1), p(a, 1), p(b, 1), p(b, -1));
        for (const side of [-1, 1]) side > 0 ? m.tri(...(p(a, 1) as [number, number, number]), ...(p(a, 1, 0) as [number, number, number]), ...(p(b, 1) as [number, number, number])) : m.tri(...(p(a, -1) as [number, number, number]), ...(p(b, -1) as [number, number, number]), ...(p(a, -1, 0) as [number, number, number]));
      }
    };
    m.paint('#c98a55');
    across(-0.17 * s, R, 0.035 * s);
    across(0.17 * s, R, 0.035 * s);
    const bands = 6;
    for (let i = 0; i < bands; i++) {
      m.paint(hues[i % hues.length], 0.03);
      across((-0.125 + i * 0.05) * s, R * 0.8, 0.05 * s);
    }
    // The end of it runs down over the plate
    for (let i = 0; i < 12; i++) {
      const at = (t: number): [number, number] => [0.012 + Math.max(0, 0.1 - t) * 0.9 * s, R * 0.75 + t * 0.34 * s];
      const [y0, z0] = at(i / 12);
      const [y1, z1] = at((i + 1) / 12);
      m.paint(hues[Math.floor((i / 12) * hues.length * 0.999)], 0.02);
      if (this.item.shape !== 'dash' || i % 2) m.quad([-0.12 * s, y0, z0], [-0.12 * s, y1, z1], [0.12 * s, y1, z1], [0.12 * s, y0, z0]);
    }
    return mesh(m);
  }
  /** Boosts come bottled, with a picture of what they do. */
  private bottle(s: number): THREE.Object3D {
    const [a, b = a, c = b] = this.item.colours;
    const g = new THREE.Group();
    const m = new Mesher();
    m.paint(a).cyl(-0.16 * s, 0, 0, 0.115 * s, 0.115 * s, 0.4 * s, 12).cyl(-0.16 * s, 0.4 * s, 0, 0.115 * s, 0.045 * s, 0.09 * s, 12);
    m.paint(c).cyl(-0.16 * s, 0.13 * s, 0, 0.119 * s, 0.119 * s, 0.16 * s, 12, false);
    m.paint('#d8d3e0').cyl(-0.16 * s, 0.49 * s, 0, 0.035 * s, 0.035 * s, 0.07 * s, 8).box(-0.16 * s, 0.57 * s, 0, 0.13 * s, 0.03 * s, 0.03 * s);
    const into = document.createElement('canvas');
    const map = new THREE.CanvasTexture(into);
    map.colorSpace = THREE.SRGBColorSpace;
    const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.62 * s, 0.62 * s), new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    flame.position.set(0.14 * s, 0.36 * s, 0);
    into.width = into.height = 1;
    document.body.append(into); // pictures are only taken for what is on the page
    into.style.display = 'none';
    picture(this.item, into);
    let n = 0;
    flame.onBeforeRender = () => {
      if (n++ < 90) map.needsUpdate = true;
      else if (into.isConnected) into.remove();
    };
    g.add(mesh(m), flame);
    return g;
  }

  update(time: number, dt: number, hot: boolean): void {
    this.lift += ((hot ? 1 : 0) - this.lift) * (1 - Math.exp(-12 * dt));
    // Bottles, spools and clothes have a front. Bikes and wheels go round, and quicker when you look at them.
    // The angle is added up step by step: time multiplied by a speed that changes would throw it about.
    const { slot } = this.item;
    if (slot === 'boost') this.turn.rotation.y = Math.sin(time * 0.8 + this.angle) * 0.3;
    else if (slot !== 'model' && slot !== 'bike' && slot !== 'wheels') this.turn.rotation.y = 0.35 + Math.sin((this.angle += dt * (0.55 + this.lift * 0.9))) * (0.55 + this.lift * 0.35);
    else this.turn.rotation.y = this.angle += dt * (0.35 + this.lift * 1.5);
    this.turn.position.y = 0.055 + this.lift * 0.05 * this.size + (this.size > 1.5 ? 0.04 + Math.sin(time * 1.6) * 0.03 : 0);
    this.turn.scale.setScalar(1 + this.lift * 0.09);
    this.outfit?.update({ time, dt, speed: 0, air: false, boosting: false, show: true, crank: 0 });
  }
  dispose(): void {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      if (o instanceof THREE.SkinnedMesh) (o.skeleton.dispose(), (o.material as THREE.Material).dispose());
    });
    this.group.removeFromParent();
  }
}

export class Room {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1.6, 0.5, 60);
  private place: Place = 'shop';
  private corner = 1;
  /** The middle of the turntable the bike stands on. */
  private x = STAGE;
  private wares: Ware[] = [];
  private pins: { el: HTMLElement; at: THREE.Vector3; w: number; h: number; px: number }[] = [];
  /** The item that is being looked at. */
  hot = -1;
  private time = 0;
  /** Where the camera is: middle of what it sees, and how far away. */
  private readonly eye = new THREE.Vector3(0, 1.7, 12);
  private readonly pace = new THREE.Vector3();
  private half = 8; // how much of the back wall is in the picture, to each side
  /** The shadows need drawing again. */
  shade = true;
  private odd = false;
  private jump = true;
  private up = 0;
  private above = 0;
  private readonly lean = new THREE.Vector2();
  private readonly mouse = new THREE.Vector2();
  // The stage
  private readonly rig = makeBike();
  private readonly outfit = new Outfit(this.rig);
  readonly boost = new BoostFx();
  private readonly rays: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private ribbon: THREE.Mesh | null = null;
  private readonly key = new THREE.DirectionalLight('#ffe3b8', 2.3);
  private readonly parts = new Map<Slot, { ware: Ware; key: string }>();
  private trying: Slot | null = null;
  private yaw = 0.62; // it goes on turning, whatever it puts on
  private show = 0;
  private readonly nozzle = { at: new THREE.Vector3(), back: new THREE.Vector3(), v: new THREE.Vector3() };
  // Who sells it all
  private readonly keeper = makeBike();
  private readonly dressed = new Outfit(this.keeper);
  private nod = 0;
  // The boxes
  readonly crate = new Crate();
  private readonly dust = new Puffs(240);
  private twist = -0.42;
  /** What has come out of the box, and how long ago. */
  private won: { ware: Ware; since: number } | null = null;

  constructor() {
    const { scene } = this;
    scene.background = new THREE.Color('#1c1222');
    scene.add(new THREE.HemisphereLight('#fff0dc', '#7a5a72', 1.75));
    const { key } = this;
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -10.24, right: 10.24, top: 10.24, bottom: -10.24, near: 1, far: 30 });
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.02;
    scene.add(key, key.target);
    this.rays = new THREE.Mesh(
      new THREE.PlaneGeometry(12.2, 14).translate(0.8, 0, 0),
      new THREE.ShaderMaterial({
        uniforms: { uColour: { value: new THREE.Color('#6b38b0') }, uTime: { value: 0 } },
        vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vP; uniform vec3 uColour; uniform float uTime;
          void main(){
            float r = length(vP);
            float a = atan(vP.y, vP.x) / 6.2831853 * 11.0 + uTime * 0.12;
            float w = fwidth(a) * 0.7;
            float ray = smoothstep(0.25 - w, 0.25 + w, abs(fract(a) - 0.5));
            vec3 dark = vec3(0.022, 0.011, 0.03);
            vec3 c = mix(uColour * 0.62, uColour, ray);
            c = mix(c + 0.22 * exp(-r * r * 0.22), dark, smoothstep(2.4, 7.4, r));
            gl_FragColor = linearToOutputTexel(vec4(c, 1.0));
          }`,
      }),
    );
    this.rays.position.set(STAGE, 1.9, -2.12);
    scene.add(this.rays);
    this.build();
    this.dressed.wear({ ...STARTER, suit: 'suit.slate', helmet: 'helmet.cream', hat: 'hat.prop' });
    only(this.keeper, RIDER.slice(0, 7));
    this.keeper.mesh.position.set(3.92, -0.12, -0.66);
    // A moustache, over the helmet. Nobody asks.
    const tache = new Mesher().paint('#fff3dc');
    for (const s of [1, -1]) tache.box(s * 0.055, 0, 0, 0.12, 0.045, 0.05, 0, 0, s * -0.35).box(s * 0.13, -0.035, -0.012, 0.075, 0.035, 0.04, s * 0.3, 0, s * 0.5);
    const t = mesh(tache);
    t.position.set(0, 1.8 - REST[B.head][1], 0.335 - REST[B.head][2]);
    this.keeper.bones[B.head].add(t);
    scene.add(this.keeper.mesh);
    this.rig.mesh.position.set(STAGE, 0.3, 0);
    this.crate.group.position.set(BOXES, 0.25, 0.2);
    this.crate.group.scale.setScalar(1.12);
    scene.add(this.rig.mesh, this.boost.group, this.crate.group, this.dust.mesh);
    addEventListener('pointermove', (e) => this.mouse.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5), { passive: true });
  }

  /** Hangs from the ceiling, and throws no shadow on the wall behind it. */
  private hanging(m: Mesher): void {
    const g = mesh(m);
    g.castShadow = false;
    this.scene.add(g);
  }
  private build(): void {
    // Every part of the building is a piece of its own: what is out of sight costs nothing.
    const [m, stage, vault] = [new Mesher(), new Mesher(), new Mesher()];
    const [up, over] = [new Mesher(), new Mesher()];
    const [g, rim, gold] = [new Mesher(), new Mesher(), new Mesher()];
    const part = (x: number): Mesher => (x < WALLS[0] ? vault : x > WALLS[1] ? stage : m);
    const rng = new Rng(11);
    // Floor, in the colours of the finish line
    for (let i = -28; i < 25; i++) for (let k = -3; k < 13; k++) part(i * 0.8 + 0.4).paint((i + k) & 1 ? '#3a2a46' : '#e9d8b6', 0.03).box(i * 0.8 + 0.4, -0.05, k * 0.8 + 0.4, 0.8, 0.1, 0.8);
    // Boards along the back wall: teal in the shop, steel in the vault, dark behind the stage
    for (let i = -56; i < 50; i++) {
      const x = i * 0.4 + 0.2;
      const zone = x < WALLS[0] ? '#4a3d66' : x > WALLS[1] ? '#241730' : i & 1 ? '#1f7f79' : '#1b736e';
      part(x).paint(zone, 0.05).box(x, 4.4, -2.3, 0.385, 9, 0.12);
    }
    m.paint('#241a2a').box(-0.25, 0.4, -2.2, 15.5, 0.8, 0.12).paint('#ffb534').box(-0.25, 0.83, -2.19, 15.5, 0.07, 0.14);
    for (const x of WALLS.slice(0, 2)) {
      m.paint('#ff6a2b').box(x, 4.4, -1.9, 0.42, 9, 0.7);
      for (let i = 0; i < 12; i++) m.paint(i & 1 ? '#fff3dc' : '#ff6a2b', 0.02).box(x, 0.35 + i * 0.7, -1.54, 0.5, 0.7, 0.1);
    }
    // A striped awning over the counter, and another one over the rack
    for (const [from, to] of [[1.1, 4.75], [-3.55, -1.17]]) {
      const n = Math.round((to - from) / 0.3);
      const w = (to - from) / n;
      for (let i = 0; i < n; i++) {
        const x = from + (i + 0.5) * w;
        m.paint(i & 1 ? '#fff3dc' : '#ff5a36', 0.02);
        m.box(x, 3.22, -1.35, w, 0.05, 1.7, 0, 0.3);
        for (let k = 0; k < 6; k++) {
          const [a, b] = [Math.PI * (1 + k / 6), Math.PI * (1 + (k + 1) / 6)];
          const p = (t: number): number[] => [x + Math.cos(t) * w * 0.5, 2.88 + Math.sin(t) * 0.13, -0.52];
          m.quad([x, 2.98, -0.52], p(a), p(b), [x, 2.98, -0.52]);
        }
        m.box(x, 2.93, -0.53, w, 0.1, 0.02);
      }
    }
    // The rack
    const wood = '#b9834f';
    for (const x of [-3.42, -2.36, -1.3]) m.paint('#8a5a34').box(x, 1.45, -0.3, 0.09, 2.9, 0.09).box(x, 1.45, 0.34, 0.09, 2.9, 0.09);
    for (const y of [0.6, 1.74]) m.paint(wood).box(-2.36, y, 0.02, 2.24, 0.08, 0.86).paint('#ffb534').box(-2.36, y, 0.46, 2.24, 0.1, 0.03);
    m.paint('#8a5a34').box(-2.36, 1.5, -0.36, 2.16, 2.6, 0.04);
    m.paint('#d39a66');
    for (const x of [-2.89, -1.83]) for (const y of [1.17, 2.3]) m.box(x, y, -0.33, 0.96, 0.98, 0.02);
    // The pedestal: three steps, chequered round the middle
    m.paint('#fff3dc').cyl(0, 0, 0.25, 1.12, 1.12, 0.16, 32).paint('#ff5a36').cyl(0, 0.44, 0.25, 0.8, 0.8, 0.12, 32);
    for (let i = 0; i < 32; i++) {
      const [a, b] = [(i / 32) * 6.2832, ((i + 1) / 32) * 6.2832];
      for (const k of [0, 1]) {
        const p = (t: number, y: number): number[] => [Math.sin(t) * 0.92, y, 0.25 + Math.cos(t) * 0.92];
        m.paint((i + k) & 1 ? '#241a2a' : '#fff3dc', 0.02).quad(p(a, 0.16 + k * 0.14), p(b, 0.16 + k * 0.14), p(b, 0.3 + k * 0.14), p(a, 0.3 + k * 0.14));
      }
    }
    m.paint('#ffb534').cyl(0, 0.435, 0.25, 0.93, 0.93, 0.012, 32);
    // The counter
    for (let i = 0; i < 11; i++) m.paint(i & 1 ? '#2b8f88' : '#248079', 0.04).box(1.26 + i * 0.32 + 0.09, 0.47, 0.02, 0.31, 0.94, 0.9);
    m.paint(wood).box(2.95, 0.98, 0.02, 3.62, 0.09, 1.06).paint('#241a2a').box(2.95, 0.05, 0.02, 3.56, 0.1, 0.96);
    // What hangs behind it: the slate with the time on it, and tools on their pegs
    m.paint('#8a5a34').box(2.2, 2.22, -2.12, 1.86, 1, 0.08).paint('#2a3330').box(2.2, 2.22, -2.07, 1.7, 0.84, 0.04);
    m.paint('#d8d3e0');
    for (let i = 0; i < 3; i++) {
      const x = 5.35 + i * 0.34;
      m.box(x, 2.0, -2.14, 0.07, 0.62 - i * 0.1, 0.05).box(x - 0.07, 2.36 - i * 0.05, -2.14, 0.06, 0.16, 0.05, 0, 0, 0.4).box(x + 0.07, 2.36 - i * 0.05, -2.14, 0.06, 0.16, 0.05, 0, 0, -0.4);
    }
    // Tyres to sit on, on both sides
    for (const [x, n] of [[-5.55, 4], [5.9, 3], [-6.5, 2]]) for (let i = 0; i < n; i++) {
      const z = -1.2 + (i & 1) * 0.06;
      m.paint(i === n - 1 && x < 0 ? '#fff3dc' : '#2c2433', 0.06).cyl(x, i * 0.27, z, 0.46, 0.5, 0.12, 14, true, i).cyl(x, i * 0.27 + 0.12, z, 0.5, 0.44, 0.12, 14, true, i).paint('#15101a').cyl(x, i * 0.27 + 0.241, z, 0.25, 0.25, 0.004, 12);
    }
    // Your next box
    chest(m, -4.3, 0, 0.1, 0.56, 'legendary', 0.22);
    chest(m, -4.36, 0.78, 0.06, 0.44, 'rare', -0.18);
    chest(m, -4.3, 1.4, 0.06, 0.34, 'daily', 0.3);
    // A barrel full of Bikles in front of the counter
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.2832;
      const p = (t: number, y: number, r: number): number[] => [3.96 + Math.sin(t) * r, y, 0.98 + Math.cos(t) * r];
      const b = a + 0.5236;
      m.paint(i & 1 ? '#c98a55' : '#a86d40');
      m.quad(p(a, 0, 0.29), p(b, 0, 0.29), p(b, 0.36, 0.36), p(a, 0.36, 0.36));
      m.quad(p(a, 0.36, 0.36), p(b, 0.36, 0.36), p(b, 0.7, 0.3), p(a, 0.7, 0.3));
    }
    m.paint('#241a2a').cyl(3.96, 0.16, 0.98, 0.335, 0.345, 0.05, 12, false).cyl(3.96, 0.52, 0.98, 0.35, 0.335, 0.05, 12, false);
    heap(m, 3.96, 0.66, 0.98, 0.56, 0.2, 0.56, 46, rng, 0.085);
    // Lamps, and flags on a line
    for (const x of [-2.36, 0, 2.95, VAULT - 3, VAULT, VAULT + 3]) {
      lamp(x < WALLS[0] ? over : up, x < WALLS[0] ? gold : g, x);
    }
    const flags = ['#ff5a36', '#ffb534', '#fff3dc', '#a6d65c', '#22a7d8', '#ec2f5e'];
    for (let i = 0; i < 34; i++) {
      const at = (k: number): number[] => {
        const u = (k % 8.5) / 8.5;
        return [-7.6 + k * 0.44, 4.75 - Math.sin(u * Math.PI) * 0.42, -1.2];
      };
      const [a, b] = [at(i), at(i + 0.86)];
      up.paint(flags[i % flags.length], 0.02).quad(a, [(a[0] + b[0]) / 2, a[1] - 0.36, -1.2], b, a);
    }
    this.stand(stage, rim, STAGE);
    this.vault(vault, gold, rng);
    this.hanging(up);
    this.hanging(over);
    this.scene.add(mesh(m), mesh(stage), mesh(vault), mesh(g, light), mesh(rim, light), mesh(gold, light));
    this.store();
    this.garage(rng);
  }
  /** A turntable with a lit rim, for a bike. */
  private stand(m: Mesher, g: Mesher, X: number): void {
    m.paint('#2f2338').cyl(X, 0, 0, 2.25, 2.25, 0.16, 40).paint('#fff3dc').cyl(X, 0.16, 0, 1.95, 1.95, 0.08, 40);
    for (let i = 0; i < 40; i++) {
      const [a, b] = [(i / 40) * 6.2832, ((i + 1) / 40) * 6.2832];
      const p = (t: number, r: number): number[] => [X + Math.sin(t) * r, 0.244, Math.cos(t) * r];
      m.paint(i & 1 ? '#241a2a' : '#ffb534', 0.02).quad(p(a, 1.72), p(a, 1.95), p(b, 1.95), p(b, 1.72));
    }
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * 6.2832;
      g.paint('#ffe9a8', 0).cyl(X + Math.sin(a) * 2.1, 0.16, Math.cos(a) * 2.1, 0.05, 0.05, 0.03, 8);
    }
  }

  /** Five ways to carry Bikles home, each one bigger than the last. */
  private vault(m: Mesher, g: Mesher, rng: Rng): void {
    const X = (i: number): number => VAULT + (i - 2) * GAP;
    // Rows of lockers all along the wall, here and there one of gold
    for (let i = -13; i < 12; i++) for (let k = 0; k < 9; k++) {
      const [lx, ly] = [VAULT + i * 0.52 + 0.1, 0.32 + k * 0.52];
      if (Math.hypot(lx - X(4), ly - 1.5) < 1.42 || lx > -8.3) continue;
      const gold = rng.next() < 0.09;
      m.paint(gold ? '#f5a81f' : '#6a5a8c', gold ? 0.03 : 0.07).box(lx, ly, -2.2, 0.49, 0.49, 0.09).paint(gold ? '#ffd05e' : '#8475a6').box(lx, ly + 0.1, -2.14, 0.2, 0.05, 0.03).paint('#2f2338').box(lx, ly - 0.08, -2.15, 0.06, 0.09, 0.02);
    }
    // Each stands on a crate of its own, a bit higher than the one before
    for (let i = 0; i < 4; i++) {
      const h = 0.42 - i * 0.07;
      m.paint('#8a5a34').box(X(i), h / 2, 0, 1.6, h, 1.3).paint(i ? '#b9834f' : '#ffb534').box(X(i), h, 0, 1.68, 0.07, 1.38);
    }
    // Starter pack: a toolbox with a bow on it
    let [x, y] = [X(0), 0.455];
    m.paint('#e5383f').box(x - 0.16, y + 0.2, 0.05, 0.98, 0.4, 0.5).paint('#b5282f').box(x - 0.16, y + 0.42, 0.05, 1.02, 0.05, 0.54);
    m.paint('#fff3dc').box(x - 0.16, y + 0.225, 0.05, 0.14, 0.46, 0.55).box(x - 0.29, y + 0.54, 0.05, 0.24, 0.12, 0.1, 0, 0, 0.5).box(x - 0.03, y + 0.54, 0.05, 0.24, 0.12, 0.1, 0, 0, -0.5).box(x - 0.16, y + 0.5, 0.05, 0.1, 0.1, 0.12);
    heap(m, x + 0.05, y, 0.48, 1, 0.09, 0.3, 14, rng);
    chest(m, x + 0.56, y, -0.2, 0.3, 'rare', -0.4);
    // Pocketful: a sack that is far too full
    [x, y] = [X(1), 0.385];
    for (const [r0, r1, h0, h1] of [[0.3, 0.44, 0, 0.2], [0.44, 0.42, 0.2, 0.42], [0.42, 0.25, 0.42, 0.62], [0.25, 0.33, 0.62, 0.74]]) m.paint('#3f6fb5', 0.05).cyl(x - 0.22, y + h0, 0.05, r0, r1, h1 - h0, 11, false);
    m.paint('#fff3dc').cyl(x - 0.22, y + 0.6, 0.05, 0.27, 0.27, 0.05, 11, false).paint('#ffb534').box(x - 0.22, y + 0.3, 0.47, 0.26, 0.26, 0.04, 0, -0.03, 0.785);
    heap(m, x - 0.22, y + 0.7, 0.05, 0.56, 0.16, 0.56, 24, rng);
    heap(m, x + 0.1, y, 0.42, 0.8, 0.1, 0.36, 16, rng);
    chest(m, x + 0.5, y, -0.2, 0.3, 'rare', -0.3);
    chest(m, x + 0.52, y + 0.42, -0.2, 0.27, 'rare', 0.2);
    // Saddlebag: leather, with both pockets open
    [x, y] = [X(2), 0.315];
    m.paint('#6b4030').box(x - 0.12, y + 0.98, -0.1, 1.16, 0.06, 0.4);
    for (const s of [-1, 1]) {
      const bx = x - 0.12 + s * 0.35;
      m.paint('#a55a2c', 0.05).box(bx, y + 0.46, 0.06, 0.56, 0.78, 0.36).paint('#8a4722').box(bx, y + 0.5, 0.26, 0.5, 0.36, 0.05).paint('#ffb534').box(bx, y + 0.36, 0.3, 0.1, 0.12, 0.04).paint('#6b4030').box(bx, y + 0.94, 0.02, 0.44, 0.1, 0.42);
      heap(m, bx, y + 0.86, 0.13, 0.5, 0.15, 0.24, 15, rng);
    }
    m.paint('#8a5a34').box(x - 0.12, y + 0.5, -0.2, 0.1, 1, 0.1);
    heap(m, x, y, 0.5, 1.3, 0.13, 0.36, 26, rng);
    chest(m, x + 0.72, y, 0.05, 0.34, 'legendary', -0.35);
    // Trailer load
    [x, y] = [X(3), 0.245];
    m.paint('#e5383f').box(x, y + 0.42, 0, 1.6, 0.08, 1).paint('#c42d35').box(x, y + 0.58, 0.48, 1.6, 0.26, 0.05).box(x - 0.78, y + 0.58, 0, 0.05, 0.26, 1).box(x + 0.78, y + 0.58, 0, 0.05, 0.26, 1).paint('#fff3dc').box(x, y + 0.6, 0.51, 1.5, 0.06, 0.02);
    m.paint('#2c2433').box(x - 1, y + 0.4, 0, 0.42, 0.06, 0.08);
    for (const wx of [x - 0.42, x + 0.42]) for (let i = 0; i < 14; i++) {
      const p = (t: number, r: number, z: number): number[] => [wx + Math.sin(t) * r, y + 0.25 + Math.cos(t) * r, z];
      const [a, b] = [(i / 14) * 6.2832, ((i + 1) / 14) * 6.2832];
      m.paint('#2c2433').quad(p(b, 0.25, 0.68), p(a, 0.25, 0.68), p(a, 0.13, 0.68), p(b, 0.13, 0.68));
      m.quad(p(a, 0.25, 0.68), p(b, 0.25, 0.68), p(b, 0.25, 0.54), p(a, 0.25, 0.54));
      m.paint('#ffb534').quad(p(b, 0.13, 0.67), p(a, 0.13, 0.67), p(a, 0, 0.67), p(b, 0, 0.67));
    }
    heap(m, x, y + 0.48, 0.02, 1.45, 0.62, 0.9, 120, rng, 0.11);
    chest(m, x - 0.36, y + 0.86, -0.12, 0.33, 'legendary', 0.3);
    chest(m, x + 0.4, y + 0.76, -0.1, 0.33, 'legendary', -0.25);
    // The whole vault: a round door in the wall, wide open, and everything pouring out
    x = X(4);
    const O = 1.5;
    const ring = (r0: number, r1: number, z: number, hex: string, n = 32, mm = m): void => {
      for (let i = 0; i < n; i++) {
        const [a, b] = [(i / n) * 6.2832, ((i + 1) / n) * 6.2832];
        const p = (t: number, r: number): number[] => [x + Math.sin(t) * r, O + Math.cos(t) * r, z];
        mm.paint(hex, mm === g ? 0 : 0.05).quad(p(b, r1), p(a, r1), p(a, r0), p(b, r0));
      }
    };
    ring(0.98, 1.24, -2.1, '#c9c4d6');
    ring(0.9, 0.99, -2.08, '#8f88a3');
    ring(0, 0.92, -2.2, '#ffcf5a', 32, g);
    for (let i = 0; i < 12; i++) m.paint('#ffb534').box(x + Math.sin(i * 0.5236) * 1.11, O + Math.cos(i * 0.5236) * 1.11, -2.06, 0.1, 0.1, 0.06, 0, 0, i);
    // The door itself, swung open to the left
    const [c, s] = [Math.cos(0.42), Math.sin(0.42)];
    for (const [r0, r1, z, hex] of [[0.66, 0.98, 0.1, '#a9a3bb'], [0, 0.66, 0.17, '#d8d3e4'], [0.38, 0.46, 0.2, '#8f88a3'], [0, 0.17, 0.24, '#ffb534']] as const) for (let i = 0; i < 28; i++) {
      const p = (t: number, r: number, d: number = z): number[] => {
        const u = Math.sin(t) * r - 1;
        return [x - 1.16 + u * c + d * s, O + Math.cos(t) * r, -2.05 - u * s + d * c];
      };
      const [a, b] = [(i / 28) * 6.2832, ((i + 1) / 28) * 6.2832];
      m.paint(hex, 0.04).quad(p(b, r1), p(a, r1), p(a, r0), p(b, r0));
      if (r1 > 0.9) m.paint('#7d7691').quad(p(a, r1), p(b, r1), p(b, r1, -0.08), p(a, r1, -0.08));
    }
    for (let i = 0; i < 3; i++) {
      const [q, w] = [Math.cos(i * 1.0472), Math.sin(i * 1.0472)];
      const at = (u: number, v: number): number[] => {
        const k = u - 1;
        return [x - 1.16 + k * c + 0.22 * s, O + v, -2.05 - k * s + 0.22 * c];
      };
      m.paint('#ffb534').quad(at(-q * 0.5 + w * 0.035, -w * 0.5 - q * 0.035), at(q * 0.5 + w * 0.035, w * 0.5 - q * 0.035), at(q * 0.5 - w * 0.035, w * 0.5 + q * 0.035), at(-q * 0.5 - w * 0.035, -w * 0.5 + q * 0.035));
    }
    heap(m, x - 0.05, 0, -0.85, 2, 1.02, 2, 210, rng, 0.13);
    heap(m, x, 0, 0.3, 1.9, 0.2, 0.9, 44, rng, 0.12);
    for (const [cx, cy, cz, yaw, s] of [[-0.6, 0.1, 0.25, 0.4, 0.36], [0.5, 0.08, 0.35, -0.3, 0.38], [-0.02, 0.55, -0.2, 0.1, 0.36], [-0.5, 0.78, -0.75, 0.5, 0.33], [0.45, 0.74, -0.7, -0.5, 0.33], [0, 1.05, -0.85, 0, 0.33]]) chest(m, x + cx, cy, cz, s, 'legendary', yaw);
  }

  /** Where the boxes come in: a loading dock, with containers piled up at the back and one of them open. */
  private store(): void {
    const [m, g, up] = [new Mesher(), new Mesher(), new Mesher()];
    const X = BOXES;
    const [from, to] = [WALLS[2], WALLS[3]];
    // Floor of planks, and yellow lines to the open container
    for (let i = 0; i < 26; i++) for (let k = 0; k < 4; k++) m.paint(['#7a6152', '#85695a', '#705849'][(i * 2 + k) % 3], 0.05).box(from + 0.25 + i * 0.5, -0.05, -1.2 + k * 3.2 + (i & 1) * 1.1, 0.485, 0.1, 3.18);
    m.paint('#7a6152').box((from + to) / 2, -0.07, 3, to - from, 0.1, 11);
    for (const s of [-1, 1]) for (let i = 0; i < 15; i++) m.paint(i & 1 ? '#241a2a' : '#ffb534', 0.02).box(X + s * 2.36, 0.004, -1.9 + i * 0.4, 0.13, 0.014, 0.4);
    // The open one: you look right in
    const [W, T, D] = [2.3, 3.36, 5.4];
    m.paint('#1b1522').box(X, 0.02, -2.1 - D / 2, W * 2, 0.06, D);
    for (let i = 0; i < 12; i++) {
      const z = -2.3 - i * 0.45;
      for (const s of [-1, 1]) m.paint(i & 1 ? '#473064' : '#523a70', 0.03).box(X + s * (W + 0.04 + (i & 1) * 0.05), T / 2, z, 0.1, T, 0.44);
      m.paint(i & 1 ? '#33244a' : '#3a2a52', 0.03).box(X, T + 0.03, z, W * 2 + 0.2, 0.08, 0.44);
    }
    for (let i = 0; i < 12; i++) m.paint(i & 1 ? '#3c2a57' : '#453264', 0.03).box(X - W + 0.19 + i * 0.383, T / 2, -2.1 - D - (i & 1) * 0.06, 0.38, T, 0.1);
    for (const s of [-1, 1]) g.paint('#ffe2a0', 0).box(X + s * (W - 0.3), T - 0.06, -2.3 - D / 2, 0.07, 0.04, D - 0.5);
    for (const [x, y, z, s, k, yaw] of [[-1.5, 0.05, -6.5, 0.62, 'rare', 0.1], [0.05, 0.05, -6.7, 0.66, 'daily', -0.15], [1.45, 0.05, -6.4, 0.62, 'legendary', 0.2], [-0.8, 0.95, -6.6, 0.52, 'legendary', -0.2], [0.75, 0.98, -6.6, 0.52, 'rare', 0.25], [-1.6, 0.05, -4.6, 0.46, 'daily', 0.5], [1.65, 0.05, -4.5, 0.46, 'daily', -0.4]] as const) chest(m, X + x, y, z, s, k, yaw);
    // Its doors stand wide open to both sides, and the frame is orange like they are
    for (const s of [-1, 1]) {
      const x = X + s * (W + 0.16 + 1.02);
      m.paint('#e0622f', 0.03).box(x, T / 2 + 0.04, -1.99, 2.04, T - 0.1, 0.09);
      for (let i = 0; i < 5; i++) m.paint('#ec7440', 0.03).box(x - 0.78 + i * 0.39, T / 2 + 0.04, -1.93, 0.2, T - 0.34, 0.06);
      for (const o of [-0.38, 0.38]) m.paint('#d8d3e0').box(x + o, T / 2 + 0.04, -1.87, 0.055, T - 0.2, 0.055).paint('#8f88a3').box(x + o + 0.09, 1.3, -1.85, 0.3, 0.075, 0.05).box(x + o, 0.35, -1.86, 0.13, 0.12, 0.08).box(x + o, T - 0.3, -1.86, 0.13, 0.12, 0.08);
      m.paint('#b94a20').box(X + s * (W + 0.07), T / 2, -2.02, 0.16, T + 0.1, 0.24);
    }
    m.paint('#b94a20').box(X, T + 0.08, -2.02, W * 2 + 0.3, 0.18, 0.24);
    // Others round it, two high beside it and more on top
    const pile = (x0: number, x1: number, y0: number, h: number, hex: string, side: string): void => {
      const [a, b] = [Math.max(x0, from), Math.min(x1, to)];
      const n = Math.round((b - a) / 0.21);
      const w = (b - a) / n;
      for (let i = 0; i < n; i++) m.paint(i & 1 ? hex : side, 0.03).box(a + (i + 0.5) * w, y0 + h / 2, -2.34 + (i & 1) * 0.05, w * 0.98, h - 0.06, 0.12);
      m.paint(side).box((a + b) / 2, y0 + 0.07, -2.24, b - a - 0.03, 0.13, 0.16).box((a + b) / 2, y0 + h - 0.08, -2.24, b - a - 0.03, 0.13, 0.16);
      for (const x of [a, b]) m.box(x, y0 + h / 2, -2.24, 0.13, h - 0.03, 0.17);
    };
    pile(from, X - W - 0.15, 0, 2.3, '#2c6f94', '#235a7a');
    pile(X + W + 0.15, to, 0, 2.3, '#2f8a78', '#256e60');
    pile(from, X - W - 0.15, 2.3, 2.3, '#b98a2c', '#99701f');
    pile(X + W + 0.15, to, 2.3, 2.3, '#8a4a86', '#6f3a6d');
    pile(X - W - 0.15, X + W + 0.15, T + 0.2, 2.3, '#2a5f86', '#21496a');
    pile(from, X - 1.1, 4.6, 2.3, '#a5443f', '#863530');
    pile(X - 1.1, to, 5.86, 2.3, '#3d7f5c', '#306548');
    // Pallets full of boxes on both sides
    for (const [x, w] of [[-4.35, 2.3], [4.35, 2.3]]) {
      for (let i = 0; i < 6; i++) m.paint('#b9834f', 0.06).box(X + x - w / 2 + 0.17 + i * 0.392, 0.15, -0.55, 0.34, 0.05, 1.7);
      for (const z of [-1.3, -0.55, 0.2]) m.paint('#8a5a34').box(X + x, 0.07, z, w, 0.12, 0.14);
    }
    for (const [x, y, z, s, k, yaw] of [
      [-4.9, 0.18, -0.65, 0.62, 'legendary', 0.12], [-3.8, 0.18, -0.6, 0.56, 'daily', -0.2], [-4.8, 1.05, -0.65, 0.54, 'rare', -0.12], [-3.85, 0.97, -0.62, 0.48, 'legendary', 0.24], [-4.75, 1.81, -0.65, 0.46, 'daily', 0.3], [-3.95, 1.64, -0.6, 0.36, 'rare', -0.3],
      [4.85, 0.18, -0.65, 0.62, 'rare', -0.1], [3.8, 0.18, -0.6, 0.56, 'legendary', 0.22], [4.8, 1.05, -0.65, 0.56, 'daily', 0.16], [3.8, 0.97, -0.62, 0.46, 'rare', -0.24], [4.7, 1.84, -0.65, 0.46, 'legendary', -0.3],
    ] as const) chest(m, X + x, y, z, s, k, yaw);
    // Where the box stands
    m.paint('#2f2338').cyl(X, 0, 0.2, 1.74, 1.74, 0.15, 36).paint('#fff3dc').cyl(X, 0.15, 0.2, 1.5, 1.5, 0.09, 36);
    for (let i = 0; i < 32; i++) {
      const [a, b] = [(i / 32) * 6.2832, ((i + 1) / 32) * 6.2832];
      const q = (t: number, r: number): number[] => [X + Math.sin(t) * r, 0.244, 0.2 + Math.cos(t) * r];
      m.paint(i & 1 ? '#241a2a' : '#ffb534', 0.02).quad(q(a, 1.3), q(a, 1.5), q(b, 1.5), q(b, 1.3));
    }
    for (let i = 0; i < 16; i++) g.paint('#ffe9a8', 0).cyl(X + Math.sin(i * 0.3927) * 1.62, 0.15, 0.2 + Math.cos(i * 0.3927) * 1.62, 0.045, 0.045, 0.03, 8);
    // The posts between the rooms
    for (const x of [from, to]) {
      m.paint('#ffb534').box(x, 4.4, -1.9, 0.42, 9, 0.7);
      for (let i = 0; i < 12; i++) m.paint(i & 1 ? '#241a2a' : '#ffb534', 0.02).box(x, 0.35 + i * 0.7, -1.54, 0.5, 0.7, 0.1);
    }
    for (const x of [-3.4, 3.4]) lamp(up, g, X + x);
    this.hanging(up);
    this.scene.add(mesh(m), mesh(g, light));
  }

  /** Where you live: brick walls, a door wide open to the evening, shelves on the left and a workbench on the right. */
  private garage(rng: Rng): void {
    const m = new Mesher();
    const g = new Mesher();
    const up = new Mesher();
    const X = GARAGE;
    const [L, R, T] = [X - 2.25, X + 2.25, 2.94]; // the door
    // Floor: big slabs, with a yellow line round the bike
    for (let i = -6; i < 9; i++) for (let k = -2; k < 9; k++) m.paint((i + k) & 1 ? '#a59aa6' : '#9b909d', 0.03).box(X + i * 1.2 + 0.8, -0.05, k * 1.2 + 0.4, 1.19, 0.1, 1.19);
    for (const s of [-1, 1]) for (let i = 0; i < 14; i++) m.paint(i & 1 ? '#241a2a' : '#ffb534', 0.02).box(X + s * 2.52, 0.004, -1.9 + i * 0.4, 0.13, 0.012, 0.4);
    // Bricks
    const flat = (x0: number, x1: number, y0: number, y1: number, z: number, mm = m): void => void mm.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
    m.paint('#8f3f33', 0);
    flat(X - 7, L, 0, 9, -2.2);
    flat(R, X + 12, 0, 9, -2.2);
    flat(L, R, T, 9, -2.2);
    for (let row = 0; row < 28; row++) for (let i = -12; i < 18; i++) {
      const y = 0.03 + row * 0.27;
      let [a, b] = [X + i * 0.62 + (row & 1) * 0.31 + 0.02, X + (i + 1) * 0.62 + (row & 1) * 0.31 - 0.02];
      if (y < T) {
        if (a < X && b > L) b = L;
        if (b > X && a < R) a = R;
        if (b - a < 0.05) continue;
      }
      m.paint(rng.next() < 0.14 ? '#dd7a55' : '#c9593f', 0.09);
      flat(a, b, y, y + 0.235, -2.17);
    }
    // Out there the sun goes down behind the sea
    const dusk = ['#2f8fa8', '#ffb65c', '#ff9a57', '#fb7f5c', '#ec6468', '#cf5277', '#a94683', '#823f86'];
    for (let i = 0; i < 26; i++) {
      const y = i < 4 ? i * 0.3 : 1.2 + (i - 4) * 0.12;
      const c = new THREE.Color(i < 4 ? ['#1c6f8c', '#23809a', '#2f93a6', '#4aa9ac'][i] : dusk[1]);
      if (i >= 4) {
        const u = ((i - 4) / 22) * 6;
        c.set(dusk[1 + Math.floor(u)]).lerp(new THREE.Color(dusk[Math.min(7, 2 + Math.floor(u))]), u % 1);
      }
      g.paint(`#${c.getHexString()}`, 0);
      flat(X - 5.5, X + 5.5, y, y + (i < 4 ? 0.3 : 0.12), -5, g);
    }
    const sun = (r: number, hex: string, z: number): void => {
      g.paint(hex, 0);
      for (let i = 0; i < 20; i++) {
        const p = (k: number): [number, number, number] => [X + 1.05 + Math.cos((k / 20) * Math.PI) * r, 1.2 + Math.sin((k / 20) * Math.PI) * r, z];
        g.tri(X + 1.05, 1.2, z, ...p(i), ...p(i + 1));
      }
    };
    sun(1.02, '#ffc873', -4.98);
    sun(0.78, '#fff1b8', -4.96);
    g.paint('#ffe0a0', 0);
    for (let i = 0; i < 5; i++) flat(X + 1.05 - 0.62 + i * 0.09, X + 1.05 + 0.62 - i * 0.09, 1.08 - i * 0.17, 1.12 - i * 0.17, -4.95, g);
    // Two palms, and sand up to the door
    g.paint('#5a2f55', 0);
    for (const [px, h, lean] of [[-1.55, 2.5, 0.25], [-2.15, 1.9, -0.18]]) {
      for (let i = 0; i < 7; i++) {
        const [u, v] = [i / 7, (i + 1) / 7];
        g.quad([X + px + lean * u * u * 2 - 0.07, 0.3 + h * u, -4.5], [X + px + lean * u * u * 2 + 0.07, 0.3 + h * u, -4.5], [X + px + lean * v * v * 2 + 0.055, 0.3 + h * v, -4.5], [X + px + lean * v * v * 2 - 0.055, 0.3 + h * v, -4.5]);
      }
      const [tx, ty] = [X + px + lean * 2, 0.3 + h];
      for (let i = 0; i < 7; i++) {
        const a = 0.15 + (i / 6) * 2.85;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        g.tri(tx, ty - 0.05, -4.48, tx + c * 0.42, ty + s * 0.42 + 0.02, -4.48, tx + c * 0.95, ty + s * 0.5 - 0.3, -4.48);
        g.tri(tx, ty - 0.05, -4.48, tx + c * 0.95, ty + s * 0.5 - 0.3, -4.48, tx + c * 0.42, ty + s * 0.42 + 0.02, -4.48);
      }
    }
    g.paint('#e8b878', 0).quad([X - 5.5, 0.01, -2.2], [X + 5.5, 0.01, -2.2], [X + 5.5, 0.34, -4.6], [X - 5.5, 0.34, -4.6]);
    // The door: its frame, and the roll it went up into
    m.paint('#241a2a').box(L - 0.09, T / 2, -2.1, 0.2, T, 0.24).box(R + 0.09, T / 2, -2.1, 0.2, T, 0.24);
    for (let i = 0; i < 4; i++) m.paint(i & 1 ? '#227771' : '#2b8f88', 0.02).box(X, T - 0.04 + i * 0.13, -2.08, R - L + 0.2, 0.12, 0.2 + (i & 1) * 0.03);
    m.paint('#ff5a36').box(X, T - 0.13, -2.05, R - L + 0.1, 0.09, 0.26);
    // Shelves on the left, as red as a toolbox
    for (const x of [-4.66, -3.48, -2.32]) m.paint('#a82c34').box(X + x, 1.5, -0.32, 0.08, 3, 0.08).box(X + x, 1.5, 0.36, 0.08, 3, 0.08);
    for (const y of [0.1, 0.61, 1.81, 2.98]) m.paint('#e5383f', 0.03).box(X - 3.49, y, 0.02, 2.42, 0.09, 0.8);
    m.paint('#7d2430').box(X - 3.49, 1.5, -0.37, 2.34, 2.9, 0.03);
    for (let i = 0; i < 4; i++) m.paint(['#c42d35', '#d8343b'][i & 1]).box(X - 4.36 + i * 0.58, 0.36, 0.36, 0.54, 0.38, 0.05).paint('#fff3dc').box(X - 4.36 + i * 0.58, 0.43, 0.4, 0.24, 0.045, 0.04);
    // The workbench
    m.paint('#c98a55', 0.05).box(X + 3.5, 0.92, 0.02, 2.5, 0.11, 1);
    for (const x of [2.36, 4.64]) m.paint('#8a5a34').box(X + x, 0.44, 0.38, 0.13, 0.88, 0.13).box(X + x, 0.44, -0.34, 0.13, 0.88, 0.13);
    m.paint('#2b8f88', 0.03).box(X + 3.5, 0.68, 0.06, 2.1, 0.34, 0.8);
    for (let i = 0; i < 3; i++) m.paint('#37a69d').box(X + 2.83 + i * 0.67, 0.68, 0.47, 0.6, 0.27, 0.03).paint('#ffb534').box(X + 2.83 + i * 0.67, 0.68, 0.5, 0.18, 0.05, 0.04);
    m.paint('#8a5a34').box(X + 3.5, 0.18, 0, 2.2, 0.06, 0.8);
    chest(m, X + 2.95, 0.21, 0.1, 0.24, 'daily', 0.3);
    for (const [x, hex] of [[3.5, '#22a7d8'], [3.85, '#ff5a36'], [4.2, '#a6d65c']] as const) m.paint('#d8d3e0').cyl(X + x, 0.21, 0.1, 0.13, 0.13, 0.26, 12).paint(hex).cyl(X + x, 0.27, 0.1, 0.135, 0.135, 0.13, 12, false).cyl(X + x, 0.47, 0.1, 0.11, 0.11, 0.012, 12);
    // Over it a board with tools, and a shelf
    m.paint('#e2b878').box(X + 3.5, 2.3, -2.1, 2.4, 1.75, 0.06);
    for (let i = 0; i < 12; i++) for (let k = 0; k < 8; k++) m.paint('#b98d52').box(X + 2.45 + i * 0.19, 1.58 + k * 0.2, -2.06, 0.03, 0.03, 0.02);
    m.paint('#8a5a34').box(X + 3.45, 2.05, -0.15, 0.95, 0.07, 0.62).box(X + 3.09, 1.5, -0.38, 0.06, 1.1, 0.06).box(X + 3.81, 1.5, -0.38, 0.06, 1.1, 0.06);
    m.paint('#6d6878');
    for (const [i, x] of [2.62, 2.86, 4.2, 4.46].entries()) m.box(X + x, 2.5, -2.03, 0.065, 0.62 - (i & 1) * 0.14, 0.05).box(X + x - 0.07, 2.86 - (i & 1) * 0.07, -2.03, 0.06, 0.17, 0.05, 0, 0, 0.4).box(X + x + 0.07, 2.86 - (i & 1) * 0.07, -2.03, 0.06, 0.17, 0.05, 0, 0, -0.4);
    // Spare tyres, and a lamp on each side
    for (let i = 0; i < 4; i++) m.paint('#2c2433', 0.06).cyl(X - 5.6, i * 0.27, -1, 0.47, 0.51, 0.13, 14, true, i).cyl(X - 5.6, i * 0.27 + 0.13, -1, 0.51, 0.45, 0.13, 14, true, i).paint('#15101a').cyl(X - 5.6, i * 0.27 + 0.262, -1, 0.26, 0.26, 0.004, 12);
    m.paint('#ff6a2b').cyl(X + 5.5, 0, -0.9, 0.36, 0.09, 0.86, 12).cyl(X + 5.5, 0, -0.9, 0.46, 0.46, 0.06, 4).paint('#fff3dc').cyl(X + 5.5, 0.32, -0.9, 0.275, 0.2, 0.2, 12, false);
    for (const x of [-3.5, 3.5]) {
      lamp(up, g, X + x);
    }
    this.stand(m, g, X);
    this.hanging(up);
    this.scene.add(mesh(m), mesh(g, light));
  }

  // --- What is where ---
  /** Hangs up what you wear in the garage, and puts it on the bike there. */
  hang(worn: Record<Slot, string>): void {
    SLOTS.filter((s) => s !== 'model').forEach((s, k) => {
      // Only what has changed is hung up anew, and goes on turning from where the old one was.
      const key = [worn[s], ...(s === 'bike' ? [worn.model, worn.wheels] : s === 'hat' ? [worn.helmet] : [])].join();
      const was = this.parts.get(s);
      if (was?.key === key) return;
      was?.ware.dispose();
      const [x, y, z, size] = HOOKS[s as keyof typeof HOOKS];
      const ware = new Ware(itemOf.get(worn[s])!, GARAGE + x, y, z, size, was?.ware.angle ?? 0.6 + k * 0.7, s === 'helmet' ? { ...worn, hat: STARTER.hat } : worn);
      this.scene.add(ware.group);
      this.parts.set(s, { ware, key });
    });
    this.fit(worn, null);
  }
  /** Puts the items of the day out. */
  stock(items: Item[]): void {
    if (items.length === this.wares.length && items.every((i, k) => this.wares[k].item === i)) return;
    for (const w of this.wares) w.dispose();
    this.wares = items.map((item, k) => {
      const [x, y, z, size] = SPOTS[k];
      const w = new Ware(item, x, y, z, size, 0.6 + k * 0.7);
      this.scene.add(w.group);
      return w;
    });
  }
  /** Walk over there. `cut` is there at once. */
  go(place: Place, cut = false): void {
    if (cut) this.jump = true;
    const wing = (p: Place): number => (p === 'deals' ? 0 : p === 'garage' || p === 'rack' ? 1 : p === 'boxes' ? 3 : 2);
    if (wing(place) !== wing(this.place)) this.corner = place === 'deals' ? 0 : 1;
    this.place = place;
    if (place !== 'boxes') this.x = wing(place) === 1 ? GARAGE : STAGE;
    this.rig.mesh.position.x = this.x;
    this.hot = -1;
    if (place !== 'boxes') this.present(null);
  }
  /** Is the screen too narrow to see it all at once? Then these are its corners. */
  get corners(): number {
    return innerWidth / innerHeight >= NARROW || this.place === 'ware' || this.place === 'rack' || this.place === 'boxes' ? 0 : this.place === 'deals' ? DEALS.length : CORNERS.length;
  }
  get at(): number {
    return this.corner;
  }
  turn(to: number): void {
    this.corner = Math.max(0, Math.min(this.corners - 1, to));
  }
  /** Go to the corner nearest to this thing on the page. */
  face(el: HTMLElement): void {
    const pin = this.pins.find((p) => p.el === el);
    if (!pin || !this.corners) return;
    const all = this.place === 'deals' ? DEALS.map((_, i) => VAULT + (i - 2) * GAP) : this.place === 'garage' ? SIDES.map((s) => GARAGE + s) : CORNERS;
    this.corner = all.reduce((best, x, i) => (Math.abs(x - pin.at.x) < Math.abs(all[best] - pin.at.x) ? i : best), 0);
  }
  /** Go to the corner this item of the shop stands in, or this part of what you wear. */
  near(k: number | Slot): void {
    this.corner = typeof k === 'number' ? (k === 0 ? 1 : k < 5 ? 0 : 2) : k === 'model' ? 1 : HOOKS[k][0] < 0 ? 0 : 2;
  }

  /** Your bike on the stage, wearing this. */
  wear(worn: Record<Slot, string>, item: Item): void {
    this.rays.material.uniforms.uColour.value = new THREE.Color(RARITY_COLOUR[item.rarity]);
    this.fit({ ...worn, [item.slot]: item.id }, item);
  }
  private fit(worn: Record<Slot, string>, item: Item | null): void {
    this.outfit.wear(worn);
    this.trying = item?.slot ?? null;
    this.show = 0;
    this.boost.clear();
    this.boost.wear(this.outfit.boost.shape, this.outfit.boost.colours);
    this.ribbon?.geometry.dispose();
    this.ribbon?.removeFromParent();
    this.ribbon = null;
    if (item?.slot !== 'trail') return;
    // The trail runs straight back from the wheel: over the turntable, down its edge, and on along the floor.
    const m = new Mesher();
    const hues = item.colours.map((c) => (c === '#000000' ? '#3a2b30' : c));
    const down = (u: number): number => {
      const k = Math.min(1, Math.max(0, (u - 2.2) / 0.5));
      return 0.256 - 0.244 * k * k * (3 - 2 * k);
    };
    const step = 0.08;
    for (let i = 0; i < LONG / step; i++) {
      const [a, b] = [0.72 + i * step, 0.72 + (i + 1) * step];
      // Dashes are one colour each; a ribbon runs through all of them, and through again.
      const u = item.shape === 'dash' ? Math.floor(i / 5) : (i * step * hues.length) / 3;
      const c = new THREE.Color(hues[Math.floor(u) % hues.length]);
      if (item.shape !== 'dash') c.lerp(new THREE.Color(hues[(Math.floor(u) + 1) % hues.length]), u % 1);
      m.paint(`#${c.getHexString()}`, 0.01).quad([-0.13, down(a), -a], [0.13, down(a), -a], [0.13, down(b), -b], [-0.13, down(b), -b]);
    }
    this.ribbon = mesh(m, light);
    this.scene.add(this.ribbon);
  }
  /** Turn the bike on the stage, or the box. */
  spin(by: number): void {
    if (this.place === 'boxes') this.twist += by;
    else this.yaw += by;
  }
  /** What was in the box pops out of it, with a few sparks of its colour. Nothing: the box is empty again. */
  present(item: Item | null, worn: Record<Slot, string> = STARTER): void {
    this.won?.ware.dispose();
    this.won = null;
    if (!item) return;
    const { x, y, z } = this.crate.group.position;
    this.won = { ware: new Ware(item, x, y, z, 1.9, 0.9, item.slot === 'hat' ? { ...STARTER, helmet: worn.helmet } : STARTER, false), since: 0 };
    this.crate.pop(RARITY_COLOUR[item.rarity]);
    const colour = new THREE.Color(RARITY_COLOUR[item.rarity]);
    for (let i = 0; i < 12 + RARITIES.indexOf(item.rarity) * 7; i++) {
      const a = Math.random() * 6.28;
      const r = 0.3 + Math.random() * 0.8;
      this.dust.emit(x + Math.cos(a) * 0.4, y + 0.9, z + Math.sin(a) * 0.4, Math.cos(a) * r, 2.4 + Math.random() * 1.6, Math.sin(a) * r, 0.025 + Math.random() * 0.03, 1.6 + Math.random() * 1.2, 1.7, 0, colour);
    }
  }
  /** Draws every corner of the building once, so that nothing has to be loaded when you get there. */
  unpack(renderer: THREE.WebGLRenderer): void {
    const was: [THREE.Object3D, boolean, boolean][] = [];
    this.scene.traverse((o) => {
      was.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    });
    this.look(0);
    renderer.render(this.scene, this.camera);
    for (const [o, visible, culled] of was) (o.visible = visible), (o.frustumCulled = culled);
  }
  /** The keeper is pleased. */
  cheer(): void {
    this.nod = 1;
  }

  /** Ties everything on the page that has a `data-pin` to its thing in the room. */
  pin(root: HTMLElement): void {
    this.pins = [...root.querySelectorAll<HTMLElement>('[data-pin]')].flatMap((el) => {
      const [kind, n] = el.dataset.pin!.split(' ');
      const k = Number(n);
      const box = ((): [number, number, number, number, number] | null => {
        if (kind === 'item') {
          const [x, y, z, size] = SPOTS[k];
          return size > 1.5 ? [x, 1.08, z + 0.9, 1.9, 2.1] : k < 5 ? [x, y + 0.18, z + 0.12, 1, 1.12] : [x, y + 0.13, z + 0.12, 0.8, 1.14];
        }
        if (kind === 'part') {
          if (n === 'model') return [GARAGE, 1.32, 0.5, 2.5, 2.25];
          const [x, y, z] = HOOKS[n as keyof typeof HOOKS];
          return [GARAGE + x, y + 0.24, z + 0.1, 1.08, 1.2];
        }
        if (kind === 'plate') return [GARAGE, 3.86, -1.9, 3.6, 0.8];
        if (kind === 'deal') return [VAULT + (k - 2) * GAP, 0.95, 0.6, GAP - 0.08, 2.75];
        if (kind === 'boxes') return [-4.33, 0.95, 0.4, 1.06, 2.1];
        if (kind === 'bikles') return [3.98, 0.54, 1.1, 0.86, 1.06];
        if (kind === 'sign') return [0, 3.52, -2, 3.2, 0.9];
        if (kind === 'slate') return [2.2, 2.22, -2.05, 1.7, 0.84];
        if (kind === 'keeper') return [3.72, 2.62, -0.3, 1.9, 0.8];
        if (kind === 'vault') return [VAULT, 3.72, -2, 4, 0.9];
        if (kind === 'store') return [BOXES, 2.92, -2.4, 3.2, 0.8];
        return null;
      })();
      return box ? [{ el, at: new THREE.Vector3(box[0], box[1], box[2]), w: box[3], h: box[4], px: 0 }] : [];
    });
  }

  private look(dt: number): void {
    const [W, H] = [innerWidth, innerHeight];
    const ratio = W / H;
    const { camera: c, eye } = this;
    let [x, y, w, h] = [0, 1.78, 9.75, 4.5];
    const tall = ratio < NARROW;
    if (this.place === 'shop' && tall) [x, y, w, h] = [CORNERS[this.corner] * 1.04, 1.75, 3.8, 4.7];
    else if (this.place === 'deals') [x, y, w, h] = tall ? [VAULT + (this.corner - 2) * GAP, 1.14, 2.75, 4.6] : [VAULT, 1.72, 10.6, 4.4];
    else if (this.place === 'boxes') [x, y, w, h] = tall ? [BOXES, 1.5, 3.7, 4.6] : [BOXES, this.won ? 1.95 : 1.66, 7, 5.5];
    else if (this.place === 'garage') [x, y, w, h] = tall ? [GARAGE + SIDES[this.corner], 1.75, 3.4, 4.7] : [GARAGE, 1.8, 10.1, 4.55];
    else if (this.place === 'ware') [x, y, w, h] = tall ? [STAGE, 1.3, 3.7, 3.1] : [STAGE, 1.35, 5.2, 3.9];
    else if (this.place === 'rack') [x, y, w, h] = tall ? [GARAGE, 1.3, 3.5, 2.8] : [GARAGE, 1.4, 6.4, 3.8];
    let up = 0; // how far the picture is moved up, in screens
    let far = Math.max(h / 2 / TAN, w / 2 / TAN / ratio);
    const above = this.place === 'boxes' ? 1.7 : 0; // looking down into the box
    if (above) up = tall ? 0.15 : H < 560 ? 0.12 : 0.08;
    if (this.place === 'ware' || this.place === 'rack') {
      // Make room for what is written: beside the bike, or below it.
      if (tall) (far = Math.max(w / 2 / TAN / ratio, h / TAN / 1.05)), (up = 0.25);
      else x += far * TAN * ratio * (this.place === 'rack' ? 0.42 : 0.3);
    }
    // Room for what lies behind the bike
    if ((this.trying === 'trail' || this.trying === 'boost') && this.place !== 'garage') (far *= tall ? 1.08 : 1.14), (y -= tall ? 0 : 0.1);
    const k = this.jump ? 1 : 1 - Math.exp(-6.5 * dt);
    // It sets off gently and comes to rest gently, however far it goes.
    const go = (a: 'x' | 'y' | 'z', to: number): void => {
      if (this.jump) return void ((eye[a] = to), (this.pace[a] = 0));
      const [d, e] = [eye[a] - to, Math.exp(-SWIFT * dt)];
      const s = (this.pace[a] + SWIFT * d) * dt;
      this.pace[a] = (this.pace[a] - SWIFT * s) * e;
      eye[a] = to + (d + s) * e;
    };
    go('x', x);
    go('y', y);
    go('z', far);
    this.jump = false;
    // How big everything on the page will be once the camera is there. On the way it is only scaled.
    const deep = Math.hypot(far, 0.5 + above);
    for (const p of this.pins) {
      const px = H / 2 / (TAN * (((p.at.y - y - 0.5 - above) * -(0.5 + above) - (p.at.z - far - 0.4) * far) / deep));
      if (Math.abs(px - p.px) < 0.05) continue;
      p.px = px;
      p.el.style.width = `${(p.w * px).toFixed(1)}px`;
      p.el.style.height = `${(p.h * px).toFixed(1)}px`;
      p.el.style.setProperty('--u', (px / 150).toFixed(3));
    }
    this.lean.lerp(this.mouse, 1 - Math.exp(-4 * dt));
    c.aspect = ratio;
    this.up += (up - this.up) * k;
    this.above += (above - this.above) * k;
    if (this.up < 0.002) c.clearViewOffset();
    else c.setViewOffset(W, H, 0, this.up * H, W, H);
    c.position.set(eye.x + this.lean.x * 0.7, eye.y + 0.5 + this.above - this.lean.y * 0.35, eye.z + 0.4);
    c.lookAt(eye.x, eye.y, 0.4);
    c.updateProjectionMatrix();
    // The light comes along, a step at a time, so that no shadow flickers.
    const at = Math.round(eye.x);
    this.half = (eye.z + 2.8) * TAN * ratio;
    // What turns, turns slowly: every other picture is enough for its shadow.
    this.odd = !this.odd;
    this.shade = this.odd || at !== this.key.target.position.x;
    this.key.position.set(at - 3, 9, 8);
    this.key.target.position.set(at, 0, 0);
    c.updateMatrixWorld();
  }

  /** Can you see what stands at `x`? If not it leaves the scene: even hidden, its bones would be worked out for every picture. */
  private sees(x: number, r: number, ...things: THREE.Object3D[]): boolean {
    const seen = Math.abs(x - this.eye.x) < this.half + r;
    for (const o of things) if ((o.parent !== null) !== seen) seen ? this.scene.add(o) : this.scene.remove(o);
    return seen;
  }
  update(dt: number): void {
    this.time += dt;
    const { time, rig, keeper } = this;
    this.look(dt);
    const home = this.place === 'garage' || this.place === 'rack';
    let n = 0;
    for (const { ware } of this.parts.values()) this.show1(ware, dt, home && n++ === this.hot);
    this.wares.forEach((w, k) => this.show1(w, dt, !home && k === this.hot));
    if (this.sees(BOXES, 2, this.crate.group, this.dust.mesh)) {
      this.crate.group.rotation.y = this.twist;
      this.crate.update(dt);
      this.dust.update(dt);
    }
    if (this.won && this.sees(BOXES, 2, this.won.ware.group)) {
      const { ware } = this.won;
      const t = (this.won.since += dt);
      // Up, a little too far, and back to where it hangs.
      const k = 1 - Math.exp(-6.5 * t) * (Math.cos(9 * t) + 0.72 * Math.sin(9 * t));
      const out = 1 - Math.exp(-7 * t);
      const c = this.crate.group.position;
      ware.group.position.set(c.x, c.y + 0.35 + k * 1.3 + Math.sin(time * 1.2) * 0.03 * k, c.z + out * 1.1);
      ware.group.scale.setScalar(0.25 + 0.75 * k);
      ware.update(time, dt, false);
    }
    if (this.sees(3.9, 1.4, keeper.mesh)) {
      // The keeper looks at what you look at.
      const to = this.hot >= 0 && this.place === 'shop' ? SPOTS[this.hot] : null;
      const head = keeper.bones[B.head];
      const want = to ? Math.max(-1.05, Math.min(0.5, Math.atan2(to[0] - 3.92, to[2] + 3))) : Math.sin(time * 0.5) * 0.18 - 0.15;
      const k = 1 - Math.exp(-7 * dt);
      this.nod = Math.max(0, this.nod - dt * 0.8);
      head.rotation.y += (want - head.rotation.y) * k;
      head.rotation.x = (to ? 0.12 : 0.03) + Math.sin(time * 2.1) * 0.02 + Math.sin(this.nod * 19) * 0.2 * this.nod;
      head.position.y = REST[B.head][1] + Math.sin(time * 1.7) * 0.006;
      this.dressed.update({ time, dt, speed: 0, air: false, boosting: false, show: true, crank: 0 });
    }
    if (this.sees(this.x, 3, rig.mesh, this.boost.group, ...(this.ribbon ? [this.ribbon] : []))) {
      this.show += dt;
      const lit = this.trying === 'boost' && this.show % 3.4 < 2.6;
      this.yaw += dt * 0.22;
      rig.mesh.rotation.y = this.yaw;
      if (this.ribbon) {
        this.ribbon.position.x = this.x;
        this.ribbon.rotation.y = this.yaw;
        // It is laid as you look, and ends at the wall if it points there.
        const wall = Math.cos(this.yaw) > 0.05 ? 1.95 / Math.cos(this.yaw) - 0.72 : LONG;
        const n = Math.floor(Math.max(0, Math.min(LONG, wall, this.show * 7)) / 0.08);
        this.ribbon.geometry.setDrawRange(0, n * 6);
      }
      this.outfit.update({ time, dt, speed: 0, air: false, boosting: lit, show: true, crank: 0 });
      const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
      this.nozzle.back.set(-s, 0, -c);
      this.nozzle.at.set(this.x - s * 1.02, 0.3 + 0.88, -c * 1.02);
      this.boost.update(dt, lit ? this.nozzle : null);
      this.rays.material.uniforms.uTime.value = time;
    }
    this.put();
  }

  private show1(w: Ware, dt: number, hot: boolean): void {
    if (this.sees(w.group.position.x, 1.4, w.group)) w.update(this.time, dt, hot);
  }

  private readonly v = new THREE.Vector3();
  /** Moves what is written to where it belongs. */
  private put(): void {
    const [W, H] = [innerWidth, innerHeight];
    for (const p of this.pins) {
      const { el, at, w, h } = p;
      const v = this.v.copy(at).applyMatrix4(this.camera.matrixWorldInverse);
      // Its size is right already where it is going to stand. The mouse moves the camera so little that it keeps it.
      let s = v.z < -0.1 ? H / 2 / (TAN * -v.z) / p.px : 0;
      if (Math.abs(s - 1) < 0.02) s = 1;
      v.applyMatrix4(this.camera.projectionMatrix);
      const [x, y] = [(v.x * 0.5 + 0.5) * W, (0.5 - v.y * 0.5) * H];
      const k = p.px * s * 0.5;
      el.style.transform = `translate(${(x - w * k).toFixed(1)}px, ${(y - h * k).toFixed(1)}px)${s === 1 ? '' : ` scale(${s.toFixed(4)})`}`;
    }
  }
}
