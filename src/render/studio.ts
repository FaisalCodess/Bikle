import * as THREE from 'three';
import { STARTER, type Item, type Slot } from '../items';
import { B, makeBike } from './bikeRig';
import { Outfit } from './outfit';
import type { RigMesh } from './rig';

/** Where the camera stands for each kind of item: from, to, and how much fits in the picture. */
const SHOTS: Partial<Record<Slot, [from: number[], to: number[], size: number]>> = {
  bike: [[5, 1.9, 3.1], [0, 0.6, 0.02], 0.93],
  wheels: [[5, 0.9, 2.2], [0, 0.37, 0.72], 0.46],
  suit: [[3.4, 1.9, 4.6], [0.03, 1.24, 0], 0.58],
  helmet: [[3.2, 2.5, 4.4], [0, 1.9, 0.12], 0.25],
  hat: [[3.2, 2.9, 4.6], [0, 2.05, 0.06], 0.36],
};
const SIZE = 192;

/** Takes the little pictures of items for the garage and the boxes. Set up when first needed. */
class Studio {
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  private rig!: RigMesh;
  private outfit!: Outfit;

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

  take(item: Item): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = out.height = SIZE;
    const g = out.getContext('2d')!;
    const shot = SHOTS[item.slot];
    if (!shot) {
      sketch(g, item);
      return out;
    }
    const r = this.start();
    this.outfit.wear({ ...STARTER, [item.slot]: item.id });
    // Bikes and wheels are shown without anybody on them.
    const alone = item.slot === 'bike' || item.slot === 'wheels';
    for (let i = B.pelvis; i <= B.legRF; i++) this.rig.bones[i].scale.setScalar(alone ? 0.0001 : 1);
    const [from, to, size] = shot;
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

/** Trails and flames are drawn flat. */
function sketch(g: CanvasRenderingContext2D, item: Item): void {
  const { colours: c, slot, shape } = item;
  const S = SIZE;
  const at = (t: number): [number, number] => [S * (0.12 + t * 0.76), S * (0.5 + Math.sin(t * 5.6) * 0.24)];
  if (slot === 'trail') {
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
    return;
  }
  if (shape === 'flame') {
    // One flame in layers, the hottest colour in the middle.
    const layers = c.length === 2 ? [c[1], c[0]] : c;
    layers.forEach((k, i) => {
      const f = 1 - (i / layers.length) * 0.92;
      const [x, r] = [S * 0.66, S * 0.21 * f];
      g.fillStyle = k;
      g.beginPath();
      g.moveTo(x - S * 0.56 * f, S * 0.5);
      g.quadraticCurveTo(x - r * 1.5, S * 0.5 - r * 0.7, x, S * 0.5 - r);
      g.quadraticCurveTo(x + r * 1.25, S * 0.5 - r, x + r * 1.25, S * 0.5);
      g.quadraticCurveTo(x + r * 1.25, S * 0.5 + r, x, S * 0.5 + r);
      g.quadraticCurveTo(x - r * 1.5, S * 0.5 + r * 0.7, x - S * 0.56 * f, S * 0.5);
      g.fill();
    });
    return;
  }
  // Bits flying off to the left.
  for (let i = 0; i < 26; i++) {
    const t = i / 25;
    const wob = Math.sin(i * 12.9898) * 43758.5453;
    const k = wob - Math.floor(wob);
    const r = 6 + k * 9;
    const x = S * (0.1 + t * 0.78);
    const y = S * 0.5 + (k - 0.5) * S * 0.62 * (1.1 - t * 0.6);
    g.fillStyle = c[i % c.length];
    g.beginPath();
    if (shape === 'float') g.arc(x, y, r, 0, 7);
    else {
      const turn = k * 6;
      for (let j = 0; j < 4; j++) g.lineTo(x + Math.cos(turn + j * 1.571) * r, y + Math.sin(turn + j * 1.571) * r);
    }
    g.fill();
    g.strokeStyle = '#241a2a22';
    g.lineWidth = 2;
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
  if (queue.length === 1) requestAnimationFrame(develop);
}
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
