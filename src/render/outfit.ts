import * as THREE from 'three';
import { SLOTS, itemOf, type Item, type Slot } from '../items';
import { B, REST } from './bikeRig';
import { Hat } from './hats';
import type { RigMesh } from './rig';
import { Skin } from './skins';

/** Everything one rider wears. */
export class Outfit {
  private readonly skin: Skin;
  private readonly hat: Hat;
  trail: { colours: THREE.Color[]; dashed: boolean } = { colours: [new THREE.Color(0)], dashed: false };
  boost: { colours: THREE.Color[]; shape: string } = { colours: [], shape: 'flame' };

  constructor(rig: RigMesh) {
    this.skin = new Skin(rig);
    this.hat = new Hat(rig.bones[B.head], REST[B.head]);
  }

  wear(worn: Record<Slot, string>): void {
    const on = Object.fromEntries(SLOTS.map((s) => [s, itemOf.get(worn[s])!])) as Record<Slot, Item>;
    this.skin.wear(on);
    this.hat.wear(on.hat.shape);
    const dye = (i: Item): THREE.Color[] => i.colours.map((c) => new THREE.Color(c));
    this.trail = { colours: dye(on.trail), dashed: on.trail.shape === 'dash' };
    this.boost = { colours: dye(on.boost), shape: on.boost.shape };
  }

  update(time: number, dt: number, speed: number): void {
    this.hat.update(time, dt, speed);
  }
}
