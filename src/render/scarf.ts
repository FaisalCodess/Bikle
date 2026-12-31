import * as THREE from 'three';
import { keepSharp } from './post';
import { B, REST } from './skeleton';

const PARTS = 9;
const LONG = 0.82; // metres
/** Where each tail is tied on, how much shorter it is and how it differs from the other. */
const TAILS = [{ x: 0.035, short: 1, phase: 0 }, { x: -0.045, short: 0.74, phase: 1.9 }];

const mat = new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide });

/** The two loose ends of the rider's scarf: they hang down the back at rest and stream out behind at speed. */
export class Scarf {
  private readonly pos: THREE.BufferAttribute;
  private readonly mat = mat.clone();
  private readonly mesh: THREE.Mesh;
  private wind = 0;

  constructor(torso: THREE.Object3D, as?: (m: THREE.Material) => THREE.Material) {
    keepSharp(this.mat);
    const index: number[] = [];
    TAILS.forEach((_, t) => {
      for (let i = 0; i < PARTS; i++) {
        const o = (t * (PARTS + 1) + i) * 2;
        index.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
      }
    });
    this.pos = new THREE.BufferAttribute(new Float32Array(TAILS.length * (PARTS + 1) * 6), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    // Flat shading works the real normals out per pixel; this only has to be there.
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.pos.array.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(index);
    const mesh = (this.mesh = new THREE.Mesh(g, as?.(this.mat) ?? this.mat));
    if (as) mesh.renderOrder = 5;
    mesh.position.set(-REST[B.torso][0], 1.705 - REST[B.torso][1], -0.085 - REST[B.torso][2]);
    mesh.frustumCulled = false;
    mesh.castShadow = !as;
    torso.add(mesh);
    this.update(0, 1, 0);
  }

  dye(colour: string): void {
    (this.mesh.material as THREE.MeshLambertMaterial).color.set(colour);
  }

  /** `speed` is metres a second. */
  update(time: number, dt: number, speed: number): void {
    this.wind += (1 - Math.exp(-Math.abs(speed) / 9) - this.wind) * (1 - Math.exp(-5 * dt));
    const k = this.wind;
    TAILS.forEach(({ x, short, phase }, t) => {
      let [px, py, pz] = [x, 0, 0];
      const step = (LONG * short) / PARTS;
      for (let i = 0; i <= PARTS; i++) {
        const u = i / PARTS;
        // From hanging along the back to flying level, with a wave running down to the tip.
        const beat = time * (2.2 + k * 15) - i * 0.85 + phase;
        const up = -1.12 + k * 1.2 + Math.sin(beat) * (0.05 + k * 0.42) * u;
        const side = Math.sin(beat * 0.73 + 1.3) * (0.06 + k * 0.3) * u + x * 3 * k;
        if (i > 0) {
          px += Math.sin(side) * step;
          py += Math.sin(up) * Math.cos(side) * step;
          pz -= Math.cos(up) * Math.cos(side) * step;
        }
        const wide = 0.042 + 0.034 * u;
        const tilt = Math.sin(beat * 0.5) * 0.5 * u;
        const o = (t * (PARTS + 1) + i) * 2;
        this.pos.setXYZ(o, px - Math.cos(tilt) * wide, py - Math.sin(tilt) * wide, pz);
        this.pos.setXYZ(o + 1, px + Math.cos(tilt) * wide, py + Math.sin(tilt) * wide, pz);
      }
    });
    this.pos.needsUpdate = true;
  }
}
