import type { Difficulty, Layout } from './spec';

export interface Rules { half: number; swing: [number, number]; legs: [number, number]; rivers: [number, number]; width: [number, number]; mesas: number; drops: number; gaps: number; gap: number; trees: number; rocks: number; walls: number; clutter: number; ramps: number }
export const RULES: Record<Difficulty, Rules> = {
  easy: { half: 7.5, swing: [80, 170], legs: [3, 4], rivers: [1, 2], width: [18, 25], mesas: 2, drops: 1, gaps: 0, gap: 0, trees: 950, rocks: 150, walls: 5, clutter: 9, ramps: 6 },
  normal: { half: 6.5, swing: [110, 220], legs: [3, 5], rivers: [2, 2], width: [23, 30], mesas: 3, drops: 1, gaps: 1, gap: 18, trees: 1050, rocks: 190, walls: 8, clutter: 14, ramps: 6 },
  hard: { half: 5.5, swing: [130, 250], legs: [4, 5], rivers: [2, 3], width: [27, 34], mesas: 4, drops: 2, gaps: 2, gap: 24, trees: 1100, rocks: 230, walls: 10, clutter: 19, ramps: 5 },
  extreme: { half: 4.5, swing: [150, 270], legs: [4, 5], rivers: [3, 3], width: [30, 36], mesas: 5, drops: 2, gaps: 3, gap: 29, trees: 1150, rocks: 270, walls: 12, clutter: 23, ramps: 5 },
};

/** What makes one shape of land different from another. Heights in metres. */
export interface Land {
  /** Height of the rolling hills, and of the sharp ridges on top of them. */
  hills: number;
  ridges: number;
  legs?: [number, number];
  /** Scales how far the road swings to each side. */
  swing?: number;
  /** Stretches of road keep at least this far apart. */
  apart: number;
  rivers: boolean;
  drops: number; // added to the difficulty's own
  mesas: number; // likewise
  ponds: [number, number];
  /** How far the coast wanders: 0 is a neat oval. */
  ragged: number;
}
export const LANDS: Record<Layout, Land> = {
  rivers: { hills: 25, ridges: 10, apart: 48, rivers: true, drops: 0, mesas: 0, ponds: [3, 5], ragged: 0.26 },
  peak: { hills: 20, ridges: 13, swing: 1.15, apart: 60, rivers: false, drops: 0, mesas: -1, ponds: [4, 6], ragged: 0.2 },
  snake: { hills: 19, ridges: 7, legs: [4, 5], swing: 1.7, apart: 78, rivers: false, drops: 0, mesas: -9, ponds: [1, 2], ragged: 0.3 },
  lakes: { hills: 20, ridges: 8, apart: 48, rivers: false, drops: 0, mesas: -2, ponds: [6, 9], ragged: 0.34 },
  gorge: { hills: 21, ridges: 20, apart: 52, rivers: false, drops: 0, mesas: 1, ponds: [2, 3], ragged: 0.18 },
  downhill: { hills: 18, ridges: 9, legs: [3, 5], apart: 48, rivers: false, drops: 2, mesas: -1, ponds: [3, 5], ragged: 0.24 },
  dunes: { hills: 13, ridges: 0, legs: [3, 4], swing: 0.85, apart: 60, rivers: false, drops: 0, mesas: -2, ponds: [4, 6], ragged: 0.22 },
  strait: { hills: 26, ridges: 11, apart: 48, rivers: false, drops: 1, mesas: 0, ponds: [3, 5], ragged: 0.3 },
};
