import { dcos, dsin } from '../sim/dmath';
import type { Obstacle, ObstacleKind } from '../sim/world';

/** Things people built. `shape/props.ts` knows what each one looks like, and that is also what you hit. */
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

export class Kit {
  readonly props: Prop[] = [];
  /** `obstacles` are the ones placed one by one: decks, rocks, trees. What is built adds its own, see `solidify`. */
  constructor(readonly obstacles: Obstacle[]) {}

  /** A box or cylinder you can hit, given in the frame of something at (x, z) facing `yaw`. */
  solid(kind: ObstacleKind, at: { x: number; z: number; yaw: number }, a: number, f: number, y0: number, y1: number, hx: number, hz: number, look = 'none'): void {
    const c = dcos(at.yaw);
    const s = dsin(at.yaw);
    this.obstacles.push({ kind, x: at.x + c * a + s * f, z: at.z - s * a + c * f, y: (y0 + y1) / 2, hx, hy: (y1 - y0) / 2, hz, yaw: at.yaw, pitch: 0, breakable: false, look });
  }

  add(p: Prop): void {
    this.props.push(p);
  }
}
