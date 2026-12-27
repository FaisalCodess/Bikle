import * as THREE from 'three';
import type { Item } from '../items';
import { Builder, RigMesh, mix, type V3 } from './rig';

/** Bike and rider as one skinned mesh. +Z forward, +Y up, +X is the rider's left. */
export const B = {
  frame: 0, swing: 1, fork: 2, wheelR: 3, wheelF: 4,
  pelvis: 5, torso: 6, head: 7,
  armLU: 8, armLF: 9, armRU: 10, armRF: 11,
  legLU: 12, legLF: 13, legRU: 14, legRF: 15,
} as const;
export const BONE_COUNT = 16;

export const SLOTS = ['body', 'accent', 'dark', 'metal', 'tyre', 'rim', 'spoke', 'seat', 'plate', 'jersey', 'jersey2', 'pants', 'boot', 'glove', 'helmet', 'visor', 'goggle'] as const;
export type Palette = Record<(typeof SLOTS)[number], string>;
export const DEFAULT_PALETTE: Palette = {
  body: '#ffc224', accent: '#ff6a2b', dark: '#2c2433', metal: '#a9a3b0', tyre: '#1e1922', rim: '#ff6a2b', spoke: '#a9a3b0', seat: '#38293f', plate: '#fff6e2',
  jersey: '#1d9a93', jersey2: '#fff6e2', pants: '#2f3557', boot: '#f3ead8', glove: '#ff6a2b', helmet: '#fff6e2', visor: '#ff6a2b', goggle: '#241a2a',
};

const hex = (c: THREE.Color): string => '#' + c.getHexString();
/** Colours of what is worn, spread over the parts they belong to. */
export function paletteOf(worn: Record<'bike' | 'wheels' | 'suit' | 'helmet', Item>): Palette {
  const { bike, wheels, suit, helmet } = worn;
  const [kit, second] = suit.colours;
  const [rim, tyre] = wheels.colours;
  return {
    ...DEFAULT_PALETTE,
    body: bike.colours[0], accent: bike.colours[1],
    rim, spoke: wheels.finish === 'plain' ? DEFAULT_PALETTE.spoke : rim, tyre: wheels.finish === 'plain' ? tyre : DEFAULT_PALETTE.tyre,
    jersey: kit, jersey2: hex(new THREE.Color(kit).lerp(new THREE.Color('#ffffff'), 0.5)), pants: hex(new THREE.Color(kit).lerp(new THREE.Color('#2f3557'), 0.8)), glove: second,
    helmet: helmet.colours[0], visor: helmet.colours[1],
  };
}

export const WHEEL = 0.36;
export const REAR: V3 = [0, WHEEL, -0.72];
export const FRONT: V3 = [0, WHEEL, 0.76];

export const REST: V3[] = [];
const set = (b: number, p: V3): void => void (REST[b] = p);
set(B.frame, [0, 0.55, 0]);
set(B.swing, [0, 0.5, -0.16]);
set(B.fork, [0, 0.98, 0.44]);
set(B.wheelR, REAR);
set(B.wheelF, FRONT);
set(B.pelvis, [0, 1.12, -0.22]);
set(B.torso, [0, 1.2, -0.2]);
set(B.head, [0, 1.74, 0.06]);
for (const [s, u, f] of [[1, B.armLU, B.armLF], [-1, B.armRU, B.armRF]] as const) {
  set(u, [0.2 * s, 1.64, 0.02]);
  set(f, [0.4 * s, 1.42, 0.16]);
}
for (const [s, u, f] of [[1, B.legLU, B.legLF], [-1, B.legRU, B.legRF]] as const) {
  set(u, [0.1 * s, 1.1, -0.2]);
  set(f, [0.25 * s, 0.86, 0.16]);
}
export const HAND: V3 = [0.38, 1.17, 0.36];
export const FOOT: V3 = [0.2, 0.46, -0.06];

const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry => {
  g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  return g;
};

function buildBike(b: Builder): void {
  for (const [bone, c, w] of [[B.wheelR, REAR, 0.085], [B.wheelF, FRONT, 0.065]] as const) {
    b.shape(at(new THREE.TorusGeometry(WHEEL - w, w, 6, 16), c[0], c[1], c[2], 0, Math.PI / 2), bone, 'tyre');
    for (let k = 0; k < 16; k++) {
      // Knobbly tread, so you can see the wheel turn.
      const a = (k / 16) * Math.PI * 2;
      const g = new THREE.BoxGeometry(w * 1.7, 0.035, 0.05);
      g.translate(0, WHEEL - 0.005, 0).rotateX(a).translate(c[0], c[1], c[2]);
      b.shape(g, bone, 'tyre');
    }
    b.shape(at(new THREE.TorusGeometry(WHEEL - w * 2, 0.022, 4, 16), c[0], c[1], c[2], 0, Math.PI / 2), bone, 'rim');
    for (let k = 0; k < 5; k++) {
      const g = new THREE.BoxGeometry(0.018, (WHEEL - w * 2) * 2, 0.018);
      g.rotateX((k / 5) * Math.PI).translate(c[0], c[1], c[2]);
      b.shape(g, bone, 'spoke');
    }
    b.shape(at(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 8), c[0], c[1], c[2], 0, 0, Math.PI / 2), bone, 'metal');
  }
  // Swingarm and chain guard
  for (const s of [1, -1]) {
    b.loft([{ c: [0.1 * s, 0.5, -0.12], w: 0.022, u: 0.04, bones: [B.swing, 1] }, { c: [0.11 * s, WHEEL, -0.76], w: 0.02, u: 0.03, bones: [B.swing, 1] }], 5, 'metal');
    // Fork legs, with plastic guards
    b.loft([{ c: [0.1 * s, 1.0, 0.44], w: 0.03, u: 0.03, bones: [B.fork, 1] }, { c: [0.1 * s, 0.66, 0.6], w: 0.028, u: 0.028, bones: [B.fork, 1] }, { c: [0.1 * s, WHEEL - 0.02, 0.75], w: 0.022, u: 0.022, bones: [B.fork, 1] }], 6, 'metal');
    b.loft([{ c: [0.115 * s, 0.68, 0.61], w: 0.024, u: 0.05, bones: [B.fork, 1] }, { c: [0.115 * s, 0.4, 0.755], w: 0.02, u: 0.045, bones: [B.fork, 1] }], 5, 'body');
    // Radiator shrouds, side panels
    b.loft([{ c: [0.13 * s, 0.94, 0.0], w: 0.03, u: 0.07, bones: [B.frame, 1] }, { c: [0.17 * s, 0.9, 0.22], w: 0.03, u: 0.15, bones: [B.frame, 1] }, { c: [0.15 * s, 0.86, 0.4], w: 0.02, u: 0.05, bones: [B.frame, 1] }], 6, 'body');
    b.loft([{ c: [0.11 * s, 0.84, -0.14], w: 0.02, u: 0.09, bones: [B.frame, 1] }, { c: [0.12 * s, 0.86, -0.36], w: 0.025, u: 0.12, bones: [B.frame, 1] }, { c: [0.09 * s, 0.9, -0.6], w: 0.02, u: 0.05, bones: [B.frame, 1] }], 6, 'accent');
    // Handlebar halves and grips
    b.loft([{ c: [0, 1.08, 0.42], w: 0.02, u: 0.02, bones: [B.fork, 1] }, { c: [0.2 * s, 1.16, 0.4], w: 0.02, u: 0.02, bones: [B.fork, 1] }], 5, 'dark');
    b.box([0.33 * s, 1.17, 0.37], [0.13, 0.02, 0.02], B.fork, 'dark');
    b.box([0.22 * s, 0.44, -0.06], [0.07, 0.018, 0.04], B.frame, 'metal');
  }
  // Fenders
  b.loft([{ c: [0, 0.83, 0.42], w: 0.08, u: 0.025, bones: [B.fork, 1] }, { c: [0, 0.86, 0.72], w: 0.09, u: 0.022, bones: [B.fork, 1] }, { c: [0, 0.78, 1.08], w: 0.055, u: 0.015, bones: [B.fork, 1] }], 6, 'body');
  b.loft([{ c: [0, 0.94, -0.5], w: 0.1, u: 0.035, bones: [B.frame, 1] }, { c: [0, 1.0, -0.82], w: 0.085, u: 0.025, bones: [B.frame, 1] }, { c: [0, 1.05, -1.1], w: 0.05, u: 0.015, bones: [B.frame, 1] }], 6, 'body');
  b.box([0, 1.02, 0.56], [0.11, 0.12, 0.015], B.fork, 'plate', -0.42);
  // Engine, frame, exhaust, tank, seat
  b.box([0, 0.5, 0.04], [0.11, 0.14, 0.17], B.frame, 'dark');
  b.box([0, 0.72, 0.08], [0.075, 0.12, 0.08], B.frame, 'metal', 0.25);
  b.loft([{ c: [0, 0.98, 0.42], w: 0.045, u: 0.05, bones: [B.frame, 1] }, { c: [0, 0.66, 0.34], w: 0.04, u: 0.04, bones: [B.frame, 1] }, { c: [0, 0.38, 0.2], w: 0.04, u: 0.035, bones: [B.frame, 1] }], 6, 'accent');
  b.loft([{ c: [0, 0.38, 0.22], w: 0.06, u: 0.03, bones: [B.frame, 1] }, { c: [0, 0.35, -0.16], w: 0.06, u: 0.03, bones: [B.frame, 1] }], 5, 'metal');
  b.loft([{ c: [-0.13, 0.7, 0.2], w: 0.03, u: 0.03, bones: [B.frame, 1] }, { c: [-0.15, 0.72, -0.2], w: 0.035, u: 0.035, bones: [B.frame, 1] }], 6, 'metal');
  b.loft([{ c: [-0.16, 0.74, -0.24], w: 0.05, u: 0.055, bones: [B.frame, 1] }, { c: [-0.16, 0.86, -0.72], w: 0.055, u: 0.06, bones: [B.frame, 1] }], 7, 'metal');
  b.loft([{ c: [0, 1.0, 0.38], w: 0.07, u: 0.05, bones: [B.frame, 1] }, { c: [0, 1.02, 0.2], w: 0.12, u: 0.08, bones: [B.frame, 1] }, { c: [0, 0.98, -0.02], w: 0.1, u: 0.06, bones: [B.frame, 1] }], 7, 'body');
  b.loft([{ c: [0, 1.01, 0.02], w: 0.085, u: 0.045, bones: [B.frame, 1] }, { c: [0, 1.0, -0.3], w: 0.1, u: 0.045, bones: [B.frame, 1] }, { c: [0, 1.02, -0.66], w: 0.08, u: 0.035, bones: [B.frame, 1] }], 6, 'seat');
}

function buildRider(b: Builder): void {
  b.loft([{ c: [0, 1.02, -0.24], w: 0.13, u: 0.13, bones: [B.pelvis, 1] }, { c: [0, 1.14, -0.22], w: 0.16, u: 0.13, bones: [B.pelvis, 1] }, { c: [0, 1.25, -0.18], w: 0.135, u: 0.1, bones: mix(B.pelvis, B.torso, 0.7) }], 7, 'pants');
  b.loft(
    [
      { c: [0, 1.19, -0.2], w: 0.155, u: 0.115, bones: [B.torso, 1] },
      { c: [0, 1.33, -0.13], w: 0.15, u: 0.115, bones: [B.torso, 1] },
      { c: [0, 1.52, -0.04], w: 0.2, u: 0.135, bones: [B.torso, 1] },
      { c: [0, 1.65, 0.02], w: 0.17, u: 0.1, bones: [B.torso, 1] },
      { c: [0, 1.71, 0.05], w: 0.065, u: 0.06, bones: [B.torso, 1] },
    ],
    8,
    (m) => (m.y > 1.33 && m.y < 1.5 ? 'jersey2' : 'jersey'),
  );
  // Helmet: shell, chin bar, goggles, peak
  b.loft(
    [
      { c: [0, 1.72, 0.05], w: 0.09, u: 0.1, d: 0.09, bones: [B.head, 1] },
      { c: [0, 1.82, 0.075], w: 0.135, u: 0.15, d: 0.13, bones: [B.head, 1] },
      { c: [0, 1.94, 0.07], w: 0.138, u: 0.14, d: 0.145, bones: [B.head, 1] },
      { c: [0, 2.03, 0.05], w: 0.09, u: 0.09, d: 0.1, bones: [B.head, 1] },
    ],
    8,
    'helmet',
  );
  b.loft([{ c: [0, 1.79, 0.16], w: 0.1, u: 0.05, bones: [B.head, 1] }, { c: [0, 1.78, 0.3], w: 0.06, u: 0.045, bones: [B.head, 1] }], 6, 'helmet');
  b.box([0, 1.89, 0.175], [0.115, 0.045, 0.05], B.head, 'goggle');
  b.loft([{ c: [0, 1.99, 0.12], w: 0.12, u: 0.02, bones: [B.head, 1] }, { c: [0, 2.03, 0.35], w: 0.085, u: 0.012, bones: [B.head, 1] }], 6, 'visor');

  for (const [s, U, F] of [[1, B.armLU, B.armLF], [-1, B.armRU, B.armRF]] as const) {
    b.loft(
      [
        { c: [0.18 * s, 1.66, 0.01], w: 0.06, u: 0.065, bones: [U, 1] },
        { c: [0.3 * s, 1.54, 0.09], w: 0.054, u: 0.058, bones: [U, 1] },
        { c: [0.4 * s, 1.42, 0.16], w: 0.047, u: 0.05, bones: mix(U, F, 0.5) },
        { c: [0.39 * s, 1.24, 0.31], w: 0.036, u: 0.038, bones: [F, 1] },
      ],
      6,
      'jersey',
    );
    b.box([0.38 * s, 1.185, 0.355], [0.045, 0.045, 0.045], F, 'glove', 0.5);
  }
  for (const [s, U, F] of [[1, B.legLU, B.legLF], [-1, B.legRU, B.legRF]] as const) {
    b.loft(
      [
        { c: [0.09 * s, 1.12, -0.21], w: 0.085, u: 0.095, bones: [U, 1] },
        { c: [0.17 * s, 0.99, -0.02], w: 0.08, u: 0.085, bones: [U, 1] },
        { c: [0.25 * s, 0.86, 0.16], w: 0.063, u: 0.068, bones: mix(U, F, 0.5) },
        { c: [0.24 * s, 0.74, 0.11], w: 0.058, u: 0.062, bones: [F, 1] },
      ],
      6,
      'pants',
    );
    b.loft([{ c: [0.24 * s, 0.78, 0.13], w: 0.066, u: 0.07, bones: [F, 1] }, { c: [0.22 * s, 0.62, 0.04], w: 0.056, u: 0.06, bones: [F, 1] }, { c: [0.2 * s, 0.49, -0.04], w: 0.045, u: 0.05, bones: [F, 1] }], 6, 'boot');
    b.box([0.2 * s, 0.5, 0.02], [0.045, 0.04, 0.12], F, 'boot');
  }
}

export function makeBike(palette: Palette = DEFAULT_PALETTE): RigMesh {
  const b = new Builder(SLOTS);
  buildBike(b);
  buildRider(b);
  return new RigMesh(b, REST, SLOTS, palette);
}
