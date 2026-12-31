import * as THREE from 'three';
import { SLOTS, itemOf, type Item, type Slot } from '../items';
import { B, REST, swapBike } from './bikeRig';
import { MODELS, type Riding } from './bikes';
import { Hat } from './hats';
import { edges, hologram } from './hologram';
import type { RigMesh } from './rig';
import { Scarf } from './scarf';
import { Skin } from './skins';

/** Everything one rider wears. */
export class Outfit {
  private readonly skin: Skin;
  private readonly hat: Hat;
  private readonly scarf: Scarf;
  private model = 'dirt';
  /** What the moving parts of the bike remember from frame to frame. */
  private mem: Record<string, number> = {};
  trail: { colours: THREE.Color[]; dashed: boolean } = { colours: [new THREE.Color(0)], dashed: false };
  boost: { colours: THREE.Color[]; shape: string } = { colours: [], shape: 'flame' };

  /** With `seen`, how much of it can be seen, it is all drawn as a hologram. */
  constructor(private readonly rig: RigMesh, private readonly seen?: { value: number }) {
    this.skin = new Skin(rig);
    const looks = new Map<THREE.Material, THREE.Material>();
    const as = seen && ((m: THREE.Material): THREE.Material => looks.get(m) ?? (looks.set(m, hologram(m, seen)), looks.get(m)!));
    this.hat = new Hat(rig.bones[B.head], REST[B.head], as);
    this.scarf = new Scarf(rig.bones[B.torso], seen && ((m) => hologram(m, seen, false)));
    if (!seen) return;
    rig.mesh.material = hologram(rig.mesh.material as THREE.Material, seen);
    rig.mesh.castShadow = rig.mesh.receiveShadow = false;
    rig.mesh.renderOrder = 5;
    edges(rig.mesh.geometry, this.model);
  }

  wear(worn: Record<Slot, string>): void {
    const on = Object.fromEntries(SLOTS.map((s) => [s, itemOf.get(worn[s])!])) as Record<Slot, Item>;
    if (on.model.shape !== this.model) {
      this.model = on.model.shape;
      this.mem = {};
      swapBike(this.rig, this.model);
      this.skin.sort();
      if (this.seen) edges(this.rig.mesh.geometry, this.model);
    }
    this.skin.wear(on);
    this.hat.wear(on.hat.shape);
    this.scarf.dye(on.suit.colours[1]);
    const dye = (i: Item): THREE.Color[] => i.colours.map((c) => new THREE.Color(c));
    this.trail = { colours: dye(on.trail), dashed: on.trail.shape === 'dash' };
    this.boost = { colours: dye(on.boost), shape: on.boost.shape };
  }

  /** Call after the bones have been put in place. */
  update(r: Riding): void {
    this.hat.update(r.time, r.dt, r.speed);
    this.scarf.update(r.time, r.dt, r.speed);
    MODELS[this.model].live?.(r, this.rig.bones, this.mem);
  }
  /** How far the hat stands up from the helmet, in metres. */
  get tall(): number {
    return this.hat.top;
  }
  /** Is this a bike with pedals? */
  get pedals(): boolean {
    return MODELS[this.model].pedals === true;
  }
  /** Where smoke or fire comes out of the bike itself, in `out`, seen from the bike. Null if it has nothing like that. */
  puff(out: THREE.Vector3): 'smoke' | 'fire' | null {
    const p = MODELS[this.model].puff;
    if (!p) return null;
    const bone = this.rig.bones[p.bone];
    out.set(p.at[0] - REST[p.bone][0], p.at[1] - REST[p.bone][1], p.at[2] - REST[p.bone][2]).applyQuaternion(bone.quaternion).add(bone.position);
    return p.kind;
  }
}
