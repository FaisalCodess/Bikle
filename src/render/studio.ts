import * as THREE from 'three';
import { ITEMS, STARTER, type Item, type Slot, itemOf } from '../items';
import { Rng } from '../sim/rng';
import { B, makeBike } from './bikeRig';
import { BoostFx } from './boost';
import { Outfit } from './outfit';
import type { RigMesh } from './rig';

/** Where the camera stands for each kind of item: from, to, and how much fits in the picture. */
const SHOTS: Partial<Record<Slot, [from: number[], to: number[], size: number]>> = {
  model: [[5, 1.9, 3.1], [0, 0.72, 0.02], 0.98],
  bike: [[5, 1.9, 3.1], [0, 0.6, 0.02], 0.93],
  wheels: [[5, 0.9, 2.2], [0, 0.37, 0.72], 0.46],
  suit: [[3.4, 1.9, 4.6], [0.03, 1.24, 0], 0.58],
  helmet: [[3.2, 2.5, 4.4], [0, 1.9, 0.12], 0.25],
  hat: [[3.2, 2.9, 4.6], [0, 2.05, 0.06], 0.36],
};
/** Bikes that need more room than the others. */
const WIDE: Record<string, number> = { dragon: 1.36, chopper: 1.06, moon: 1.08 };
const SIZE = 256;

/** Takes the little pictures of items for the garage and the boxes. Set up when first needed. */
class Studio {
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  private rig!: RigMesh;
  private outfit!: Outfit;
  private readonly jets = new THREE.Scene();

  private start(): THREE.WebGLRenderer {
    if (this.renderer) return this.renderer;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
    r.setPixelRatio(1);
    r.setSize(SIZE, SIZE, false);
    this.rig = makeBike();
    this.outfit = new Outfit(this.rig);
    const key = new THREE.DirectionalLight('#fff1dc', 3.1);
    key.position.set(3, 6, 5);
    this.scene.add(new THREE.HemisphereLight('#f2f4ff', '#c79f78', 2.1), key, this.rig.mesh);
    return r;
  }

  /** Gets the shaders made off to the side. Asked for by the first picture they would stop the game for a second. */
  async warm(): Promise<void> {
    const r = this.start();
    this.outfit.wear({ ...STARTER, hat: 'hat.flame', model: 'model.dragon' });
    const fx = this.burn(itemOf.get('boost.rainbow')!);
    await Promise.all([r.compileAsync(this.scene, this.camera), r.compileAsync(this.jets, this.camera)]);
    this.jets.clear();
    fx.dispose();
  }

  /** Runs the real thing for a moment and catches it at its best. */
  private burn(item: Item): BoostFx {
    const rng = new Rng(7);
    const fx = new BoostFx(() => rng.next());
    fx.wear(item.shape, item.colours.map((c) => new THREE.Color(c)));
    fx.still = true;
    this.jets.add(fx.group);
    const from = { at: new THREE.Vector3(0, 0, 1.02), back: new THREE.Vector3(0, 0.1, -0.995), v: new THREE.Vector3() };
    for (let i = 0; i < 72; i++) fx.update(1 / 60, from);
    const c = this.camera;
    c.left = c.bottom = -1.16;
    c.right = c.top = 1.16;
    c.position.set(5, 0.9, 1.1);
    c.lookAt(0, 0.1, 0);
    c.updateProjectionMatrix();
    return fx;
  }

  take(item: Item): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = out.height = SIZE;
    const g = out.getContext('2d')!;
    if (item.slot === 'boost') {
      const r = this.start();
      const fx = this.burn(item);
      r.render(this.jets, this.camera);
      g.drawImage(r.domElement, 0, 0);
      this.jets.clear();
      fx.dispose();
      return out;
    }
    const shot = SHOTS[item.slot];
    if (!shot) {
      sketch(g, item);
      return out;
    }
    const r = this.start();
    this.outfit.wear({ ...STARTER, [item.slot]: item.id });
    // Bikes and wheels are shown without anybody on them.
    const alone = item.slot === 'model' || item.slot === 'bike' || item.slot === 'wheels';
    for (let i = B.pelvis; i <= B.legRF; i++) this.rig.bones[i].scale.setScalar(alone ? 0.0001 : 1);
    const [from, to, fits] = shot;
    const size = item.slot === 'model' ? (WIDE[item.shape] ?? fits) : fits;
    const c = this.camera;
    c.left = c.bottom = -size;
    c.right = c.top = size;
    c.position.set(from[0], from[1], from[2]);
    c.lookAt(to[0], to[1], to[2]);
    c.updateProjectionMatrix();
    r.render(this.scene, c);
    g.drawImage(r.domElement, 0, 0);
    return out;
  }
}

/** Trails are drawn flat. */
function sketch(g: CanvasRenderingContext2D, item: Item): void {
  const { colours: c, shape } = item;
  const S = SIZE;
  const at = (t: number): [number, number] => [S * (0.12 + t * 0.76), S * (0.5 + Math.sin(t * 5.6) * 0.24)];
  g.lineCap = shape === 'dash' ? 'butt' : 'round';
  g.lineWidth = 27;
  const n = 60;
  for (let i = 0; i < n; i++) {
    const u = shape === 'dash' ? Math.floor(i / 6) : (i / n) * c.length * 0.999;
    const a = new THREE.Color(c[Math.floor(u) % c.length]);
    if (shape !== 'dash') a.lerp(new THREE.Color(c[Math.min(c.length - 1, Math.floor(u) + 1)]), u % 1);
    g.strokeStyle = item.id === 'trail.dirt' ? '#5b4336' : `#${a.getHexString()}`;
    g.beginPath();
    g.moveTo(...at(i / n));
    g.lineTo(...at((i + 1.1) / n));
    g.stroke();
  }
}

const studio = new Studio();
const shots = new Map<string, HTMLCanvasElement>();
const queue: [Item, HTMLCanvasElement][] = [];

/** Fill a canvas with an item's picture: at once if it has been taken before, otherwise in the next few frames. */
export function picture(item: Item, into: HTMLCanvasElement): void {
  into.width = into.height = SIZE;
  const have = shots.get(item.id);
  if (have) return void into.getContext('2d')!.drawImage(have, 0, 0);
  queue.push([item, into]);
  if (queue.length === 1) void ready().then(() => requestAnimationFrame(develop));
}
let warmed: Promise<void> | null = null;
/** The studio is set up, and pictures come quickly from now on. */
const ready = (): Promise<void> => (warmed ??= studio.warm());
function develop(): void {
  const until = performance.now() + 7;
  while (queue.length && performance.now() < until) {
    const [item, into] = queue.shift()!;
    if (!into.isConnected) continue;
    const shot = shots.get(item.id) ?? studio.take(item);
    shots.set(item.id, shot);
    into.getContext('2d')!.drawImage(shot, 0, 0);
  }
  if (queue.length) requestAnimationFrame(develop);
}
/** Takes the pictures of everything there is, so that no page has to wait for its own. */
export async function prepare(): Promise<void> {
  await ready();
  let until = performance.now() + 30;
  for (const item of ITEMS) {
    if (shots.has(item.id)) continue;
    shots.set(item.id, studio.take(item));
    if (performance.now() < until) continue;
    await new Promise((r) => setTimeout(r));
    until = performance.now() + 30;
  }
}
