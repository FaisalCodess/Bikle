import { dcos, dsin } from '../sim/dmath';
import type { Obstacle, ObstacleKind } from '../sim/world';

/** Things people built. The renderer decides how each one looks; the sizes here are what you hit. */
export type PropKind =
  | 'house' | 'hut' | 'tower' | 'windmill' | 'lookout' | 'lighthouse' | 'ruin' | 'column' | 'stone' | 'arch' | 'well' | 'stall' | 'lamp'
  | 'pole' | 'cart' | 'fire' | 'cave' | 'trestle' | 'wreck' | 'chevron' | 'pump' | 'rockarch'
  | 'rampart' | 'temple' | 'field' | 'stack' | 'tent' | 'ribs' | 'mushroom' | 'crystal' | 'aqueduct' | 'boat' | 'ship' | 'catwalk' | 'totem' | 'bigtree'
  | 'pyramid' | 'obelisk' | 'igloo' | 'snowman' | 'mast' | 'animal' | 'stand' | 'flag' | 'balloon'
  | 'trunk' | 'slab' | 'rail' | 'legs' | 'stairs' | 'hall' | 'gatehouse' | 'barn' | 'galleon' | 'skyisle' | 'airship' | 'rig';
export interface Prop {
  kind: PropKind;
  x: number; y: number; z: number; // y is the ground
  yaw: number;
  w: number; h: number; d: number;
  /** Picks between versions of the same thing. */
  seed: number;
  /** Where a pole's wires go. */
  to?: [number, number, number];
  /** First and last point of a cave or a staircase, along the road or along `way`. */
  span?: [number, number];
  way?: { road: Float32Array; roadY: Float32Array; roadHalf: number };
}

const SINK = 1.5; // walls reach this far into the ground, so slopes never leave a gap

export class Kit {
  readonly props: Prop[] = [];
  constructor(readonly obstacles: Obstacle[]) {}

  /** A box or cylinder you can hit, given in the frame of something at (x, z) facing `yaw`. */
  solid(kind: ObstacleKind, at: { x: number; z: number; yaw: number }, a: number, f: number, y0: number, y1: number, hx: number, hz: number, look = 'none'): void {
    const c = dcos(at.yaw);
    const s = dsin(at.yaw);
    this.obstacles.push({ kind, x: at.x + c * a + s * f, z: at.z - s * a + c * f, y: (y0 + y1) / 2, hx, hy: (y1 - y0) / 2, hz, yaw: at.yaw, pitch: 0, breakable: false, look });
  }

  add(p: Prop): void {
    this.props.push(p);
    const { y, w, h, d } = p;
    const post = (a: number, f: number, r: number, top: number): void => this.solid('post', p, a, f, y - SINK, y + top, r, r);
    switch (p.kind) {
      case 'house': return this.solid('wall', p, 0, 0, y - SINK, y + h * 1.25, w / 2, d / 2);
      case 'hut': return post(0, 0, w / 2, h * 1.3);
      case 'tower': case 'windmill': case 'lighthouse': case 'pump': return post(0, 0, w / 2, h);
      case 'column': case 'stone': case 'lamp': case 'pole': return post(0, 0, w / 2, h);
      case 'lookout':
        for (const a of [-1, 1]) for (const f of [-1, 1]) post((a * w) / 2, (f * d) / 2, 0.22, h);
        return;
      case 'ruin': return this.solid('wall', p, 0, 0, y - SINK, y + h, w / 2, d / 2);
      case 'arch': case 'rockarch':
        for (const a of [-1, 1]) this.solid('wall', p, a * (w / 2 + d / 2), 0, y - SINK, y + h, d / 2, d / 2);
        return this.solid('wall', p, 0, 0, y + h, y + h + 1.6, w / 2 + d, d / 2);
      case 'well': return post(0, 0, 1.1, 1.1);
      case 'rampart': case 'stand': return this.solid('wall', p, 0, 0, y - SINK, y + h, w / 2, d / 2);
      case 'tent': return this.solid('wall', p, 0, 0, y - SINK, y + h * 0.75, w * 0.36, d * 0.45);
      case 'ship': return this.solid('wall', p, 0, 0, y - SINK, y + h * 0.7, w * 0.42, d * 0.46);
      case 'stack': case 'igloo': case 'snowman': case 'obelisk': case 'totem': return post(0, 0, w / 2, h);
      case 'animal': return post(0, 0, w / 2, h);
      case 'mushroom': return post(0, 0, w * 0.13, h);
      case 'crystal': return post(0, 0, w * 0.42, h * 0.9);
      case 'bigtree': return post(0, 0, w * 0.48, h * 0.6);
      case 'mast':
        for (const a of [-1, 1]) for (const f of [-1, 1]) post((a * w) / 2, (f * d) / 2, 0.3, h * 0.5);
        return;
      case 'aqueduct': return this.solid('wall', p, 0, 0, y - SINK, y + h, w / 2, w / 2);
      case 'temple':
        this.solid('wall', p, 0, -d * 0.04, y - SINK, y + h, w * 0.3, d * 0.33);
        for (const a of [-1, 1]) for (let i = 0; i < 5; i++) post(a * w * 0.44, (i / 4 - 0.5) * d * 0.9, 0.55, h);
        for (const f of [-1, 1]) for (const a of [-1, 1]) post(a * w * 0.15, f * d * 0.45, 0.55, h);
        return;
      case 'ribs':
        for (let i = 0; i < 6; i++) for (const a of [-1, 1]) post(a * w * 0.5 * (1 - Math.abs(i - 2) * 0.07), (i / 5 - 0.5) * d * 0.72 - d * 0.1, 0.45, h * 0.6);
        return post(w * 0.42, d * 0.44, 2.1, 3.4);
      case 'pyramid':
        for (let i = 0; i < 5; i++) this.solid('wall', p, 0, 0, y - SINK, y + ((i + 1) * h) / 5, (w / 2) * (1 - i * 0.19), (w / 2) * (1 - i * 0.19));
        return;
      case 'stall': case 'cart': return this.solid('wall', p, 0, 0, y - SINK, y + h, w / 2, d / 2);
      default: // Only for show
    }
  }
}
