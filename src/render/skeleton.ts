import type { V3 } from './rig';

/** Bike and rider as one skinned mesh. +Z forward, +Y up, +X is the rider's left. */
export const B = {
  frame: 0, swing: 1, fork: 2, wheelR: 3, wheelF: 4,
  pelvis: 5, torso: 6, head: 7,
  armLU: 8, armLF: 9, armRU: 10, armRF: 11,
  legLU: 12, legLF: 13, legRU: 14, legRF: 15,
} as const;
export const BONE_COUNT = 16;
/** Bones after those belong to the bike model: wings, a jaw, piston rods. */
export const EXTRA = 9;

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
  set(u, [0.225 * s, 1.64, 0.02]);
  set(f, [0.45 * s, 1.45, 0.14]);
}
for (const [s, u, f] of [[1, B.legLU, B.legLF], [-1, B.legRU, B.legRF]] as const) {
  set(u, [0.1 * s, 1.1, -0.2]);
  set(f, [0.25 * s, 0.86, 0.16]);
}
export const HAND: V3 = [0.38, 1.17, 0.36];
export const FOOT: V3 = [0.2, 0.46, -0.06];
