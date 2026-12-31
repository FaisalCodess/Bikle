import * as THREE from 'three';
import type { Item } from '../items';
import { MODELS } from './bikes';
import { Builder, RigMesh, mix, type Pt, type SlotPick, type V3 } from './rig';
import { B, EXTRA, REST } from './skeleton';

export * from './skeleton';

export const SLOTS = ['body', 'accent', 'dark', 'metal', 'tyre', 'rim', 'spoke', 'seat', 'plate', 'jersey', 'armour', 'pants', 'boot', 'glove', 'helmet', 'visor', 'lens',
  // What only some bikes have: polished metal, lights, and up to three colours of their own
  'chrome', 'brass', 'lamp', 'tail', 'fire', 'neon', 'own1', 'own2', 'own3'] as const;
export type Palette = Record<(typeof SLOTS)[number], string>;
export const DEFAULT_PALETTE: Palette = {
  body: '#ffc224', accent: '#ff6a2b', dark: '#2c2433', metal: '#a9a3b0', tyre: '#1e1922', rim: '#ff6a2b', spoke: '#a9a3b0', seat: '#38293f', plate: '#fff6e2',
  jersey: '#1d9a93', armour: '#2c2838', pants: '#2f3557', boot: '#f3ead8', glove: '#ff6a2b', helmet: '#fff6e2', visor: '#ff6a2b', lens: '#14141c',
  chrome: '#e6ecf5', brass: '#ffc860', lamp: '#fff0b8', tail: '#ff3b30', fire: '#ff9a1c', neon: '#ff6a2b', own1: '#ffffff', own2: '#ffffff', own3: '#ffffff',
};

const hex = (c: THREE.Color): string => '#' + c.getHexString();
const luma = (c: string): number => new THREE.Color(c).getHSL({ h: 0, s: 0, l: 0 }).l;
/** Colours of what is worn, spread over the parts they belong to. */
export function paletteOf(worn: Record<'model' | 'bike' | 'wheels' | 'suit' | 'helmet', Item>): Palette {
  const { model, bike, wheels, suit, helmet } = worn;
  const [kit, second] = suit.colours;
  const [rim, tyre] = wheels.colours;
  return {
    ...DEFAULT_PALETTE,
    body: bike.colours[0], accent: bike.colours[1],
    rim, spoke: wheels.finish === 'plain' ? DEFAULT_PALETTE.spoke : rim, tyre: wheels.finish === 'plain' ? tyre : DEFAULT_PALETTE.tyre,
    jersey: kit, armour: hex(new THREE.Color('#262230').lerp(new THREE.Color(kit), 0.1)), pants: hex(new THREE.Color(kit).lerp(new THREE.Color('#2f3557'), 0.8)), glove: second,
    helmet: helmet.colours[0], visor: helmet.colours[1],
    // Neon tubes shine in the second colour of the paint, but never dark.
    neon: hex(new THREE.Color(bike.colours[bike.colours.length > 2 ? 2 : 1]).lerp(new THREE.Color('#ffffff'), luma(bike.colours[1]) < 0.12 && bike.colours.length < 3 ? 0.75 : 0.18)),
    own1: model.colours[0], own2: model.colours[1] ?? model.colours[0], own3: model.colours[2] ?? model.colours[0],
  };
}

/** Part of a ring round the head: from one angle to the other, `out` metres from the middle, closed towards the shell inside it. `tuck` pulls the lower edge in. */
function visorBand(b: Builder, turn: number, steps: number, y: (a: number) => [number, number], out: (a: number) => [number, number], slot: SlotPick, dip = 0.05, tuck = 0): void {
  const at = (a: number, v: number, k: number): Pt => {
    const [w, d] = out(a);
    return { p: new THREE.Vector3(Math.sin(a) * (w - k), v, HEAD_Z + Math.cos(a) * (d - k)), bones: [B.head, 1] };
  };
  const inside = new THREE.Vector3(0, y(0)[0] / 2 + y(0)[1] / 2, HEAD_Z);
  const quad = (p: Pt, q: Pt, r: Pt, s: Pt): void => {
    b.tri(p, q, r, inside, slot);
    b.tri(p, r, s, inside, slot);
  };
  for (let i = 0; i < steps; i++) {
    const [a, c] = [(i / steps) * 2 - 1, ((i + 1) / steps) * 2 - 1].map((t) => t * turn);
    const [al, ah] = y(a);
    const [cl, ch] = y(c);
    quad(at(a, al, tuck), at(c, cl, tuck), at(c, ch, 0), at(a, ah, 0));
    quad(at(a, ah, 0), at(c, ch, 0), at(c, ch, dip), at(a, ah, dip));
    quad(at(a, al, tuck), at(c, cl, tuck), at(c, cl, dip), at(a, al, dip));
  }
}
const HEAD_Z = 0.06;

/** A padded plate: part of a ball, squashed, turned and put in place. */
function plate(b: Builder, at: V3, size: V3, turn: V3, bone: number, slot: string): void {
  const g = new THREE.SphereGeometry(1, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.56);
  g.scale(...size).rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(...at);
  b.shape(g, bone, slot);
}

function buildRider(b: Builder): void {
  const T = [B.torso, 1];
  const H = [B.head, 1];
  b.loft([{ c: [0, 1.02, -0.25], w: 0.14, u: 0.14, bones: [B.pelvis, 1] }, { c: [0, 1.13, -0.225], w: 0.165, u: 0.135, bones: [B.pelvis, 1] }, { c: [0, 1.23, -0.19], w: 0.14, u: 0.115, bones: mix(B.pelvis, B.torso, 0.7) }], 8, 'pants');
  // Going up a body, `u` is the back and `d` the chest. Narrow at the waist, wide at the shoulders.
  b.loft(
    [
      { c: [0, 1.19, -0.2], w: 0.14, u: 0.115, d: 0.1, bones: T },
      { c: [0, 1.32, -0.14], w: 0.16, u: 0.12, d: 0.12, bones: T },
      { c: [0, 1.48, -0.07], w: 0.212, u: 0.135, d: 0.14, bones: T },
      { c: [0, 1.6, -0.01], w: 0.232, u: 0.125, d: 0.125, bones: T },
      { c: [0, 1.68, 0.03], w: 0.155, u: 0.1, d: 0.09, bones: T },
      { c: [0, 1.73, 0.045], w: 0.07, u: 0.065, bones: T },
    ],
    10,
    'jersey',
  );
  b.loft([{ c: [0, 1.195, -0.2], w: 0.152, u: 0.128, d: 0.114, bones: T }, { c: [0, 1.24, -0.18], w: 0.155, u: 0.128, d: 0.116, bones: T }], 10, 'armour');
  // Chest plate and back plate, with a spine in the second colour
  b.loft([{ c: [0, 1.37, 0.005], w: 0.075, u: 0.04, d: 0.03, bones: T }, { c: [0, 1.46, 0.065], w: 0.145, u: 0.04, d: 0.034, bones: T }, { c: [0, 1.58, 0.105], w: 0.17, u: 0.04, d: 0.034, bones: T }, { c: [0, 1.65, 0.1], w: 0.105, u: 0.04, d: 0.025, bones: T }], 8, 'armour');
  for (const [y, z, w] of [[1.565, 0.124, 0.115], [1.505, 0.106, 0.085], [1.45, 0.082, 0.055]]) {
    const v = new THREE.Shape([[-w, 0.03], [0, -0.022], [w, 0.03], [w, 0.052], [0, 0.004], [-w, 0.052]].map(([p, q]) => new THREE.Vector2(p, q)));
    b.shape(new THREE.ExtrudeGeometry(v, { depth: 0.024, bevelEnabled: false }).rotateX(0.34).translate(0, y, z), B.torso, 'glove');
  }
  // The knot of the scarf
  b.loft([{ c: [0, 1.672, 0.035], w: 0.15, u: 0.135, d: 0.125, bones: T }, { c: [0, 1.708, 0.045], w: 0.138, u: 0.13, d: 0.12, bones: T }, { c: [0, 1.732, 0.05], w: 0.1, u: 0.1, d: 0.08, bones: T }], 10, 'glove');
  b.loft([{ c: [0, 1.27, -0.265], w: 0.055, u: 0.028, bones: T }, { c: [0, 1.41, -0.215], w: 0.115, u: 0.034, bones: T }, { c: [0, 1.56, -0.14], w: 0.175, u: 0.034, bones: T }, { c: [0, 1.66, -0.07], w: 0.12, u: 0.03, bones: T }], 8, 'armour');
  for (const [y, z, w] of [[1.3, -0.275, 0.032], [1.38, -0.25, 0.045], [1.46, -0.215, 0.058], [1.54, -0.176, 0.07]]) b.box([0, y, z], [w, 0.022, 0.018], B.torso, 'glove', 0.46);

  // Helmet: a round shell, a jaw that runs all the way round, goggles of dark glass, and a peak
  b.loft(
    [
      { c: [0, 1.705, 0.05], w: 0.092, u: 0.105, d: 0.07, bones: H },
      { c: [0, 1.775, 0.055], w: 0.134, u: 0.15, d: 0.115, bones: H },
      { c: [0, 1.865, 0.06], w: 0.156, u: 0.166, d: 0.145, bones: H },
      { c: [0, 1.955, 0.055], w: 0.147, u: 0.157, d: 0.145, bones: H },
      { c: [0, 2.012, 0.05], w: 0.107, u: 0.115, d: 0.108, bones: H },
      { c: [0, 2.034, 0.048], w: 0.05, u: 0.055, bones: H },
    ],
    12,
    'helmet',
  );
  const front = (a: number): number => Math.max(0, Math.cos(a)) ** 2;
  visorBand(b, 1.62, 10, (a) => [1.706 + front(a) * 0.024, 1.8 - front(a) * 0.006], (a) => [0.154, 0.13 + front(a) * 0.11], 'helmet', 0.08, 0.034);
  visorBand(b, 0.6, 4, () => [1.75, 1.774], (a) => [0.15, 0.131 + front(a) * 0.107], 'armour', 0.03, 0.008);
  const eye = (edge: number) => (a: number): [number, number] => [1.822 + (1 - front(a)) * 0.022 + 0.02 * Math.exp(-((a / 0.2) ** 2)) - edge, 1.932 - (1 - front(a)) * 0.026 + edge];
  visorBand(b, 1.42, 14, eye(0.014), () => [0.164, 0.163], 'armour');
  visorBand(b, 1.27, 14, eye(0), () => [0.168, 0.171], 'lens', 0.02);
  visorBand(b, Math.PI, 14, () => [1.858, 1.896], (a) => [0.163, Math.cos(a) > 0 ? 0.125 : 0.172], 'visor', 0.03);
  b.loft([{ c: [0, 1.965, 0.12], w: 0.142, u: 0.022, bones: H }, { c: [0, 2.004, 0.235], w: 0.124, u: 0.017, bones: H }, { c: [0, 2.024, 0.325], w: 0.074, u: 0.009, bones: H }], 6, 'visor');
  for (const s of [1, -1]) b.loft([{ c: [0.07 * s, 1.99, 0.1], w: 0.017, u: 0.03, bones: H }, { c: [0.078 * s, 2.0, -0.04], w: 0.02, u: 0.024, bones: H }, { c: [0.074 * s, 1.95, -0.135], w: 0.012, u: 0.012, bones: H }], 5, 'visor');

  for (const [s, U, F] of [[1, B.armLU, B.armLF], [-1, B.armRU, B.armRF]] as const) {
    b.loft(
      [
        { c: [0.2 * s, 1.655, 0.01], w: 0.075, u: 0.075, bones: [U, 1] },
        { c: [0.335 * s, 1.56, 0.07], w: 0.069, u: 0.07, bones: [U, 1] },
        { c: [0.45 * s, 1.45, 0.14], w: 0.056, u: 0.058, bones: mix(U, F, 0.5) },
        { c: [0.435 * s, 1.35, 0.23], w: 0.055, u: 0.056, bones: [F, 1] },
        { c: [0.395 * s, 1.235, 0.315], w: 0.04, u: 0.042, bones: [F, 1] },
      ],
      7,
      'jersey',
    );
    plate(b, [0.25 * s, 1.632, 0.022], [0.108, 0.075, 0.112], [0, 0, -0.62 * s], U, 'armour');
    plate(b, [0.262 * s, 1.655, 0.024], [0.066, 0.056, 0.068], [0, 0, -0.62 * s], U, 'glove');
    plate(b, [0.468 * s, 1.44, 0.12], [0.052, 0.04, 0.062], [-0.5, 0, -1.15 * s], F, 'armour');
    b.loft([{ c: [0.402 * s, 1.262, 0.295], w: 0.053, u: 0.054, bones: [F, 1] }, { c: [0.388 * s, 1.215, 0.335], w: 0.047, u: 0.048, bones: [F, 1] }], 6, 'armour');
    b.box([0.38 * s, 1.18, 0.362], [0.05, 0.046, 0.05], F, 'glove', 0.5);
  }
  for (const [s, U, F] of [[1, B.legLU, B.legLF], [-1, B.legRU, B.legRF]] as const) {
    b.loft(
      [
        { c: [0.095 * s, 1.11, -0.22], w: 0.095, u: 0.108, bones: [U, 1] },
        { c: [0.175 * s, 0.99, -0.02], w: 0.09, u: 0.096, bones: [U, 1] },
        { c: [0.25 * s, 0.86, 0.155], w: 0.07, u: 0.075, bones: mix(U, F, 0.5) },
        { c: [0.24 * s, 0.73, 0.1], w: 0.066, u: 0.07, bones: [F, 1] },
      ],
      7,
      'pants',
    );
    plate(b, [0.255 * s, 0.862, 0.19], [0.074, 0.062, 0.088], [1.15, 0, 0], F, 'armour');
    b.loft([{ c: [0.24 * s, 0.775, 0.12], w: 0.079, u: 0.084, bones: [F, 1] }, { c: [0.225 * s, 0.66, 0.055], w: 0.071, u: 0.076, bones: [F, 1] }, { c: [0.2 * s, 0.5, -0.045], w: 0.055, u: 0.062, bones: [F, 1] }], 7, 'boot');
    b.loft([{ c: [0.2 * s, 0.515, -0.115], w: 0.05, u: 0.05, bones: [F, 1] }, { c: [0.2 * s, 0.51, 0.02], w: 0.055, u: 0.052, bones: [F, 1] }, { c: [0.2 * s, 0.492, 0.15], w: 0.045, u: 0.034, bones: [F, 1] }], 7, 'boot');
    b.box([0.2 * s, 0.458, 0.015], [0.056, 0.014, 0.145], F, 'dark');
    for (const [y, z, w] of [[0.7, 0.078, 0.078], [0.61, 0.024, 0.07]]) b.box([0.222 * s, y, z], [w, 0.015, 0.082], F, 'glove', -0.5);
  }
}

const built = new Map<string, Builder>();
/** One bike with the rider on it. Models are built once and shared. */
function shapeOf(model: string): Builder {
  let b = built.get(model);
  if (!b) {
    built.set(model, (b = new Builder(SLOTS)));
    (MODELS[model] ?? MODELS.dirt).build(b);
    buildRider(b);
  }
  return b;
}
const restOf = (model: string): V3[] => [...REST, ...Array.from({ length: EXTRA }, (_, i): V3 => MODELS[model]?.rest?.[i] ?? [0, 0, 0])];

export function makeBike(palette: Palette = DEFAULT_PALETTE): RigMesh {
  return new RigMesh(shapeOf('dirt'), restOf('dirt'), SLOTS, palette);
}
/** Puts the rider on another bike. */
export function swapBike(rig: RigMesh, model: string): void {
  rig.shape(shapeOf(model), restOf(model));
}
